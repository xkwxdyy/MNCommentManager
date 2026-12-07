var __MN_COMMENT_DATA__ = (function () {
  const MARGNOTE_LINK_RE = /^marginnote\d*(?:app)?:\/\/note\/([\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})(?:\/[^\s]*)?$/i;
  const MARKDOWN_LINK_RE = /\[([^\]]+?)\]\(([^)]+?)\)/g;
  const TEXT_EDITABLE_TYPES = [
    "textComment",
    "markdownComment",
    "markdownLinkComment",
    "tagComment",
    "linkComment",
    "summaryComment",
    "blankTextComment",
    "mergedTextComment",
    "mergedMarkdownComment",
    "mergedImageComment",
  ];
  const TEXT_MERGEABLE_TYPES = [
    "textComment",
    "markdownComment",
    "markdownLinkComment",
    "tagComment",
    "linkComment",
    "summaryComment",
    "HtmlComment",
    "blankTextComment",
    "mergedTextComment",
    "mergedMarkdownComment",
  ];
  const IMAGE_TYPES = [
    "imageComment",
    "imageCommentWithDrawing",
    "drawingComment",
    "mergedImageComment",
    "mergedImageCommentWithDrawing",
    "blankImageComment",
  ];

  function toStringValue(value) {
    return value == null ? "" : String(value);
  }

  function getWrappedNoteById(noteId) {
    if (!noteId) return null;
    try {
      return __MN_NOTE_ACCESS_MNCommentManagerAddon.byId(noteId);
    } catch (error) {
      return null;
    }
  }

  function getCurrentNote() {
    try {
      return __MN_NOTE_ACCESS_MNCommentManagerAddon.current();
    } catch (error) {
      return null;
    }
  }

  function getRawComments(note) {
    if (!note) return [];
    const direct = note.comments;
    if (Array.isArray(direct)) return direct.slice();
    const raw = note.note && note.note.comments;
    return Array.isArray(raw) ? raw.slice() : [];
  }

  function getDetailedComments(note, rawComments, indices) {
    if (!note) return [];
    if (typeof MNComment !== "undefined" && typeof MNComment.new === "function") {
      return (indices || rawComments).map((value, position) => {
        const index = indices ? value : position;
        try { return MNComment.new(rawComments[index], index, note.note || note) || null; }
        catch (_) { return null; } // The serializer retains the raw comment at this index.
      });
    }
    try {
      const comments = note.MNComments;
      if (!Array.isArray(comments) || comments.length !== rawComments.length) return [];
      return indices ? indices.map(index => comments[index]) : comments.slice();
    } catch (_) { return []; }
  }

  function getMNCommentType(rawComment) {
    try {
      if (typeof MNComment !== "undefined" && MNComment && typeof MNComment.getCommentType === "function") {
        return MNComment.getCommentType(rawComment);
      }
    } catch (error) {
      // fall back to local classification
    }
    return "";
  }

  function normalizeMediaBase64(media) {
    try {
      if (!media || typeof media.base64Encoding !== "function") return "";
      return String(media.base64Encoding() || "");
    } catch (error) {
      return "";
    }
  }

  function getRawNote(note) {
    return note && note.note ? note.note : note;
  }

  function getExcerptText(note) {
    const rawNote = getRawNote(note);
    try {
      return toStringValue(
        (note && (note.mainExcerptText || note.excerptText)) ||
        (rawNote && rawNote.excerptText),
      );
    } catch (error) {
      return "";
    }
  }

  function getExcerptType(note) {
    const rawNote = getRawNote(note);
    try {
      const directType = toStringValue(note && note.excerptType).trim().toLowerCase();
      if (directType) return directType;
      const excerpt = note && note.excerpt;
      const aggregateType = toStringValue(excerpt && excerpt.type).trim().toLowerCase();
      if (aggregateType) return aggregateType;
      const excerptPic = note && note.excerptPic || rawNote && rawNote.excerptPic;
      if (excerptPic) {
        if ("video" in Object(excerptPic)) {
          return toStringValue(excerptPic.video_ext).toLowerCase() === "mp3" ? "audio" : "video";
        }
        return !!(note && note.textFirst || rawNote && rawNote.textFirst) ? "text" : "image";
      }
      return getExcerptText(note).trim() ? "text" : "none";
    } catch (error) {
      return "unknown";
    }
  }

  function getExcerptMediaHash(note, type) {
    try {
      const excerpt = note && note.excerpt;
      if (!excerpt) return "";
      if (type === "image") return toStringValue(excerpt.imageHash);
      if (type === "audio") return toStringValue(excerpt.audioHash);
      if (type === "video") return toStringValue(excerpt.videoHash);
    } catch (error) {
      return "";
    }
    return "";
  }

  function getExcerptMediaData(note, type) {
    try {
      if (type === "image" && note && note.excerptPicData) return note.excerptPicData;
      if (type === "audio" && note && note.excerptAudioData) return note.excerptAudioData;
      if (type === "video" && note && note.excerptVideoData) return note.excerptVideoData;
    } catch (error) {
      // Fall back to the aggregate media hash.
    }
    const mediaHash = getExcerptMediaHash(note, type);
    if (!mediaHash) return null;
    try {
      return MNUtil.getMediaByHash(mediaHash) || null;
    } catch (error) {
      return null;
    }
  }

  function hasKeepFirstExcerpt(note) {
    const raw = getRawNote(note);
    if (String(raw.excerptText || note.mainExcerptText || note.excerptText || "").trim()) return true;
    const picture = raw.excerptPic || (raw !== note && note.excerptPic);
    if (picture?.video) return true;
    // MNUtils identifies blank writing areas in its synthetic page range.
    if (Array.isArray(picture?.selLst) && picture.selLst.some(item => item?.pageNo > 10000)) {
      const blank = note.isBlankNote;
      if (blank === true) return false;
      if (blank !== false) throw new Error("无法确认留白卡是否有实际摘录，请检查后再处理");
    }
    if (picture?.paint || picture?.selLst?.length) return true;
    const type = getExcerptType(note);
    if (type !== "image" && type !== "audio" && type !== "video") return false;
    return !!(getExcerptMediaHash(note, type) || getExcerptMediaData(note, type));
  }

  function getExcerptState(note, type = getExcerptType(note), mediaData = note && getExcerptMediaData(note, type)) {
    if (!note) {
      return {
        present: false,
        type: "none",
        text: "",
        imageBase64: "",
        imageMimeType: "",
        conversion: { eligible: false, reason: "noExcerpt" },
        capabilities: {
          canCopyText: false,
          canCopyImage: false,
          canMergeText: false,
          canExtract: false,
        },
      };
    }

    const rawNote = getRawNote(note);
    const text = getExcerptText(note);
    const excerptPic = note && note.excerptPic || rawNote && rawNote.excerptPic;
    const mediaHash = getExcerptMediaHash(note, type);
    const imageBase64 = type === "image" ? normalizeMediaBase64(mediaData) : "";
    const present = !!(
      text.trim() ||
      excerptPic ||
      mediaHash ||
      mediaData
    );
    let conversionReason = "noExcerpt";
    let conversionEligible = false;
    if (present && !__MN_NOTE_ACCESS_MNCommentManagerAddon.parentId(note)) {
      conversionReason = "noParent";
    } else if (present && (type === "text" || type === "image")) {
      conversionEligible = true;
      conversionReason = type;
    } else if (present) {
      conversionReason = "unsupportedMedia";
    }

    return {
      present,
      type: present ? type : "none",
      text,
      textMarkdown: !!(note && note.excerptTextMarkdown || rawNote && rawNote.excerptTextMarkdown),
      imageBase64,
      mediaHash,
      imageMimeType: imageBase64 ? (imageMimeType(imageBase64) || "image/jpeg") : "",
      conversion: {
        eligible: conversionEligible,
        reason: conversionReason,
      },
      capabilities: {
        canCopyText: present && (type === "text" || type === "image") && !!text.trim(),
        canCopyImage: present && type === "image" && !!(mediaData || excerptPic || mediaHash),
        canMergeText: present && type === "text" && !!text.trim(),
        canExtract: present && (type === "text" || type === "image"),
      },
    };
  }

  function normalizeMarkdownLinks(text) {
    const links = [];
    const source = toStringValue(text);
    let match;
    MARKDOWN_LINK_RE.lastIndex = 0;
    while ((match = MARKDOWN_LINK_RE.exec(source)) !== null) {
      links.push({
        displayText: match[1] || "",
        url: match[2] || "",
        startIndex: match.index,
        endIndex: match.index + match[0].length,
      });
    }
    return links;
  }

  function normalizeNoteId(noteId) {
    return toStringValue(noteId).toUpperCase();
  }

  function extractPureMarginNoteLink(text) {
    const source = toStringValue(text).trim();
    const normalized = source.indexOf("- ") === 0 ? source.slice(2).trim() : source;
    if (/\s/.test(normalized)) return null;
    const withoutQuery = normalized.split(/[?#]/)[0];
    const match = withoutQuery.match(MARGNOTE_LINK_RE);
    return match && match[1] ? {
      noteId: normalizeNoteId(match[1]),
      url: normalized,
    } : null;
  }

  function getCommentText(rawComment, detailedComment) {
    const detailedRaw = detailedComment && detailedComment.detail;
    return toStringValue(
      (detailedRaw && detailedRaw.text) ||
      (detailedRaw && detailedRaw.q_htext) ||
      (rawComment && rawComment.text) ||
      (rawComment && rawComment.q_htext),
    );
  }

  function classifyTextComment(text, detailedType, markdownFlag) {
    const source = toStringValue(text);
    const trimmed = source.trim();
    if (!trimmed) return "blankTextComment";
    if (extractPureMarginNoteLink(source)) {
      return /\/summary(?:\/|$)/i.test(trimmed.split(/[?#]/)[0]) ? "summaryComment" : "linkComment";
    }
    if (detailedType === "markdownLinkComment") return detailedType;
    if (markdownFlag || normalizeMarkdownLinks(source).length > 0 || detailedType === "markdownComment") {
      return "markdownComment";
    }
    // A tag consists of complete single-hash tokens. Headings, indented code,
    // and prose that starts with a hashtag must remain text or Markdown.
    if (/^#[^\s#]+(?:[ \t]+#[^\s#]+)*[ \t]*$/.test(source)) return "tagComment";
    return "textComment";
  }

  function classifyComment(rawComment, detailedComment) {
    const rawType = toStringValue(rawComment && rawComment.type);
    const detailedType = toStringValue((detailedComment && detailedComment.type) || getMNCommentType(rawComment));
    const text = getCommentText(rawComment, detailedComment);

    if (rawType === "HtmlNote") return "HtmlComment";
    if (rawType === "PaintNote") {
      const hasPaint = !!(rawComment && rawComment.paint);
      const hasDrawing = !!(rawComment && rawComment.drawing);
      if (hasDrawing && hasPaint) return "imageCommentWithDrawing";
      if (hasDrawing) return "drawingComment";
      return "imageComment";
    }
    if (rawType === "AudioNote") return "audioComment";
    if (rawType === "LinkNote") {
      if (rawComment && rawComment.q_hblank) return text ? "blankTextComment" : "blankImageComment";
      if (rawComment && rawComment.draft) return "mergedChildMapComment";
      if (rawComment && rawComment.q_hpic) {
        return rawComment.q_hpic.drawing ? "mergedImageCommentWithDrawing" : "mergedImageComment";
      }
      // MNUtils is authoritative for LinkNote subtypes.  In particular,
      // LinkNote + markdown=true is a mergedMarkdownComment rather than a
      // plain mergedTextComment.  Keep the local flag as a compatibility
      // fallback for older MNUtils versions that do not expose the subtype.
      if (detailedType === "mergedMarkdownComment" || (rawComment && rawComment.markdown)) {
        return "mergedMarkdownComment";
      }
      return "mergedTextComment";
    }
    // Older MNUtils labels any /^#\S/ text as a tag before checking markdown.
    // Reclassify TextNote from its native flag and full body instead.
    if (rawType === "TextNote") {
      return classifyTextComment(text, detailedType, rawComment.markdown === true);
    }
    if (detailedType && !["TextNote", "HtmlNote", "LinkNote", "PaintNote", "AudioNote"].includes(detailedType)) {
      return detailedType;
    }
    return classifyTextComment(text, detailedType, !!(rawComment && rawComment.markdown));
  }

  function extractImageHash(rawComment, detailedComment) {
    const candidates = [
      rawComment && rawComment.paint,
      rawComment && rawComment.q_hpic && rawComment.q_hpic.paint,
      detailedComment && detailedComment.detail && detailedComment.detail.paint,
      detailedComment && detailedComment.detail && detailedComment.detail.q_hpic && detailedComment.detail.q_hpic.paint,
    ].filter(Boolean);
    return candidates.length > 0 ? candidates[0] : "";
  }

  function imageMimeType(base64) {
    if (base64.startsWith("iVBORw0KGg")) return "image/png";
    if (base64.startsWith("/9j/")) return "image/jpeg";
    if (base64.startsWith("R0lGOD")) return "image/gif";
    return "";
  }

  function imagePasteboardType(data) {
    let header = data;
    const length = typeof data.length === "function" ? data.length() : data.length;
    if (length === 0) throw new Error("图片数据为空，请刷新后再试");
    if (typeof data.subdataWithRange === "function" && Number.isSafeInteger(length) && length > 12) {
      header = data.subdataWithRange({ location: 0, length: 12 });
    }
    const mime = imageMimeType(normalizeMediaBase64(header));
    return { "image/png": "public.png", "image/jpeg": "public.jpeg", "image/gif": "com.compuserve.gif" }[mime];
  }

  function extractDrawingHash(rawComment, detailedComment) {
    const candidates = [
      rawComment && rawComment.drawing,
      rawComment && rawComment.q_hpic && rawComment.q_hpic.drawing,
      detailedComment && detailedComment.detail && detailedComment.detail.drawing,
      detailedComment && detailedComment.detail && detailedComment.detail.q_hpic && detailedComment.detail.q_hpic.drawing,
    ].filter(Boolean);
    return candidates.length > 0 ? String(candidates[0]) : "";
  }

  function extractDrawingPreview(drawingHash) {
    if (!drawingHash) return { drawingHash: "", dataURI: "", error: "", pending: false };
    try {
      const preview = __MN_HANDWRITING_PREVIEW_MNCommentManagerAddon.renderMediaDataURI(drawingHash);
      return {
        drawingHash,
        dataURI: preview && preview.dataURI ? String(preview.dataURI) : "",
        approximate: !!(preview && preview.approximate),
        previewOnly: !!(preview && preview.previewOnly),
        diagnostics: preview && Array.isArray(preview.diagnostics) ? preview.diagnostics : [],
        error: "",
        pending: false,
      };
    } catch (error) {
      const message = error && error.message ? String(error.message) : String(error || "unknown");
      const code = error && error.code ? String(error.code) : "";
      const pending = code === "drawing-media-missing" || code === "drawing-base64-missing";
      try {
        console.log(`[MN Comment Manager] handwriting preview failed: ${JSON.stringify({
          drawingHash,
          code,
          message,
          pending,
        })}`);
      } catch (_) {}
      return {
        drawingHash,
        dataURI: "",
        error: pending ? "" : message,
        pending,
      };
    }
  }

  function extractAudioHash(rawComment, detailedComment) {
    if (rawComment && rawComment.audio) return rawComment.audio;
    if (detailedComment && detailedComment.audioId) return detailedComment.audioId;
    if (detailedComment && detailedComment.detail && detailedComment.detail.audio) return detailedComment.detail.audio;
    return "";
  }

  function directCardLinkId(raw) {
    if (!raw || raw.type !== "TextNote" || raw.rtf) return "";
    const link = extractPureMarginNoteLink(raw.text);
    if (!link || /\s/.test(link.url) || !/\/note\/[0-9a-f-]{36}\/?$/i.test(link.url.split(/[?#]/)[0])) return "";
    return link.noteId;
  }

  function buildCapabilities(type, rawComment, text, imageBase64, imageHash, drawingPreview, audioHash, linked, markdownLinks) {
    const originalType = toStringValue(rawComment && rawComment.type);
    const hasText = !!toStringValue(text).trim();
    const hasImage = !!(imageBase64 || imageHash || drawingPreview);
    const hasAudio = !!audioHash;
    return {
      hasText,
      hasImage,
      hasAudio,
      canEditText: TEXT_EDITABLE_TYPES.indexOf(type) >= 0,
      canMergeText: TEXT_MERGEABLE_TYPES.indexOf(type) >= 0,
      canCopyText: hasText,
      canCopyImage: IMAGE_TYPES.indexOf(type) >= 0 && !!(imageBase64 || imageHash),
      canCopyAudio: false,
      canFocusLink: !!linked && (type === "linkComment" || type === "summaryComment"),
      canUpdateLink: originalType === "TextNote" && !rawComment.rtf && !!linked && (type === "linkComment" || type === "summaryComment"),
      canBidirectionalDelete: type === "linkComment" && !!directCardLinkId(rawComment),
      canExtractText: hasText,
      canDelete: true,
      canMove: true,
      isMarkdown: !!(rawComment && rawComment.markdown) || type === "markdownComment" || type === "markdownLinkComment" || type === "mergedMarkdownComment" || type === "summaryComment",
      isHtml: originalType === "HtmlNote" || type === "HtmlComment",
      isRichRtf: !!(rawComment && originalType === "HtmlNote" && rawComment.rtf),
      isHtmlMarkup: !!(rawComment && originalType === "HtmlNote" && rawComment.html && !rawComment.rtf),
      isMerged: originalType === "LinkNote",
      isMedia: IMAGE_TYPES.indexOf(type) >= 0 || type === "audioComment" || type === "mergedChildMapComment",
      hasMarkdownLinks: markdownLinks.length > 0,
    };
  }

  function buildLifecycleStage(type, rawComment) {
    const originalType = toStringValue(rawComment && rawComment.type);
    if (originalType === "TextNote") return "text";
    if (originalType === "HtmlNote") return "html";
    if (originalType === "LinkNote") {
      if (type.indexOf("Image") >= 0 || type === "blankImageComment") return "merged-image";
      if (type === "mergedChildMapComment") return "merged-child-map";
      return "merged-text";
    }
    if (originalType === "PaintNote") return "paint";
    if (originalType === "AudioNote") return "audio";
    return "unknown";
  }

  function commentIdentity(rawComment, detailedComment, index) {
    const text = getCommentText(rawComment, detailedComment);
    const type = classifyComment(rawComment, detailedComment);
    const linked = extractPureMarginNoteLink(text);
    return {
      index,
      originalType: toStringValue(rawComment && rawComment.type),
      type,
      orderIdentity: JSON.stringify([rawComment?.mnCommentId || "", rawComment?.noteid || rawComment?.noteId || "",
        rawComment?.field ?? null, !!rawComment?.fieldLabel, rawComment?.author || "", !!rawComment?.markdown]),
      text,
      htmlText: rawComment && rawComment.type === "HtmlNote" ? text : "",
      imageHash: extractImageHash(rawComment, detailedComment),
      audioHash: extractAudioHash(rawComment, detailedComment),
      drawingHash: extractDrawingHash(rawComment, detailedComment),
      linkedNoteId: linked?.noteId || "",
      linkedNoteUrl: linked?.url || "",
    };
  }

  function getSelectedCommentRows(note, rawComments, indices) {
    if (!indices.length) return [];
    const details = getDetailedComments(note, rawComments, indices);
    return indices.map((index, position) => {
      const row = commentIdentity(rawComments[index], details[position], index);
      row.canCopyImage = IMAGE_TYPES.includes(row.type) && !!row.imageHash;
      return row;
    });
  }

  function serializeComment(note, rawComment, detailedComment, index, foldState, linkTargets) {
    const identity = commentIdentity(rawComment, detailedComment, index);
    const { type, text, imageHash, audioHash } = identity;
    const markdownLinks = normalizeMarkdownLinks(text);
    const imageBase64 = imageHash ? normalizeMediaBase64(MNUtil.getMediaByHash(imageHash)) : "";
    const drawingPreview = extractDrawingPreview(identity.drawingHash);
    const linkedId = identity.linkedNoteId;
    let target;
    if (linkedId) {
      if (!linkTargets.has(linkedId)) {
        const targetNote = getWrappedNoteById(linkedId);
        linkTargets.set(linkedId, { note: targetNote, title: toStringValue(targetNote && targetNote.noteTitle) });
      }
      target = linkTargets.get(linkedId);
    }
    const capabilities = buildCapabilities(
      type,
      rawComment,
      text,
      imageBase64,
      imageHash,
      drawingPreview.dataURI,
      audioHash,
      linkedId,
      markdownLinks,
    );

    let reverseCount = 0;
    const sourceId = normalizeNoteId(note.noteId);
    if (target && sourceId && capabilities.canBidirectionalDelete && linkedId !== sourceId) {
      if (target.reverseCount === undefined) {
        const rows = target.note && target.note.comments;
        target.reverseCount = Array.isArray(rows) ? rows.reduce((count, row) => count + Number(directCardLinkId(row) === sourceId), 0) : 0;
      }
      reverseCount = target.reverseCount;
    }
    const richFormat = typeof __MN_COMMENT_RICH_FORMAT__ !== "undefined" && rawComment?.type === "HtmlNote" ? __MN_COMMENT_RICH_FORMAT__.describe(rawComment) : null;
    return {
      ...identity,
      ...(type === "HtmlComment" && typeof __MN_COMMENT_HTML__ !== "undefined" ? {conversionRevision: __MN_COMMENT_HTML__.revision(rawComment, index)} : {}),
      detailedType: type,
      richFormat,
      richEditing: typeof __MN_RICH_COMMENTS_MNCommentManagerAddon__ !== "undefined" ? __MN_RICH_COMMENTS_MNCommentManagerAddon__.access(note, rawComment, index, foldState, richFormat) : null,
      lifecycleStage: buildLifecycleStage(type, rawComment),
      capabilities,
      imageBase64,
      imageMimeType: imageBase64 ? (imageMimeType(imageBase64) || "image/jpeg") : "",
      drawingPreviewDataURI: drawingPreview.dataURI,
      drawingPreviewError: drawingPreview.error,
      drawingPreviewPending: drawingPreview.pending === true,
      drawingPreviewApproximate: drawingPreview.approximate === true,
      drawingPreviewOnly: drawingPreview.previewOnly === true,
      drawingPreviewDiagnostics: drawingPreview.diagnostics || [],
      mediaKind: capabilities.hasImage ? "image" : (capabilities.hasAudio ? "audio" : ""),
      linkedNoteTitle: target ? target.title : "",
      linkDirection: capabilities.canBidirectionalDelete ? (reverseCount > 0 ? "both" : "one-way") : "",
      reverseLinkCount: reverseCount,
      markdownLinks,
      hasMarkdownLinks: markdownLinks.length > 0,
    };
  }

  function getNoteSnapshot(note) {
    if (!note) {
      return {
        noteId: "",
        noteTitle: "",
        excerpt: getExcerptState(null),
        comments: [],
        error: "没有读取到当前卡片，请先选中一张卡片",
      };
    }

    const rawComments = getRawComments(note);
    const detailedComments = getDetailedComments(note, rawComments);
    const foldState = __MN_COMMENT_FOLD_STATE_MNCommentManagerAddon.read(note);
    if (foldState.supported && foldState.comments.length !== rawComments.length) {
      foldState.supported = false;
      foldState.code = "COMMENT_CHANGED";
      foldState.error = "评论列表已变化，请刷新后重试";
    }
    const linkTargets = new Map();
    const comments = rawComments.map((comment, index) => (
      serializeComment(note, comment, detailedComments[index] || null, index, foldState, linkTargets)
    ));
    if (foldState.supported) {
      comments.forEach((comment, index) => {
        comment.collapsed = foldState.comments[index].collapsed;
        comment.capabilities.canSetCollapsed = true;
      });
    }
    const handwritingPendingCount = comments.filter((comment) => comment.drawingPreviewPending === true).length;

    return {
      noteId: toStringValue(note.noteId),
      noteTitle: toStringValue(note.noteTitle || "未命名卡片"),
      excerpt: getExcerptState(note),
      comments,
      ...(typeof __MN_COMMENT_MODULE_STORE__ !== "undefined" ? __MN_COMMENT_MODULE_STORE__.snapshot() : {}),
      commentFold: { supported: foldState.supported, revision: foldState.revision, code: foldState.code || "", error: foldState.error || "", details: foldState.details },
      handwritingPendingCount,
      richText: typeof __MN_RICH_COMMENTS_MNCommentManagerAddon__ !== "undefined" ? __MN_RICH_COMMENTS_MNCommentManagerAddon__.state(toStringValue(note.noteId)) : null,
      error: "",
    };
  }

  function getCurrentNoteSnapshot() {
    return getNoteSnapshot(getCurrentNote());
  }

  return {
    getCurrentNote,
    getWrappedNoteById,
    getCurrentNoteSnapshot,
    getRawComments,
    getSelectedCommentRows,
    imagePasteboardType,
    getNoteSnapshot,
    getExcerptState,
    hasKeepFirstExcerpt,
    getExcerptType,
    getExcerptText,
    getExcerptMediaData,
    extractPureMarginNoteLink,
    directCardLinkId,
    normalizeNoteId,
  };
})();
