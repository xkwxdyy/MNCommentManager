function createEmptyWorkflowDraft() {
  return { id: "", name: "新工作流", scope: "both", steps: [] };
}

function cloneWorkflowDraft(workflow) {
  const source = workflow && typeof workflow === "object" ? workflow : createEmptyWorkflowDraft();
  try {
    return JSON.parse(JSON.stringify(source));
  } catch (_) {
    return createEmptyWorkflowDraft();
  }
}

function stableWorkflowDraftValue(value) {
  if (Array.isArray(value)) return value.map((item) => stableWorkflowDraftValue(item));
  if (value && typeof value === "object") {
    return Object.keys(value).sort().reduce((result, key) => {
      const item = value[key];
      if (item === undefined || typeof item === "function" || typeof item === "symbol") return result;
      result[key] = stableWorkflowDraftValue(item);
      return result;
    }, {});
  }
  if (typeof value === "number" && !Number.isFinite(value)) return null;
  if (value === undefined || typeof value === "function" || typeof value === "symbol") return null;
  return value;
}

function workflowDraftSignature(workflow) {
  const source = workflow && typeof workflow === "object" ? workflow : createEmptyWorkflowDraft();
  const steps = Array.isArray(source.steps) ? source.steps.map((step) => (
    step?.kind === "select"
      ? { kind: "select", selector: stableWorkflowDraftValue(step.selector || {}) }
      : {
        kind: "action",
        actionId: String(step?.actionId || ""),
        options: stableWorkflowDraftValue(step?.options || {}),
      }
  )) : [];
  return JSON.stringify({
    id: String(source.id || ""),
    name: String(source.name || ""),
    scope: source.scope === "single" || source.scope === "both" ? source.scope : "batch",
    steps,
    menu: ["single", "batch"].map((mode) => ({
      position: source.menu?.[mode]?.position || "submenu",
      order: source.menu?.[mode]?.order ?? null,
    })),
  });
}

function routeWorkflowDraftTransition(hasUnsavedChanges, transition, queueTransition, applyTransition) {
  if (!transition) return false;
  if (hasUnsavedChanges) {
    queueTransition(transition);
    return false;
  }
  applyTransition(transition);
  return true;
}

function buildWorkflowMutationCloseConfirmation(kind, name) {
  const workflowName = clampText(String(name || "").trim(), 80) || "当前工作流";
  const deleting = kind === "delete";
  return {
    kind: deleting ? "delete" : "save",
    title: deleting ? "删除请求已发出，仍要关闭？" : "保存请求已发出，仍要关闭？",
    description: deleting
      ? `工作流「${workflowName}」的删除请求仍在处理。关闭管理器不会撤回该请求，最终结果可能在关闭后返回。`
      : `工作流「${workflowName}」的保存请求仍在处理。关闭管理器不会撤回该请求，最终结果可能在关闭后返回。`,
    note: "关闭后请重新打开工作流管理器核对最终结果；系统不会自动重试。",
    cancelText: "继续等待",
    confirmText: "仍然关闭",
  };
}

function batchRecordingDraftSignature(name, steps) {
  return JSON.stringify({
    name: String(name || "").trim(),
    steps: stableWorkflowDraftValue(Array.isArray(steps) ? steps : []),
  });
}

function buildBatchRecordingCloseConfirmation({ saving, name, steps, savedSignature, feedback }) {
  const fullName = String(name || "").trim();
  const normalizedName = clampText(fullName, 80);
  const normalizedSteps = Array.isArray(steps) ? steps : [];
  const currentSignature = batchRecordingDraftSignature(fullName, normalizedSteps);

  if (saving) {
    return {
      kind: "saving",
      title: "保存请求已发出，仍要关闭？",
      description: `工作流「${normalizedName || "未命名工作流"}」的保存请求已经发出。关闭编辑器不会撤回该请求，最终结果可能在关闭后返回。`,
      note: "关闭后请到工作流管理器核对最终结果；系统不会自动重试。",
      cancelText: "继续等待",
      confirmText: "仍然关闭",
    };
  }

  if (currentSignature === String(savedSignature || "")) return null;

  const stepCount = normalizedSteps.length;
  const draftLabel = stepCount > 0
    ? `${normalizedName ? `名称“${normalizedName}”和 ` : ""}${stepCount} 个录制步骤`
    : `工作流名称“${normalizedName || "未命名工作流"}”`;
  const saveFailed = feedback?.kind === "error";

  return {
    kind: saveFailed ? "failed" : "unsaved",
    title: saveFailed ? "放弃保存失败的录制草稿？" : "放弃未保存的录制草稿？",
    description: saveFailed
      ? `上次保存没有成功确认。当前${draftLabel}将丢失，且无法恢复。`
      : `当前${draftLabel}尚未保存。关闭后将丢失，且无法恢复。`,
    note: "系统不会自动保存或自动重试。",
    cancelText: "继续编辑",
    confirmText: "放弃并关闭",
  };
}

function clampText(text, maxLength = 360) {
  const source = String(text || "");
  if (source.length <= maxLength) return source;
  return `${source.slice(0, maxLength).trimEnd()}...`;
}

function workflowIntegerError(value, label) {
  if (typeof value === "number") return Number.isSafeInteger(value) ? "" : `${label}必须是整数`;
  if (typeof value !== "string" || !/^-?\d+$/.test(value.trim())) return `${label}必须是整数`;
  return Number.isSafeInteger(Number(value.trim())) ? "" : `${label}超出可用范围`;
}

function selectorPositionError(position) {
  if (!position) return "";
  if (position.mode === "single") return workflowIntegerError(position.index, "评论位置（0 为首条，-1 为末条）");
  if (position.mode === "range") {
    return workflowIntegerError(position.start, "范围起点") || workflowIntegerError(position.end, "范围终点");
  }
  return "评论位置模式无效";
}

function selectorPositionLabel(position) {
  if (!position || position.mode === "all") return "全部位置";
  if (position.mode === "single") return `位置 #${position.index}`;
  return `位置 #${position.start} ～ ${position.end}`;
}

function selectorWithPosition(value, mode, fields) {
  const next = { ...(value || {}) };
  if (mode === "all") {
    delete next.position;
  } else if (mode === "single") {
    next.position = { mode, index: fields?.index ?? "0" };
  } else {
    next.position = { mode: "range", start: fields?.start ?? "0", end: fields?.end ?? "-1" };
  }
  return next;
}

export { createEmptyWorkflowDraft, cloneWorkflowDraft, workflowDraftSignature, routeWorkflowDraftTransition, buildWorkflowMutationCloseConfirmation, batchRecordingDraftSignature, buildBatchRecordingCloseConfirmation, clampText, selectorPositionError, selectorPositionLabel, selectorWithPosition };
