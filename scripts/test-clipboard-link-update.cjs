const { runtimePath } = require("./support/runtime-paths");
const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const runtime = process.argv[2] || path.join(__dirname, '../src');
const [sourceId, oldId, newId] = ['1', '2', '3'].map(c => [8,4,4,4,12].map(n => c.repeat(n)).join('-'));
const url = id => 'marginnote4app://note/' + id;
const text = value => ({ type: 'TextNote', text: value });
const link = id => text(url(id));

function setup(sourceRows = [link(oldId)], oldRows = [link(sourceId)], newRows = []) {
  const util = { clipboardText: url(newId), showHUD() {} };
  const undo = { run(_label, _options, fn) { return fn(); } };
  function note(noteId, storage) {
    // Native comments can be bridged as fresh dictionaries on every read.
    return { noteId, storage, get comments() { return storage.map(row => ({ ...row })); },
      appendTextComment(value) { storage.push(text(value)); },
      appendMarkdownComment(value) { storage.push({ ...text(value), markdown: true }); },
      appendNoteLink(target) { storage.push(link(target.noteId)); },
      setCommentField(i, field, fieldLabel) { Object.assign(storage[i], {field, fieldLabel}); },
      removeCommentByIndex(i) { storage.splice(i, 1); },
      moveComment(i, j) { storage.splice(j, 0, storage.splice(i, 1)[0]); },
    };
  }
  const source = note(sourceId, sourceRows), old = note(oldId, oldRows), next = note(newId, newRows);
  const notes = new Map([source, old, next].map(n => [n.noteId, n]));
  const ctx = vm.createContext({ MNUtil: util, console: { log() {} }, __MN_UNDO_GROUPING_MNCommentManagerAddon: undo,
    __MN_NOTE_ACCESS_MNCommentManagerAddon: { byId: id => notes.get(id), parentId: () => '' } });
  for (const name of ['CommentModuleRules', 'CommentFoldState', 'CommentData', 'RichCommentLifecycle', 'CommentMutations', 'WebBridgeCommands']) {
    vm.runInContext(fs.readFileSync(runtimePath(name + '.js', runtime), 'utf8'), ctx);
  }
  const data = ctx.__MN_COMMENT_DATA__;
  const snapshot = () => data.getNoteSnapshot(source);
  const selection = () => ctx.__MN_COMMENT_MODULE_RULES__.structureSignature([snapshot().comments[0]]);
  const update = (expectedSelection = selection(), index = 0) => ctx.__MN_WEB_BRIDGE_COMMANDS_MNCommentManagerAddon.commands.updateLinkCommentFromClipboard({}, {noteId: sourceId, commentIndex: index, expectedSelection});
  return {source, old, next, util, undo, update, snapshot, selection};
}

test('persists the new source URL with Markdown and field metadata and preserves unrelated target rows', () => {
  const original = { ...link(oldId), markdown: true, field: '资料', fieldLabel: true };
  const protectedRows = [text(url(sourceId) + '/summary?mode=1'), {type:'HtmlNote',text:url(sourceId)}, text(url(sourceId) + '?p=1\n说明')];
  const t = setup([original, text('尾行')], [link(sourceId), ...protectedRows], [text(url(sourceId) + '/summary/0')]);
  const result = t.update();
  assert.equal(result.comments[0].linkedNoteId, newId);
  assert.deepEqual(t.source.comments, [{...original, text:url(newId)}, text('尾行')]);
  assert.deepEqual(t.old.comments, protectedRows);
  assert.deepEqual(t.next.comments, [text(url(sourceId) + '/summary/0'), link(sourceId)]);
});

test('a second forward link keeps its backlink and the new target gets only one', () => {
  const t = setup([link(oldId), link(oldId)], [link(sourceId)], [link(sourceId)]);
  t.update();
  assert.deepEqual(t.old.comments, [link(sourceId)]);
  assert.deepEqual(t.next.comments, [link(sourceId)]);
});

test('updating a self link never deletes the selected row or a sibling self link', () => {
  const t = setup([link(sourceId), link(sourceId)], []);
  t.update(); assert.deepEqual(t.source.comments, [link(newId),link(sourceId)]);
  assert.deepEqual(t.next.comments, []);
});

test('changing a bidirectional link to this card does not append an extra self link', () => {
  const t = setup(); t.util.clipboardText = url(sourceId);
  t.update(); assert.deepEqual(t.source.comments, [link(sourceId)]); assert.deepEqual(t.old.comments, []);
});

test('a summary row updates as a single forward link', () => {
  const t = setup([text(url(oldId) + '/summary?view=1')]); t.update();
  assert.deepEqual(t.source.comments, [link(newId)]); assert.deepEqual(t.old.comments, [link(sourceId)]);
  assert.deepEqual(t.next.comments, []);
});

test('rejects a URL followed by prose and malformed indices', () => {
  const t = setup(); t.util.clipboardText = url(newId) + '?mode=1\n剪贴板说明';
  assert.throws(() => t.update()); t.util.clipboardText = url(newId);
  assert.throws(() => t.update(t.selection(), '0tail')); assert.deepEqual(t.old.comments, [link(sourceId)]);
});

test('a field change at undo entry invalidates the clicked row', () => {
  const t = setup(); const expected = t.selection();
  t.undo.run = (_label, _opts, fn) => {t.source.setCommentField(0, '其他', true); return fn();};
  assert.throws(() => t.update(expected), e => e.code === 'COMMENT_CHANGED');
  assert.deepEqual(t.old.comments, [link(sourceId)]); assert.deepEqual(t.next.comments, []);
});

test('silent reverse append refusal leaves the original link pair retryable', () => {
  const t = setup(); const append = t.next.appendNoteLink; t.next.appendNoteLink = () => {};
  assert.throws(() => t.update()); assert.deepEqual(t.source.comments, [link(oldId)]);
  assert.deepEqual(t.old.comments, [link(sourceId)]); t.next.appendNoteLink = append;
  t.update(); assert.deepEqual(t.next.comments, [link(sourceId)]);
});

test('rejected source rewrite cleans up only the newly staged backlink', () => {
  const t = setup(); t.source.appendTextComment = () => {};
  assert.throws(() => t.update()); assert.deepEqual(t.source.comments, [link(oldId)]);
  assert.deepEqual(t.old.comments, [link(sourceId)]); assert.deepEqual(t.next.comments, []);
});

test('old target refusing removal restores the source and only its newly created backlink', () => {
  const t = setup(); const remove = t.old.removeCommentByIndex; t.old.removeCommentByIndex = () => {};
  assert.throws(() => t.update(), /源链接已保留/);
  assert.deepEqual(t.source.comments, [link(oldId)]); assert.deepEqual(t.old.comments, [link(sourceId)]);
  assert.deepEqual(t.next.comments, []); t.old.removeCommentByIndex = remove;
  t.update(); assert.deepEqual(t.old.comments, []); assert.deepEqual(t.next.comments, [link(sourceId)]);
});

test('a completed append or removal followed by a host exception is counted once', () => {
  const t = setup();
  t.next.appendNoteLink = function (target) { this.storage.push(link(target.noteId)); throw Error('after append'); };
  t.old.removeCommentByIndex = function (i) { this.storage.splice(i, 1); throw Error('after removal'); };
  t.update(); assert.deepEqual(t.source.comments, [link(newId)]); assert.deepEqual(t.next.comments, [link(sourceId)]);
  assert.deepEqual(t.old.comments, []);
});
