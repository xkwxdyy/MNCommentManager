const { runtimePath } = require("./support/runtime-paths");
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const runtime = process.argv[2] || path.join(__dirname, '..', 'src');
function fixture() {
  const jpeg = { base64Encoding: () => '/9j/4AAQSkZJRg==' };
  const png = { base64Encoding: () => 'iVBORw0KGgoAAAANSUhEUg==' };
  const note = { noteId: 'clipboard', comments: [
    { type: 'TextNote', text: 'A', mnCommentId: 'a' },
    { type: 'PaintNote', paint: 'jpeg' },
    { type: 'TextNote', text: 'B', mnCommentId: 'b' },
    { type: 'PaintNote', paint: 'png' },
  ] };
  const writes = [], lookedUp = [], detailed = [];
  const ctx = vm.createContext({ console, MNUtil: {
    copy: text => writes.push({ text }), copyImage: (data, uti) => writes.push({ data, uti }), showHUD() {},
    getMediaByHash(hash) { lookedUp.push(hash); return { jpeg, png }[hash]; },
  }, MNComment: { new(row, index) { detailed.push(index); return { detail: row }; } },
  __MN_NOTE_ACCESS_MNCommentManagerAddon: { byId: () => note, parentId: () => 'parent' } });
  for (const name of ['CommentModuleRules', 'CommentFoldState', 'CommentData', 'CommentMutations', 'WebBridgeCommands']) {
    vm.runInContext(fs.readFileSync(runtimePath(name + '.js', runtime), 'utf8'), ctx);
  }
  const rules = ctx.__MN_COMMENT_MODULE_RULES__;
  const commands = ctx.__MN_WEB_BRIDGE_COMMANDS_MNCommentManagerAddon.commands;
  const snapshot = () => ctx.__MN_COMMENT_DATA__.getNoteSnapshot(note);
  function payload(indices, excerptSelected = false) {
    const value = snapshot();
    const rows = value.comments.filter(row => indices.includes(row.index));
    return { noteId: note.noteId, selection: { commentIndices: indices, excerptSelected },
      expectedSelection: rules.structureSignature(rows),
      ...(excerptSelected ? { expectedExcerpt: rules.excerptMoveSignature(value.excerpt) } : {}),
    };
  }
  return { note, jpeg, png, writes, lookedUp, detailed, commands, payload, snapshot };
}

test('a selected image excerpt can supply both its original text and the image', () => {
  const f = fixture();
  Object.assign(f.note, { excerptType: 'image', excerptPic: { paint: 'png' }, excerptPicData: f.png, excerptText: '图中原文' });
  assert.equal(f.snapshot().excerpt.capabilities.canCopyText, true);
  assert.equal(f.snapshot().excerpt.imageMimeType, 'image/png');
  const result = f.commands.copyContentText({}, f.payload([0, 1], true));
  assert.deepEqual(f.writes, [{text:'图中原文\n\nA'}]);
  assert.equal(result.copiedCount, 2);
  assert.equal(result.skippedCount, 1);
  f.commands.copyContentImage({}, f.payload([], true));
  assert.deepEqual(f.writes[1], { data: f.png, uti: 'public.png' });
});

test('stale row, media and excerpt requests leave the clipboard alone', () => {
  for (const [command, index, edit] of [
    ['copyContentText', 0, f => { f.note.comments[0].mnCommentId = 'replacement'; }],
    ['copyContentImage', 1, f => { f.note.comments[1].paint = 'png'; }],
    ['copyContentText', 2, f => { f.note.comments.length = 1; }],
    ['copyContentText', null, f => { f.note.excerptText = '替换后的摘录'; }],
  ]) {
    const f = fixture();
    f.note.excerptText = '原摘录';
    const request = f.payload(index === null ? [] : [index], index === null);
    edit(f);
    assert.throws(() => f.commands[command]({}, request), e => e.code === 'COMMENT_CHANGED');
    assert.equal(f.writes.length, 0);
  }
});

test('invalid and mixed positions never write a different item', () => {
  const f = fixture();
  for (const invalid of [1.8, '1x', -1, null, 99]) {
    assert.throws(() => f.commands.copyContentText({}, { noteId: 'clipboard', selection: { commentIndices: [0, invalid] } }));
    assert.throws(() => f.commands.copyCommentImage({}, { noteId: 'clipboard', index: invalid }));
  }
  assert.equal(f.writes.length, 0);
});

test('only selected rows are inspected; unrelated edits do not invalidate the selection', () => {
  const f = fixture(), request = f.payload([0, 2]);
  f.detailed.length = f.lookedUp.length = 0;
  f.note.comments[3].paint = 'changed-unselected';
  assert.equal(f.commands.copyContentText({}, request).copiedCount, 2);
  assert.deepEqual(f.writes, [{ text:'A\n\nB' }]);
  assert.deepEqual(f.detailed, [0, 2]);
  assert.deepEqual(f.lookedUp, []);
});

test('PNG and JPEG are sent with matching types and a single selected media lookup', () => {
  const f = fixture();
  for (const [index, key, uti] of [[1,'jpeg','public.jpeg'],[3,'png','public.png']]) {
    const request = f.payload([index]);
    f.detailed.length = f.lookedUp.length = 0;
    f.commands.copyContentImage({}, request);
    assert.deepEqual(f.writes.at(-1), { data:f[key], uti });
    assert.deepEqual(f.lookedUp, [key]);
    assert.deepEqual(f.detailed, [index]);
  }
});
