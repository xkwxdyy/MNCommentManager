var __MN_COMMENT_MUTATIONS__ = (function () {
  function logMutationDiagnostic(level, message, detail) {
    const payload = {
      message: String(message || ""),
      source: "MN Comment Manager:CommentMutations",
      detail: detail || {},
    };
    try {
      if (typeof MNLog !== "undefined" && MNLog) {
        const method = String(level || "error").toLowerCase();
        if (typeof MNLog[method] === "function") {
          MNLog[method](payload);
          return;
        }
        if (typeof MNLog.error === "function") {
          MNLog.error(payload);
          return;
        }
      }
    } catch (error) {}
    try {
      console.log(`[MN Comment Manager] ${payload.source}: ${payload.message}`, payload.detail);
    } catch (error) {}
  }

  const INLINE_MERGE_TYPES = [
    "textComment",
    "markdownComment",
    "markdownLinkComment",
    "tagComment",
    "linkComment",
    "summaryComment",
    "mergedTextComment",
    "mergedMarkdownComment",
  ];

  function normalizeIndexArray(indices) {
    if (!Array.isArray(indices)) return [];
    return Array.from(new Set(indices
      .map((index) => parseInt(index, 10))
      .filter((index) => Number.isFinite(index) && index >= 0)))
      .sort((a, b) => a - b);
  }

  function getNoteOrThrow(noteId) {
    const note = __MN_COMMENT_DATA__.getWrappedNoteById(noteId);
    if (!note) throw new Error("找不到卡片，请刷新后重试");
    return note;
  }

  function withUndoGrouping(actionName, options, block) {
    return __MN_UNDO_GROUPING_MNCommentManagerAddon.run(actionName, options, block);
  }

  function setCommentsCollapsed(noteId, indices, collapsed, expectedRevision) {
    const note = getNoteOrThrow(noteId);
    // This host method commits, verifies persistence, refreshes and manages its own Undo group.
    const result = __MN_COMMENT_FOLD_STATE_MNCommentManagerAddon.setCollapsed(note, indices, collapsed, expectedRevision);
    return {
      persisted: result.persisted,
      changedCount: result.changedCount,
      changed: result.changedCount > 0,
      snapshot: __MN_COMMENT_DATA__.getNoteSnapshot(note),
      statusMessage: result.changedCount ? `已${collapsed ? "折叠" : "展开"} ${result.changedCount} 条评论` : "所选评论已处于目标状态",
    };
  }

  function refreshNote(note) {
    try {
      if (note && typeof note.refresh === "function") note.refresh();
    } catch (error) {
      // ignore refresh failure
    }
  }

  function refreshNotebookAfterCommentMutation(note) {
    const notebookId = getNotebookIdForMutation(note);
    try {
      if (typeof MNUtil !== "undefined" && MNUtil) {
        if (typeof MNUtil.refreshAfterDBChanged === "function") {
          MNUtil.refreshAfterDBChanged(notebookId);
          return true;
        }
        if (MNUtil.app && typeof MNUtil.app.refreshAfterDBChanged === "function") {
          MNUtil.app.refreshAfterDBChanged(notebookId);
          return true;
        }
      }
    } catch (error) {
      logMutationDiagnostic("error", "评论操作后刷新失败", {
        notebookId,
        errorMessage: error && error.message ? error.message : String(error),
        errorStack: error && error.stack ? error.stack : "",
      });
    }
    try {
      if (typeof Application !== "undefined" && Application && typeof Application.sharedInstance === "function") {
        const app = Application.sharedInstance();
        if (app && typeof app.refreshAfterDBChanged === "function") {
          app.refreshAfterDBChanged(notebookId);
          return true;
        }
      }
    } catch (error) {
      logMutationDiagnostic("error", "数据库刷新失败", {
        notebookId,
        errorMessage: error && error.message ? error.message : String(error),
        errorStack: error && error.stack ? error.stack : "",
      });
    }
    return false;
  }

  function getNotebookIdForMutation(note) {
    try {
      const rawNote = note && note.note ? note.note : note;
      return String(
        note && (note.notebookId || note.topicId || note.topicid) ||
        rawNote && (rawNote.notebookId || rawNote.topicId || rawNote.topicid) ||
        typeof MNUtil !== "undefined" && MNUtil && MNUtil.currentNotebookId ||
        "",
      ).trim();
    } catch (error) {
      return "";
    }
  }

  function refreshNotebooksAfterCommentMutation(notes) {
    const targets = Array.isArray(notes) ? notes : [notes];
    const refreshedNotebookIds = new Set();
    targets.forEach((note) => {
      if (!note) return;
      const notebookId = getNotebookIdForMutation(note);
      if (refreshedNotebookIds.has(notebookId)) return;
      refreshedNotebookIds.add(notebookId);
      refreshNotebookAfterCommentMutation(note);
    });
  }

  function appendMutationNote(notes, note) {
    if (!Array.isArray(notes) || !note || notes.indexOf(note) >= 0) return;
    notes.push(note);
  }

  function getCommentCount(note) {
    return note && Array.isArray(note.comments) ? note.comments.length : 0;
  }

  function getInverseCommentIndices(note, keepIndices) {
    const keepSet = new Set(normalizeIndexArray(keepIndices));
    return Array.from({ length: getCommentCount(note) }, (_, index) => index)
      .filter((index) => !keepSet.has(index))
      .sort((a, b) => b - a);
  }

  function getSerializedComments(note) {
    const snapshot = __MN_COMMENT_DATA__.getNoteSnapshot(note);
    return snapshot && Array.isArray(snapshot.comments) ? snapshot.comments : [];
  }

  function getSerializedComment(note, index) {
    return getSerializedComments(note).find((comment) => comment.index === index) || null;
  }

  function requireComment(note, index) {
    const rawComment = note.comments && note.comments[index];
    if (!rawComment) throw new Error(`没有找到评论 #${index}，请刷新后再试`);
    return rawComment;
  }

  function requireCapability(serializedComment, capability, message) {
    if (!serializedComment || !serializedComment.capabilities || !serializedComment.capabilities[capability]) {
      throw new Error(message || "这条评论不支持当前操作");
    }
  }

  function moveSingleComment(note, fromIndex, toIndex) {
    if (typeof note.moveComment === "function") {
      note.moveComment(fromIndex, toIndex, false);
      return;
    }
    if (note.note && typeof note.note.moveComment === "function") {
      note.note.moveComment(fromIndex, toIndex);
      return;
    }
    throw new Error("当前版本无法移动评论，请更新 MarginNote 后再试");
  }

  function removeSingleComment(note, index) {
    if (typeof note.removeCommentByIndex === "function") {
      note.removeCommentByIndex(index);
      return;
    }
    if (note.note && typeof note.note.removeCommentByIndex === "function") {
      note.note.removeCommentByIndex(index);
      return;
    }
    throw new Error("当前版本无法删除评论，请更新 MarginNote 后再试");
  }

  function removeCommentsByIndices(note, indices) {
    const sorted = normalizeIndexArray(indices).sort((a, b) => b - a);
    if (sorted.length === 0) return;
    if (typeof note.removeCommentsByIndices === "function") {
      note.removeCommentsByIndices(sorted);
      return;
    }
    if (typeof note.removeCommentsByIndexArr === "function") {
      note.removeCommentsByIndexArr(sorted);
      return;
    }
    sorted.forEach((index) => removeSingleComment(note, index));
  }

  function getRawNote(note) {
    return note && note.note ? note.note : note;
  }

  function getNoteId(note) {
    try {
      const rawNote = getRawNote(note);
      return String(note && note.noteId || rawNote && rawNote.noteId || "").trim();
    } catch (error) {
      return "";
    }
  }

  function getNoteUrl(note) {
    if (!note) return "";
    if (note.noteURL) return String(note.noteURL || "");
    const noteId = getNoteId(note);
    if (!noteId) return "";
    try {
      if (typeof MNUtil !== "undefined" && MNUtil && MNUtil.version && MNUtil.version.version) {
        return String(MNUtil.version.version) + "app://note/" + noteId;
      }
    } catch (error) {
      // fall through
    }
    return "marginnote4app://note/" + noteId;
  }

  function extractNoteIdFromLink(text) {
    const link = __MN_COMMENT_DATA__.extractPureMarginNoteLink(text);
    return link && link.noteId ? link.noteId : "";
  }

  function getCommentText(comment) {
    return String(
      comment && (comment.text || comment.q_htext) ||
      "",
    );
  }

  function getLinkCommentIndices(note, targetUrl) {
    const target = String(targetUrl || "").trim();
    if (!target) return [];
    const targetId = extractNoteIdFromLink(target);
    return getSerializedComments(note)
      .filter((comment) => {
        if (!comment || (comment.type !== "linkComment" && comment.type !== "summaryComment")) return false;
        if (targetId && String(comment.linkedNoteId || "") === targetId) return true;
        return String(comment.linkedNoteUrl || comment.text || "").trim() === target;
      })
      .map((comment) => comment.index);
  }

  function replaceLinkCommentWithMarkdown(note, index, targetUrl) {
    removeSingleComment(note, index);
    appendMarkdownComment(note, targetUrl);
    moveSingleComment(note, getCommentCount(note) - 1, index);
  }

  function setMergedCommentText(note, index, rawComment, text, type) {
    // MNUtils owns the merged-comment storage contract (q_htext plus the
    // backing excerpt).  Use it when available so merged Markdown does not
    // silently become ordinary merged text during link migration.
    try {
      if (typeof MNComment !== "undefined" && MNComment && typeof MNComment.new === "function") {
        const comment = MNComment.new(rawComment, index, note);
        if (comment && typeof comment.setText === "function") {
          comment.setText(text, type);
          // MNComment.setText historically catches native errors internally.
          // Verify the backing field so a missing merged note cannot make us
          // skip the compatibility fallback below.
          if (!rawComment || !("q_htext" in rawComment) || String(rawComment.q_htext || "") === String(text)) {
            return true;
          }
        }
      }
    } catch (error) {
      logMutationDiagnostic("warn", "合并评论 canonical setText 失败，使用兼容字段回退", {
        noteId: getNoteId(note),
        index,
        type,
        errorMessage: error && error.message ? error.message : String(error),
      });
    }
    try {
      if (rawComment && "q_htext" in rawComment) rawComment.q_htext = text;
      const mergedNoteId = rawComment && String(rawComment.noteid || rawComment.noteId || "").trim();
      if (mergedNoteId) {
        const mergedNote = __MN_COMMENT_DATA__.getWrappedNoteById(mergedNoteId);
        if (mergedNote) mergedNote.excerptText = text;
      }
      return true;
    } catch (error) {
      return false;
    }
  }

  function updateMarkdownLinksInNote(note, sourceUrl, targetUrl) {
    const comments = note && Array.isArray(note.comments) ? note.comments : [];
    comments.forEach((comment, index) => {
      if (!comment) return;
      const serialized = getSerializedComment(note, index);
      const type = serialized && serialized.type;
      const isTextComment = String(comment.type || "") === "TextNote";
      const isMergedMarkdown = String(comment.type || "") === "LinkNote" && type === "mergedMarkdownComment";
      if (!isTextComment && !isMergedMarkdown) return;
      const text = getCommentText(comment);
      if (!text || text.indexOf(sourceUrl) < 0) return;
      const nextText = text.split(sourceUrl).join(targetUrl);
      if (nextText === text) return;
      try {
        if (isMergedMarkdown) {
          setMergedCommentText(note, index, comment, nextText, "mergedMarkdownComment");
        } else if ("text" in comment) comment.text = nextText;
        else if ("q_htext" in comment) comment.q_htext = nextText;
      } catch (error) {
        // Link migration is best-effort; merge should still proceed.
      }
    });
  }

  function updateIncomingLinks(sourceNote, targetNote, affectedNotes) {
    const sourceUrl = getNoteUrl(sourceNote);
    const targetUrl = getNoteUrl(targetNote);
    if (!sourceUrl || !targetUrl) return;
    const comments = getSerializedComments(sourceNote);
    const processed = new Set();

    comments.forEach((comment) => {
      const linkedIds = [];
      const directLinkedId = String(comment && comment.linkedNoteId || "").trim();
      if (directLinkedId) linkedIds.push(directLinkedId);
      const markdownLinks = comment && Array.isArray(comment.markdownLinks) ? comment.markdownLinks : [];
      markdownLinks.forEach((link) => {
        const linkedId = extractNoteIdFromLink(link && link.url);
        if (linkedId) linkedIds.push(linkedId);
      });

      linkedIds.forEach((linkedId) => {
        if (!linkedId || processed.has(linkedId)) return;
        processed.add(linkedId);
        const linkedNote = __MN_COMMENT_DATA__.getWrappedNoteById(linkedId);
        if (!linkedNote) return;
        appendMutationNote(affectedNotes, linkedNote);
        getLinkCommentIndices(linkedNote, sourceUrl)
          .sort((a, b) => b - a)
          .forEach((index) => replaceLinkCommentWithMarkdown(linkedNote, index, targetUrl));
        updateMarkdownLinksInNote(linkedNote, sourceUrl, targetUrl);
        refreshNote(linkedNote);
      });
    });
  }

  function removeMarkdownLinksToNote(note, targetUrl) {
    const targetId = extractNoteIdFromLink(targetUrl);
    if (!note || !targetId) return;
    const comments = note && Array.isArray(note.comments) ? note.comments : [];
    comments.forEach((comment, index) => {
      if (!comment) return;
      const serialized = getSerializedComment(note, index);
      const type = serialized && serialized.type;
      const isTextComment = String(comment.type || "") === "TextNote";
      const isMergedMarkdown = String(comment.type || "") === "LinkNote" && type === "mergedMarkdownComment";
      if (!isTextComment && !isMergedMarkdown) return;
      const text = getCommentText(comment);
      if (!text) return;
      const nextText = text.replace(/\[[^\]]*?\]\(([^)]+?)\)/g, (markdown, url) => (
        extractNoteIdFromLink(url) === targetId ? "" : markdown
      ));
      if (nextText === text) return;
      try {
        if (isMergedMarkdown) {
          setMergedCommentText(note, index, comment, nextText, "mergedMarkdownComment");
        } else if ("text" in comment) comment.text = nextText;
        else if ("q_htext" in comment) comment.q_htext = nextText;
      } catch (error) {
        // Link cleanup is best-effort; merge should still proceed.
      }
    });
  }

  function removeTargetLinksToSource(targetNote, sourceNote, affectedNotes) {
    const sourceUrl = getNoteUrl(sourceNote);
    if (!sourceUrl) return;
    appendMutationNote(affectedNotes, targetNote);
    getLinkCommentIndices(targetNote, sourceUrl)
      .sort((a, b) => b - a)
      .forEach((index) => removeSingleComment(targetNote, index));
    removeMarkdownLinksToNote(targetNote, sourceUrl);
  }

  function mergeIntoWithLinkMigration(sourceNote, targetNote, affectedNotes) {
    if (!sourceNote || !targetNote) throw new Error("无法合并卡片，请刷新后再试");

    const rawSource = getRawNote(sourceNote);
    const rawTarget = getRawNote(targetNote);

    appendMutationNote(affectedNotes, sourceNote);
    appendMutationNote(affectedNotes, targetNote);
    updateIncomingLinks(sourceNote, targetNote, affectedNotes);
    removeTargetLinksToSource(targetNote, sourceNote, affectedNotes);

    if (typeof targetNote.merge === "function") {
      targetNote.merge(sourceNote);
      return targetNote;
    }
    if (rawTarget && typeof rawTarget.merge === "function") {
      rawTarget.merge(rawSource);
      return targetNote;
    }

    throw new Error("当前版本无法合并卡片，请更新 MarginNote 后再试");
  }

  function noteHasExcerpt(note) {
    const excerpt = __MN_COMMENT_DATA__.getExcerptState(note);
    return !!(excerpt && excerpt.present);
  }

  function getExcerptType(note) {
    return __MN_COMMENT_DATA__.getExcerptType(note);
  }

  function getNoExcerptConversionState(note, allowTextExcerpt) {
    if (!note || !getNoteId(note)) return { eligible: false, reason: "invalid", excerptType: "unknown" };
    const excerpt = __MN_COMMENT_DATA__.getExcerptState(note);
    const excerptType = excerpt && excerpt.type || getExcerptType(note);
    if (!excerpt || !excerpt.present) return { eligible: false, reason: "noExcerpt", excerptType };
    if (!__MN_NOTE_ACCESS_MNCommentManagerAddon.parent(note)) return { eligible: false, reason: "noParent", excerptType };
    if (excerptType === "image") return { eligible: true, reason: "image", excerptType };
    if (allowTextExcerpt && excerptType === "text" && String(excerpt.text || "").trim()) {
      return { eligible: true, reason: "text", excerptType };
    }
    if (excerptType === "audio" || excerptType === "video") {
      return { eligible: false, reason: "unsupportedMedia", excerptType };
    }
    return { eligible: false, reason: "noExcerpt", excerptType };
  }

  function getNoteTitle(note) {
    return String(note && (note.noteTitle || note.title) || "");
  }

  function getNotePayloadSnapshot(note) {
    const rawNote = getRawNote(note);
    return {
      commentCount: getCommentCount(note),
      childCount: __MN_NOTE_ACCESS_MNCommentManagerAddon.children(note).length,
      hasExcerptText: !!String(note && note.excerptText || rawNote && rawNote.excerptText || "").trim(),
      hasExcerptPic: !!(note && note.excerptPic || rawNote && rawNote.excerptPic),
    };
  }

  function isEmptyConversionTarget(note, initialSnapshot) {
    const snapshot = getNotePayloadSnapshot(note);
    const initial = initialSnapshot || {};
    return snapshot.commentCount <= Number(initial.commentCount || 0) &&
      snapshot.childCount <= Number(initial.childCount || 0) &&
      !snapshot.hasExcerptText &&
      !snapshot.hasExcerptPic;
  }

  function detachMergedSourceFromParent(sourceNote, targetNote, expectedParentNote) {
    try {
      if (typeof MNNote !== "undefined" && MNNote && typeof MNNote.detachMergedSourceFromParent === "function") {
        if (MNNote.detachMergedSourceFromParent(sourceNote, targetNote, expectedParentNote)) return true;
      }
      const sourceParent = sourceNote && __MN_NOTE_ACCESS_MNCommentManagerAddon.parent(sourceNote);
      if (!sourceParent || !targetNote) return false;
      if (expectedParentNote && getNoteId(sourceParent) !== getNoteId(expectedParentNote)) return false;
      if (String(sourceNote.groupNoteId || "") !== getNoteId(targetNote)) return false;
      if (typeof sourceNote.removeFromParent !== "function") return false;
      sourceNote.removeFromParent();
      return true;
    } catch (error) {
      return false;
    }
  }

  function syncPinnedNoteId(sourceNoteId, targetNoteId) {
    try {
      if (typeof pinnerUtils !== "undefined" && pinnerUtils && typeof pinnerUtils.updateCardPinsNoteId === "function") {
        pinnerUtils.updateCardPinsNoteId(sourceNoteId, targetNoteId);
      }
    } catch (error) {
      // MNPinner is optional; conversion should not fail when it is unavailable.
    }
  }

  function convertNoteToNoExcerpt(note, options) {
    const opts = options && typeof options === "object" ? options : {};
    const state = getNoExcerptConversionState(note, opts.allowTextExcerpt === true);
    if (!state.eligible) return { changed: false, reason: state.reason, note };

    const parentNote = __MN_NOTE_ACCESS_MNCommentManagerAddon.parent(note);
    const sourceNoteId = getNoteId(note);
    const sourceTitle = getNoteTitle(note);
    const sourceIndex = Number(__MN_NOTE_ACCESS_MNCommentManagerAddon.siblingIndex(note));
    const target = createBlankChildNoteOrThrow(parentNote, sourceTitle, note.colorIndex, note);
    const targetInitialSnapshot = getNotePayloadSnapshot(target);
    const affectedNotes = [];

    try {
      setNoteTitle(note, "");
      mergeIntoWithLinkMigration(note, target, affectedNotes);
    } catch (error) {
      setNoteTitle(note, sourceTitle);
      if (target && isEmptyConversionTarget(target, targetInitialSnapshot)) removeDetachedNote(target);
      throw error;
    }

    const sourceDetached = detachMergedSourceFromParent(note, target, parentNote);
    if (!sourceDetached && __MN_NOTE_ACCESS_MNCommentManagerAddon.parent(note) && getNoteId(__MN_NOTE_ACCESS_MNCommentManagerAddon.parent(note)) === getNoteId(parentNote)) {
      throw new Error("摘录已合并，但源卡片仍残留在原父卡片下，请撤销后重试");
    }
    if (Number.isFinite(sourceIndex) && typeof target.moveTo === "function") {
      target.moveTo(sourceIndex);
    }
    if (parentNote && __MN_NOTE_ACCESS_MNCommentManagerAddon.parent(target) && getNoteId(__MN_NOTE_ACCESS_MNCommentManagerAddon.parent(target)) !== getNoteId(parentNote)) {
      throw new Error("转换后的卡片父节点发生变化，请撤销后重试");
    }
    if (Number.isFinite(sourceIndex) && Number.isFinite(Number(__MN_NOTE_ACCESS_MNCommentManagerAddon.siblingIndex(target))) &&
      Number(__MN_NOTE_ACCESS_MNCommentManagerAddon.siblingIndex(target)) !== sourceIndex) {
      throw new Error("转换后的卡片位置无法恢复，请撤销后重试");
    }
    setNoteTitle(target, sourceTitle);
    syncPinnedNoteId(sourceNoteId, getNoteId(target));
    if (typeof __MN_CARD_EDITOR_MNCommentManagerAddon !== "undefined") {
      __MN_CARD_EDITOR_MNCommentManagerAddon.replaceTarget(sourceNoteId, getNoteId(target));
    }
    refreshNote(target);
    appendMutationNote(affectedNotes, target);
    return { changed: true, reason: state.reason, note: target, sourceNoteId, affectedNotes };
  }

  function normalizeContentSelection(selection, commentCount, normalizeIndices = normalizeIndexArray) {
    const source = selection && typeof selection === "object" ? selection : {};
    const normalized = {
      excerptSelected: source.excerptSelected === true,
      commentIndices: normalizeIndices(source.commentIndices === undefined ? [] : source.commentIndices, commentCount),
    };
    if (!normalized.excerptSelected && normalized.commentIndices.length === 0) {
      throw new Error("先选择要处理的内容");
    }
    const invalid = normalized.commentIndices.filter((index) => index >= commentCount);
    if (invalid.length > 0) {
      throw new Error(`评论位置已变化，请刷新后重试：#${invalid.join(", #")}`);
    }
    return normalized;
  }

  function getCommentFingerprint(comment) {
    const capabilities = comment && comment.capabilities || {};
    return JSON.stringify([
      String(comment && comment.originalType || ""),
      String(comment && comment.type || ""),
      String(comment && (comment.text || comment.htmlText) || ""),
      String(comment && comment.imageHash || ""),
      String(comment && comment.audioHash || ""),
      String(comment && comment.linkedNoteId || ""),
      capabilities.isMarkdown === true,
      capabilities.isHtml === true,
    ]);
  }

  function getMergedSourceNoteId(comment) {
    const candidates = [
      comment && comment.noteid,
      comment && comment.noteId,
      comment && comment.note_id,
      comment && comment.q_hpic && comment.q_hpic.noteid,
      comment && comment.q_hpic && comment.q_hpic.noteId,
    ];
    for (let i = 0; i < candidates.length; i += 1) {
      const noteId = String(candidates[i] || "").trim();
      if (noteId) return noteId.toUpperCase();
    }
    return "";
  }

  function validateConvertedCommentMapping(sourceSnapshot, targetNote, sourceNoteId, selection) {
    const sourceComments = sourceSnapshot && Array.isArray(sourceSnapshot.comments)
      ? sourceSnapshot.comments
      : [];
    const targetComments = getSerializedComments(targetNote);
    if (targetComments.length !== sourceComments.length + 1) {
      throw new Error(`转换后的评论数量异常：预期 ${sourceComments.length + 1}，实际 ${targetComments.length}`);
    }
    const rawFirst = targetNote && Array.isArray(targetNote.comments) ? targetNote.comments[0] : null;
    if (!rawFirst || String(rawFirst.type || "") !== "LinkNote") {
      throw new Error("转换后的第 1 条内容不是原摘录，请撤销后重试");
    }
    const mergedSourceId = getMergedSourceNoteId(rawFirst);
    if (!mergedSourceId || mergedSourceId !== String(sourceNoteId || "").toUpperCase()) {
      throw new Error("转换后的摘录来源无法验证，请撤销后重试");
    }
    for (let i = 0; i < sourceComments.length; i += 1) {
      if (getCommentFingerprint(sourceComments[i]) !== getCommentFingerprint(targetComments[i + 1])) {
        throw new Error(`转换后的原评论 #${i} 未保持在 #${i + 1}，已停止后续操作`);
      }
    }
    const normalizedSelection = selection || { excerptSelected: false, commentIndices: [] };
    const mappedIndices = normalizedSelection.commentIndices.map((index) => index + 1);
    if (normalizedSelection.excerptSelected) mappedIndices.unshift(0);
    return normalizeIndexArray(mappedIndices);
  }

  function getConversionErrorMessage(reason) {
    if (reason === "noParent") return "当前摘录卡没有父卡片，无法转为非摘录版";
    if (reason === "unsupportedMedia") return "当前音频或视频摘录暂不支持转为非摘录版";
    if (reason === "noExcerpt") return "当前卡片没有可转换的文本或图片摘录";
    return "当前卡片无法转为非摘录版";
  }

  function makeSelectionActionResult(note, options) {
    const opts = options && typeof options === "object" ? options : {};
    const noteId = getNoteId(note);
    const sourceNoteId = String(opts.sourceNoteId || noteId);
    const convertedNoteMap = Object.assign({}, opts.convertedNoteMap || {});
    if (opts.converted === true && sourceNoteId && noteId && sourceNoteId !== noteId) {
      convertedNoteMap[sourceNoteId] = noteId;
    }
    return {
      snapshot: __MN_COMMENT_DATA__.getNoteSnapshot(note),
      noteId,
      sourceNoteId,
      converted: opts.converted === true,
      actionCompleted: opts.actionCompleted !== false,
      affectedNotes: Array.isArray(opts.affectedNotes) ? opts.affectedNotes : [],
      mappedIndices: normalizeIndexArray(opts.mappedIndices),
      selectedIndices: normalizeIndexArray(opts.selectedIndices),
      statusMessage: String(opts.statusMessage || ""),
      error: String(opts.error || ""),
      convertedNoteMap,
    };
  }

  function executeContentSelection(noteId, selection, actionName, handlers) {
    const sourceNote = getNoteOrThrow(noteId);
    const sourceSnapshot = __MN_COMMENT_DATA__.getNoteSnapshot(sourceNote);
    const actionHandlers = handlers && typeof handlers === "object" ? handlers : {};
    const normalizedSelection = normalizeContentSelection(selection, sourceSnapshot.comments.length, actionHandlers.normalizeIndices);
    const excerpt = sourceSnapshot.excerpt || __MN_COMMENT_DATA__.getExcerptState(sourceNote);
    if (normalizedSelection.excerptSelected && !excerpt.present) {
      throw new Error("当前卡片已没有原生摘录，请刷新后重试");
    }
    if (typeof actionHandlers.preflight === "function") {
      actionHandlers.preflight(sourceNote, normalizedSelection, sourceSnapshot);
    }

    const sourceNoteId = getNoteId(sourceNote);
    if (!normalizedSelection.excerptSelected) {
      let actionResult = {};
      withUndoGrouping(actionName, { note: sourceNote }, () => {
        if (actionHandlers.moveGuard) verifyMoveSource(__MN_COMMENT_DATA__.getNoteSnapshot(sourceNote), actionHandlers.moveGuard);
        actionResult = actionHandlers.apply(
          sourceNote,
          normalizedSelection.commentIndices,
          {
            converted: false,
            sourceSnapshot,
            sourceSelection: normalizedSelection,
          },
        ) || {};
      });
      return makeSelectionActionResult(sourceNote, {
        sourceNoteId,
        converted: false,
        actionCompleted: true,
        mappedIndices: normalizedSelection.commentIndices,
        selectedIndices: actionResult.selectedIndices,
        statusMessage: actionResult.statusMessage,
      });
    }

    const conversionState = getNoExcerptConversionState(sourceNote, true);
    if (!conversionState.eligible) throw new Error(getConversionErrorMessage(conversionState.reason));

    let convertedNote = null;
    let mappedIndices = [];
    let actionResult = {};
    let partialError = "";
    let affectedNotes = [];
    withUndoGrouping(actionName, { note: sourceNote }, () => {
      if (actionHandlers.moveGuard) verifyMoveSource(__MN_COMMENT_DATA__.getNoteSnapshot(sourceNote), actionHandlers.moveGuard);
      const conversion = convertNoteToNoExcerpt(sourceNote, { allowTextExcerpt: true });
      if (!conversion.changed || !conversion.note) {
        throw new Error(getConversionErrorMessage(conversion.reason));
      }
      convertedNote = conversion.note;
      affectedNotes = Array.isArray(conversion.affectedNotes) ? conversion.affectedNotes : [];
      try {
        mappedIndices = validateConvertedCommentMapping(
          sourceSnapshot,
          convertedNote,
          sourceNoteId,
          normalizedSelection,
        );
        actionResult = actionHandlers.apply(
          convertedNote,
          mappedIndices,
          {
            converted: true,
            sourceSnapshot,
            sourceSelection: normalizedSelection,
          },
        ) || {};
      } catch (error) {
        partialError = error && error.message ? error.message : String(error);
      }
    });

    if (partialError) {
      return makeSelectionActionResult(convertedNote, {
        sourceNoteId,
        converted: true,
        actionCompleted: false,
        affectedNotes,
        mappedIndices: [],
        selectedIndices: [],
        statusMessage: `卡片已转为非摘录版，但后续操作已停止：${partialError}`,
        error: partialError,
      });
    }
    return makeSelectionActionResult(convertedNote, {
      sourceNoteId,
      converted: true,
      actionCompleted: true,
      affectedNotes,
      mappedIndices,
      selectedIndices: actionResult.selectedIndices,
      statusMessage: actionResult.statusMessage,
    });
  }

  function removeClonedChildren(note, sourceNote) {
    if (!__MN_NOTE_ACCESS_MNCommentManagerAddon.children(note) || !__MN_NOTE_ACCESS_MNCommentManagerAddon.children(note).length) return;
    const collect = root => {
      const ids = new Set(), pending = [root];
      while (pending.length) {
        const item = pending.pop(), id = getNoteId(item);
        if (!id) throw new Error("副本子卡片缺少稳定标识，已停止提取");
        if (ids.has(id)) continue;
        ids.add(id);
        (__MN_NOTE_ACCESS_MNCommentManagerAddon.children(item) || []).forEach(child => pending.push(child));
      }
      return ids;
    };
    const originalIds = collect(sourceNote), clonedIds = collect(note);
    if ([...clonedIds].some(id => originalIds.has(id))) {
      throw new Error("副本与源子卡片共用标识，已停止提取");
    }
    if (typeof note.deleteDescendants !== "function") throw new Error("当前版本无法清理副本子卡片，已停止提取");
    // Detaching descendants promotes them to top-level cards; remove only the verified clones.
    note.deleteDescendants();
    if (__MN_NOTE_ACCESS_MNCommentManagerAddon.children(note) && __MN_NOTE_ACCESS_MNCommentManagerAddon.children(note).length) throw new Error("副本子卡片清理未完成，已停止提取");
  }

  function cloneNoteOrThrow(note) {
    let clonedNote = null;
    if (note && typeof note.clone === "function") {
      clonedNote = note.clone();
    } else if (typeof MNNote !== "undefined" && MNNote && typeof MNNote.clone === "function") {
      clonedNote = MNNote.clone(note);
    }
    if (!clonedNote) throw new Error("当前版本无法创建子卡片，请更新 MarginNote 后再试");
    return clonedNote;
  }

  function readNoteField(note, key) {
    const rawNote = getRawNote(note);
    const candidates = [note, rawNote];
    for (let index = 0; index < candidates.length; index += 1) {
      const candidate = candidates[index];
      if (!candidate) continue;
      try {
        const field = candidate[key];
        if (typeof field === "function") {
          const value = field.call(candidate);
          if (value !== undefined && value !== null) return value;
        } else if (field !== undefined && field !== null) {
          return field;
        }
      } catch (error) {}
    }
    return undefined;
  }

  function getChildDocumentConfig(sourceNote, parentNote) {
    const docId = String(
      readNoteField(sourceNote, "docId") ||
      readNoteField(sourceNote, "docMd5") ||
      readNoteField(parentNote, "docId") ||
      readNoteField(parentNote, "docMd5") ||
      "",
    ).trim();
    if (!docId) return {};

    const documentConfig = { docId };
    const pageValue = readNoteField(sourceNote, "pageNumber") ?? readNoteField(parentNote, "pageNumber");
    const resolvedPageValue = pageValue === undefined || pageValue === null
      ? (readNoteField(sourceNote, "startPage") ?? readNoteField(parentNote, "startPage"))
      : pageValue;
    const pageNumber = Number(resolvedPageValue);
    if (Number.isFinite(pageNumber)) documentConfig.pageNumber = pageNumber;
    return documentConfig;
  }

  function detachUnidentifiedChild(child) {
    try {
      if (child && typeof child.removeFromParent === "function") {
        child.removeFromParent();
        return;
      }
    } catch (error) {}
    try {
      if (child && child.note && typeof child.note.removeFromParent === "function") {
        child.note.removeFromParent();
      }
    } catch (error) {}
  }

  function createBlankChildNoteOrThrow(parentNote, title, colorIndex, sourceNote) {
    const config = {
      title,
      content: "",
      markdown: true,
      colorIndex,
    };
    const documentConfig = getChildDocumentConfig(sourceNote, parentNote);
    Object.keys(documentConfig).forEach((key) => {
      config[key] = documentConfig[key];
    });

    let child = null;
    if (parentNote && typeof parentNote.createChildNote === "function") {
      child = parentNote.createChildNote(config, false);
    }
    if (!child && typeof MNNote !== "undefined" && MNNote && typeof MNNote.new === "function") {
      child = MNNote.new(config);
      if (child && parentNote && typeof parentNote.addChild === "function") {
        parentNote.addChild(child);
      }
    }
    if (!child) throw new Error("当前版本无法创建空白子卡片，请更新 MarginNote 后再试");

    // A truthy wrapper without an ID cannot be safely merged or returned to
    // the caller. Reject it before any source-card mutation takes place.
    if (!getNoteId(child)) {
      logMutationDiagnostic("error", "新建空白子卡片缺少稳定 noteId", {
        parentNoteId: getNoteId(parentNote),
        requestedDocId: String(config.docId || "").trim(),
        requestedPageNumber: Number.isFinite(Number(config.pageNumber)) ? Number(config.pageNumber) : null,
        returnedType: typeof child,
      });
      detachUnidentifiedChild(child);
      throw new Error("当前版本创建空白子卡片后未返回有效 noteId，请更新 MarginNote 后再试");
    }
    return child;
  }

  function setNoteTitle(note, title) {
    const normalizedTitle = String(title || "");
    if (!note) return;
    try {
      note.title = normalizedTitle;
    } catch (error) {}
    try {
      note.noteTitle = normalizedTitle;
    } catch (error) {}
    try {
      if (note.note) note.note.noteTitle = normalizedTitle;
    } catch (error) {}
  }

  function removeDetachedNote(note) {
    try {
      if (note && typeof note.delete === "function") {
        note.delete(false, false, false);
        return;
      }
      if (note && typeof note._delete === "function") {
        note._delete(false);
        return;
      }
      if (note && typeof note.removeFromParent === "function") note.removeFromParent();
    } catch (error) {
      // ignore cleanup failure
    }
  }

  function attachClonedChildOrThrow(parentNote, childNote) {
    if (parentNote && typeof parentNote.addChild === "function") {
      parentNote.addChild(childNote);
      return;
    }
    const rawParent = getRawNote(parentNote);
    const rawChild = getRawNote(childNote);
    if (rawParent && typeof rawParent.addChild === "function") {
      rawParent.addChild(rawChild);
      return;
    }
    throw new Error("当前版本无法挂载子卡片，请更新 MarginNote 后再试");
  }

  function getExtractionFingerprint(comment) {
    return JSON.stringify([
      getCommentFingerprint(comment), comment.htmlText || "", comment.imageBase64 || "",
      comment.drawingHash || "", comment.drawingPreviewDataURI || "",
    ]);
  }

  function cloneSelectionToChild(sourceNote, selection, childTitle) {
    const sourceSnapshot = __MN_COMMENT_DATA__.getNoteSnapshot(sourceNote);
    const normalizedSelection = normalizeContentSelection(selection, sourceSnapshot.comments.length);
    const clone = cloneNoteOrThrow(sourceNote);
    if (!getNoteId(clone) || getNoteId(clone) === getNoteId(sourceNote)) {
      throw new Error("未创建独立副本，源内容保持原样");
    }
    let child = clone;
    const expected = normalizedSelection.commentIndices.map(index => getExtractionFingerprint(sourceSnapshot.comments[index]));
    const verify = target => {
      const actual = getSerializedComments(target).map(getExtractionFingerprint);
      if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error("子卡片评论未通过内容核对，源评论未删除");
    };
    try {
      setNoteTitle(clone, childTitle);
      removeClonedChildren(clone, sourceNote);
      if (__MN_NOTE_ACCESS_MNCommentManagerAddon.children(clone) && __MN_NOTE_ACCESS_MNCommentManagerAddon.children(clone).length) throw new Error("副本仍包含未选择的子卡片，源评论未删除");
      removeCommentsByIndices(clone, getInverseCommentIndices(clone, normalizedSelection.commentIndices));
      verify(clone);
      if (!normalizedSelection.excerptSelected && noteHasExcerpt(clone)) {
        child = createBlankChildNoteOrThrow(sourceNote, childTitle, sourceNote.colorIndex, sourceNote);
        if (getNoteId(child) === getNoteId(sourceNote) || getNoteId(child) === getNoteId(clone)) {
          child = clone;
          throw new Error("未创建独立空白子卡片，源评论未删除");
        }
        if (noteHasExcerpt(child) || getCommentCount(child) || __MN_NOTE_ACCESS_MNCommentManagerAddon.children(child) && __MN_NOTE_ACCESS_MNCommentManagerAddon.children(child).length) {
          throw new Error("新子卡片并非空白卡片，源评论未删除");
        }
        const copied = __MN_COMMENT_DATA__.getNoteSnapshot(clone);
        const rawChild = getRawNote(child), rawClone = getRawNote(clone);
        if (typeof child.merge === "function") child.merge(clone);
        else if (rawChild && typeof rawChild.merge === "function") rawChild.merge(rawClone);
        else throw new Error("当前版本无法保留完整评论内容，源评论未删除");
        validateConvertedCommentMapping(copied, child, getNoteId(clone), { excerptSelected: false, commentIndices: [] });
        // Keep the host's merged record, as in excerpt conversion; only detach its visible card.
        if (__MN_NOTE_ACCESS_MNCommentManagerAddon.parent(clone) && !detachMergedSourceFromParent(clone, child, __MN_NOTE_ACCESS_MNCommentManagerAddon.parent(clone))) throw new Error("无法收起中间副本，源评论未删除");
        removeCommentsByIndices(child, [0]);
        if (noteHasExcerpt(child)) throw new Error("子卡片仍有未选择的主摘录，源评论未删除");
        verify(child);
      }
      if (getNoteId(__MN_NOTE_ACCESS_MNCommentManagerAddon.parent(child)) !== getNoteId(sourceNote)) attachClonedChildOrThrow(sourceNote, child);
      if (getNoteId(__MN_NOTE_ACCESS_MNCommentManagerAddon.parent(child)) !== getNoteId(sourceNote)) throw new Error("子卡片挂载未通过核对，源评论未删除");
      if (JSON.stringify(getSerializedComments(sourceNote).map(getExtractionFingerprint)) !== JSON.stringify(sourceSnapshot.comments.map(getExtractionFingerprint))) {
        throw new Error("源评论已变化，已停止提取");
      }
      return child;
    } catch (error) {
      if (child !== clone && getNoteId(child) !== getNoteId(sourceNote)) removeDetachedNote(child);
      removeDetachedNote(clone);
      throw error;
    }
  }

  function appendTextComment(note, text) {
    if (typeof note.appendTextComment === "function") {
      note.appendTextComment(text);
      return;
    }
    if (note.note && typeof note.note.appendTextComment === "function") {
      note.note.appendTextComment(text);
      return;
    }
    throw new Error("当前版本无法新增文本评论，请更新 MarginNote 后再试");
  }

  function appendMarkdownComment(note, text) {
    if (typeof note.appendMarkdownComment === "function") {
      note.appendMarkdownComment(text);
      return;
    }
    if (note.note && typeof note.note.appendMarkdownComment === "function") {
      note.note.appendMarkdownComment(text);
      return;
    }
    appendTextComment(note, text);
  }

  function setExcerptText(note, text, markdown) {
    const normalizedText = String(text || "").trim();
    if (!normalizedText) throw new Error("请填写合并后的内容");
    const targets = [];
    if (note) targets.push(note);
    if (note && note.note && note.note !== note) targets.push(note.note);
    let assigned = false;
    for (let i = 0; i < targets.length; i += 1) {
      const target = targets[i];
      try {
        target.excerptText = normalizedText;
        if (markdown !== undefined) target.excerptTextMarkdown = markdown === true;
        assigned = true;
        break;
      } catch (error) {}
    }
    if (!assigned) throw new Error("当前版本无法写入文本摘录，请更新 MarginNote 后再试");
    const rawNote = getRawNote(note);
    try {
      const persistedText = String(
        note && (note.mainExcerptText || note.excerptText) ||
        rawNote && rawNote.excerptText ||
        "",
      ).trim();
      if (persistedText !== normalizedText) {
        throw new Error("文本摘录写入后校验失败，请撤销后重试");
      }
    } catch (error) {
      if (error && error.message === "文本摘录写入后校验失败，请撤销后重试") throw error;
    }
  }

  function escapeMarkdownLinkText(text) {
    return String(text || "").replace(/\]/g, "\\]");
  }

  function escapeMarkdownLinkUrl(url) {
    return String(url || "").replace(/\)/g, "%29").trim();
  }

  function replaceCommentText(note, index, text, markdown) {
    const rawComment = requireComment(note, index);
    const serialized = getSerializedComment(note, index);
    requireCapability(serialized, "canEditText", `#${index} 不是可编辑的文本评论`);
    const nextText = String(text || "");
    if (!nextText.trim()) throw new Error("评论内容不能为空");

    if (rawComment.type === "LinkNote") {
      const type = serialized.type === "mergedMarkdownComment" || serialized.type === "mergedTextComment"
        ? serialized.type : (markdown ? "mergedMarkdownComment" : "mergedTextComment");
      if (!("q_htext" in rawComment) || !setMergedCommentText(note, index, rawComment, nextText, type) ||
          requireComment(note, index).q_htext !== nextText) throw new Error("合并评论写入未通过校验");
      if (markdown && "markdown" in rawComment) rawComment.markdown = true;
      return;
    }
    if (rawComment.type !== "TextNote") throw new Error("该类型不能安全替换正文");
    __MN_RICH_COMMENTS_MNCommentManagerAddon__.rewriteTextComment(note, index, nextText, markdown);
  }

  function replaceCommentWithMarkdown(note, index, text) {
    if (!text.trim()) throw new Error(`#${index} 没有可转换的文本`);
    const host = getRawNote(note);
    const rows = () => Array.from(host.comments || []);
    const original = rows();
    const source = original[index];
    if (!source || source.type !== "HtmlNote") throw new Error("待转换的评论已变化");
    const hasField = source.field != null;
    if ((hasField && (typeof source.field !== "string" || typeof host.setCommentField !== "function")) ||
        (!hasField && source.fieldLabel === true)) throw new Error("已保留原评论，当前版本无法保留字段信息");
    if (source.medialst && source.medialst.length) throw new Error("已保留原评论，包含关联媒体");
    const fold = source.mnCommentDisplay;
    if (fold && (typeof fold.collapsed !== "boolean" || Object.keys(fold).some(k => k !== "collapsed" && k !== "v"))) {
      throw new Error("已保留原评论，无法保留附加显示设置");
    }
    const folded = fold && fold.collapsed;
    const foldApi = typeof __MN_COMMENT_FOLD_STATE_MNCommentManagerAddon !== "undefined" && __MN_COMMENT_FOLD_STATE_MNCommentManagerAddon;
    if (folded && (!foldApi || !foldApi.read(note).supported)) throw new Error("已保留原评论，当前版本无法保留折叠状态");

    const before = original.map(reorderRowKey);
    const end = before.length;
    const matches = (actual, expected) => actual.length === expected.length && expected.every((key, i) => actual[i] === key);
    const keys = () => rows().map(reorderRowKey);
    const validBody = c => c && c.type === "TextNote" && c.markdown === true && c.text === text;
    let appendError;
    try { appendMarkdownComment(note, text); } catch (error) { appendError = error; }
    const appended = rows();
    if (appended.length !== end + 1 || !matches(appended.slice(0, end).map(reorderRowKey), before) || !validBody(appended[end])) {
      throw appendError || new Error("新 Markdown 评论未通过写入校验，已停止转换；请检查原评论和可能新增的副本");
    }
    function stagedBodyKey(row) {
      const { field, fieldLabel, mnCommentDisplay, ...body } = row;
      return reorderRowKey(body);
    }
    const appendedBody = stagedBodyKey(appended[end]);
    let staged = reorderRowKey(appended[end]);
    let stagedIndex = end;
    try {
      if (hasField) host.setCommentField(end, source.field, source.fieldLabel === true);
      if (folded) {
        const state = foldApi.read(note);
        if (!state.supported) throw new Error("无法读取新评论的折叠状态");
        foldApi.setCollapsed(note, [end], true, state.revision);
      }
      const list = rows(), fresh = list[end];
      if (list.length !== end + 1 || !matches(list.slice(0, end).map(reorderRowKey), before) || !validBody(fresh) ||
          (fresh.author || "") !== (source.author || "") || (fresh.field ?? null) !== (source.field ?? null) ||
          (fresh.fieldLabel === true) !== (source.fieldLabel === true) ||
          (folded && !foldApi.read(note).comments[end]?.collapsed)) {
        throw new Error("无法确认新评论的作者、内容字段或折叠状态是否正确。");
      }
      staged = reorderRowKey(fresh);
      const moved = before.slice();
      moved.splice(index, 0, staged);
      let moveError;
      try { moveSingleComment(note, end, index); } catch (error) { moveError = error; }
      if (!matches(keys(), moved)) throw moveError || new Error("新 Markdown 评论未移动到目标位置");
      stagedIndex = index;
      const final = moved.slice();
      final.splice(index + 1, 1);
      let removeError;
      try { removeSingleComment(note, index + 1); } catch (error) { removeError = error; }
      if (!matches(keys(), final)) throw removeError || new Error("HTML 评论替换未通过最终校验");
    } catch (error) {
      // Only discard our staged row if every original row still occupies its expected position.
      const current = rows();
      const candidate = current[stagedIndex];
      if (stagedIndex === end && candidate && stagedBodyKey(candidate) === appendedBody) {
        staged = reorderRowKey(candidate); // A field or fold setter may throw after writing.
      }
      const expected = before.slice();
      expected.splice(stagedIndex, 0, staged);
      if (matches(keys(), expected)) {
        try { removeSingleComment(note, stagedIndex); } catch (_) {}
      }
      if (!matches(keys(), before)) throw new Error((error.message || error) + "；请检查评论列表或撤销本次操作");
      throw error;
    }
  }

  function getHtmlCommentIndices(note) {
    return Array.from(getRawNote(note).comments || []).flatMap((row, index) => row && row.type === "HtmlNote" ? [index] : []);
  }

  function getPureLinkCommentIndices(note) {
    return getSerializedComments(note)
      .filter((comment) => comment && (comment.type === "linkComment" || comment.type === "summaryComment"))
      .map((comment) => comment.index);
  }

  function normalizeInvalidLinkCleanupMode(mode) {
    const value = String(mode || "card").trim().toLowerCase();
    if (value === "markdown" || value === "all" || value === "card") return value;
    throw new Error("失效链接清理范围无效");
  }

  function getDatabaseNoteState(noteId, cache) {
    const id = String(noteId || "").trim().toUpperCase();
    if (!id) return { state: "missing" };
    if (cache && cache[id]) return cache[id];
    let result;
    try {
      if (typeof Database === "undefined" || !Database || typeof Database.sharedInstance !== "function") {
        result = { state: "error", message: "当前环境不支持数据库卡片查询" };
      } else {
        const database = Database.sharedInstance();
        if (!database || typeof database.getNoteById !== "function") throw new Error("当前环境不支持数据库卡片查询");
        result = database.getNoteById(id) ? { state: "exists" } : { state: "missing" };
      }
    } catch (error) {
      result = { state: "error", message: error && error.message ? String(error.message) : String(error) };
    }
    if (cache) cache[id] = result;
    return result;
  }

  function stripInvalidLinks(text, links) {
    let result = text;
    for (const link of links.slice().sort((a, b) => b.startIndex - a.startIndex)) {
      let start = link.startIndex, end = link.endIndex;
      if (link.empty) {
        const lineStart = result.lastIndexOf("\n", start - 1) + 1;
        const newline = result.indexOf("\n", end);
        const lineEnd = newline === -1 ? result.length : newline;
        if (/^[ \t]*(?:[-+*][ \t]+|\d+[.)][ \t]+)?$/.test(result.slice(lineStart, start)) &&
            /^[ \t\r]*$/.test(result.slice(end, lineEnd))) {
          start = lineStart;
          end = newline === -1 ? lineEnd : newline + 1;
        }
      }
      result = result.slice(0, start) + (link.empty ? "" : link.displayText) + result.slice(end);
    }
    return result;
  }

  function cleanupSourceKey(raw) {
    return JSON.stringify([raw.type, raw.text, raw.q_htext, raw.markdown, raw.noteid || raw.noteId,
      raw.mnCommentId, raw.mnCommentDisplay, raw.field, raw.fieldLabel, raw.author, !!raw.q_hpic, !!raw.draft, !!raw.rtf]);
  }

  function scanInvalidLinkCleanup(notes, mode) {
    const lookupCache = Object.create(null);
    const plans = [];
    const errors = [];
    let removableCardLinks = 0, removableMarkdownLinks = 0, affectedCards = 0;
    notes.forEach(note => {
      const noteId = getNoteId(note);
      const entries = [];
      const rawComments = Array.from(getRawNote(note).comments || []);
      function missing(url, index) {
        const parsed = __MN_COMMENT_DATA__.extractPureMarginNoteLink(url);
        if (!parsed || /\/summary(?:\/|$)/i.test(parsed.url.split(/[?#]/)[0])) return false;
        const state = getDatabaseNoteState(parsed.noteId, lookupCache);
        if (state.state === "error") errors.push({ noteId, index, message: state.message });
        return state.state === "missing";
      }
      // Only inspect native text bodies. Attachment captions and merged images can
      // also contain Markdown syntax, but removing their row would discard media.
      rawComments.forEach((raw, index) => {
        if (!raw) return;
        const ordinary = raw.type === "TextNote" && !raw.rtf;
        const merged = raw.type === "LinkNote" && typeof raw.q_htext === "string" && !raw.q_hpic && !raw.draft;
        if (!ordinary && !merged) return;
        const text = String(ordinary ? raw.text || "" : raw.q_htext);
        const directUrl = text.trim().replace(/^- [ \t]*/, "");
        if (ordinary && mode !== "markdown" && !/\s/.test(directUrl) && missing(directUrl, index)) {
          entries.push({ index, source: cleanupSourceKey(raw), card: true });
          removableCardLinks++;
          return;
        }
        if (mode === "card") return;
        const links = __MN_COMMENT_MARKDOWN_MNCommentManagerAddon__.cleanupMarkdownLinks(text)
          .filter(link => link.empty || missing(link.url, index));
        if (!links.length) return;
        const next = stripInvalidLinks(text, links);
        if (!next.trim() && merged) {
          errors.push({ noteId, index, message: "已保留合并评论，清空正文会移除原卡片关联" });
          return;
        }
        entries.push({ index, source: cleanupSourceKey(raw), next, count: links.length, merged });
        removableMarkdownLinks += links.length;
      });
      if (entries.length) affectedCards++;
      plans.push({ noteId, entries });
    });
    const signature = JSON.stringify([mode, plans, errors.map(item => [item.noteId, item.index])]);
    return { plans, signature, mode, affectedCards, removableCardLinks, removableMarkdownLinks,
      failed: errors.length, errors, total: notes.length };
  }

  function previewInvalidLinkCleanupForNotes(notes, options) {
    const targetNotes = normalizeNoteArray(notes, Object.assign({ allowSingle: true }, options));
    const { plans, ...summary } = scanInvalidLinkCleanup(targetNotes, normalizeInvalidLinkCleanupMode(options && options.mode));
    return summary;
  }

  function clearInvalidLinksForNotes(notes, options) {
    const targetNotes = normalizeNoteArray(notes, Object.assign({ allowSingle: true }, options));
    const before = scanInvalidLinkCleanup(targetNotes, normalizeInvalidLinkCleanupMode(options && options.mode));
    if (!options || !options.expectedSignature || options.expectedSignature !== before.signature) {
      throw new Error("链接内容已变化，请重新预览后再试");
    }
    const stats = { total: targetNotes.length, changed: 0, affectedCards: before.affectedCards,
      removedCardLinks: 0, removedMarkdownLinks: 0, failed: before.failed, errors: before.errors.slice() };
    const changedNotes = [];
    if (before.affectedCards) withUndoGrouping("清除失效链接", { notes: targetNotes }, () => {
      before.plans.forEach(({ noteId, entries }, planIndex) => {
        const note = targetNotes[planIndex];
        let changed = false;
        for (const item of entries.slice().reverse()) {
          try {
            const raw = requireComment(note, item.index);
            if (cleanupSourceKey(raw) !== item.source) throw new Error("评论已变化，请重新预览");
            if (item.card || !item.next.trim()) {
              __MN_RICH_COMMENTS_MNCommentManagerAddon__.removeCheckedComment(note, item.index);
            } else if (item.merged) {
              replaceCommentText(note, item.index, item.next, !!raw.markdown);
            } else {
              __MN_RICH_COMMENTS_MNCommentManagerAddon__.rewriteTextComment(note, item.index, item.next);
            }
            changed = true;
            if (item.card) stats.removedCardLinks++;
            else stats.removedMarkdownLinks += item.count;
          } catch (error) {
            stats.failed++;
            stats.errors.push({ noteId, index: item.index, message: error.message || String(error) });
            break; // Remaining indices on this card may have shifted.
          }
        }
        if (changed) { stats.changed++; changedNotes.push(note); }
        if (entries.length) refreshNote(note);
      });
    });
    refreshNotebooksAfterCommentMutation(changedNotes);
    if (stats.failed) {
      stats.statusMessage = `已清除 ${stats.removedCardLinks + stats.removedMarkdownLinks} 条链接，${stats.failed} 处未完成，请检查失败卡片或撤销本次操作`;
      if (typeof MNUtil !== "undefined" && typeof MNUtil.showHUD === "function") MNUtil.showHUD(stats.statusMessage);
    }
    return stats;
  }

  function convertHtmlCommentIndicesInNote(note, indices, stats) {
    const sorted = normalizeIndexArray(indices).sort((a, b) => b - a);
    for (const index of sorted) {
      try {
        const raw = requireComment(note, index);
        if (raw.type !== "HtmlNote") throw new Error(`#${index} 不是 HTML 评论`);
        if (raw.rtf) {
          const rich = __MN_COMMENT_RICH_FORMAT__.describe(raw);
          if (!rich.supported) {
            stats.failed += 1;
            stats.errors.push({
              noteId: String(note.noteId || ""),
              index,
              message: "已保留原富文本：" + rich.reason,
            });
            continue;
          }
          const plainBody = String(raw.text || "");
          if (!plainBody.trim()) {
            stats.failed += 1;
            stats.errors.push({
              noteId: String(note.noteId || ""),
              index,
              message: "已保留原富文本：评论没有可转换的正文",
            });
            continue;
          }
          replaceCommentWithMarkdown(note, index, plainBody);
          stats.convertedComments += 1;
          continue;
        }
        const conversion = __MN_COMMENT_HTML__.convert(raw && raw.html);
        if (!conversion.ok) {
          // No mutation has started: unsupported rich content stays intact.
          stats.failed += 1;
          stats.errors.push({ noteId: String(note.noteId || ""), index,
            message: "已保留原 HTML：" + conversion.reasons.join("；") });
          continue;
        }
        replaceCommentWithMarkdown(note, index, conversion.markdown);
        stats.convertedComments += 1;
      } catch (error) {
        stats.failed += 1;
        stats.errors.push({
          noteId: String(note && note.noteId || ""),
          index,
          message: error && error.message ? error.message : String(error),
        });
        // A failed native operation may have left a new copy or moved indices.
        // Do not use the remaining positions against that uncertain list.
        break;
      }
    }
  }

  function normalizeExistingIndices(indices, count) {
    if (!Array.isArray(indices) || indices.some(value => {
      const index = typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value;
      return !Number.isSafeInteger(index) || index < 0 || index >= count;
    })) throw new Error("评论位置无效，请刷新后重新选择");
    return normalizeIndexArray(indices);
  }

  function reorderRowKey(row) {
    // Native dictionaries may be bridged as new objects on each read.
    const fields = Object.keys(row).sort().map(key => [key, row[key]]);
    return JSON.stringify(fields, (_key, value) =>
      value && typeof value.base64Encoding === "function" ? value.base64Encoding() : value);
  }

  function applyCommentOrder(note, targetOrder, singleMove) {
    const read = () => Array.from(note.comments || [], reorderRowKey);
    const before = read();
    const matches = (actual, expected) => actual.length === expected.length && expected.every((key, i) => key === actual[i]);
    if (before.length !== targetOrder.length) throw new Error("评论数量已变化，请重新选择");
    if (targetOrder.every((source, destination) => source === destination)) return;
    const raw = getRawNote(note);
    if (typeof raw.sortCommentsByNewIndices === "function") {
      const destinations = new Array(before.length);
      targetOrder.forEach((source, destination) => { destinations[source] = destination; });
      let failure;
      try { raw.sortCommentsByNewIndices(destinations); } catch (error) { failure = error; }
      const actual = read();
      if (!matches(actual, targetOrder.map(index => before[index]))) {
        if (failure && matches(actual, before)) throw failure;
        throw new Error("未能确认评论排序结果，请刷新检查或撤销");
      }
      return;
    }

    // Older hosts expose only a single move. Stop before another index can
    // refer to the wrong row, and undo only the prefix we can still identify.
    const order = before.map((_, i) => i);
    const keys = () => order.map(index => before[index]);
    const completed = [];
    function move(from, to) {
      const prior = keys();
      order.splice(to, 0, order.splice(from, 1)[0]);
      let failure;
      try { moveSingleComment(note, from, to); } catch (error) { failure = error; }
      const actual = read();
      if (matches(actual, keys())) {
        completed.push([from, to]);
      } else if (matches(actual, prior)) {
        order.splice(from, 0, order.splice(to, 1)[0]);
        throw failure || new Error("MarginNote 未执行排序，无法确认评论是否已移动");
      } else {
        throw new Error("评论顺序出现意外变化，请刷新检查或撤销");
      }
      if (failure) throw failure;
    }
    try {
      if (singleMove) move(singleMove[0], singleMove[1]);
      else targetOrder.forEach((token, to) => {
        if (order[to] !== token) move(order.indexOf(token, to), to);
      });
    } catch (error) {
      while (completed.length) {
        if (!matches(read(), keys())) throw new Error("评论顺序已变化，请刷新检查或撤销");
        const [from, to] = completed.pop();
        moveSingleComment(note, to, from);
        order.splice(from, 0, order.splice(to, 1)[0]);
        if (!matches(read(), keys())) throw new Error("评论顺序恢复未通过校验，请刷新检查或撤销");
      }
      throw error;
    }
  }

  function moveCommentIndices(note, indices, targetIndex, allowInside = false) {
    const count = getCommentCount(note);
    const selected = normalizeExistingIndices(indices, count);
    if (!selected.length) throw new Error("先选择要移动的评论");
    const target = targetIndex === undefined ? count :
      typeof targetIndex === "string" && /^\d+$/.test(targetIndex) ? Number(targetIndex) : targetIndex;
    if (!Number.isSafeInteger(target) || target < 0 || target > count) throw new Error("评论移动位置无效");
    const min = selected[0], max = selected[selected.length - 1];
    if (!allowInside && target >= min && target <= max) throw new Error("不能把评论移动到所选范围内部");
    if (!allowInside && max - min + 1 === selected.length && target === max + 1) throw new Error("目标位置与当前位置相同");
    const chosen = new Set(selected);
    const remaining = Array.from({ length: count }, (_, i) => i).filter(i => !chosen.has(i));
    const destination = target - selected.filter(i => i < target).length;
    const order = remaining.slice(0, destination).concat(selected, remaining.slice(destination));
    applyCommentOrder(note, order, selected.length === 1 ? [min, destination] : null);
    return selected.map((_, offset) => destination + offset);
  }

  function removeCommentIndices(note, indices) {
    const sorted = normalizeIndexArray(indices);
    if (sorted.length === 0) throw new Error("先选择要删除的评论");
    sorted.forEach((index) => requireComment(note, index));
    removeCommentsByIndices(note, sorted);
  }

  function mergeTextCommentIndices(note, indices, text, markdown) {
    const sorted = normalizeIndexArray(indices);
    const finalText = String(text || "").trim();
    if (sorted.length < 2) throw new Error("至少选择 2 条内容才能合并");
    if (!finalText) throw new Error("请填写合并后的内容");
    const serializedComments = getSerializedComments(note);
    sorted.forEach((index) => {
      const comment = serializedComments.find((item) => item.index === index);
      requireCapability(comment, "canMergeText", `#${index} 不是可合并的文本评论`);
      requireCapability(comment, "canCopyText", `#${index} 没有可合并的文本`);
    });

    if (markdown) appendMarkdownComment(note, finalText);
    else appendTextComment(note, finalText);
    const insertedIndex = getCommentCount(note) - 1;
    const firstIndex = sorted[0];
    moveSingleComment(note, insertedIndex, firstIndex);
    sorted.sort((a, b) => b - a).forEach((index) => removeSingleComment(note, index + 1));
    return [firstIndex];
  }

  function getSelectionVirtualPositions(selection, excerptPresent) {
    const offset = excerptPresent ? 1 : 0;
    const positions = selection.commentIndices.map((index) => index + offset);
    if (excerptPresent && selection.excerptSelected) positions.unshift(0);
    return normalizeIndexArray(positions);
  }

  function isContinuousPositions(positions) {
    if (!positions.length) return false;
    return positions[positions.length - 1] - positions[0] + 1 === positions.length;
  }

  function requireSelectionCommentsCapability(snapshot, selection, capability, message) {
    selection.commentIndices.forEach((index) => {
      const comment = snapshot.comments.find((item) => item.index === index);
      requireCapability(comment, capability, message || `#${index} 不支持当前操作`);
    });
  }

  function normalizeVirtualTarget(targetIndex, sourceSnapshot, guarded) {
    const excerptPresent = !!(sourceSnapshot.excerpt && sourceSnapshot.excerpt.present);
    const total = sourceSnapshot.comments.length + (excerptPresent ? 1 : 0);
    const target = targetIndex === undefined ? total :
      typeof targetIndex === "string" && /^\d+$/.test(targetIndex) ? Number(targetIndex) : targetIndex;
    if (!Number.isSafeInteger(target) || (guarded && (target < 0 || target > total))) throw new Error("内容移动位置无效，请重新选择");
    return Math.max(0, Math.min(total, target));
  }

  function moveContentSelection(noteId, selection, targetIndex, guard) {
    let virtualTarget = null;
    const result = executeContentSelection(noteId, selection, "移动内容", {
      moveGuard: guard,
      normalizeIndices: normalizeExistingIndices,
      preflight(_note, normalizedSelection, sourceSnapshot) {
        verifyMoveSource(sourceSnapshot, guard);
        requireSelectionCommentsCapability(sourceSnapshot, normalizedSelection, "canMove");
        virtualTarget = normalizeVirtualTarget(targetIndex, sourceSnapshot, guard !== undefined);
        const excerptPresent = !!(sourceSnapshot.excerpt && sourceSnapshot.excerpt.present);
        const positions = getSelectionVirtualPositions(normalizedSelection, excerptPresent);
        if (virtualTarget >= positions[0] && virtualTarget <= positions[positions.length - 1]) {
          throw new Error("不能把内容移动到所选范围内部");
        }
        if (isContinuousPositions(positions) && virtualTarget === positions[positions.length - 1] + 1) {
          throw new Error("目标位置与当前位置相同");
        }
        if (!normalizedSelection.excerptSelected && excerptPresent && virtualTarget < 1) {
          throw new Error("卡片自身的摘录固定在评论列表上方，普通评论不能移到摘录之前");
        }
      },
      apply(note, mappedIndices, context) {
        const sourceHadExcerpt = !!(context.sourceSnapshot.excerpt && context.sourceSnapshot.excerpt.present);
        const actualTarget = context.converted || !sourceHadExcerpt ? virtualTarget : virtualTarget - 1;
        const selectedIndices = moveCommentIndices(note, mappedIndices, actualTarget);
        refreshNote(note);
        return { selectedIndices, statusMessage: "内容位置已更新" };
      },
    });
    if (result.actionCompleted) {
      const refreshedNote = __MN_COMMENT_DATA__.getWrappedNoteById(result.noteId || noteId);
      refreshNotebooksAfterCommentMutation(
        (result.affectedNotes || []).concat(refreshedNote || __MN_COMMENT_DATA__.getWrappedNoteById(noteId)),
      );
      MNUtil.showHUD("内容位置已更新");
    }
    return result;
  }

  function deleteContentSelection(noteId, selection) {
    const result = executeContentSelection(noteId, selection, "删除内容", {
      preflight(_note, normalizedSelection, sourceSnapshot) {
        requireSelectionCommentsCapability(sourceSnapshot, normalizedSelection, "canDelete");
      },
      apply(note, mappedIndices) {
        removeCommentIndices(note, mappedIndices);
        refreshNote(note);
        return { selectedIndices: [], statusMessage: `已删除 ${mappedIndices.length} 项内容` };
      },
    });
    if (result.actionCompleted) {
      const refreshedNote = __MN_COMMENT_DATA__.getWrappedNoteById(result.noteId || noteId);
      refreshNotebooksAfterCommentMutation(
        (result.affectedNotes || []).concat(refreshedNote || __MN_COMMENT_DATA__.getWrappedNoteById(noteId)),
      );
      MNUtil.showHUD(result.statusMessage);
    }
    return result;
  }

  function mergeContentSelection(noteId, selection, text, markdown, mode) {
    const mergeMode = mode === "inline" ? "inline" : "text";
    const result = executeContentSelection(noteId, selection, mergeMode === "inline" ? "生成行内链接" : "合并文本", {
      preflight(_note, normalizedSelection, sourceSnapshot) {
        const excerpt = sourceSnapshot.excerpt || {};
        const selectedCount = normalizedSelection.commentIndices.length + (normalizedSelection.excerptSelected ? 1 : 0);
        if (selectedCount < 2) throw new Error("至少选择 2 项内容才能合并");
        if (normalizedSelection.excerptSelected && !excerpt.capabilities.canMergeText) {
          throw new Error("所选原生摘录不是可合并的文本摘录");
        }
        requireSelectionCommentsCapability(sourceSnapshot, normalizedSelection, "canMergeText");
        requireSelectionCommentsCapability(sourceSnapshot, normalizedSelection, "canCopyText");
        if (mergeMode === "inline") {
          const positions = getSelectionVirtualPositions(normalizedSelection, !!excerpt.present);
          if (!isContinuousPositions(positions)) throw new Error("行内链接合并需要选择连续内容");
          const selectedComments = normalizedSelection.commentIndices.map((index) => (
            sourceSnapshot.comments.find((comment) => comment.index === index)
          ));
          if (selectedComments.some((comment) => !comment || INLINE_MERGE_TYPES.indexOf(comment.type) < 0)) {
            throw new Error("所选内容包含不能生成行内链接的类型");
          }
          if (!selectedComments.some((comment) => comment.type === "linkComment" || comment.type === "summaryComment")) {
            throw new Error("至少包含 1 条纯卡片链接评论");
          }
        }
      },
      apply(note, mappedIndices) {
        const selectedIndices = mergeTextCommentIndices(note, mappedIndices, text, markdown !== false);
        refreshNote(note);
        return {
          selectedIndices,
          statusMessage: mergeMode === "inline" ? "行内链接已生成" : "文本已合并",
        };
      },
    });
    if (result.actionCompleted) {
      const refreshedNote = __MN_COMMENT_DATA__.getWrappedNoteById(result.noteId || noteId);
      refreshNotebooksAfterCommentMutation(
        (result.affectedNotes || []).concat(refreshedNote || __MN_COMMENT_DATA__.getWrappedNoteById(noteId)),
      );
      MNUtil.showHUD(result.statusMessage);
    }
    return result;
  }

  function mergeCommentsToExcerpt(noteId, selection, text, markdown) {
    const sourceNote = getNoteOrThrow(noteId);
    const sourceSnapshot = __MN_COMMENT_DATA__.getNoteSnapshot(sourceNote);
    const normalizedSelection = normalizeContentSelection(selection, sourceSnapshot.comments.length);
    const selectedIndices = normalizedSelection.commentIndices;
    const finalText = String(text || "").trim();
    const minimumCommentCount = normalizedSelection.excerptSelected ? 1 : 2;
    if (selectedIndices.length < minimumCommentCount) {
      throw new Error(normalizedSelection.excerptSelected
        ? "选中摘录时至少选择 1 条文本评论才能合并到摘录"
        : "至少选择 2 条文本评论才能合并到摘录");
    }
    if (!finalText) throw new Error("请填写合并后的内容");

    selectedIndices.forEach((index) => {
      const comment = sourceSnapshot.comments.find((item) => item.index === index);
      requireCapability(comment, "canMergeText", `#${index} 不是可合并的文本评论`);
      requireCapability(comment, "canCopyText", `#${index} 没有可合并的文本`);
    });

    const sourceExcerpt = sourceSnapshot.excerpt || __MN_COMMENT_DATA__.getExcerptState(sourceNote);
    if (normalizedSelection.excerptSelected && !sourceExcerpt.present) {
      throw new Error("当前卡片已没有原生摘录，请刷新后重试");
    }
    if (sourceExcerpt.present && (sourceExcerpt.type === "audio" || sourceExcerpt.type === "video")) {
      throw new Error("音频或视频摘录暂不支持合并到文本摘录");
    }

    let targetNote = sourceNote;
    let mappedIndices = selectedIndices.slice();
    let converted = false;
    let affectedNotes = [];
    let partialError = "";
    withUndoGrouping("合并到文本摘录", { note: sourceNote }, () => {
      if (sourceExcerpt.present && sourceExcerpt.type !== "text") {
        const conversion = convertNoteToNoExcerpt(sourceNote, { allowTextExcerpt: true });
        if (!conversion.changed || !conversion.note) {
          throw new Error(getConversionErrorMessage(conversion.reason));
        }
        targetNote = conversion.note;
        converted = true;
        affectedNotes = Array.isArray(conversion.affectedNotes) ? conversion.affectedNotes : [];
        try {
          mappedIndices = validateConvertedCommentMapping(
            sourceSnapshot,
            targetNote,
            getNoteId(sourceNote),
            { excerptSelected: false, commentIndices: selectedIndices },
          );
        } catch (error) {
          partialError = error && error.message ? error.message : String(error);
          return;
        }
      }
      if (partialError) return;
      try {
        setExcerptText(targetNote, finalText, markdown !== false);
        removeCommentsByIndices(targetNote, mappedIndices);
        refreshNote(targetNote);
      } catch (error) {
        partialError = error && error.message ? error.message : String(error);
      }
    });

    if (partialError) {
      const failedSnapshot = __MN_COMMENT_DATA__.getNoteSnapshot(targetNote);
      return makeSelectionActionResult(targetNote, {
        sourceNoteId: getNoteId(sourceNote),
        converted,
        actionCompleted: false,
        affectedNotes,
        mappedIndices: [],
        selectedIndices: [],
        statusMessage: `卡片已转为非摘录版，但合并到摘录已停止：${partialError}`,
        error: partialError,
        snapshot: failedSnapshot,
        convertedNoteMap: converted && getNoteId(sourceNote) !== getNoteId(targetNote)
          ? { [getNoteId(sourceNote)]: getNoteId(targetNote) } : {},
      });
    }

    refreshNotebooksAfterCommentMutation(
      affectedNotes.concat(targetNote),
    );
    MNUtil.showHUD("已合并到文本摘录");
    return makeSelectionActionResult(targetNote, {
      sourceNoteId: getNoteId(sourceNote),
      converted,
      actionCompleted: true,
      affectedNotes,
      mappedIndices,
      selectedIndices: [],
      statusMessage: "已合并到文本摘录",
      convertedNoteMap: converted && getNoteId(sourceNote) !== getNoteId(targetNote)
        ? { [getNoteId(sourceNote)]: getNoteId(targetNote) } : {},
    });
  }

  function verifyMoveSource(snapshot, guard) {
    if (guard === undefined) return;
    const rules = __MN_COMMENT_MODULE_RULES__;
    if (!guard || typeof guard.expectedRevision !== "string" ||
        guard.expectedStructure !== rules.structureSignature(snapshot.comments) ||
        guard.expectedRevision !== (snapshot.commentFold?.revision || "") ||
        (guard.expectedExcerpt !== undefined && guard.expectedExcerpt !== rules.excerptMoveSignature(snapshot.excerpt))) {
      const error = new Error("评论列表或摘录已变化，请刷新后重新选择");
      error.code = "COMMENT_CHANGED";
      throw error;
    }
  }

  function moveComments(noteId, indices, targetIndex, guard) {
    const note = getNoteOrThrow(noteId);
    if (guard !== undefined) {
      const before = __MN_COMMENT_DATA__.getNoteSnapshot(note);
      verifyMoveSource(before, guard);
      if (!Number.isSafeInteger(targetIndex) || targetIndex < 0 || targetIndex > before.comments.length) throw new Error("评论移动位置无效");
      normalizeExistingIndices(indices, before.comments.length).forEach(index =>
        requireCapability(before.comments[index], "canMove", "当前评论不能移动"));
    }
    let selectedIndices;
    withUndoGrouping("移动评论", { note }, () => {
      if (guard !== undefined) verifyMoveSource(__MN_COMMENT_DATA__.getNoteSnapshot(note), guard);
      selectedIndices = moveCommentIndices(note, indices, targetIndex);
      refreshNote(note);
    });
    refreshNotebookAfterCommentMutation(note);
    const snapshot = __MN_COMMENT_DATA__.getNoteSnapshot(note);
    snapshot.selectedIndices = selectedIndices;
    return snapshot;
  }

  function moveModuleBodyComments(noteId, indices, targetIndex, guard) {
    const note = getNoteOrThrow(noteId);
    let selectedIndices;
    withUndoGrouping("移动模块正文", { note }, () => {
      if (guard !== undefined) verifyMoveSource(__MN_COMMENT_DATA__.getNoteSnapshot(note), guard);
      selectedIndices = moveCommentIndices(note, indices, targetIndex, true);
      refreshNote(note);
    });
    refreshNotebookAfterCommentMutation(note);
    const snapshot = __MN_COMMENT_DATA__.getNoteSnapshot(note);
    snapshot.selectedIndices = selectedIndices;
    return snapshot;
  }

  function reverseCommentIndices(noteId, indices) {
    const note = getNoteOrThrow(noteId);
    const count = getCommentCount(note);
    const selected = normalizeExistingIndices(indices, count);
    if (selected.length < 2) return { changed: false, selectedIndices: selected, noteId: getNoteId(note) };
    const order = Array.from({ length: count }, (_, i) => i);
    selected.forEach((destination, i) => { order[destination] = selected[selected.length - 1 - i]; });
    applyCommentOrder(note, order);
    refreshNote(note);
    refreshNotebooksAfterCommentMutation(note);
    return { changed: true, selectedIndices: selected, noteId: getNoteId(note) };
  }

  function deleteComments(noteId, indices) {
    const note = getNoteOrThrow(noteId);
    const sorted = normalizeIndexArray(indices).sort((a, b) => b - a);
    if (sorted.length === 0) throw new Error("先选择要删除的评论");

    withUndoGrouping("删除评论", { note }, () => {
      sorted.forEach((index) => removeSingleComment(note, index));
      refreshNote(note);
    });
    refreshNotebooksAfterCommentMutation(note);

    MNUtil.showHUD(`已删除 ${sorted.length} 条评论`);
    return __MN_COMMENT_DATA__.getNoteSnapshot(note);
  }

  function changedLinkPlan(message = "链接已变化，请重新预览后再删除") {
    const error = new Error(message);
    error.code = "COMMENT_CHANGED";
    return error;
  }

  function bidirectionalPlan(note, indices, expectedSelection) {
    const data = __MN_COMMENT_DATA__;
    const sourceId = getNoteId(note).toUpperCase();
    const rows = note.comments;
    if (!Array.isArray(rows)) throw new Error("无法读取当前卡片的评论");
    let selected;
    try { selected = normalizeExistingIndices(indices, rows.length); }
    catch (error) { throw changedLinkPlan(error.message); }
    if (!selected.length) throw new Error("先选择要删除的链接评论");
    if (expectedSelection !== undefined && expectedSelection !== __MN_COMMENT_MODULE_RULES__.structureSignature(
      data.getSelectedCommentRows(note, rows, selected))) throw changedLinkPlan();
    const destinations = new Set();
    const source = { note, entries: selected.map(index => {
      const targetId = data.directCardLinkId(rows[index]);
      if (!targetId) throw changedLinkPlan(`#${index} 已不是可双向删除的纯卡片链接`);
      if (targetId !== sourceId) destinations.add(targetId);
      return [index, reorderRowKey(rows[index])];
    }) };
    const targets = [];
    for (const id of destinations) {
      const target = data.getWrappedNoteById(id);
      if (!target && getDatabaseNoteState(id).state === "missing") continue;
      const comments = target && target.comments;
      if (!Array.isArray(comments)) throw new Error("无法核对目标卡片的反向链接，请刷新后重试");
      const entries = [];
      comments.forEach((row, index) => {
        if (data.directCardLinkId(row) === sourceId) entries.push([index, reorderRowKey(row)]);
      });
      if (entries.length) targets.push({ note: target, entries });
    }
    const signature = JSON.stringify([sourceId, source.entries, targets.map(group => [getNoteId(group.note), group.entries])]);
    return { source, targets, signature, reverseCount: targets.reduce((sum, group) => sum + group.entries.length, 0) };
  }

  function previewBidirectionalLinks(noteId, indices, expectedSelection) {
    const { reverseCount, signature } = bidirectionalPlan(getNoteOrThrow(noteId), indices, expectedSelection);
    return { reverseCount, signature };
  }

  function countReverseLinks(noteId, indices) {
    return previewBidirectionalLinks(noteId, indices).reverseCount;
  }

  function deleteBidirectionalLinks(noteId, indices, expectedSignature, expectedSelection) {
    if (typeof expectedSignature !== "string" || !expectedSignature) throw changedLinkPlan();
    const note = getNoteOrThrow(noteId);
    const touched = new Set();
    let removedSource = 0, removedReverse = 0;
    try {
      withUndoGrouping("删除双向链接评论", { note }, () => {
        const { source, targets, signature } = bidirectionalPlan(note, indices, expectedSelection);
        if (signature !== expectedSignature) throw changedLinkPlan();
        const groups = [...targets, source];
        try {
          for (const group of groups) {
            const read = () => Array.from(group.note.comments, reorderRowKey);
            const expected = read();
            if (group.entries.some(([index, key]) => expected[index] !== key)) throw changedLinkPlan();
            for (const [index] of group.entries.slice().reverse()) {
              touched.add(group.note);
              let failure;
              try { removeSingleComment(group.note, index); } catch (error) { failure = error; }
              expected.splice(index, 1);
              const actual = read();
              if (actual.length !== expected.length || expected.some((key, i) => actual[i] !== key)) {
                throw failure || new Error("MarginNote 尚未确认删除结果");
              }
              if (group === source) removedSource++;
              else removedReverse++;
            }
          }
        } finally {
          touched.forEach(refreshNote);
        }
      });
    } catch (error) {
      if (!touched.size) throw error;
      throw changedLinkPlan(`已核实删除 ${removedSource} 条所选链接、${removedReverse} 条反向链接。${error.message || error}，请刷新后重新检查`);
    } finally {
      refreshNotebooksAfterCommentMutation(Array.from(touched));
    }
    const statusMessage = `已删除 ${removedSource} 条链接评论，并清理 ${removedReverse} 条反向链接`;
    MNUtil.showHUD(statusMessage);
    const snapshot = __MN_COMMENT_DATA__.getNoteSnapshot(note);
    snapshot.statusMessage = statusMessage;
    return snapshot;
  }

  function mergeTextComments(noteId, indices, text, markdown) {
    const note = getNoteOrThrow(noteId);
    let selectedIndices = [];
    withUndoGrouping("合并评论", { note }, () => {
      selectedIndices = mergeTextCommentIndices(note, indices, text, markdown);
      refreshNote(note);
    });
    refreshNotebooksAfterCommentMutation(note);

    MNUtil.showHUD(`已合并 ${normalizeIndexArray(indices).length} 条评论`);
    const snapshot = __MN_COMMENT_DATA__.getNoteSnapshot(note);
    snapshot.selectedIndices = selectedIndices;
    return snapshot;
  }

  function quickCommentDatabase() {
    const db = Database.sharedInstance();
    if (!db || typeof db.savedb !== "function") throw new Error("当前版本无法确认评论保存，请更新 MarginNote 后再试");
    return db;
  }

  function confirmQuickTextComment(noteId, attempt, refresh) {
    const db = quickCommentDatabase();
    db.savedb();
    const fresh = getNoteOrThrow(noteId);
    const raw = fresh.note || fresh;
    const comments = raw.comments || [];
    const item = comments[attempt.index];
    if (comments.length < attempt.index + 1 || !item || String(item.text || "") !== attempt.text || String(item.type || "") !== "TextNote" ||
        !!item.markdown !== (attempt.markdown === true)) {
      throw new Error("无法确认新评论是否已保存，请先检查目标卡片");
    }
    if (refresh !== false) {
      refreshNote(fresh);
      refreshNotebookAfterCommentMutation(fresh);
    }
    return { persisted: true, noteId, commentIndex: attempt.index, markdown: attempt.markdown === true };
  }

  function appendQuickTextComment(noteId, text, attempt) {
    if (typeof text !== "string" || !text.trim()) throw new Error("请输入评论内容");
    quickCommentDatabase(); // Fail before mutation if the host lacks a save boundary.
    const note = getNoteOrThrow(noteId);
    const raw = note.note || note;
    const method = attempt.markdown === true ? "appendMarkdownComment" : "appendTextComment";
    if (typeof raw[method] !== "function") throw new Error(attempt.markdown === true ? "当前版本不支持新增 Markdown 评论" : "当前版本不支持新增文本评论");
    attempt.index = (raw.comments || []).length;
    attempt.text = text;
    attempt.mutationStarted = false;
    let result;
    withUndoGrouping("添加评论", { note }, () => {
      attempt.mutationStarted = true;
      try { raw[method](text); }
      catch (error) {
        // A synchronous rejection with an unchanged count is safe to retry.
        if ((raw.comments || []).length === attempt.index) attempt.mutationStarted = false;
        throw error;
      }
      result = confirmQuickTextComment(noteId, attempt, false);
    });
    // A refresh failure must not turn a committed append into a retryable failure.
    refreshNote(note);
    refreshNotebookAfterCommentMutation(note);
    return result;
  }

  function editCommentText(noteId, index, text, markdown) {
    const note = getNoteOrThrow(noteId);
    const commentIndex = parseInt(index, 10);
    if (!Number.isFinite(commentIndex) || commentIndex < 0) throw new Error("评论位置无效，请刷新后再试");

    withUndoGrouping("编辑评论", { note }, () => {
      replaceCommentText(note, commentIndex, text, !!markdown);
      refreshNote(note);
    });
    refreshNotebookAfterCommentMutation(note);

    MNUtil.showHUD("评论已更新");
    return __MN_COMMENT_DATA__.getNoteSnapshot(note);
  }

  function editMarkdownLink(noteId, commentIndex, linkIndex, displayText, url) {
    const note = getNoteOrThrow(noteId);
    const parsedCommentIndex = parseInt(commentIndex, 10);
    const parsedLinkIndex = parseInt(linkIndex, 10);
    if (!Number.isFinite(parsedCommentIndex) || parsedCommentIndex < 0) {
      throw new Error("评论位置无效，请刷新后再试");
    }
    if (!Number.isFinite(parsedLinkIndex) || parsedLinkIndex < 0) {
      throw new Error("链接位置无效，请刷新后再试");
    }

    const serialized = getSerializedComment(note, parsedCommentIndex);
    requireCapability(serialized, "canEditText", `#${parsedCommentIndex} 不是可编辑的文本评论`);
    requireCapability(serialized, "hasMarkdownLinks", `#${parsedCommentIndex} 没有行内链接`);

    const links = Array.isArray(serialized.markdownLinks) ? serialized.markdownLinks : [];
    const targetLink = links[parsedLinkIndex];
    if (!targetLink) throw new Error("找不到行内链接，请刷新后重试");

    const nextDisplayText = String(displayText || "").trim();
    const nextUrl = String(url || "").trim();
    if (!nextDisplayText) throw new Error("请输入链接文本");
    if (!nextUrl) throw new Error("请输入链接地址");
    if (nextDisplayText === targetLink.displayText && nextUrl === targetLink.url) {
      throw new Error("链接未修改");
    }

    const originalText = String(serialized.text || "");
    const nextLinkMarkdown = `[${escapeMarkdownLinkText(nextDisplayText)}](${escapeMarkdownLinkUrl(nextUrl)})`;
    const nextText = originalText.slice(0, targetLink.startIndex) +
      nextLinkMarkdown +
      originalText.slice(targetLink.endIndex);

    withUndoGrouping("编辑行内链接", { note }, () => {
      replaceCommentText(note, parsedCommentIndex, nextText, true);
      refreshNote(note);
    });
    refreshNotebooksAfterCommentMutation(note);

    MNUtil.showHUD("行内链接已更新");
    return __MN_COMMENT_DATA__.getNoteSnapshot(note);
  }

  function convertHtmlCommentsToMarkdown(noteId, indices, expectedSelection) {
    const note = getNoteOrThrow(noteId);
    const raw = Array.from(getRawNote(note).comments || []);
    let sorted;
    try { sorted = normalizeExistingIndices(indices, raw.length); }
    catch (error) { if (expectedSelection !== undefined) error.code = "COMMENT_CHANGED"; throw error; }
    if (!sorted.length) throw new Error("先选择要转换的 HTML 评论");
    if (expectedSelection !== undefined && (!Array.isArray(expectedSelection) ||
        expectedSelection.length !== sorted.length || sorted.some((index, i) =>
          expectedSelection[i] !== __MN_COMMENT_HTML__.revision(raw[index], index)))) {
      const error = new Error("所选 HTML 评论已变化，请重新选择后转换");
      error.code = "COMMENT_CHANGED";
      throw error;
    }
    const htmlIndices = sorted.filter(index => raw[index]?.type === "HtmlNote");
    if (htmlIndices.length === 0) throw new Error("所选评论中没有 HTML 评论");

    const stats = {
      total: 1,
      changed: 0,
      convertedComments: 0,
      skippedNonHtml: sorted.length - htmlIndices.length,
      skippedEmpty: 0,
      failed: 0,
      errors: [],
    };

    withUndoGrouping("转换 HTML 评论", { note }, () => {
      convertHtmlCommentIndicesInNote(note, htmlIndices, stats);
      if (stats.convertedComments > 0) {
        stats.changed = 1;
      }
      if (stats.convertedComments > 0 || stats.failed > 0) refreshNote(note);
    });
    if (stats.convertedComments > 0 || stats.failed > 0) refreshNotebooksAfterCommentMutation(note);

    const statusMessage = stats.failed > 0
      ? `转换失败，已完成 ${stats.convertedComments} 条；${stats.errors[0].message}`
      : `已转换 ${stats.convertedComments} 条 HTML 评论`;
    MNUtil.showHUD(statusMessage);
    return {
      stats,
      statusMessage,
      snapshot: __MN_COMMENT_DATA__.getNoteSnapshot(note),
    };
  }

  function extractContentSelectionToChildNote(noteId, selection, title, removeOriginal) {
    const sourceNote = getNoteOrThrow(noteId);
    const sourceSnapshot = __MN_COMMENT_DATA__.getNoteSnapshot(sourceNote);
    const normalizedSelection = normalizeContentSelection(selection, sourceSnapshot.comments.length);
    const excerpt = sourceSnapshot.excerpt || __MN_COMMENT_DATA__.getExcerptState(sourceNote);
    if (normalizedSelection.excerptSelected) {
      if (!excerpt.present) throw new Error("当前卡片已没有原生摘录，请刷新后重试");
      if (!excerpt.capabilities.canExtract) throw new Error("当前原生摘录暂不支持提取为子卡片");
    }
    normalizedSelection.commentIndices.forEach((index) => requireComment(sourceNote, index));
    const childTitle = String(title || "").trim();
    let child = null;
    let finalSourceNote = sourceNote;
    let converted = false;
    let mappedIndices = normalizedSelection.commentIndices;
    let partialError = "";
    const affectedMutationNotes = [];

    if (removeOriginal === true && normalizedSelection.excerptSelected) {
      const conversionState = getNoExcerptConversionState(sourceNote, true);
      if (!conversionState.eligible) throw new Error(getConversionErrorMessage(conversionState.reason));
    }

    withUndoGrouping("提取内容为子卡片", { note: sourceNote }, () => {
      child = cloneSelectionToChild(sourceNote, normalizedSelection, childTitle);
      refreshNote(child);
      if (removeOriginal === true) {
        if (JSON.stringify(getSerializedComments(sourceNote).map(getExtractionFingerprint)) !== JSON.stringify(sourceSnapshot.comments.map(getExtractionFingerprint))) {
          throw new Error("源评论已变化，已停止删除；请检查已创建的子卡片");
        }
        if (normalizedSelection.excerptSelected) {
          const conversion = convertNoteToNoExcerpt(sourceNote, { allowTextExcerpt: true });
          if (!conversion.changed || !conversion.note) {
            throw new Error(getConversionErrorMessage(conversion.reason));
          }
          converted = true;
          finalSourceNote = conversion.note;
          (conversion.affectedNotes || []).forEach((note) => appendMutationNote(affectedMutationNotes, note));
          try {
            mappedIndices = validateConvertedCommentMapping(
              sourceSnapshot,
              finalSourceNote,
              getNoteId(sourceNote),
              normalizedSelection,
            );
            removeCommentIndices(finalSourceNote, mappedIndices);
          } catch (error) {
            partialError = error && error.message ? error.message : String(error);
          }
        } else {
          removeCommentIndices(sourceNote, normalizedSelection.commentIndices);
          const expected = sourceSnapshot.comments.filter((_, index) => !normalizedSelection.commentIndices.includes(index)).map(getExtractionFingerprint);
          if (JSON.stringify(getSerializedComments(sourceNote).map(getExtractionFingerprint)) !== JSON.stringify(expected)) {
            throw new Error("子卡片已建立，源评论删除未通过核对，请检查卡片或撤销");
          }
        }
      }
      refreshNote(finalSourceNote);
    });
    refreshNotebooksAfterCommentMutation(
      affectedMutationNotes.concat([sourceNote, finalSourceNote, child]),
    );

    if (child && child.noteId) {
      MNUtil.focusNoteInMindMapById(child.noteId, 0.2);
    }
    const selectedCount = normalizedSelection.commentIndices.length + (normalizedSelection.excerptSelected ? 1 : 0);
    const statusMessage = partialError
      ? `子卡片已创建，源卡片也已转为非摘录版，但删除已停止：${partialError}`
      : (removeOriginal === true
        ? `已用 ${selectedCount} 项内容创建子卡片，并删除源内容`
        : `已用 ${selectedCount} 项内容创建子卡片`);
    MNUtil.showHUD(statusMessage);
    return {
      createdNoteId: child && child.noteId ? child.noteId : "",
      createdNoteTitle: child && child.noteTitle ? child.noteTitle : childTitle,
      sourceNoteId: getNoteId(sourceNote),
      noteId: getNoteId(finalSourceNote),
      converted,
      actionCompleted: !partialError,
      mappedIndices: partialError ? [] : normalizeIndexArray(mappedIndices),
      selectedIndices: [],
      statusMessage,
      error: partialError,
      snapshot: __MN_COMMENT_DATA__.getNoteSnapshot(finalSourceNote),
    };
  }

  function extractCommentsToChildNote(noteId, indices, title, removeOriginal) {
    return extractContentSelectionToChildNote(noteId, {
      excerptSelected: false,
      commentIndices: indices,
    }, title, removeOriginal);
  }

  function copyText(text) {
    MNUtil.copy(String(text || ""));
    return true;
  }

  function readClipboardSelection(noteId, selection, guard, imageOnly = false) {
    const note = getNoteOrThrow(noteId);
    const data = __MN_COMMENT_DATA__;
    const raw = data.getRawComments(note);
    let selected;
    try { selected = normalizeContentSelection(selection, raw.length, normalizeExistingIndices); }
    catch (error) {
      if (guard) error.code = "COMMENT_CHANGED";
      throw error;
    }
    if (imageOnly && selected.commentIndices.length + Number(selected.excerptSelected) !== 1) throw new Error("每次只能复制 1 张图片");
    const rows = data.getSelectedCommentRows(note, raw, selected.commentIndices);
    let excerpt = null, excerptMedia = null;
    if (selected.excerptSelected) {
      const type = data.getExcerptType(note);
      excerptMedia = data.getExcerptMediaData(note, type);
      excerpt = data.getExcerptState(note, type, excerptMedia);
    }
    if (guard && (guard.expectedSelection !== __MN_COMMENT_MODULE_RULES__.structureSignature(rows) ||
        (excerpt && guard.expectedExcerpt !== __MN_COMMENT_MODULE_RULES__.excerptMoveSignature(excerpt)))) {
      const error = new Error("所选内容已变化，请重新选择后复制");
      error.code = "COMMENT_CHANGED";
      throw error;
    }
    if (excerpt && !excerpt.present) throw new Error("当前卡片已没有原生摘录，请刷新后重试");
    return { rows, excerpt, excerptMedia };
  }

  function copyContentText(noteId, selection, guard) {
    const { rows, excerpt } = readClipboardSelection(noteId, selection, guard);
    const parts = [];
    if (excerpt?.capabilities.canCopyText) parts.push(excerpt.text);
    for (const row of rows) {
      if (row.text.trim()) parts.push(row.text);
    }
    if (!parts.length) throw new Error("所选内容没有可复制的文本");
    const skippedCount = rows.length + (excerpt ? 1 : 0) - parts.length;
    MNUtil.copy(parts.join("\n\n"));
    const statusMessage = skippedCount > 0
      ? `已复制 ${parts.length} 项文本，跳过 ${skippedCount} 项无文本内容`
      : `已复制 ${parts.length} 项文本`;
    MNUtil.showHUD(statusMessage);
    return { copiedCount: parts.length, skippedCount, statusMessage };
  }

  function copyCommentImage(noteId, index, guard) {
    copyContentImage(noteId, { commentIndices: [index] }, guard);
    return true;
  }

  function copyContentImage(noteId, selection, guard) {
    const { rows, excerpt, excerptMedia } = readClipboardSelection(noteId, selection, guard, true);
    let image = excerptMedia;
    if (excerpt) {
      if (!excerpt.capabilities.canCopyImage) throw new Error("当前摘录没有可复制的图片");
    } else {
      if (!rows[0].canCopyImage) throw new Error(`#${rows[0].index} 没有可复制的图片`);
      image = MNUtil.getMediaByHash(rows[0].imageHash);
    }
    if (!image) throw new Error("没有读取到图片数据，请刷新后再试");
    MNUtil.copyImage(image, __MN_COMMENT_DATA__.imagePasteboardType(image));
    const statusMessage = excerpt ? "摘录图片已复制" : "图片已复制";
    MNUtil.showHUD(statusMessage);
    return { copiedExcerpt: !!excerpt, statusMessage };
  }

  function getStudyController(window) {
    try {
      const app = Application.sharedInstance();
      return app && typeof app.studyController === "function"
        ? app.studyController(window)
        : null;
    } catch (error) {
      return null;
    }
  }

  function focusLinkedNote(noteId, mode, window) {
    if (!noteId) throw new Error("没有找到目标卡片");
    const studyController = getStudyController(window);
    if (mode === "float") {
      if (studyController && typeof studyController.focusNoteInFloatMindMapById === "function") {
        studyController.focusNoteInFloatMindMapById(String(noteId));
      } else {
        MNUtil.focusNoteInFloatMindMapById(String(noteId), 0.2);
      }
    } else {
      if (!studyController || typeof studyController.focusNoteInMindMapById !== "function") {
        throw new Error("当前窗口无法执行 Focus in Mind Map");
      }
      studyController.focusNoteInMindMapById(String(noteId));
    }
    return true;
  }

  function appendNoteLink(note, targetNote) {
    if (note && typeof note.appendNoteLink === "function") {
      note.appendNoteLink(targetNote);
      return;
    }
    const rawNote = getRawNote(note);
    const rawTarget = getRawNote(targetNote);
    if (rawNote && typeof rawNote.appendNoteLink === "function") {
      rawNote.appendNoteLink(rawTarget);
      return;
    }
    throw new Error("当前版本无法新增卡片链接，请更新 MarginNote 后再试");
  }

  function reverseLinkPositions(rows, sourceId) {
    if (!Array.isArray(rows)) throw new Error("无法读取目标卡片的反向链接");
    const indices = [];
    rows.forEach((row, index) => {
      if (__MN_COMMENT_DATA__.directCardLinkId(row) === sourceId) indices.push(index);
    });
    return indices;
  }

  function removeVerifiedBacklink(note, index, key) {
    const rows = note.comments;
    if (!rows[index] || reorderRowKey(rows[index]) !== key) throw changedLinkPlan("反向链接已变化，请刷新后重试");
    const expected = rows.map(reorderRowKey);
    expected.splice(index, 1);
    let failure;
    try { removeSingleComment(note, index); } catch (error) { failure = error; }
    const after = note.comments;
    if (after.length !== expected.length || expected.some((key, i) => reorderRowKey(after[i]) !== key)) {
      throw failure || new Error("MarginNote 尚未确认是否已删除反向链接");
    }
  }

  function updateLinkCommentFromClipboard(noteId, index, expectedSelection) {
    const note = getNoteOrThrow(noteId);
    const data = __MN_COMMENT_DATA__;
    const sourceId = getNoteId(note).toUpperCase();
    const nextLink = data.extractPureMarginNoteLink(MNUtil.clipboardText);
    if (!nextLink) throw new Error("剪贴板中没有有效的 MarginNote 卡片链接");
    const touched = new Set();
    let hasReverse = false;
    try {
      withUndoGrouping("更新链接", { note }, () => {
        const rows = note.comments;
        let i;
        try { [i] = normalizeExistingIndices([index], rows.length); }
        catch (error) { throw changedLinkPlan(error.message); }
        const original = rows[i];
        const oldLink = original.type === "TextNote" && !original.rtf && data.extractPureMarginNoteLink(original.text);
        if (!oldLink || (expectedSelection !== undefined && expectedSelection !==
          __MN_COMMENT_MODULE_RULES__.structureSignature(data.getSelectedCommentRows(note, rows, [i])))) {
          throw changedLinkPlan("链接评论已更改，请刷新后重试");
        }
        if (oldLink.noteId === nextLink.noteId) throw new Error("链接未修改");
        const next = nextLink.noteId === sourceId ? note : data.getWrappedNoteById(nextLink.noteId);
        if (!next) throw new Error("剪贴板链接对应的卡片不存在或无法读取");
        let old, oldRows, reverse = [];
        if (oldLink.noteId !== sourceId && data.directCardLinkId(original)) {
          old = data.getWrappedNoteById(oldLink.noteId);
          if (old) {
            oldRows = old.comments;
            reverse = reverseLinkPositions(oldRows, sourceId);
          }
          else if (getDatabaseNoteState(oldLink.noteId).state !== "missing") throw new Error("无法核对原目标卡片，请刷新后重试");
        }
        hasReverse = reverse.length > 0;
        const keepOld = hasReverse && rows.some((row, j) => j !== i && data.directCardLinkId(row) === oldLink.noteId);
        const removals = keepOld ? [] : reverse.map(j => [j, reorderRowKey(oldRows[j])]).reverse();
        let stagedIndex = -1, stagedKey;
        if (hasReverse && nextLink.noteId !== sourceId && !reverseLinkPositions(next.comments, sourceId).length) {
          const before = next.comments.map(reorderRowKey);
          touched.add(next);
          let failure;
          try { appendNoteLink(next, note); } catch (error) { failure = error; }
          const after = next.comments;
          if (after.length !== before.length + 1 || data.directCardLinkId(after[before.length]) !== sourceId ||
              before.some((key, j) => reorderRowKey(after[j]) !== key)) {
            throw failure || new Error("新目标的反向链接未通过写入校验，请刷新后检查");
          }
          stagedIndex = before.length;
          stagedKey = reorderRowKey(after[stagedIndex]);
        }
        const rewrite = value => __MN_RICH_COMMENTS_MNCommentManagerAddon__.rewriteTextComment(note, i, value, original.markdown === true);
        let rewritten = false, removed = 0;
        try {
          if (!note.comments[i] || reorderRowKey(note.comments[i]) !== reorderRowKey(original)) throw changedLinkPlan("源链接在更新前已变化");
          touched.add(note);
          rewrite(nextLink.url);
          rewritten = true;
          if (removals.length) {
            touched.add(old);
            for (const [j, key] of removals) {
              removeVerifiedBacklink(old, j, key);
              removed++;
            }
          }
        } catch (error) {
          // Roll back only while the old relationship still exists and the source row can be identified.
          try {
            if (rewritten && (!old || !reverseLinkPositions(old.comments, sourceId).length || note.comments[i]?.text !== nextLink.url)) throw error;
            if (rewritten) rewrite(original.text);
            if (note.comments[i]?.text !== original.text) throw error;
            if (stagedIndex >= 0) removeVerifiedBacklink(next, stagedIndex, stagedKey);
          } catch (_) {
            throw changedLinkPlan(`更新中断，无法确认完整恢复，请检查源卡和目标卡：${error.message || error}`);
          }
          throw changedLinkPlan(`更新未完成，源链接已保留${removed ? `，旧目标已清理 ${removed} 条重复反向链接` : ""}：${error.message || error}`);
        }
      });
    } finally {
      touched.forEach(refreshNote);
      refreshNotebooksAfterCommentMutation(Array.from(touched));
    }
    const snapshot = data.getNoteSnapshot(note);
    snapshot.statusMessage = hasReverse ? "链接及反向链接已更新" : "链接已更新";
    return snapshot;
  }

  function readKeepFirstCard(note) {
    const rows = getRawNote(note).comments;
    if (!Array.isArray(rows)) throw new Error("无法读取原始评论，请刷新后重试");
    return {
      id: getNoteId(note),
      excerpt: rows.length > 0 && __MN_COMMENT_DATA__.hasKeepFirstExcerpt(note),
      keys: rows.map(reorderRowKey),
    };
  }

  function sameKeepFirstCard(current, expected) {
    return current.id === expected?.id && current.excerpt === expected.excerpt &&
      current.keys.length === expected.keys.length && current.keys.every((key, i) => key === expected.keys[i]);
  }

  function previewKeepFirstForNotes(notes, options) {
    const cards = uniqueMutationNoteIds(notes, options).map(id => readKeepFirstCard(getNoteOrThrow(id)));
    const expected = options?.expectedSignature;
    if (expected !== undefined && (!Array.isArray(expected) || expected.length !== cards.length ||
        !cards.every((card, i) => sameKeepFirstCard(card, expected[i])))) throw new Error("卡片内容已变化，请重新确认保留范围");
    const preview = { total: cards.length, excerptCards: 0, noExcerptCards: 0, noCommentCards: 0, removableComments: 0, signature: cards };
    for (const card of cards) {
      if (!card.keys.length) preview.noCommentCards++;
      else {
        if (card.excerpt) preview.excerptCards++;
        else preview.noExcerptCards++;
        preview.removableComments += card.keys.length - (card.excerpt ? 0 : 1);
      }
    }
    return preview;
  }

  function countVerifiedSuffixRemovals(before, after, keep) {
    if (after.length > before.length || after.length < keep || (keep && before[0] !== after[0])) return null;
    let cursor = keep;
    for (let i = keep; i < after.length; i++) {
      while (cursor < before.length && before[cursor] !== after[i]) cursor++;
      if (cursor === before.length) return null;
      cursor++;
    }
    return before.length - after.length;
  }

  function keepFirstContentForNotes(notes, options) {
    const preview = previewKeepFirstForNotes(notes, options);
    const stats = { total: preview.total, changed: 0, excerptCleared: 0, keptFirst: 0, noComment: 0, removedComments: 0, failed: 0, errors: [] };
    if (!preview.removableComments) {
      stats.noComment = stats.total;
      MNUtil.showHUD("所选卡片没有需要删除的评论");
      return stats;
    }
    const touched = [];
    withUndoGrouping("批量保留第一条内容", { notes }, () => {
      const plan = previewKeepFirstForNotes(notes, { ...options, expectedSignature: preview.signature });
      for (const card of plan.signature) {
        const keep = card.excerpt ? 0 : 1;
        if (card.keys.length <= keep) { stats.noComment++; continue; }
        try {
          const note = getNoteOrThrow(card.id);
          if (!sameKeepFirstCard(readKeepFirstCard(note), card)) throw new Error("卡片内容已变化，请重新确认");
          const indices = Array.from({ length: card.keys.length - keep }, (_, i) => i + keep);
          touched.push(note);
          let writeError;
          try { removeCommentsByIndices(note, indices); } catch (error) { writeError = error; }
          const fresh = getNoteOrThrow(card.id);
          const rows = getRawNote(fresh).comments;
          if (!Array.isArray(rows) || card.excerpt !== __MN_COMMENT_DATA__.hasKeepFirstExcerpt(fresh)) throw new Error("无法确认主摘录或评论列表是否正确，请检查卡片。");
          const removed = countVerifiedSuffixRemovals(card.keys, rows.map(reorderRowKey), keep);
          if (removed === null) throw new Error("请核对卡片中保留的内容和评论顺序，暂时无法确认结果。");
          stats.removedComments += removed;
          if (removed !== indices.length) throw writeError || new Error(`共 ${indices.length} 条评论，已确认删除 ${removed} 条`);
          stats.changed++;
          if (card.excerpt) stats.excerptCleared++;
          else stats.keptFirst++;
        } catch (error) {
          stats.failed++;
          stats.errors.push({ noteId: card.id, message: error.message || String(error) });
        }
      }
      touched.forEach(refreshNote);
    });
    refreshNotebooksAfterCommentMutation(touched);
    MNUtil.showHUD(`已处理 ${stats.changed}/${stats.total} 张卡片，删除 ${stats.removedComments} 条评论${stats.failed ? `，失败 ${stats.failed} 张` : ""}`);
    return stats;
  }

  function normalizeNoteArray(notes, options) {
    const sourceNotes = Array.isArray(notes) ? notes : [];
    const seen = new Set();
    const targetNotes = [];

    sourceNotes.forEach((candidate) => {
      if (!candidate || !candidate.noteId) return;
      const noteId = String(candidate.noteId || "").trim();
      if (!noteId || seen.has(noteId)) return;
      seen.add(noteId);
      targetNotes.push(candidate);
    });

    if (targetNotes.length < ((options && options.allowSingle === true) ? 1 : 2)) throw new Error("请先选择卡片");
    return targetNotes;
  }

  function clearAllCommentsForNotes(notes, options) {
    const targetNotes = normalizeNoteArray(notes, options);
    const stats = {
      total: targetNotes.length,
      changed: 0,
      noComment: 0,
      removedComments: 0,
      failed: 0,
      errors: [],
    };
    const changedNotes = [];

    withUndoGrouping("批量清空评论", { notes: targetNotes }, () => {
      targetNotes.forEach((note) => {
        try {
          const commentCount = getCommentCount(note);
          if (commentCount <= 0) {
            stats.noComment += 1;
            return;
          }

          removeCommentsByIndices(note, Array.from({ length: commentCount }, (_, index) => index));
          refreshNote(note);
          changedNotes.push(note);
          stats.changed += 1;
          stats.removedComments += commentCount;
        } catch (error) {
          stats.failed += 1;
          stats.errors.push({
            noteId: String(note && note.noteId || ""),
            message: error && error.message ? error.message : String(error),
          });
        }
      });
    });
    refreshNotebooksAfterCommentMutation(changedNotes);

    MNUtil.showHUD(`已清空 ${stats.changed}/${stats.total} 张卡片的评论，删除 ${stats.removedComments} 条`);
    return stats;
  }

  function readCardTitle(note) {
    const title = getRawNote(note).noteTitle;
    if (title == null) return "";
    if (typeof title !== "string") throw new Error("无法读取卡片标题，请刷新后重试");
    return title;
  }

  function uniqueMutationNoteIds(notes, options) {
    const ids = new Map();
    for (const note of Array.isArray(notes) ? notes : []) {
      const id = getNoteId(note);
      if (!id) throw new Error("卡片已变化，请重新选择");
      if (!ids.has(id.toUpperCase())) ids.set(id.toUpperCase(), id);
    }
    if (ids.size < (options?.allowSingle === true ? 1 : 2)) throw new Error("请先选择卡片");
    return Array.from(ids.values());
  }

  function titleClearPlan(notes, options) {
    const entries = uniqueMutationNoteIds(notes, options).map(id => {
      const note = getNoteOrThrow(id);
      return { id, note, title: readCardTitle(note) };
    });
    const signature = JSON.stringify(entries.map(({ id, title }) => [id.toUpperCase(), title]));
    if (options?.expectedSignature !== undefined && signature !== options.expectedSignature) {
      throw new Error("卡片标题已变化，请重新确认后再清空");
    }
    return { entries, signature };
  }

  function previewTitleClearForNotes(notes, options) {
    const { entries, signature } = titleClearPlan(notes, options);
    const titledCards = entries.filter(entry => entry.title !== "").length;
    return { total: entries.length, titledCards, blankTitleCards: entries.length - titledCards, signature };
  }

  function clearAllTitlesForNotes(notes, options) {
    const preview = previewTitleClearForNotes(notes, options);
    const stats = { total: preview.total, changed: 0, blankTitle: preview.blankTitleCards, failed: 0, errors: [] };
    if (!preview.titledCards) {
      MNUtil.showHUD("所选卡片的标题均为空");
      return stats;
    }
    const changedNotes = [];
    withUndoGrouping("批量清空标题", { notes }, () => {
      const { entries } = titleClearPlan(notes, { ...options, expectedSignature: preview.signature });
      for (const { id, note, title } of entries) {
        if (!title) continue;
        try {
          if (readCardTitle(note) !== title) throw new Error("卡片标题已变化，请重新确认");
          let writeError;
          try { getRawNote(note).noteTitle = ""; } catch (error) { writeError = error; }
          if (readCardTitle(getNoteOrThrow(id)) !== "") throw writeError || new Error("无法确认标题是否已清空，请在 MarginNote 中查看卡片。");
          changedNotes.push(note);
          stats.changed++;
          refreshNote(note);
        } catch (error) {
          stats.failed++;
          stats.errors.push({ noteId: id, message: error.message || String(error) });
        }
      }
    });
    refreshNotebooksAfterCommentMutation(changedNotes);
    MNUtil.showHUD(`已清空 ${stats.changed}/${stats.total} 张卡片的标题${stats.failed ? `，失败 ${stats.failed} 张` : ""}`);
    return stats;
  }

  function convertHtmlCommentsToMarkdownForNotes(notes, options) {
    const targetNotes = normalizeNoteArray(notes, options);
    const stats = {
      total: targetNotes.length,
      changed: 0,
      noHtmlComment: 0,
      convertedComments: 0,
      skippedEmpty: 0,
      failed: 0,
      errors: [],
    };
    const changedNotes = [];

    withUndoGrouping("批量转换 HTML 评论", { notes: targetNotes }, () => {
      targetNotes.forEach((note) => {
        try {
          const htmlIndices = getHtmlCommentIndices(note);
          if (htmlIndices.length <= 0) {
            stats.noHtmlComment += 1;
            return;
          }
          const before = stats.convertedComments;
          const failedBefore = stats.failed;
          convertHtmlCommentIndicesInNote(note, htmlIndices, stats);
          if (stats.convertedComments > before) {
            stats.changed += 1;
          }
          if (stats.convertedComments > before || stats.failed > failedBefore) {
            refreshNote(note);
            changedNotes.push(note);
          }
        } catch (error) {
          stats.failed += 1;
          stats.errors.push({
            noteId: String(note && note.noteId || ""),
            message: error && error.message ? error.message : String(error),
          });
        }
      });
    });
    refreshNotebooksAfterCommentMutation(changedNotes);

    stats.statusMessage = stats.failed > 0
      ? `HTML 转换失败 ${stats.failed} 处，已完成 ${stats.convertedComments} 条；请检查失败卡片或撤销本次操作`
      : `已转换 ${stats.changed}/${stats.total} 张卡片的 ${stats.convertedComments} 条 HTML 评论`;
    MNUtil.showHUD(stats.statusMessage);
    return stats;
  }

  function removeAllLinkCommentsForNotes(notes, options) {
    const targetNotes = normalizeNoteArray(notes, options);
    const stats = {
      total: targetNotes.length,
      changed: 0,
      noLinkComment: 0,
      removedLinks: 0,
      failed: 0,
      errors: [],
    };
    const changedNotes = [];

    withUndoGrouping("批量删除所有纯卡片链接评论", { notes: targetNotes }, () => {
      targetNotes.forEach((note) => {
        try {
          const linkIndices = getPureLinkCommentIndices(note);
          if (linkIndices.length <= 0) {
            stats.noLinkComment += 1;
            return;
          }

          removeCommentsByIndices(note, linkIndices);
          refreshNote(note);
          changedNotes.push(note);
          stats.changed += 1;
          stats.removedLinks += linkIndices.length;
        } catch (error) {
          stats.failed += 1;
          stats.errors.push({
            noteId: String(note && note.noteId || ""),
            message: error && error.message ? error.message : String(error),
          });
        }
      });
    });
    refreshNotebooksAfterCommentMutation(changedNotes);

    MNUtil.showHUD(`已处理 ${stats.changed}/${stats.total} 张卡片，去掉 ${stats.removedLinks} 条链接`);
    return stats;
  }

  function notifyConversionFailure(stats, options) {
    const hud = `转为非摘录版失败 ${stats.failed} 张，已完成 ${stats.changed}/${stats.total} 张`;
    let settled = false;
    function fallback() {
      if (settled) return;
      settled = true;
      MNUtil.showHUD(hud);
    }
    // Only the native batch menu opts in. Never wait inside the undo group.
    if (!options || options.notifyBatchFailure !== true) return fallback();
    try {
      const controller = typeof notificationUtils !== "undefined" && notificationUtils.notifyController;
      if (typeof MNNotification === "undefined" || !notificationUtils.config || !controller ||
        !controller.webviewResponse || Number(controller.isWebViewDidFinishLoad) !== 1 ||
        (typeof subscriptionUtils !== "undefined" && [false, 0, "0"].includes(subscriptionUtils.addonConnected))) return fallback();
      const api = MNNotification;
      const show = typeof api.warning === "function" ? api.warning : api.simple;
      if (typeof show !== "function") return fallback();
      const skipped = stats.noExcerpt + stats.noParent + stats.unsupportedMedia;
      const detail = `已完成 ${stats.changed}/${stats.total} 张，${skipped ? "跳过 " + skipped + " 张，" : ""}${stats.failed} 张失败，请先核对原卡`;
      NSTimer.scheduledTimerWithTimeInterval(2, false, fallback);
      Promise.resolve(show.call(api, "转为非摘录版", detail, "MN Comment Manager")).then(receipt => {
        if (!receipt || receipt.success !== true || !receipt.id) return fallback();
        if (settled) {
          if (typeof api.removeNotification === "function") return api.removeNotification(receipt.id);
          return;
        }
        settled = true;
      }).catch(fallback);
    } catch (_) {
      fallback();
    }
  }

  function convertNotesToNoExcerptForNotes(notes, options) {
    const targetNotes = normalizeNoteArray(notes, options);
    const originalOrderBySourceId = {};
    targetNotes.forEach((note, index) => {
      const noteId = getNoteId(note);
      if (noteId) originalOrderBySourceId[noteId] = index;
    });
    // Removing a sibling can change the following siblings' live indices.
    // Process each parent from the highest original index downward so every
    // remaining source index stays deterministic for the current pass.
    const orderedNotes = targetNotes.map((note, order) => ({
      note,
      order,
      parentId: getNoteId(note && __MN_NOTE_ACCESS_MNCommentManagerAddon.parent(note)),
      siblingIndex: Number(note && __MN_NOTE_ACCESS_MNCommentManagerAddon.siblingIndex(note)),
    })).sort((left, right) => {
      if (left.parentId !== right.parentId) return left.order - right.order;
      const leftIndex = Number.isFinite(left.siblingIndex) ? left.siblingIndex : -1;
      const rightIndex = Number.isFinite(right.siblingIndex) ? right.siblingIndex : -1;
      return rightIndex - leftIndex || left.order - right.order;
    }).map((item) => item.note);
    const stats = {
      total: targetNotes.length,
      changed: 0,
      imageExcerpt: 0,
      textExcerpt: 0,
      noExcerpt: 0,
      noParent: 0,
      unsupportedMedia: 0,
      failed: 0,
      convertedNoteIds: [],
      convertedNoteMap: {},
      errors: [],
    };
    const changedNotes = [];

    withUndoGrouping("批量转为非摘录版", { notes: targetNotes }, () => {
      orderedNotes.forEach((note) => {
        try {
          const result = convertNoteToNoExcerpt(note, { allowTextExcerpt: true });
          if (!result.changed) {
            if (result.reason === "noParent") stats.noParent += 1;
            else if (result.reason === "unsupportedMedia") stats.unsupportedMedia += 1;
            else stats.noExcerpt += 1;
            return;
          }
          stats.changed += 1;
          (result.affectedNotes || []).forEach((affectedNote) => appendMutationNote(changedNotes, affectedNote));
          appendMutationNote(changedNotes, result.note || note);
          if (result.reason === "image") stats.imageExcerpt += 1;
          else if (result.reason === "text") stats.textExcerpt += 1;
          const convertedNoteId = getNoteId(result.note);
          if (convertedNoteId) {
            stats.convertedNoteIds.push(convertedNoteId);
            const sourceNoteId = getNoteId(note);
            if (sourceNoteId && sourceNoteId !== convertedNoteId) {
              stats.convertedNoteMap[sourceNoteId] = convertedNoteId;
            }
          }
        } catch (error) {
          stats.failed += 1;
          stats.errors.push({
            noteId: getNoteId(note),
            message: error && error.message ? error.message : String(error),
          });
        }
      });
    });
    const sourceIdByConvertedId = {};
    Object.keys(stats.convertedNoteMap).forEach((sourceId) => {
      sourceIdByConvertedId[stats.convertedNoteMap[sourceId]] = sourceId;
    });
    stats.convertedNoteIds.sort((left, right) =>
      (originalOrderBySourceId[sourceIdByConvertedId[left]] === undefined ? Number.MAX_SAFE_INTEGER : originalOrderBySourceId[sourceIdByConvertedId[left]]) -
      (originalOrderBySourceId[sourceIdByConvertedId[right]] === undefined ? Number.MAX_SAFE_INTEGER : originalOrderBySourceId[sourceIdByConvertedId[right]])
    );
    refreshNotebooksAfterCommentMutation(changedNotes);

    if (stats.failed > 0) notifyConversionFailure(stats, options);
    return stats;
  }

  return {
    refreshNotebookAfterCommentMutation,
    appendQuickTextComment,
    confirmQuickTextComment,
    setCommentsCollapsed,
    moveComments,
    reverseCommentIndices,
    moveModuleBodyComments,
    moveContentSelection,
    deleteComments,
    deleteContentSelection,
    countReverseLinks,
    previewBidirectionalLinks,
    deleteBidirectionalLinks,
    mergeTextComments,
    mergeContentSelection,
    mergeCommentsToExcerpt,
    editCommentText,
    editMarkdownLink,
    convertHtmlCommentsToMarkdown,
    extractCommentsToChildNote,
    extractContentSelectionToChildNote,
    copyText,
    copyContentText,
    copyCommentImage,
    copyContentImage,
    focusLinkedNote,
    updateLinkCommentFromClipboard,
    previewInvalidLinkCleanupForNotes,
    clearInvalidLinksForNotes,
    keepFirstContentForNotes,
    previewKeepFirstForNotes,
    clearAllCommentsForNotes,
    clearAllTitlesForNotes,
    previewTitleClearForNotes,
    convertHtmlCommentsToMarkdownForNotes,
    removeAllLinkCommentsForNotes,
    getNoExcerptConversionState,
    convertNotesToNoExcerptForNotes,
  };
})();
