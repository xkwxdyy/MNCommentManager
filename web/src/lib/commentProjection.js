import { plainText } from "./commentModules.mjs";

const TYPE_META = {
  textComment: { label: "文本", filter: "text" },
  tagComment: { label: "标签", filter: "text" },
  markdownComment: { label: "Markdown", filter: "text" },
  markdownLinkComment: { label: "Markdown", filter: "text" },
  HtmlComment: { label: "HTML", filter: "html" },
  linkComment: { label: "卡片链接", filter: "link" },
  summaryComment: { label: "概要链接", filter: "link" },
  imageComment: { label: "图片", filter: "image" },
  imageCommentWithDrawing: { label: "图片+手写", filter: "image" },
  drawingComment: { label: "手写", filter: "image" },
  mergedImageComment: { label: "合并摘录", filter: "image" },
  mergedImageCommentWithDrawing: { label: "合并摘录+手写", filter: "image" },
  mergedChildMapComment: { label: "子脑图", filter: "other" },
  mergedTextComment: { label: "合并文本", filter: "text" },
  mergedMarkdownComment: { label: "合并 Markdown", filter: "text" },
  blankTextComment: { label: "空文本", filter: "text" },
  blankImageComment: { label: "空图片", filter: "image" },
  audioComment: { label: "音频", filter: "audio" },
  unknownComment: { label: "未知", filter: "other" },
};

const FILTERS = [
  { key: "all", label: "全部" },
  { key: "text", label: "文本" },
  { key: "image", label: "图片" },
  { key: "link", label: "链接" },
  { key: "html", label: "HTML" },
  { key: "audio", label: "音频" },
  { key: "other", label: "其他" },
];

const LINK_DIRECTION_LABELS = {
  both: "双向",
  "one-way": "单向",
};

const INVALID_LINK_CLEANUP_MODE_LABELS = {
  card: "纯卡片链接",
  markdown: "Markdown 行内链接",
  all: "全部失效链接",
};

const INLINE_MERGE_TYPES = new Set([
  "textComment",
  "markdownComment",
  "markdownLinkComment",
  "tagComment",
  "linkComment",
  "summaryComment",
  "mergedTextComment",
  "mergedMarkdownComment",
]);

const RICH_COMMENT_META = { label: "富文本", filter: "html" };
// The copied-format chip points back to its source row while that row is unchanged.
function isRichClipboardSource(snapshot, comment) {
  const clip = snapshot?.richText?.clipboard;
  return !!clip && !!clip.noteId && clip.noteId === snapshot.noteId && clip.index === comment.index && clip.text === comment.text;
}

function getTypeMeta(comment) {
  if (comment?.type === "textComment" && comment?.capabilities?.isMarkdown) {
    return TYPE_META.markdownComment;
  }
  if (
    comment?.type === "HtmlComment" &&
    (comment?.capabilities?.isRichRtf || (comment?.richFormat && !comment?.capabilities?.isHtmlMarkup))
  ) {
    return RICH_COMMENT_META;
  }
  return TYPE_META[comment?.type] || TYPE_META.unknownComment;
}

function snapshotViewState(snapshot) {
  const current = snapshot && typeof snapshot === "object" ? snapshot : makeEmptySnapshot();
  const error = String(current.error || "").trim();
  if (current.noteId) return { phase: "ready", error: "" };
  if (/没有读取到当前卡片|请先选中一张卡片/.test(error)) {
    return { phase: "unselected", error };
  }
  if (error) return { phase: "error", error };
  return { phase: "unselected", error: "" };
}

function isTextPreviewTruncated(text, maxLength) {
  const source = String(text || "");
  return source.length > maxLength || source.split(/\r\n?|\n/).length > 8;
}

function normalizeImageSource(comment) {
  if (!comment?.imageBase64) return "";
  if (/^data:/i.test(comment.imageBase64)) return comment.imageBase64;
  return `data:${comment.imageMimeType || "image/jpeg"};base64,${comment.imageBase64}`;
}

function getCommentMediaSources(comment) {
  const sources = [];
  const imageSource = normalizeImageSource(comment);
  const drawingSource = String(comment?.drawingPreviewDataURI || "").trim();
  if (imageSource) sources.push({ key: "image", src: imageSource, alt: `评论 #${comment.index}` });
  if (drawingSource && drawingSource !== imageSource) {
    sources.push({ key: "drawing", src: drawingSource, alt: `评论 #${comment.index} 的手写预览` });
  }
  return sources;
}

function getExcerptTypeLabel(excerpt) {
  if (excerpt?.type === "text") return "文本摘录";
  if (excerpt?.type === "image") return "图片摘录";
  if (excerpt?.type === "audio") return "音频摘录";
  if (excerpt?.type === "video") return "视频摘录";
  return "原生摘录";
}

function getExcerptConversionError(excerpt) {
  const reason = excerpt?.conversion?.reason;
  if (reason === "noParent") return "当前摘录卡没有父卡片，无法转为非摘录版";
  if (reason === "unsupportedMedia") return "当前音频或视频摘录暂不支持转为非摘录版";
  return "当前卡片没有可转换的文本或图片摘录";
}

function commentText(comment) {
  return comment?.text || comment?.htmlText || "";
}

function commentSearchText(comment) {
  return [
    Number.isSafeInteger(comment?.index) ? `#${comment.index}` : "",
    comment?.type,
    getTypeMeta(comment).label,
    commentText(comment),
    comment?.linkedNoteTitle,
    comment?.originalType,
    comment?.lifecycleStage,
    comment?.linkDirection,
  ].filter(Boolean).join(" ").toLowerCase();
}

function canComment(comment, capability) {
  return !!(comment?.capabilities && comment.capabilities[capability]);
}

function allSelectedCan(comments, capability) {
  return comments.length > 0 && comments.every((comment) => canComment(comment, capability));
}

function anySelectedCan(comments, capability) {
  return comments.some((comment) => canComment(comment, capability));
}

function getSelectionHint(comments) {
  if (comments.length === 0) return "尚未选择";
  const textCount = comments.filter((comment) => canComment(comment, "canCopyText")).length;
  const imageCount = comments.filter((comment) => canComment(comment, "canCopyImage")).length;
  const linkCount = comments.filter((comment) => canComment(comment, "canFocusLink")).length;
  const parts = [`${comments.length} 条`];
  if (textCount) parts.push(`${textCount} 文本`);
  if (imageCount) parts.push(`${imageCount} 图片`);
  if (linkCount) parts.push(`${linkCount} 链接`);
  return parts.join(" / ");
}

function sortedSetValues(set) {
  return Array.from(set).sort((a, b) => a - b);
}

function formatSelectionCount(excerptSelected, commentCount) {
  if (excerptSelected && commentCount === 0) return "已选 摘录";
  return `已选 ${excerptSelected ? "摘录 + " : ""}${commentCount} 条评论`;
}

function isPureMarginNoteLinkText(text) {
  return /^marginnote\d*(?:app)?:\/\/note\/[^\s]+$/i.test(String(text || "").trim());
}

function extractMarginNoteUrlNoteId(url) {
  const source = String(url || "").trim();
  const withoutQuery = source.split(/[?#]/)[0];
  const match = withoutQuery.match(/^marginnote\d*(?:app)?:\/\/note\/([0-9A-Fa-f-]{36})(?:\/[^\s]*)?$/i);
  return match?.[1] ? match[1].toUpperCase() : "";
}

function getMarkdownLinks(comment) {
  return Array.isArray(comment?.markdownLinks) ? comment.markdownLinks : [];
}

function escapeMarkdownLinkText(text) {
  return String(text || "").replace(/\]/g, "\\]");
}

function escapeMarkdownLinkUrl(url) {
  return String(url || "").replace(/\)/g, "%29").trim();
}

function splitListMarkerForInlineLink(text) {
  const rawText = String(text || "");
  const match = rawText.match(/^(\s*-\s+)(\S[\s\S]*)$/);
  if (!match) return { prefix: "", text: rawText };
  return { prefix: match[1], text: match[2] };
}

function makeMarkdownInlineLink(text, url) {
  const material = splitListMarkerForInlineLink(text);
  const displayText = escapeMarkdownLinkText(material.text || "链接");
  return `${material.prefix}[${displayText}](${escapeMarkdownLinkUrl(url)})`;
}

function getInlineMergeLinkUrl(comment) {
  const text = commentText(comment).trim();
  if (comment?.linkedNoteUrl) return comment.linkedNoteUrl;
  if (isPureMarginNoteLinkText(text)) return text;
  return "";
}

function getLinkedNoteDisplay(comment) {
  if (!canComment(comment, "canFocusLink")) return null;
  const rawText = commentText(comment).trim();
  const url = comment?.linkedNoteUrl || (isPureMarginNoteLinkText(rawText) ? rawText : "");
  const title = String(comment?.linkedNoteTitle || "").trim();
  if (!title && !url) return null;
  return {
    title: title || "未命名卡片",
    url,
  };
}

function canInlineMergeComment(comment) {
  if (!comment || !canComment(comment, "canCopyText")) return false;
  return INLINE_MERGE_TYPES.has(comment.type);
}

function buildInlineMergeMaterial(comment, order) {
  const text = commentText(comment);
  const linkUrl = getInlineMergeLinkUrl(comment);
  const isLink = !!linkUrl && (comment.type === "linkComment" || comment.type === "summaryComment");
  const linkedTitle = isLink ? String(comment?.linkedNoteTitle || "").trim() : "";
  const title = isLink ? (linkedTitle || linkUrl || text || "未命名卡片") : "";
  const content = isLink ? (linkUrl && title !== linkUrl ? linkUrl : "") : text;
  return {
    index: comment.index,
    order,
    kind: isLink ? "link" : "text",
    label: isLink ? "链接" : getTypeMeta(comment).label,
    text,
    linkUrl: linkUrl || text,
    title,
    content,
    defaultText: isLink ? (linkUrl || text) : text,
  };
}

function buildExcerptInlineMergeMaterial(excerpt) {
  return {
    index: "excerpt",
    order: 0,
    kind: "text",
    label: "原生摘录",
    text: excerpt?.text || "",
    linkUrl: "",
    title: "",
    content: excerpt?.text || "",
    defaultText: excerpt?.text || "",
  };
}

function buildFieldGroups(comments) {
  const groups = [];
  let current = null;

  const ensureCurrent = () => {
    if (!current) {
      current = {
        id: "field-default",
        name: "未分组",
        anchorIndex: comments[0]?.index ?? 0,
        comments: [],
      };
    }
    return current;
  };

  comments.forEach((comment) => {
    if (comment.type === "HtmlComment") {
      if (current && (current.comments.length > 0 || current.id !== "field-default")) {
        groups.push(current);
      }
      current = {
        id: `field-${comment.index}`,
        name: commentText(comment).replace(/<[^>]*>/g, "").trim() || "字段标题",
        anchorIndex: comment.index,
        comments: [],
      };
      return;
    }
    ensureCurrent().comments.push(comment);
  });

  if (current && (current.comments.length > 0 || current.id !== "field-default")) {
    groups.push(current);
  }
  if (groups.length === 0 && comments.length > 0) {
    groups.push({
      id: "field-all",
      name: "全部评论",
      anchorIndex: comments[0].index,
      comments,
    });
  }
  return groups;
}

function normalizeTitleAnchorText(raw) {
  const firstLine = String(raw || "").trim();
  if (!firstLine) return "";
  return plainText(
    firstLine
      .replace(/^-\s+/, "")
      .replace(/^(#{1,6})\s+(.+?)\s*#*$/, "$2"),
  ).replace(/\s+/g, " ").trim();
}

function isLosslessModuleTitleAnchor(comment, presentation, expectedTitle) {
  if (expectedTitle === undefined || comment?.collapsed === true) return false;
  if (!presentation || presentation.mediaSources.length > 0 || presentation.linkedDisplay || presentation.markdownLinks.length > 0) return false;
  if (comment?.drawingPreviewPending || comment?.drawingPreviewError || comment?.capabilities?.hasImage || comment?.capabilities?.hasAudio) return false;
  const raw = String(commentText(comment) || "").trim();
  if (!raw || /[\r\n]/.test(raw)) return false;
  const normalizedExpected = String(expectedTitle || "").replace(/\s+/g, " ").trim();
  if (!normalizedExpected) return false;
  return normalizeTitleAnchorText(raw) === normalizedExpected;
}

function makeEmptySnapshot() {
  return {
    noteId: "",
    noteTitle: "",
    excerpt: {
      present: false,
      type: "none",
      text: "",
      imageBase64: "",
      imageMimeType: "",
      conversion: { eligible: false, reason: "noExcerpt" },
      capabilities: {},
    },
    comments: [],
    handwritingPendingCount: 0,
    error: "",
  };
}

function getMarkdownLinkPressKey(comment, link, linkIndex) {
  return `markdown:${comment.index}:${linkIndex}:${link.startIndex ?? ""}`;
}

function getMatchingComments(comments, filter, searchQuery, commentSearchIndex) {
  if (!searchQuery && filter === "all") return comments;
  return comments.filter((comment) => {
    if (filter !== "all" && getTypeMeta(comment).filter !== filter) return false;
    if (!searchQuery) return true;
    return (commentSearchIndex.get(comment.index) || "").includes(searchQuery);
  });
}

function getVisibleComments(matchingComments, comments, moduleTree, hiddenModules) {
  if (!moduleTree || hiddenModules.size === 0) return matchingComments;
  const hiddenPositions = new Set();
  moduleTree.flat.filter(n => hiddenModules.has(n.id)).forEach(n => comments.slice(n.start,n.end).forEach(c => hiddenPositions.add(c.index)));
  return matchingComments.filter(c => !hiddenPositions.has(c.index));
}

function updateRichClipboard(old, noteId, state) {
  return {
    ...old,
    richText: {
      ...(old.richText || {}),
      ...(old.noteId === noteId ? state : {}),
      clipboard: state.clipboard,
    },
  };
}

function sameFoldProjection(previous, snapshot) {
  return previous?.snapshot.noteId === snapshot.noteId &&
    previous.snapshot.commentFold?.supported === true && snapshot.commentFold?.supported === true &&
    previous.snapshot.commentFold.revision === snapshot.commentFold.revision;
}

export { FILTERS, LINK_DIRECTION_LABELS, INVALID_LINK_CLEANUP_MODE_LABELS, isRichClipboardSource, getTypeMeta, snapshotViewState, isTextPreviewTruncated, normalizeImageSource, getCommentMediaSources, getExcerptTypeLabel, getExcerptConversionError, commentText, commentSearchText, canComment, allSelectedCan, anySelectedCan, sortedSetValues, formatSelectionCount, extractMarginNoteUrlNoteId, getMarkdownLinks, makeMarkdownInlineLink, getInlineMergeLinkUrl, getLinkedNoteDisplay, canInlineMergeComment, buildInlineMergeMaterial, buildExcerptInlineMergeMaterial, buildFieldGroups, isLosslessModuleTitleAnchor, makeEmptySnapshot, getMarkdownLinkPressKey, getMatchingComments, getVisibleComments, updateRichClipboard, sameFoldProjection };
