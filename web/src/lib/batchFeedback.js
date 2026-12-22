function normalizeError(error) {
  if (!error) return "操作失败，请重试";
  if (typeof error === "string") return error;
  const message = error.message || JSON.stringify(error);
  return error.code ? `${message}（${error.code}）` : message;
}

function nonNegativeCount(value) {
  if (value === undefined || value === null || value === "") return null;
  const count = Number(value);
  return Number.isFinite(count) && count >= 0 ? count : null;
}

function buildBatchExecutionFailure(result, workflow, getStepTitle) {
  const workflowSteps = Array.isArray(workflow?.steps) ? workflow.steps : [];
  const resultSteps = Array.isArray(result?.stepResults) ? result.stepResults : [];
  const failedStep = result?.failedStep && typeof result.failedStep === "object" ? result.failedStep : {};
  const candidateIndex = Number(failedStep.index);
  const fallbackIndex = Math.max(0, Math.min(
    Math.max(workflowSteps.length - 1, 0),
    Math.max(resultSteps.length - 1, 0),
  ));
  const failedIndex = Number.isInteger(candidateIndex) && candidateIndex >= 0
    ? candidateIndex
    : fallbackIndex;
  const totalSteps = Math.max(workflowSteps.length, resultSteps.length, failedIndex + 1, 1);
  const failedDefinition = workflowSteps[failedIndex] || {};
  const resolvedTitle = typeof getStepTitle === "function" ? getStepTitle(failedDefinition) : "";
  const details = failedStep.result && typeof failedStep.result === "object" ? failedStep.result : {};
  const allErrors = Array.isArray(details.errors)
    ? details.errors.map((item) => ({
      noteId: String(item?.noteId || ""),
      message: String(item?.message || item?.error || "").trim(),
    })).filter((item) => item.message)
    : [];
  const directError = String(failedStep.error || details.error || "").trim();
  const counts = [
    { key: "total", label: "涉及卡片", value: nonNegativeCount(details.total) },
    { key: "changed", label: "已修改", value: nonNegativeCount(details.changed) },
    { key: "skipped", label: "已跳过", value: nonNegativeCount(details.skipped) },
    { key: "failed", label: "失败", value: nonNegativeCount(details.failed) },
  ].filter((item) => item.value !== null);

  return {
    statusMessage: String(result?.statusMessage || `批量操作已在第 ${failedIndex + 1} 步停止`),
    failedStepNumber: failedIndex + 1,
    totalSteps,
    completedSteps: Math.min(failedIndex, totalSteps),
    failedStepTitle: String(
      failedStep.title ||
      resolvedTitle ||
      failedStep.actionId ||
      failedDefinition.actionId ||
      "当前步骤",
    ),
    steps: workflowSteps.map((step, index) => ({
      number: index + 1,
      title: String(typeof getStepTitle === "function" ? getStepTitle(step) : step?.actionId || `步骤 ${index + 1}`),
      status: index < failedIndex ? "completed" : index === failedIndex ? "failed" : "pending",
    })),
    directError: directError || (allErrors.length === 0 ? "部分卡片处理失败，本次工作流已停止" : ""),
    errors: allErrors.slice(0, 3),
    remainingErrorCount: Math.max(0, allErrors.length - 3),
    counts,
  };
}

async function runRecoverableDialogSubmission(onConfirm, args, onSuccess, onError) {
  try {
    await onConfirm(...args);
    onSuccess();
    return true;
  } catch (error) {
    onError(normalizeError(error));
    return false;
  }
}

function runCloseBeforeDialogConfirmation(onClose, onConfirm, args) {
  onClose();
  return onConfirm(...args);
}

function applyActionButtonSettingsForSession(current, sessionId, settings) {
  return current?.sessionId === sessionId ? { ...current, values: settings } : current;
}

function applyInvalidLinkCleanupForSession(current, sessionId, changes) {
  return current?.sessionId === sessionId ? { ...current, ...changes } : current;
}

function summarizeInvalidLinkCleanupPreview(preview) {
  const removableCardLinks = nonNegativeCount(preview?.removableCardLinks) ?? 0;
  const removableMarkdownLinks = nonNegativeCount(preview?.removableMarkdownLinks) ?? 0;
  const affectedCards = nonNegativeCount(preview?.affectedCards) ?? 0;
  const errors = Array.isArray(preview?.errors)
    ? preview.errors.map((item) => ({
      index: nonNegativeCount(item?.index),
      message: String(item?.message || item?.error || "").trim(),
    })).filter((item) => item.message)
    : [];
  const failed = Math.max(nonNegativeCount(preview?.failed) ?? 0, errors.length);
  return {
    removableCardLinks,
    removableMarkdownLinks,
    removable: removableCardLinks + removableMarkdownLinks,
    affectedCards,
    failed,
    errors,
  };
}

async function persistActionButtonSetting(onChange, onReload, key, nextValue, label) {
  let updateError = null;
  let settings = null;
  const matches = (value) => Array.isArray(nextValue)
    ? Array.isArray(value) && value.length === nextValue.length && value.every((id, index) => id === nextValue[index])
    : value === nextValue;

  try {
    settings = await onChange({ [key]: nextValue });
  } catch (error) {
    updateError = error;
  }

  if (settings && matches(settings[key])) {
    return { kind: "success", message: `“${label}”已保存`, settings };
  }

  try {
    const refreshed = await onReload();
    if (refreshed && matches(refreshed[key])) {
      return {
        kind: updateError ? "warning" : "success",
        message: updateError
          ? `“${label}”已生效，但保存回执异常：${normalizeError(updateError)}。已重新核对当前设置。`
          : `“${label}”已保存并完成核对`,
        settings: refreshed,
      };
    }
    const detail = updateError ? `：${normalizeError(updateError)}` : "";
    return {
      kind: "error",
      message: `“${label}”未能保存${detail}。已重新读取当前设置，请重试。`,
      settings: refreshed,
    };
  } catch (reloadError) {
    const detail = updateError
      ? `保存未确认：${normalizeError(updateError)}`
      : `“${label}”的保存结果与请求不一致`;
    return {
      kind: "error",
      message: `${detail}；重新读取当前设置也失败：${normalizeError(reloadError)}。请关闭后重新打开核对。`,
      settings: null,
    };
  }
}

export { normalizeError, buildBatchExecutionFailure, runRecoverableDialogSubmission, runCloseBeforeDialogConfirmation, applyActionButtonSettingsForSession, applyInvalidLinkCleanupForSession, summarizeInvalidLinkCleanupPreview, persistActionButtonSetting };
