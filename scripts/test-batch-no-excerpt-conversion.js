const { runtimePath } = require("./support/runtime-paths");
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const rootDir = path.join(__dirname, "..");
const sourceRoot = process.argv[2] || path.join(rootDir, "src");
const commentDataSource = fs.readFileSync(runtimePath("CommentData.js", sourceRoot), "utf8");
const mutationsSource = fs.readFileSync(runtimePath("CommentMutations.js", sourceRoot), "utf8");
const batchActionsSource = fs.readFileSync(runtimePath("BatchCommentActions.js"), "utf8");
const dynamicActionsSource = fs.readFileSync(runtimePath("DynamicCommentActions.js"), "utf8");
const addonSource = fs.readFileSync(runtimePath("MNCommentManagerAddon.js"), "utf8");
const bridgeSource = fs.readFileSync(runtimePath("WebBridgeCommands.js", sourceRoot), "utf8");
const webAppSource = fs.readFileSync(path.join(rootDir, "web/src/App.jsx"), "utf8");

const ids = {
  source: "11111111-1111-1111-1111-111111111111",
  text: "22222222-2222-2222-2222-222222222222",
  linked: "33333333-3333-3333-3333-333333333333",
  noExcerpt: "44444444-4444-4444-4444-444444444444",
  root: "55555555-5555-5555-5555-555555555555",
  audio: "66666666-6666-6666-6666-666666666666",
  parent: "77777777-7777-7777-7777-777777777777",
};

function noteUrl(noteId) {
  return `marginnote4app://note/${noteId}`;
}

function addNoteMethods(note) {
  note.noteURL = note.noteURL || noteUrl(note.noteId);
  note.comments = Array.isArray(note.comments) ? note.comments : [];
  note.childNotes = Array.isArray(note.childNotes) ? note.childNotes : [];
  note.removeCommentByIndex = function (index) {
    this.comments.splice(index, 1);
  };
  note.removeCommentsByIndices = function (indices) {
    indices.slice().sort((a, b) => b - a).forEach((index) => this.removeCommentByIndex(index));
  };
  note.appendTextComment = function (text) {
    this.comments.push({ type: "TextNote", text });
  };
  note.appendMarkdownComment = function (text) {
    this.comments.push({ type: "TextNote", text, markdown: true });
  };
  note.appendNoteLink = function (targetNote) {
    this.comments.push({ type: "TextNote", text: targetNote.noteURL });
  };
  note.moveComment = function (fromIndex, toIndex) {
    const item = this.comments.splice(fromIndex, 1)[0];
    this.comments.splice(toIndex, 0, item);
  };
  note.refresh = function () {
    this.refreshCount = (this.refreshCount || 0) + 1;
  };
  note.removeFromParent = function () {
    const parent = this.parentNote;
    if (!parent) return;
    const index = parent.childNotes.indexOf(this);
    if (index >= 0) parent.childNotes.splice(index, 1);
    this.parentNote = null;
  };
  note.addChild = function (child) {
    if (child.parentNote && child.parentNote !== this && typeof child.removeFromParent === "function") {
      child.removeFromParent();
    }
    if (!this.childNotes.includes(child)) this.childNotes.push(child);
    child.parentNote = this;
  };
  note.deleteDescendants = function () {
    this.childNotes.slice().forEach(child => child._delete(true));
  };
  note._delete = function (withDescendants) {
    if (withDescendants) this.deleteDescendants();
    this.removeFromParent();
    registry.delete(this.noteId);
  };
  return note;
}

const registry = new Map();
const hudMessages = [];
const pinUpdates = [];
const copiedTexts = [];
const copiedImages = [];
const mindMapFocusCalls = [];
const floatMindMapFocusCalls = [];
let targetSequence = 0;
let cloneSequence = 0;
let targetMergeHook = null;
const targetCreateConfigs = [];

const parent = addNoteMethods({ noteId: ids.parent, noteTitle: "Parent", childNotes: [] });
parent.docMd5 = "DOC-MD5";
parent.startPage = 17;
parent.createChildNote = function (config) {
  targetCreateConfigs.push({ ...config });
  targetSequence += 1;
  const noteId = `99999999-9999-9999-9999-${String(targetSequence).padStart(12, "0")}`;
  const target = addNoteMethods({
    noteId,
    noteTitle: config.title,
    title: config.title,
    colorIndex: config.colorIndex,
    parentNote: this,
    comments: [],
  });
  target.merge = function (source) {
    source.groupNoteId = this.noteId;
    this.comments.push(
      { type: "LinkNote", noteid: source.noteId, q_htext: source.excerptText || "", q_hpic: source.excerptPic || null },
      ...source.comments.map((comment) => ({ ...comment })),
    );
    if (typeof targetMergeHook === "function") targetMergeHook(this, source);
  };
  target.moveTo = function (index) {
    const currentIndex = this.parentNote.childNotes.indexOf(this);
    if (currentIndex >= 0) this.parentNote.childNotes.splice(currentIndex, 1);
    this.parentNote.childNotes.splice(index, 0, this);
    this.movedTo = index;
  };
  this.childNotes.push(target);
  registry.set(noteId, target);
  return target;
};

const source = addNoteMethods({
  noteId: ids.source,
  noteTitle: "Image excerpt",
  title: "Image excerpt",
  colorIndex: 3,
  excerptType: "image",
  excerptPic: { selLst: [] },
  excerptText: "image OCR",
  parentNote: parent,
  comments: [{ type: "TextNote", text: noteUrl(ids.linked) }],
});
source.docMd5 = "SOURCE-DOC";
source.startPage = 23;
const textSource = addNoteMethods({
  noteId: ids.text,
  noteTitle: "Text excerpt",
  title: "Text excerpt",
  colorIndex: 5,
  excerptType: "text",
  excerptText: "selected text",
  parentNote: parent,
});
const noExcerpt = addNoteMethods({
  noteId: ids.noExcerpt,
  noteTitle: "Plain card",
  excerptType: "text",
  excerptText: "",
  parentNote: parent,
});
const rootExcerpt = addNoteMethods({
  noteId: ids.root,
  noteTitle: "Root excerpt",
  excerptType: "image",
  excerptPic: { selLst: [] },
  parentNote: null,
});
const audioExcerpt = addNoteMethods({
  noteId: ids.audio,
  noteTitle: "Audio excerpt",
  excerptType: "audio",
  excerptPic: { video: true, video_ext: "mp3" },
  parentNote: parent,
});
const linked = addNoteMethods({
  noteId: ids.linked,
  noteTitle: "Linked card",
  comments: [
    { type: "TextNote", text: noteUrl(ids.source) },
    { type: "TextNote", text: `before [source](${noteUrl(ids.source)}) after`, markdown: true },
  ],
});

[parent, source, textSource, noExcerpt, rootExcerpt, audioExcerpt, linked].forEach((note) => {
  registry.set(note.noteId, note);
});
parent.childNotes.push(source, textSource, noExcerpt, audioExcerpt);
Object.defineProperty(source, "indexInBrotherNotes", {
  get() { return parent.childNotes.indexOf(source); },
});
Object.defineProperty(textSource, "indexInBrotherNotes", {
  get() { return parent.childNotes.indexOf(textSource); },
});

const context = {
  console,
  Application: {
    sharedInstance() {
      return {
        studyController(window) {
          assert.strictEqual(window, addonWindow);
          return {
            focusNoteInMindMapById(noteId) { mindMapFocusCalls.push(String(noteId)); },
            focusNoteInFloatMindMapById(noteId) { floatMindMapFocusCalls.push(String(noteId)); },
          };
        },
      };
    },
  },
  MNUtil: {
    getMediaByHash(hash) { return hash ? { mediaHash: hash } : null; },
    copy(text) { copiedTexts.push(String(text)); },
    copyImage(data) { copiedImages.push(data); },
    focusNoteInMindMapById() {},
    focusNoteInFloatMindMapById() {},
    showHUD(message) { hudMessages.push(String(message)); },
    version: { version: "marginnote4" },
  },
  MNNote: {
    new(noteId) { return registry.get(String(noteId)) || null; },
    detachMergedSourceFromParent(sourceNote, targetNote, expectedParent) {
      assert.strictEqual(sourceNote.parentNote, expectedParent);
      assert.strictEqual(sourceNote.groupNoteId, targetNote.noteId);
      sourceNote.removeFromParent();
      return true;
    },
  },
  pinnerUtils: {
    updateCardPinsNoteId(sourceNoteId, targetNoteId) {
      pinUpdates.push({ sourceNoteId, targetNoteId });
    },
  },
  __MN_UNDO_GROUPING_MNCommentManagerAddon: {
    run(_actionName, _options, block) { return block(); },
  },
};
const addonWindow = { id: "addon-window" };

vm.createContext(context);
vm.runInContext(fs.readFileSync(runtimePath("NoteAccess.js", sourceRoot), "utf8"), context);
vm.runInContext(fs.readFileSync(runtimePath("CommentFoldState.js", sourceRoot), "utf8"), context);
vm.runInContext(commentDataSource, context, { filename: "CommentData.js" });
vm.runInContext(fs.readFileSync(runtimePath("RichCommentLifecycle.js", sourceRoot), "utf8"), context);
vm.runInContext(mutationsSource, context, { filename: "CommentMutations.js" });

assert.throws(
  () => context.__MN_COMMENT_MUTATIONS__.convertNotesToNoExcerptForNotes([noExcerpt]),
  /请先选择卡片/,
  "batch conversion must still require at least two cards",
);
const singleContractNote = addNoteMethods({
  noteId: "88888888-8888-8888-8888-888888888888",
  noteTitle: "",
  excerptType: "text",
  excerptText: "",
  parentNote: parent,
});
registry.set(singleContractNote.noteId, singleContractNote);
[
  "keepFirstContentForNotes",
  "convertHtmlCommentsToMarkdownForNotes",
  "removeAllLinkCommentsForNotes",
  "clearAllCommentsForNotes",
  "clearAllTitlesForNotes",
].forEach((mutationName) => {
  const result = context.__MN_COMMENT_MUTATIONS__[mutationName]([singleContractNote], { allowSingle: true });
  assert.strictEqual(result.total, 1, `${mutationName} must honor the Dynamic single-card contract`);
});
const singleStats = context.__MN_COMMENT_MUTATIONS__.convertNotesToNoExcerptForNotes([noExcerpt], { allowSingle: true });
assert.strictEqual(singleStats.total, 1);
assert.strictEqual(singleStats.noExcerpt, 1);
hudMessages.length = 0;

const stats = context.__MN_COMMENT_MUTATIONS__.convertNotesToNoExcerptForNotes([
  source,
  textSource,
  noExcerpt,
  rootExcerpt,
  audioExcerpt,
]);

assert.strictEqual(stats.changed, 2);
assert.strictEqual(stats.imageExcerpt, 1);
assert.strictEqual(stats.textExcerpt, 1);
assert.strictEqual(stats.noExcerpt, 1);
assert.strictEqual(stats.noParent, 1);
assert.strictEqual(stats.unsupportedMedia, 1);
assert.strictEqual(stats.failed, 0);
assert.strictEqual(hudMessages.length, 0, "successful conversion must stay silent");
assert.strictEqual(pinUpdates.length, 2);
assert(targetCreateConfigs.some((config) => (
  config.docId === source.docMd5 && config.pageNumber === source.startPage
)), "blank conversion child must prefer source document metadata");
assert(targetCreateConfigs.some((config) => (
  config.docId === parent.docMd5 && config.pageNumber === parent.startPage
)), "blank conversion child must retain parent metadata fallback");

const imageTarget = registry.get(stats.convertedNoteIds[0]);
assert(imageTarget, "image conversion target should exist");
assert.strictEqual(imageTarget.noteTitle, "Image excerpt");
assert.strictEqual(imageTarget.colorIndex, 3);
assert.strictEqual(imageTarget.movedTo, 0);
assert.strictEqual(source.parentNote, null);
assert.strictEqual(source.groupNoteId, imageTarget.noteId);
assert.strictEqual(parent.childNotes[0], imageTarget);
assert.strictEqual(imageTarget.comments.length, source.comments.length + 1);
assert.strictEqual(imageTarget.comments[0].type, "LinkNote");
assert.strictEqual(imageTarget.comments[0].noteid, ids.source);
assert.strictEqual(imageTarget.comments[1].text, noteUrl(ids.linked));
assert(!imageTarget.comments.some((comment) => String(comment.text || "").includes(noteUrl(ids.source))));

const textTarget = registry.get(stats.convertedNoteIds[1]);
assert(textTarget, "text conversion target should exist");
assert.strictEqual(textTarget.comments.length, 1);
assert.strictEqual(textTarget.comments[0].type, "LinkNote");
assert.strictEqual(textTarget.comments[0].noteid, ids.text);
assert.strictEqual(textTarget.comments[0].q_htext, "selected text");

const fallbackTextExcerpt = addNoteMethods({
  noteId: "EEEEEEEE-EEEE-EEEE-EEEE-EEEEEEEEEEEE",
  noteTitle: "Fallback text excerpt",
  excerptText: "text without excerptType",
  parentNote: parent,
});
const fallbackTextSnapshot = context.__MN_COMMENT_DATA__.getNoteSnapshot(fallbackTextExcerpt);
assert.strictEqual(fallbackTextSnapshot.excerpt.present, true);
assert.strictEqual(fallbackTextSnapshot.excerpt.type, "text");
assert.strictEqual(fallbackTextSnapshot.excerpt.conversion.eligible, true);

function createActionSource(suffix, options = {}) {
  const noteId = `CCCCCCCC-CCCC-CCCC-CCCC-${String(suffix).padStart(12, "0")}`;
  const note = addNoteMethods({
    noteId,
    noteTitle: options.title || `Action ${suffix}`,
    title: options.title || `Action ${suffix}`,
    colorIndex: 2,
    excerptType: options.excerptType || "text",
    excerptText: options.excerptText || "",
    excerptPic: options.excerptPic || null,
    excerptPicData: options.excerptPicData || null,
    parentNote: parent,
    comments: (options.comments || []).map((comment) => ({ ...comment })),
  });
  note.createChildNote = parent.createChildNote;
  note.clone = function () {
    cloneSequence += 1;
    const clone = addNoteMethods({
      noteId: `DDDDDDDD-DDDD-DDDD-DDDD-${String(cloneSequence).padStart(12, "0")}`,
      noteTitle: this.noteTitle,
      title: this.title,
      colorIndex: this.colorIndex,
      excerptType: this.excerptType,
      excerptText: this.excerptText,
      excerptPic: this.excerptPic,
      excerptPicData: this.excerptPicData,
      documentMd5: this.documentMd5,
      pageNo: this.pageNo,
      sourceLocation: this.sourceLocation,
      comments: this.comments.map((comment) => ({ ...comment })),
      childNotes: [],
    });
    clone.delete = function () { registry.delete(this.noteId); };
    registry.set(clone.noteId, clone);
    const copyChildren = (from, to) => from.childNotes.forEach(child => {
      cloneSequence += 1;
      const copied = addNoteMethods({
        noteId: `DDDDDDDD-DDDD-DDDD-DDDD-${String(cloneSequence).padStart(12, "0")}`,
        comments: child.comments.map(comment => ({ ...comment })),
      });
      registry.set(copied.noteId, copied);
      to.addChild(copied);
      copyChildren(child, copied);
    });
    copyChildren(this, clone);
    return clone;
  };
  Object.defineProperty(note, "indexInBrotherNotes", {
    get() { return parent.childNotes.indexOf(note); },
  });
  parent.childNotes.push(note);
  registry.set(note.noteId, note);
  return note;
}

const moveSource = createActionSource(1, {
  excerptText: "native excerpt",
  comments: [
    { type: "TextNote", text: "first comment" },
    { type: "TextNote", text: "last comment" },
  ],
});
const moveResult = context.__MN_COMMENT_MUTATIONS__.moveContentSelection(
  moveSource.noteId,
  { excerptSelected: true, commentIndices: [0] },
  3,
);
assert.strictEqual(moveResult.converted, true);
assert.strictEqual(moveResult.actionCompleted, true);
assert.deepStrictEqual(Array.from(moveResult.mappedIndices), [0, 1]);
assert.deepStrictEqual(Array.from(moveResult.selectedIndices), [1, 2]);
assert.deepStrictEqual(
  Array.from(moveResult.snapshot.comments, (comment) => comment.text),
  ["last comment", "native excerpt", "first comment"],
  "move transaction must apply mapped indices on the replacement card",
);

// The inline excerpt arrow moves only the excerpt past the first comment.
["text", "image"].forEach((type, offset) => {
  const source = createActionSource(30 + offset, {
    excerptType: type,
    excerptText: "inline excerpt",
    excerptPic: type === "image" ? { paint: "inline-image" } : null,
    comments: [{ type: "TextNote", text: "first" }, { type: "TextNote", text: "last" }],
  });
  const result = context.__MN_COMMENT_MUTATIONS__.moveContentSelection(
    source.noteId, { excerptSelected: true, commentIndices: [] }, 2,
  );
  assert.strictEqual(result.converted, true);
  assert.strictEqual(result.actionCompleted, true);
  assert.notStrictEqual(result.noteId, source.noteId);
  assert.deepStrictEqual(Array.from(result.selectedIndices), [1]);
  assert.deepStrictEqual(Array.from(result.snapshot.comments, comment => comment.text), ["first", "inline excerpt", "last"]);
  assert.strictEqual(result.snapshot.excerpt.present, false);
});
const excerptWithoutComments = createActionSource(32, { excerptText: "only excerpt" });
const countBeforeNoop = parent.childNotes.length;
assert.throws(() => context.__MN_COMMENT_MUTATIONS__.moveContentSelection(
  excerptWithoutComments.noteId, { excerptSelected: true, commentIndices: [] }, 2,
), /当前位置相同/);
assert.strictEqual(parent.childNotes.length, countBeforeNoop, "no-op must not convert the card");
assert.strictEqual(excerptWithoutComments.excerptText, "only excerpt");

const commentOnlyMoveSource = createActionSource(8, {
  excerptText: "fixed excerpt",
  comments: [
    { type: "TextNote", text: "first" },
    { type: "TextNote", text: "second" },
  ],
});
const commentOnlyMoveResult = context.__MN_COMMENT_MUTATIONS__.moveContentSelection(
  commentOnlyMoveSource.noteId,
  { excerptSelected: false, commentIndices: [1] },
  1,
);
assert.strictEqual(commentOnlyMoveResult.converted, false);
assert.strictEqual(commentOnlyMoveResult.noteId, commentOnlyMoveSource.noteId);
assert.strictEqual(commentOnlyMoveResult.snapshot.excerpt.present, true);
assert.deepStrictEqual(
  Array.from(commentOnlyMoveResult.snapshot.comments, (comment) => comment.text),
  ["second", "first"],
  "comment-only movement must translate the virtual target without converting the card",
);
assert.throws(
  () => context.__MN_COMMENT_MUTATIONS__.moveContentSelection(
    commentOnlyMoveSource.noteId,
    { excerptSelected: false, commentIndices: [0] },
    0,
  ),
  /不能移到摘录之前/,
);

const deleteSource = createActionSource(2, {
  excerptType: "image",
  excerptText: "image OCR",
  excerptPic: { paint: "excerpt-image-hash" },
  comments: [
    { type: "TextNote", text: "keep me" },
    { type: "TextNote", text: "delete me" },
  ],
});
const deleteResult = context.__MN_COMMENT_MUTATIONS__.deleteContentSelection(
  deleteSource.noteId,
  { excerptSelected: true, commentIndices: [1] },
);
assert.strictEqual(deleteResult.converted, true);
assert.strictEqual(deleteResult.actionCompleted, true);
assert.deepStrictEqual(Array.from(deleteResult.snapshot.comments, (comment) => comment.text), ["keep me"]);

const mergeSource = createActionSource(3, {
  excerptText: "merge excerpt",
  comments: [{ type: "TextNote", text: "merge comment" }],
});
const mergeResult = context.__MN_COMMENT_MUTATIONS__.mergeContentSelection(
  mergeSource.noteId,
  { excerptSelected: true, commentIndices: [0] },
  "merged result",
  true,
  "text",
);
assert.strictEqual(mergeResult.converted, true);
assert.strictEqual(mergeResult.convertedNoteMap[mergeResult.sourceNoteId], mergeResult.noteId, "merging an excerpt must propagate the replacement ID to workflow steps");
assert.strictEqual(mergeResult.actionCompleted, true);
assert.deepStrictEqual(Array.from(mergeResult.selectedIndices), [0]);
assert.deepStrictEqual(Array.from(mergeResult.snapshot.comments, (comment) => comment.text), ["merged result"]);

const mergeToExcerptPlainSource = createActionSource(31, {
  excerptText: "",
  comments: [
    { type: "TextNote", text: "plain A" },
    { type: "TextNote", text: "plain B" },
    { type: "TextNote", text: "plain keep" },
  ],
});
const mergeToExcerptPlainResult = context.__MN_COMMENT_MUTATIONS__.mergeCommentsToExcerpt(
  mergeToExcerptPlainSource.noteId,
  { excerptSelected: false, commentIndices: [0, 1] },
  "plain A\n\nplain B (edited)",
  true,
);
assert.strictEqual(mergeToExcerptPlainResult.converted, false);
assert.strictEqual(mergeToExcerptPlainResult.snapshot.excerpt.type, "text");
assert.strictEqual(mergeToExcerptPlainSource.excerptText, "plain A\n\nplain B (edited)");
assert.deepStrictEqual(
  Array.from(mergeToExcerptPlainResult.snapshot.comments, (comment) => comment.text),
  ["plain keep"],
);

const mergeToExcerptTextSource = createActionSource(32, {
  excerptText: "existing excerpt",
  comments: [
    { type: "TextNote", text: "text A" },
    { type: "TextNote", text: "text B" },
    { type: "TextNote", text: "text keep" },
  ],
});
const mergeToExcerptTextResult = context.__MN_COMMENT_MUTATIONS__.mergeCommentsToExcerpt(
  mergeToExcerptTextSource.noteId,
  { excerptSelected: false, commentIndices: [0, 1] },
  "existing excerpt\n\ntext A\n\ntext B (edited)",
  true,
);
assert.strictEqual(mergeToExcerptTextResult.converted, false);
assert.strictEqual(mergeToExcerptTextResult.snapshot.noteId, mergeToExcerptTextSource.noteId);
assert.strictEqual(mergeToExcerptTextSource.excerptText, "existing excerpt\n\ntext A\n\ntext B (edited)");
assert.deepStrictEqual(
  Array.from(mergeToExcerptTextResult.snapshot.comments, (comment) => comment.text),
  ["text keep"],
);

const mergeSelectedExcerptWithOneCommentSource = createActionSource(35, {
  excerptText: "selected excerpt",
  comments: [
    { type: "TextNote", text: "single comment" },
    { type: "TextNote", text: "keep me" },
  ],
});
const mergeSelectedExcerptWithOneCommentResult = context.__MN_COMMENT_MUTATIONS__.mergeCommentsToExcerpt(
  mergeSelectedExcerptWithOneCommentSource.noteId,
  { excerptSelected: true, commentIndices: [0] },
  "selected excerpt\n\nsingle comment (edited)",
  true,
);
assert.strictEqual(mergeSelectedExcerptWithOneCommentResult.converted, false);
assert.strictEqual(mergeSelectedExcerptWithOneCommentResult.snapshot.excerpt.type, "text");
assert.strictEqual(
  mergeSelectedExcerptWithOneCommentSource.excerptText,
  "selected excerpt\n\nsingle comment (edited)",
);
assert.deepStrictEqual(
  Array.from(mergeSelectedExcerptWithOneCommentResult.snapshot.comments, (comment) => comment.text),
  ["keep me"],
);

const mergeToExcerptImageSource = createActionSource(33, {
  excerptType: "image",
  excerptText: "image OCR",
  excerptPic: { paint: "merge-image-hash" },
  comments: [
    { type: "TextNote", text: "image A" },
    { type: "TextNote", text: "image B" },
    { type: "TextNote", text: "image keep" },
  ],
});
const mergeToExcerptImageResult = context.__MN_COMMENT_MUTATIONS__.mergeCommentsToExcerpt(
  mergeToExcerptImageSource.noteId,
  { excerptSelected: true, commentIndices: [0, 1] },
  "new text excerpt",
  true,
);
assert.strictEqual(mergeToExcerptImageResult.converted, true);
assert.notStrictEqual(mergeToExcerptImageResult.snapshot.noteId, mergeToExcerptImageSource.noteId);
assert.strictEqual(mergeToExcerptImageResult.snapshot.excerpt.type, "text");
assert.strictEqual(mergeToExcerptImageResult.snapshot.comments[0].type, "mergedImageComment");
assert.deepStrictEqual(
  Array.from(mergeToExcerptImageResult.snapshot.comments, (comment) => comment.text),
  ["image OCR", "image keep"],
);

const mergeToExcerptAudioSource = createActionSource(34, {
  excerptType: "audio",
  excerptPic: { video: true, video_ext: "mp3" },
  comments: [
    { type: "TextNote", text: "audio A" },
    { type: "TextNote", text: "audio B" },
  ],
});
assert.throws(
  () => context.__MN_COMMENT_MUTATIONS__.mergeCommentsToExcerpt(
    mergeToExcerptAudioSource.noteId,
    { excerptSelected: true, commentIndices: [0, 1] },
    "must reject",
    true,
  ),
  /音频或视频摘录暂不支持/,
);

const inlineMergeSource = createActionSource(9, {
  excerptText: "inline excerpt",
  comments: [
    { type: "TextNote", text: noteUrl(ids.linked) },
    { type: "TextNote", text: "tail" },
  ],
});
const inlineMergeResult = context.__MN_COMMENT_MUTATIONS__.mergeContentSelection(
  inlineMergeSource.noteId,
  { excerptSelected: true, commentIndices: [0] },
  "inline result",
  true,
  "inline",
);
assert.strictEqual(inlineMergeResult.converted, true);
assert.strictEqual(inlineMergeResult.actionCompleted, true);
assert.deepStrictEqual(
  Array.from(inlineMergeResult.snapshot.comments, (comment) => comment.text),
  ["inline result", "tail"],
);

const nonContinuousInlineSource = createActionSource(10, {
  excerptText: "inline excerpt",
  comments: [
    { type: "TextNote", text: "gap" },
    { type: "TextNote", text: noteUrl(ids.linked) },
  ],
});
assert.throws(
  () => context.__MN_COMMENT_MUTATIONS__.mergeContentSelection(
    nonContinuousInlineSource.noteId,
    { excerptSelected: true, commentIndices: [1] },
    "must not merge",
    true,
    "inline",
  ),
  /需要选择连续内容/,
);
assert.strictEqual(nonContinuousInlineSource.parentNote, parent, "failed preflight must not convert the source card");

const copySource = createActionSource(4, {
  excerptText: "copy excerpt",
  comments: [
    { type: "TextNote", text: "copy comment" },
    { type: "PaintNote", paint: "comment-image-hash" },
  ],
});
const copyTextResult = context.__MN_COMMENT_MUTATIONS__.copyContentText(
  copySource.noteId,
  { excerptSelected: true, commentIndices: [0, 1] },
);
assert.strictEqual(copiedTexts[copiedTexts.length - 1], "copy excerpt\n\ncopy comment");
assert.strictEqual(copyTextResult.copiedCount, 2);
assert.strictEqual(copyTextResult.skippedCount, 1);
assert.throws(
  () => context.__MN_COMMENT_MUTATIONS__.copyContentText(
    noExcerpt.noteId,
    { excerptSelected: true, commentIndices: [] },
  ),
  /已没有原生摘录/,
  "Native must reject a stale excerpt selection instead of silently skipping it",
);

const copyImageData = { id: "excerpt-image-data" };
const copyImageSource = createActionSource(5, {
  excerptType: "image",
  excerptPic: { paint: "excerpt-image-hash" },
  excerptPicData: copyImageData,
});
const copyImageResult = context.__MN_COMMENT_MUTATIONS__.copyContentImage(
  copyImageSource.noteId,
  { excerptSelected: true, commentIndices: [] },
);
assert.strictEqual(copyImageResult.copiedExcerpt, true);
assert.strictEqual(copiedImages[copiedImages.length - 1], copyImageData);

const extractSource = createActionSource(6, {
  excerptText: "extract excerpt",
  comments: [
    { type: "TextNote", text: "not selected" },
    { type: "TextNote", text: "selected comment" },
  ],
});
const extractResult = context.__MN_COMMENT_MUTATIONS__.extractContentSelectionToChildNote(
  extractSource.noteId,
  { excerptSelected: true, commentIndices: [1] },
  "Extracted",
  false,
);
const extractedChild = registry.get(extractResult.createdNoteId);
assert(extractedChild, "extraction child should exist");
assert.strictEqual(extractResult.converted, false);
assert.strictEqual(extractResult.snapshot.noteId, extractSource.noteId);
assert.strictEqual(extractedChild.excerptText, "extract excerpt");
assert.deepStrictEqual(
  extractedChild.comments.map((comment) => comment.text),
  ["selected comment"],
  "extraction must prune the cloned card by the original comment indices",
);
assert.strictEqual(extractedChild.parentNote, extractSource);

const mergedLocation = { documentMd5: "DOC-MD5", pageNo: 17, selection: [4, 9] };
const mergedExcerptSourceId = "ABABABAB-ABAB-ABAB-ABAB-ABABABABABAB";
const ordinaryMergedExcerptSource = createActionSource(12, {
  excerptType: "none",
  excerptText: "",
  comments: [
    {
      type: "LinkNote",
      noteid: mergedExcerptSourceId,
      q_hpic: { paint: "merged-image-hash", location: mergedLocation },
      q_htext: "merged image OCR",
    },
    { type: "TextNote", text: "not selected" },
  ],
});
const targetCountBeforeMergedExtraction = targetSequence;
const mergedExtractResult = context.__MN_COMMENT_MUTATIONS__.extractContentSelectionToChildNote(
  ordinaryMergedExcerptSource.noteId,
  { excerptSelected: false, commentIndices: [0] },
  "Merged excerpt with location",
  false,
);
const mergedExtractedChild = registry.get(mergedExtractResult.createdNoteId);
assert(mergedExtractedChild, "merged-excerpt extraction child should exist");
assert.strictEqual(targetSequence, targetCountBeforeMergedExtraction, "extraction must not create a blank merge target");
assert.strictEqual(mergedExtractedChild.parentNote, ordinaryMergedExcerptSource);
assert.strictEqual(mergedExtractedChild.comments.length, 1);
assert.strictEqual(mergedExtractedChild.comments[0].noteid, mergedExcerptSourceId);
assert.deepStrictEqual(mergedExtractedChild.comments[0].q_hpic.location, mergedLocation);
assert.strictEqual(mergedExtractedChild.comments[0].q_htext, "merged image OCR");

const extractRemoveSource = createActionSource(7, {
  excerptText: "remove excerpt",
  comments: [
    { type: "TextNote", text: "keep source" },
    { type: "TextNote", text: "remove source" },
  ],
});
const extractRemoveResult = context.__MN_COMMENT_MUTATIONS__.extractContentSelectionToChildNote(
  extractRemoveSource.noteId,
  { excerptSelected: true, commentIndices: [1] },
  "Extract and remove",
  true,
);
assert.strictEqual(extractRemoveResult.converted, true);
assert.strictEqual(extractRemoveResult.actionCompleted, true);
assert.notStrictEqual(extractRemoveResult.snapshot.noteId, extractRemoveSource.noteId);
assert.deepStrictEqual(
  Array.from(extractRemoveResult.snapshot.comments, (comment) => comment.text),
  ["keep source"],
  "remove-original extraction must delete the mapped excerpt and comment from the replacement source card",
);

const mappingFailureSource = createActionSource(11, {
  excerptText: "mapping excerpt",
  comments: [
    { type: "TextNote", text: "first mapping comment" },
    { type: "TextNote", text: "second mapping comment" },
  ],
});
targetMergeHook = (target) => {
  const firstComment = target.comments[1];
  target.comments[1] = target.comments[2];
  target.comments[2] = firstComment;
};
const mappingFailureResult = context.__MN_COMMENT_MUTATIONS__.moveContentSelection(
  mappingFailureSource.noteId,
  { excerptSelected: true, commentIndices: [0] },
  3,
);
targetMergeHook = null;
assert.strictEqual(mappingFailureResult.converted, true);
assert.strictEqual(mappingFailureResult.convertedNoteMap[mappingFailureResult.sourceNoteId], mappingFailureResult.noteId, "partial conversion must preserve the replacement ID");
assert.strictEqual(mappingFailureResult.actionCompleted, false);
assert.deepStrictEqual(Array.from(mappingFailureResult.mappedIndices), []);
assert.match(mappingFailureResult.statusMessage, /后续操作已停止/);
assert.match(mappingFailureResult.error, /未保持在/);
assert.deepStrictEqual(
  Array.from(mappingFailureResult.snapshot.comments, (comment) => comment.text),
  ["mapping excerpt", "second mapping comment", "first mapping comment"],
  "mapping failure must return the converted snapshot without replaying the move",
);

const linkedText = linked.comments.map((comment) => String(comment.text || "")).join("\n");
assert(!linkedText.includes(noteUrl(ids.source)));
assert(linkedText.includes(noteUrl(imageTarget.noteId)));

const updateSource = addNoteMethods({
  noteId: "AAAAAAAA-0000-0000-0000-000000000001",
  noteTitle: "Update source",
  comments: [{ type: "TextNote", text: "marginnote4app://note/AAAAAAAA-0000-0000-0000-000000000002" }],
});
const oldLinkTarget = addNoteMethods({
  noteId: "AAAAAAAA-0000-0000-0000-000000000002",
  noteTitle: "Old target",
  comments: [{ type: "TextNote", text: noteUrl(updateSource.noteId) }],
});
const newLinkTarget = addNoteMethods({
  noteId: "AAAAAAAA-0000-0000-0000-000000000003",
  noteTitle: "New target",
  comments: [],
});
[updateSource, oldLinkTarget, newLinkTarget].forEach((note) => registry.set(note.noteId, note));
context.MNUtil.clipboardText = noteUrl(newLinkTarget.noteId);
const updateLinkSnapshot = context.__MN_COMMENT_MUTATIONS__.updateLinkCommentFromClipboard(updateSource.noteId, 0);
assert.strictEqual(updateLinkSnapshot.comments[0].linkedNoteId, newLinkTarget.noteId);
assert.strictEqual(oldLinkTarget.comments.length, 0, "old reverse link must be removed");
assert.strictEqual(newLinkTarget.comments.length, 1, "new reverse link must be created");
assert.strictEqual(newLinkTarget.comments[0].text, noteUrl(updateSource.noteId));

context.__MN_COMMENT_MUTATIONS__.focusLinkedNote(newLinkTarget.noteId, "mindmap", addonWindow);
context.__MN_COMMENT_MUTATIONS__.focusLinkedNote(newLinkTarget.noteId, "float", addonWindow);
assert.deepStrictEqual(mindMapFocusCalls, [newLinkTarget.noteId]);
assert.deepStrictEqual(floatMindMapFocusCalls, [newLinkTarget.noteId]);

const failingSource = addNoteMethods({
  noteId: "AAAAAAAA-AAAA-AAAA-AAAA-AAAAAAAAAAAA",
  noteTitle: "Failing excerpt",
  excerptType: "image",
  excerptPic: { selLst: [] },
  parentNote: {
    noteId: "BBBBBBBB-BBBB-BBBB-BBBB-BBBBBBBBBBBB",
    createChildNote() { throw new Error("create failed"); },
  },
});
registry.set(failingSource.parentNote.noteId, addNoteMethods(failingSource.parentNote));
const failureStats = context.__MN_COMMENT_MUTATIONS__.convertNotesToNoExcerptForNotes([
  failingSource,
  noExcerpt,
]);
assert.strictEqual(failureStats.failed, 1);
assert(hudMessages.some((message) => message.includes("失败 1 张")), "failed conversion must show a HUD");

let unidentifiedChild = null;
const unidentifiedParent = addNoteMethods({
  noteId: "CCCCCCCC-CCCC-CCCC-CCCC-CCCCCCCCCCCC",
  childNotes: [],
});
unidentifiedParent.createChildNote = function (config) {
  unidentifiedChild = addNoteMethods({
    noteTitle: config.title,
    parentNote: this,
  });
  this.childNotes.push(unidentifiedChild);
  return unidentifiedChild;
};
const unidentifiedSource = addNoteMethods({
  noteId: "DDDDDDDD-DDDD-DDDD-DDDD-DDDDDDDDDDDD",
  noteTitle: "Unidentified excerpt",
  excerptType: "image",
  excerptPic: { selLst: [] },
  parentNote: unidentifiedParent,
});
registry.set(unidentifiedParent.noteId, unidentifiedParent);
const unidentifiedStats = context.__MN_COMMENT_MUTATIONS__.convertNotesToNoExcerptForNotes([
  unidentifiedSource,
], { allowSingle: true });
assert.strictEqual(unidentifiedStats.failed, 1, "conversion must fail when child creation returns no noteId");
assert.strictEqual(unidentifiedChild.parentNote, null, "unidentified child must be detached before failure returns");

assert(batchActionsSource.includes('"runBatchConvertToNoExcerpt:"'));
assert(addonSource.includes("runBatchConvertToNoExcerpt: async function"));
assert(dynamicActionsSource.includes('__MN_COMMENT_WORKFLOW_MENU__.buildItems(addon, context, "single", "root")'));
const workflowContext = vm.createContext({});
vm.runInContext(fs.readFileSync(runtimePath("CommentWorkflowStore.js", sourceRoot), "utf8"), workflowContext);
assert(workflowContext.__MN_COMMENT_WORKFLOW_STORE__.templates().some((workflow) =>
  ["single", "both"].includes(workflow.scope) && workflow.steps.some((step) => step.actionId === "convertNotesToNoExcerpt")),
"single-card conversion must remain reachable through the editable default workflows");
assert(addonSource.includes("runSingleConvertToNoExcerpt: async function"));
assert(bridgeSource.includes("updateLinkCommentFromClipboard"));
assert(bridgeSource.includes("mergeCommentsToExcerpt"));
assert(webAppSource.includes('checkboxLabel: !canMergeToExcerpt || forceMergeToExcerpt ? "合并到摘录" : "合并到摘录（更改后将记住这项选择）"'));
assert(webAppSource.includes('runCommand("mergeCommentsToExcerpt"'));
assert(webAppSource.includes("selectedComments.length >= (excerptSelected ? 1 : 2)"));
assert(webAppSource.includes("const canMergeToExcerpt = selectedCommentsCanMergeToExcerpt"));
assert(webAppSource.includes("mergeToExcerptDefault"));
assert(webAppSource.includes('persistActionButtonSetting('));
assert(webAppSource.includes('(changes) => MNBridge.send("updateActionButtonSettings", changes)'));
assert(webAppSource.includes('"mergeToExcerptDefault"'));
assert(webAppSource.includes('() => MNBridge.send("getActionButtonSettings")'), 'default merge persistence must verify the Native readback rather than assuming success');
assert(webAppSource.includes('onLocateLink={locateMarkdownHref}'));
assert(webAppSource.includes('markdownLocateRef.current({ url }, "mindmap")'));
assert(webAppSource.includes('runCommand("updateLinkCommentFromClipboard"'));

console.log("batch no-excerpt conversion tests passed");

// Converting the edited card must update its pinned session before the next button request.
vm.runInContext(fs.readFileSync(runtimePath('ExternalCardEditor.js', sourceRoot), 'utf8'), context);
vm.runInContext(bridgeSource, context);
const editorApi = context.__MN_CARD_EDITOR_MNCommentManagerAddon;
const commands = context.__MN_WEB_BRIDGE_COMMANDS_MNCommentManagerAddon.commands;
const editor = {};
const otherEditor = { externalCardEditorSession: { noteId: ids.linked } };
const closedEditor = {};
const editorAddon = { webController: editor };
editorApi.register(editorAddon);
editorApi.register({ webController: otherEditor });
editorApi.register({ webController: closedEditor });
for (const [index, command] of [
  'moveContentSelection', 'deleteContentSelection', 'mergeContentSelection',
  'mergeCommentsToExcerpt', 'extractContentSelectionToChildNote',
].entries()) {
  const source = createActionSource(100 + index, {
    excerptType: command === 'mergeContentSelection' ? 'text' : 'image',
    excerptText: 'original excerpt', excerptPic: command === 'mergeContentSelection' ? null : { paint: 'test-excerpt' },
    comments: [{ type: 'TextNote', text: 'selected' }, { type: 'TextNote', text: 'keep' }],
  });
  editor.externalCardEditorSession = { noteId: source.noteId, requestId: 'conversion-' + index };
  const payload = { noteId: source.noteId, selection: { excerptSelected: true, commentIndices: [0] }, targetIndex: 3, text: 'merged', title: 'Child', removeOriginal: true };
  editorApi.validateCommand(editor, command, payload);
  const result = commands[command]({ controller: editor }, payload);
  assert.strictEqual(result.converted, true, command + ' must exercise a real card replacement');
  assert.notStrictEqual(result.noteId, source.noteId);
  assert.strictEqual(editor.externalCardEditorSession.noteId, result.noteId, command + ' must retain the replacement editing target');
  assert.strictEqual(editor.externalCardEditorSession.requestId, 'conversion-' + index);
  assert.strictEqual(commands.refreshCurrentNote({ controller: editor }).noteId, result.noteId);
  assert.doesNotThrow(() => editorApi.validateCommand(editor, 'editCommentText', { noteId: result.noteId }));
  assert.throws(() => editorApi.validateCommand(editor, 'editCommentText', { noteId: source.noteId }), error => error.code === 'TARGET_CHANGED');
  const comment = result.snapshot.comments.find(item => item.capabilities.canCopyText && item.text);
  assert(comment, command + ' must leave copyable content for the next request');
  editorApi.validateCommand(editor, 'copyContentText', { noteId: result.noteId });
  assert(commands.copyContentText({}, { noteId: result.noteId, selection: { commentIndices: [comment.index] } }).copiedCount > 0);
  assert.strictEqual(otherEditor.externalCardEditorSession.noteId, ids.linked);
  assert.strictEqual(closedEditor.externalCardEditorSession, undefined);
}
const partialSource = createActionSource(110, {
  excerptText: 'partial', comments: [{ type: 'TextNote', text: 'first' }, { type: 'TextNote', text: 'second' }],
});
editor.externalCardEditorSession = { noteId: partialSource.noteId };
targetMergeHook = target => { [target.comments[1], target.comments[2]] = [target.comments[2], target.comments[1]]; };
const partial = commands.moveContentSelection({}, { noteId: partialSource.noteId, selection: { excerptSelected: true, commentIndices: [0] }, targetIndex: 3 });
targetMergeHook = null;
assert.strictEqual(partial.actionCompleted, false);
assert.strictEqual(editorApi.getSnapshot(editor).noteId, partial.noteId, 'a completed conversion must be retained even if the subsequent action stops');
const noOpSource = createActionSource(111, { excerptText: 'only excerpt' });
editor.externalCardEditorSession = { noteId: noOpSource.noteId };
assert.throws(() => commands.moveContentSelection({}, {
  noteId: noOpSource.noteId, selection: { excerptSelected: true, commentIndices: [] }, targetIndex: 2,
}), /当前位置相同/);
assert.strictEqual(editorApi.getSnapshot(editor).noteId, noOpSource.noteId, 'preflight rejection must not switch the target');
editorApi.unregister(editorAddon);
assert.strictEqual(editor.externalCardEditorSession, null);
console.log('pinned editor conversion, subsequent buttons, partial failure and unrelated sessions passed');

// Model the Native database history, without rewinding the JavaScript editor session.
function captureNativeState() {
  return [...registry].map(([id, note]) => [id, note, {
    noteTitle: note.noteTitle, title: note.title, excerptText: note.excerptText,
    excerptTextMarkdown: note.excerptTextMarkdown, groupNoteId: note.groupNoteId,
    parentNote: note.parentNote, childNotes: note.childNotes.slice(),
    comments: JSON.parse(JSON.stringify(note.comments)),
  }]);
}
function restoreNativeState(state) {
  registry.clear();
  state.forEach(([id, note, fields]) => {
    Object.assign(note, fields, { childNotes: fields.childNotes.slice(), comments: JSON.parse(JSON.stringify(fields.comments)) });
    registry.set(id, note);
  });
}
editorApi.register(editorAddon);
const historySource = createActionSource(120, {
  excerptText: 'history excerpt', comments: [{ type: 'TextNote', text: 'editable' }, { type: 'TextNote', text: 'keep' }],
});
editor.externalCardEditorSession = { noteId: historySource.noteId, language: 'zh-CN' };
const beforeConversion = captureNativeState();
const historyConverted = commands.moveContentSelection({}, {
  noteId: historySource.noteId, selection: { excerptSelected: true, commentIndices: [] }, targetIndex: 3,
});
const afterConversion = captureNativeState();
restoreNativeState(beforeConversion); // Undo conversion, keeping the JS session on the replacement ID.
assert.strictEqual(commands.refreshCurrentNote({ controller: editor }).noteId, historySource.noteId, 'undo must restore the original editing target');
for (let cycle = 0; cycle < 3; cycle += 1) {
  for (const [state, expectedId] of [[afterConversion, historyConverted.noteId], [beforeConversion, historySource.noteId]]) {
    restoreNativeState(state);
    const snapshot = commands.refreshCurrentNote({ controller: editor });
    assert.strictEqual(snapshot.noteId, expectedId, 'undo/redo must follow Native merge ownership');
    const index = snapshot.comments.find(item => item.capabilities.canEditText).index;
    const payload = { noteId: expectedId, index, text: 'edited-' + cycle, markdown: true };
    editorApi.validateCommand(editor, 'editCommentText', payload);
    const edited = commands.editCommentText({}, payload);
    assert.strictEqual(edited.noteId, expectedId);
    const copyPayload = { noteId: expectedId, selection: { commentIndices: [index] } };
    editorApi.validateCommand(editor, 'copyContentText', copyPayload);
    commands.copyContentText({}, copyPayload);
    assert.strictEqual(copiedTexts.at(-1), payload.text);
    assert.strictEqual(commands.refreshCurrentNote({ controller: editor }).noteId, expectedId);
  }
}
restoreNativeState(afterConversion);
assert.throws(() => editorApi.validateCommand(editor, 'editCommentText', { noteId: historySource.noteId }), error => error.code === 'TARGET_CHANGED', 'an old selection must request refresh instead of reporting an expired editor');
assert.throws(() => editorApi.validateCommand(editor, 'editCommentText', { noteId: ids.linked }), error => error.code === 'STALE_REQUEST', 'unrelated card writes remain blocked');
restoreNativeState(beforeConversion);
editorApi.clear(editor);
assert.strictEqual(editor.externalCardEditorSession, null);
console.log('pinned editor Native history simulation, repeated undo/redo, edit, copy and refresh passed');

for (const removeOriginal of [false, true]) {
  const note = createActionSource(removeOriginal ? 82 : 81, {
    excerptText: 'main excerpt must remain on source',
    comments: [
      { type: 'TextNote', text: 'keep original' },
      { type: 'TextNote', text: '**Markdown**', markdown: true },
      { type: 'LinkNote', noteid: mergedExcerptSourceId, q_hpic: { paint: 'selected-media', location: mergedLocation }, q_htext: 'image OCR' },
    ],
  });
  const result = context.__MN_COMMENT_MUTATIONS__.extractCommentsToChildNote(note.noteId, [1, 2], 'Comments only', removeOriginal);
  const child = registry.get(result.createdNoteId);
  assert.strictEqual(context.__MN_COMMENT_DATA__.getExcerptState(child).present, false);
  assert.strictEqual(note.excerptText, 'main excerpt must remain on source');
  assert.strictEqual(child.comments.length, 2); assert.strictEqual(child.comments[0].markdown, true);
  assert.strictEqual(child.comments[1].q_hpic.paint, 'selected-media');
  assert.deepStrictEqual(child.comments[1].q_hpic.location, mergedLocation);
  assert.strictEqual(child.parentNote, note);
  assert.strictEqual(note.comments.length, removeOriginal ? 1 : 3);
}
{
  const note = createActionSource(83, { excerptText: 'source excerpt', comments: [{ type: 'TextNote', text: 'original' }] });
  targetMergeHook = target => { target.comments[1].text = 'corrupted clone'; };
  assert.throws(() => context.__MN_COMMENT_MUTATIONS__.extractCommentsToChildNote(note.noteId, [0], '', true), /未保持|核对/);
  targetMergeHook = null;
  assert.strictEqual(note.comments[0].text, 'original'); assert.strictEqual(note.excerptText, 'source excerpt');
}
{
  const note = createActionSource(84, { comments: [{ type: 'TextNote', text: 'source' }] });
  note.clone = () => note;
  assert.throws(() => context.__MN_COMMENT_MUTATIONS__.extractCommentsToChildNote(note.noteId, [0], '', true), /独立副本/);
  assert.strictEqual(note.comments[0].text, 'source');
}
console.log('comment-only extraction, source excerpt preservation, media, Markdown, corrupt copies and alias refusal passed');

for (const removeOriginal of [false, true]) {
  const note = createActionSource(removeOriginal ? 142 : 140, {
    excerptText: 'source with descendants', comments: [{ type: 'TextNote', text: 'selected comment' }],
  });
  const existingChild = createActionSource(removeOriginal ? 143 : 141, { comments: [{ type: 'TextNote', text: 'existing child' }] });
  const grandchild = createActionSource(removeOriginal ? 145 : 144, { comments: [{ type: 'TextNote', text: 'existing grandchild' }] });
  note.addChild(existingChild); existingChild.addChild(grandchild);
  const beforeIds = new Set(registry.keys());
  const result = context.__MN_COMMENT_MUTATIONS__.extractCommentsToChildNote(note.noteId, [0], '', removeOriginal);
  const created = [...registry.values()].filter(item => !beforeIds.has(item.noteId));
  assert.strictEqual(created.length, 2, 'only the result and its merged backing record may remain; cloned descendants must not become orphans');
  assert.strictEqual(registry.get(existingChild.noteId), existingChild);
  assert.strictEqual(registry.get(grandchild.noteId), grandchild);
  assert.strictEqual(existingChild.parentNote, note); assert.strictEqual(grandchild.parentNote, existingChild);
  assert.strictEqual(existingChild.comments[0].text, 'existing child');
  assert.strictEqual(registry.get(result.createdNoteId).parentNote, note);
}
{
  const note = createActionSource(146, { comments: [{ type: 'TextNote', text: 'source' }] });
  const existingChild = createActionSource(147, { comments: [{ type: 'TextNote', text: 'must survive' }] });
  note.addChild(existingChild);
  const clone = note.clone;
  note.clone = function () { const copy = clone.call(this); copy.childNotes = [existingChild]; return copy; };
  assert.throws(() => context.__MN_COMMENT_MUTATIONS__.extractCommentsToChildNote(note.noteId, [0], '', true), /共用标识/);
  assert.strictEqual(registry.get(existingChild.noteId), existingChild);
  assert.strictEqual(existingChild.parentNote, note);
  assert.strictEqual(note.comments[0].text, 'source');
}
console.log('recursive clone cleanup, original descendants preserved and descendant alias refusal passed');

(async () => {
  assert.match(batchActionsSource, /convertNotesToNoExcerptForNotes\(context.notes, \{ notifyBatchFailure: true \}\)/);
  const convert = context.__MN_COMMENT_MUTATIONS__.convertNotesToNoExcerptForNotes;
  const batch = { notifyBatchFailure: true };
  const calls = [], removed = [];
  const ready = { webviewResponse: true, isWebViewDidFinishLoad: 1 };
  context.notificationUtils = { config: {}, notifyController: ready };
  context.subscriptionUtils = { addonConnected: true };
  let timeout;
  context.NSTimer = { scheduledTimerWithTimeInterval(seconds, repeat, callback) {
    assert.strictEqual(seconds, 2);
    assert.strictEqual(repeat, false);
    timeout = callback;
  } };
  const show = (...args) => { calls.push(args); return { success: true, id: "card" }; };
  const flush = () => new Promise(resolve => setImmediate(resolve));
  const source = suffix => createActionSource(suffix, { excerptText: "excerpt" });
  const failures = [failingSource, { ...failingSource, noteId: ids.audio + "-failed" }];
  hudMessages.length = 0;
  context.MNNotification = { warning: show, simple: () => { throw Error("unexpected simple"); } };
  const partial = convert([source(801), failingSource, noExcerpt], batch);
  assert.deepStrictEqual([partial.changed, partial.total, partial.failed, partial.noExcerpt, partial.errors.length], [1, 3, 1, 1, 1]);
  await flush();
  timeout();
  assert.deepStrictEqual(calls, [["转为非摘录版", "已完成 1/3 张，跳过 1 张，1 张失败，请先核对原卡", "MN Comment Manager"]]);
  context.MNNotification = { simple: show };
  assert.strictEqual(convert(failures, batch).failed, 2);
  await flush();
  timeout();
  assert.deepStrictEqual(calls[1], ["转为非摘录版", "已完成 0/2 张，2 张失败，请先核对原卡", "MN Comment Manager"]);
  assert.strictEqual(convert([source(802), source(803)], batch).changed, 2);
  assert.deepStrictEqual(hudMessages, []);

  async function expectHUD(options = batch) {
    timeout = null;
    assert.strictEqual(convert(failures, options).failed, 2);
    await flush();
    if (timeout) timeout();
    assert.deepStrictEqual(hudMessages.splice(0), ["转为非摘录版失败 2 张，已完成 0/2 张"]);
  }
  await expectHUD({}); // workflow or panel
  context.subscriptionUtils.addonConnected = "0";
  await expectHUD();
  context.subscriptionUtils.addonConnected = true;
  context.notificationUtils.notifyController = { ...ready, isWebViewDidFinishLoad: 0 };
  await expectHUD();
  context.notificationUtils.notifyController = ready;
  assert.strictEqual(calls.length, 2);
  for (const api of [undefined, {}, { warning() { throw Error("failed"); } },
    { warning: () => Promise.reject(Error("failed")) }, { warning: () => ({ success: false }) },
    { warning: () => ({ success: true }) }]) {
    context.MNNotification = api;
    await expectHUD();
  }
  let resolveLate;
  context.MNNotification = { warning: () => new Promise(resolve => { resolveLate = resolve; }),
    removeNotification: id => removed.push(id) };
  await expectHUD();
  resolveLate({ success: true, id: "late" });
  await flush();
  assert.deepStrictEqual(removed, ["late"]);
  assert.deepStrictEqual(hudMessages, []);
  console.log("native batch conversion notification and fallback tests passed");
})().catch(error => { console.error(error); process.exitCode = 1; });
