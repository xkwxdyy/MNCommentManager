var __MN_COMMENT_BATCH_EDITOR__ = (function () {
  function text(value) { return value === undefined || value === null ? "" : String(value); }

  function parseSafeInteger(value) {
    if (typeof value === "number") return Number.isSafeInteger(value) ? value : null;
    if (typeof value !== "string" || !/^-?\d+$/.test(value.trim())) return null;
    const parsed = Number(value.trim());
    return Number.isSafeInteger(parsed) ? parsed : null;
  }

  function normalizePosition(position) {
    if (position === undefined || position === null || position === "") return null;
    if (!position || typeof position !== "object" || Array.isArray(position)) {
      return { invalid: true, error: "评论位置必须是单个索引或范围" };
    }
    const mode = text(position.mode).trim().toLowerCase();
    if (mode === "all") return null;
    if (mode === "single") {
      const index = parseSafeInteger(position.index);
      if (index === null) return { invalid: true, error: "评论索引必须是整数" };
      return { mode: "single", index };
    }
    if (mode === "range") {
      const start = parseSafeInteger(position.start);
      const end = parseSafeInteger(position.end);
      if (start === null || end === null) return { invalid: true, error: "评论范围的起点和终点必须是整数" };
      return { mode: "range", start, end };
    }
    return { invalid: true, error: "评论位置模式无效，请选择单个位置或位置范围" };
  }

  function normalizeSelector(selector) {
    const source = selector && typeof selector === "object" ? selector : {};
    const types = Array.isArray(source.types) ? source.types.map(text).filter(Boolean) : [];
    const capabilities = Array.isArray(source.capabilities) ? source.capabilities.map(text).filter(Boolean) : [];
    const position = normalizePosition(source.position);
    return {
      subject: "comments",
      types,
      capabilities,
      includeExcerpt: source.includeExcerpt === true,
      order: text(source.order).toLowerCase() === "reverse" ? "reverse" : "forward",
      position,
    };
  }

  function matches(comment, normalized) {
    if (!comment) return false;
    if (normalized.types.length > 0) {
      const typeMatches = normalized.types.some((type) => {
        const capabilities = comment.capabilities || {};
        if (type === "text") return capabilities.hasText === true && capabilities.isHtml !== true && capabilities.isMarkdown !== true && comment.type !== "linkComment" && comment.type !== "summaryComment";
        if (type === "markdown") return capabilities.isMarkdown === true;
        if (type === "html") return capabilities.isHtml === true;
        if (type === "image") return capabilities.hasImage === true;
        if (type === "link") return comment.type === "linkComment" || comment.type === "summaryComment";
        return comment.type === type;
      });
      if (!typeMatches) return false;
    }
    return normalized.capabilities.every((capability) => comment.capabilities && comment.capabilities[capability] === true);
  }

  function resolveSelectionFromSnapshot(snapshot, normalized) {
    if (normalized.position && normalized.position.invalid) throw new Error(normalized.position.error);
    const comments = Array.isArray(snapshot.comments) ? snapshot.comments : [];
    const count = comments.length;
    let candidates = comments;
    let positionValid = true;
    if (normalized.position) {
      const position = normalized.position;
      const rawStart = position.mode === "single" ? position.index : position.start;
      const rawEnd = position.mode === "single" ? position.index : position.end;
      const start = rawStart < 0 ? count + rawStart : rawStart;
      const end = rawEnd < 0 ? count + rawEnd : rawEnd;
      // Do not clamp a range: a missing endpoint means this card is skipped.
      positionValid = start >= 0 && start < count && end >= 0 && end < count;
      candidates = positionValid ? comments.slice(Math.min(start, end), Math.max(start, end) + 1) : comments.slice(0, 0);
    }
    const selected = candidates.filter((comment) => matches(comment, normalized));
    if (normalized.order === "reverse") selected.reverse();
    return { selected, positionValid };
  }

  function selectCommentIndices(note, selector) {
    const snapshot = __MN_COMMENT_DATA__.getNoteSnapshot(note);
    return resolveSelectionFromSnapshot(snapshot, normalizeSelector(selector)).selected.map(comment => comment.index);
  }

  function previewSnapshot(snapshot, selector) {
    const result = resolveSelectionFromSnapshot(snapshot, selector);
    return {
      indices: result.selected.map(comment => comment.index),
      matched: result.selected.length,
      positionValid: result.positionValid,
      positionOutOfRange: result.positionValid === false,
    };
  }

  function previewSelection(note, selector) {
    return previewSnapshot(__MN_COMMENT_DATA__.getNoteSnapshot(note), normalizeSelector(selector));
  }

  function buildOverview(notes, visitSnapshot) {
    const source = Array.isArray(notes) ? notes : [];
    return source.map((note) => {
      const snapshot = __MN_COMMENT_DATA__.getNoteSnapshot(note);
      if (visitSnapshot) visitSnapshot(snapshot);
      const counts = { all: 0, text: 0, markdown: 0, html: 0, image: 0, link: 0 };
      (snapshot.comments || []).forEach((comment) => {
        counts.all += 1;
        const capabilities = comment.capabilities || {};
        if (capabilities.isHtml) counts.html += 1;
        if (capabilities.isMarkdown) counts.markdown += 1;
        if (capabilities.hasText && !capabilities.isHtml && !capabilities.isMarkdown && comment.type !== "linkComment" && comment.type !== "summaryComment") counts.text += 1;
        if (capabilities.hasImage) counts.image += 1;
        if (comment.type === "linkComment" || comment.type === "summaryComment") counts.link += 1;
      });
      return {
        noteId: text(snapshot.noteId || note.noteId),
        title: text(snapshot.noteTitle || "未命名卡片"),
        excerptType: text(snapshot.excerpt && snapshot.excerpt.type || "none"),
        commentCount: Array.isArray(snapshot.comments) ? snapshot.comments.length : 0,
        commentCounts: counts,
      };
    });
  }

  function runForNotes(notes, selector, operation) {
    const source = Array.isArray(notes) ? notes : [];
    const stats = { total: source.length, changed: 0, skipped: 0, failed: 0, errors: [], perNote: [] };
    const normalized = normalizeSelector(selector);
    source.forEach((note) => {
      const noteId = text(note && note.noteId);
      let matched = 0;
      try {
        const snapshot = __MN_COMMENT_DATA__.getNoteSnapshot(note);
        const { selected } = resolveSelectionFromSnapshot(snapshot, normalized);
        matched = selected.length;
        if (!matched) {
          stats.skipped += 1;
          stats.perNote.push({ noteId, status: "skipped", matched: 0 });
          return;
        }
        const result = operation(note, snapshot, selected) || {};
        // A failed merge can still have replaced the source card. Preserve
        // its mapping before reporting failure so the next run uses that card.
        if (result.convertedNoteMap) stats.convertedNoteMap = Object.assign(stats.convertedNoteMap || {}, result.convertedNoteMap);
        if (result.actionCompleted === false) throw new Error(text(result.error || result.statusMessage || "操作失败"));
        if (result.changed !== false) stats.changed += 1;
        else stats.skipped += 1;
        stats.perNote.push({ noteId, status: result.changed === false ? "skipped" : "changed", matched });
      } catch (error) {
        stats.failed += 1;
        const diagnostic = { noteId, message: error && error.message ? error.message : String(error) };
        if (error && error.code) {
          diagnostic.code = String(error.code);
          diagnostic.message = `${diagnostic.message}（${diagnostic.code}）`;
        }
        if (error && error.details !== undefined) diagnostic.details = error.details;
        stats.errors.push(diagnostic);
        stats.perNote.push(Object.assign({ status: "failed", matched }, diagnostic));
      }
    });
    return stats;
  }

  function mergeSelected(notes, selector, options) {
    return runForNotes(notes, selector, (note, snapshot, selected) => {
      const eligible = selected.filter((comment) => {
        const capabilities = comment.capabilities;
        return capabilities && capabilities.canMergeText === true && capabilities.canCopyText === true;
      });
      const excerpt = snapshot.excerpt || {};
      const excerptSelected = selector && selector.includeExcerpt === true && excerpt.present === true &&
        excerpt.capabilities && excerpt.capabilities.canMergeText === true;
      if (eligible.length + (excerptSelected ? 1 : 0) < 2) return { changed: false };
      const eligibleIndices = eligible.map(comment => comment.index);
      const separator = options && options.separator !== undefined ? text(options.separator) : "\n\n";
      const commentText = eligible.map(comment => text(comment.text).trim()).filter(Boolean).join(separator).trim();
      const finalText = excerptSelected && text(excerpt.text).trim()
        ? `${text(excerpt.text).trim()}${separator}${commentText}`.trim()
        : commentText;
      if (!finalText) return { changed: false };
      const destination = text(options && options.destination).toLowerCase() === "excerpt" ? "excerpt" : "comment";
      const result = destination === "excerpt"
        ? __MN_COMMENT_MUTATIONS__.mergeCommentsToExcerpt(note.noteId, { excerptSelected, commentIndices: eligibleIndices }, finalText, options && options.markdown !== false)
        : __MN_COMMENT_MUTATIONS__.mergeContentSelection(note.noteId, { excerptSelected, commentIndices: eligibleIndices }, finalText, options && options.markdown !== false, "text");
      if (result && result.actionCompleted === false) return result;
      return { changed: true, convertedNoteMap: result && result.convertedNoteMap };
    });
  }

  function convertHtml(notes, selector) {
    return runForNotes(notes, selector, (note, _snapshot, selected) => {
      const htmlIndices = selected.filter(comment => comment.capabilities && comment.capabilities.isHtml === true)
        .map(comment => comment.index);
      if (htmlIndices.length === 0) return { changed: false };
      const result = __MN_COMMENT_MUTATIONS__.convertHtmlCommentsToMarkdown(note.noteId, htmlIndices);
      const converted = result && result.stats ? Number(result.stats.convertedComments || 0) : 0;
      if (result && result.stats && Number(result.stats.failed || 0) > 0) {
        const error = new Error(result.statusMessage || `部分 HTML 评论转换失败，已转换 ${converted} 条`);
        error.details = { convertedComments: converted, errors: result.stats.errors || [] };
        throw error;
      }
      return { changed: converted > 0 };
    });
  }

  function deleteSelected(notes, selector) {
    return runForNotes(notes, selector, (note, _snapshot, selected) => {
      __MN_COMMENT_MUTATIONS__.deleteContentSelection(note.noteId, { excerptSelected: false, commentIndices: selected.map(comment => comment.index) });
      return { changed: true };
    });
  }

  function reverseSelected(notes, selector) {
    return runForNotes(notes, selector, (note, _snapshot, selected) => {
      if (typeof __MN_COMMENT_MUTATIONS__.reverseCommentIndices !== "function") throw new Error("当前版本不支持反转评论排列");
      return __MN_COMMENT_MUTATIONS__.reverseCommentIndices(note.noteId, selected.map(comment => comment.index));
    });
  }

  function setSelectedCollapsed(notes, selector, collapsed) {
    return runForNotes(notes, selector, (note, snapshot, selected) => {
      if (!snapshot.commentFold || !snapshot.commentFold.supported) {
        const error = new Error(snapshot.commentFold && snapshot.commentFold.error || "当前版本暂不支持折叠或展开评论");
        error.code = snapshot.commentFold && snapshot.commentFold.code || "COMMENT_STATE_UNSUPPORTED";
        error.details = snapshot.commentFold && snapshot.commentFold.details;
        throw error;
      }
      return __MN_COMMENT_MUTATIONS__.setCommentsCollapsed(note.noteId, selected.map(comment => comment.index), collapsed, snapshot.commentFold.revision);
    });
  }

  return {
    normalizeSelector,
    selectCommentIndices,
    previewSelection,
    previewSnapshot,
    buildOverview,
    mergeSelected,
    convertHtml,
    deleteSelected,
    reverseSelected,
    setSelectedCollapsed,
  };
})();
