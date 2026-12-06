const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const registry = {};
function note(id, comments) {
  const value = {
    noteId: id,
    notebookId: "topic-1",
    comments: comments.map((text) => ({ type: "TextNote", text, markdown: /\[[^\]]+\]\(/.test(text) })),
    refresh() {},
    sortCommentsByNewIndices(order) {
      const original = this.comments.slice();
      order.forEach((destination, index) => { this.comments[destination] = original[index]; });
    },
    setCommentField(index, field, label) { Object.assign(this.comments[index], { field, fieldLabel: label }); },
    removeCommentByIndex(index) { this.comments.splice(index, 1); },
    appendTextComment(text) { this.comments.push({ type: "TextNote", text }); },
    appendMarkdownComment(text) { this.comments.push({ type: "TextNote", text, markdown: true }); },
    moveComment(from, to) { const item = this.comments.splice(from, 1)[0]; this.comments.splice(to, 0, item); },
  };
  registry[id] = value;
  return value;
}
const validId = "11111111-1111-4111-8111-111111111111";
const missingId = "22222222-2222-4222-8222-222222222222";
const errorId = "33333333-3333-4333-8333-333333333333";
const current = note("current", [
  `marginnote4app://note/${missingId}`,
  `marginnote4app://note/${validId}`,
  `marginnote4app://note/${missingId}/summary/abc`,
  `[保留文字](marginnote4app://note/${missingId}) and [有效](marginnote4app://note/${validId})`,
  "`[代码](marginnote4app://note/22222222-2222-4222-8222-222222222222)`",
  "~~~\n[围栏代码](marginnote4app://note/22222222-2222-4222-8222-222222222222)\n~~~",
]);
registry[validId] = note(validId, []);

const context = {
  console,
  Database: { sharedInstance() { return { getNoteById(id) { if (id === errorId) throw new Error("database unavailable"); return registry[id] || undefined; } }; } },
  MNNote: { new(id) { return registry[id] || null; }, getFocusNote() { return current; } },
  MNUtil: { currentNotebookId: "topic-1", refreshAfterDBChanged() {}, showHUD() {} },
  __MN_UNDO_GROUPING_MNCommentManagerAddon: { run(_name, _options, callback) { return callback(); } },
};
vm.createContext(context);
const root = path.join(__dirname, "..");
vm.runInContext(fs.readFileSync(path.join(root, "src", "CommentFoldState.js"), "utf8"), context);
vm.runInContext(fs.readFileSync(path.join(root, "src", "CommentData.js"), "utf8"), context);
vm.runInContext(fs.readFileSync(path.join(root, "src", "CommentMutations.js"), "utf8"), context);

for (const name of ["CommentMarkdown", "RichCommentLifecycle"]) {
  vm.runInContext(fs.readFileSync(path.join(root, "src", name + ".js"), "utf8"), context);
}
const mutations = context.__MN_COMMENT_MUTATIONS__;
const preview = mutations.previewInvalidLinkCleanupForNotes([current], { allowSingle: true, mode: "all" });
assert.strictEqual(preview.removableCardLinks, 1);
assert.strictEqual(preview.removableMarkdownLinks, 1);
assert.strictEqual(preview.affectedCards, 1);
const result = mutations.clearInvalidLinksForNotes([current], { allowSingle: true, mode: "all", expectedSignature: preview.signature });
assert.strictEqual(result.removedCardLinks, 1);
assert.strictEqual(result.removedMarkdownLinks, 1);
assert.strictEqual(current.comments.length, 5);
assert.strictEqual(current.comments.some((comment) => comment.text.includes("保留文字") && comment.text.includes("有效")), true);
assert.strictEqual(current.comments.some((comment) => comment.text.includes("`[代码]")), true);
assert.strictEqual(current.comments.some((comment) => comment.text.includes("围栏代码")), true);
assert.throws(() => mutations.clearInvalidLinksForNotes([current], { allowSingle: true, mode: "all", expectedSignature: preview.signature }), /链接内容已变化/);

for (const mode of ['markdown','all']) {
  const sample=note('empty-'+mode,[
    '- []()', '- [ ]( )', '保留正文\n- []()\n继续正文', '行内 []() 正文',
    '`- []()`', '```markdown\n- []()\n```', '~~~\n- []()\n~~~',
    '![ ]()', '\\[]()', '- [有效](https://example.com)', '- [待填写]()',
    `marginnote4app://note/${missingId}`, `- []()\n- [失效](marginnote4app://note/${missingId})`,
  ]);
  const p=mutations.previewInvalidLinkCleanupForNotes([sample],{allowSingle:true,mode});
  assert.strictEqual(p.removableMarkdownLinks,6);
  const r=mutations.clearInvalidLinksForNotes([sample],{allowSingle:true,mode,expectedSignature:p.signature});
  assert.strictEqual(r.failed,0);assert.strictEqual(r.removedMarkdownLinks,6);
  const contents=sample.comments.map(c=>c.text);
  assert.ok(!contents.includes('- []()'));assert.ok(!contents.includes('- [ ]( )'));
  assert.ok(contents.includes('保留正文\n继续正文'));assert.ok(contents.includes('行内  正文'));
  assert.ok(contents.includes('`- []()`'));assert.ok(contents.includes('```markdown\n- []()\n```'));
  assert.ok(contents.includes('~~~\n- []()\n~~~'));assert.ok(contents.includes('![ ]()'));
  assert.ok(contents.includes('\\[]()'));assert.ok(contents.includes('- [待填写]()'));
  assert.ok(contents.includes('- [有效](https://example.com)'));assert.ok(contents.includes('- 失效'));
  assert.strictEqual(mutations.previewInvalidLinkCleanupForNotes([sample],{allowSingle:true,mode}).removableMarkdownLinks,0);
}
const cardOnly=note('card-only',['- []()']);
assert.strictEqual(mutations.previewInvalidLinkCleanupForNotes([cardOnly],{allowSingle:true,mode:'card'}).removableMarkdownLinks,0);

const url = 'marginnote4app://note/' + missingId;
const options = { allowSingle: true, mode: 'all' };
function scan(card) { return mutations.previewInvalidLinkCleanupForNotes([card], options); }
function clean(card, preview = scan(card)) {
  return mutations.clearInvalidLinksForNotes([card], { ...options, expectedSignature: preview.signature });
}
const cases = {
  lookup() {
    const card = note('unavailable', [url, '[卡](' + url + ')']);
    const original = context.Database;
    for (const unavailable of [null, {}]) {
      context.Database = { sharedInstance: () => unavailable };
      const preview = scan(card);
      assert.deepStrictEqual([preview.removableCardLinks, preview.removableMarkdownLinks, preview.failed], [0, 0, 2]);
      assert.strictEqual(clean(card, preview).changed, 0);
      assert.strictEqual(card.comments.length, 2);
    }
    context.Database = original;
  },
  signature() {
    const card = note('changed-target', [url]);
    const preview = scan(card);
    card.comments[0].text = url.replace(missingId, '44444444-4444-4444-8444-444444444444');
    assert.throws(() => clean(card, preview), /重新预览/);
    const inline = note('changed-label', ['[旧](' + url + ')']);
    const old = scan(inline);
    inline.comments[0].text = '[新](' + url + ')';
    assert.throws(() => clean(inline, old), /重新预览/);
  },
  syntax() {
    const inline = '[示例](' + url + ')';
    const literals = ['``' + inline + '``', '\\' + inline, '    - []()', '> ~~~\n> - []()\n> ~~~',
      '````js\n```\n' + inline + '\n````', '![图](' + url + ')', '$ []() $', '<code>[]()</code>', '[outer []()](https://example.com)', '![图 []()](image.png)'];
    const card = note('literal', [...literals, '正文 ` ' + inline, '``[]()`` 正文 []()', '> - []()']);
    const preview = scan(card);
    assert.strictEqual(preview.removableMarkdownLinks, 3);
    assert.strictEqual(clean(card, preview).failed, 0);
    assert.deepStrictEqual(card.comments.slice(0, literals.length).map(c => c.text), literals);
    assert.ok(card.comments.some(c => c.text === '正文 ` 示例'));
    assert.ok(card.comments.some(c => c.text === '``[]()`` 正文 '));
  },
  nontext() {
    const card = note('attachments', []);
    card.comments = [{ type: 'HtmlNote', text: '- []()', html: '<b>格式</b>' },
      { type: 'PaintNote', text: '- []()' },
      { type: 'LinkNote', q_htext: '- []()', q_hpic: { paint: '保留图片' } }];
    assert.strictEqual(scan(card).removableMarkdownLinks, 0);
    assert.strictEqual(clean(card).changed, 0);
    assert.strictEqual(card.comments.length, 3);
  },
  replacement() {
    const card = note('write', ['前', '正文 []()', '后']);
    Object.assign(card.comments[1], { field: '要点', fieldLabel: true });
    const preview = scan(card);
    const append = card.appendTextComment;
    card.appendTextComment = () => { throw Error('宿主拒绝写入'); };
    const failed = clean(card, preview);
    assert.strictEqual(failed.failed, 1);
    assert.strictEqual(failed.removedMarkdownLinks, 0);
    assert.deepStrictEqual(card.comments.map(c => c.text), ['前', '正文 []()', '后']);
    card.appendTextComment = append;
    assert.strictEqual(clean(card, preview).removedMarkdownLinks, 1);
    assert.deepStrictEqual([card.comments[1].text, card.comments[1].field, card.comments[1].fieldLabel], ['正文 ', '要点', true]);
  },
  refreshLookup() {
    const missing = '55555555-5555-4555-8555-555555555555';
    const card = note('restored-target', ['marginnote4app://note/' + missing]);
    const preview = scan(card);
    registry[missing] = note(missing, []);
    assert.throws(() => clean(card, preview), /重新预览/);
    assert.strictEqual(card.comments.length, 1);
    const uncertain = note('database-error', ['marginnote4app://note/' + errorId]);
    assert.deepStrictEqual([scan(uncertain).failed, scan(uncertain).removableCardLinks], [1, 0]);
    const prose = note('mixed-content', [url + '?page=3\n保留正文', url + '/summary?x=1']);
    assert.strictEqual(scan(prose).removableCardLinks, 0);
    assert.throws(() => mutations.clearInvalidLinksForNotes([card], options), /重新预览/);
  },
  nativeNoop() {
    const card = note('noop', ['首条', '正文 []()', '末条']);
    const original = JSON.stringify(card.comments);
    const preview = scan(card);
    card.sortCommentsByNewIndices = () => {};
    assert.strictEqual(clean(card, preview).failed, 1);
    assert.strictEqual(JSON.stringify(card.comments), original);
    const authored = note('author', ['正文 []()']);
    authored.comments[0].author = '原作者';
    assert.strictEqual(clean(authored).failed, 1);
    assert.deepStrictEqual([authored.comments.length, authored.comments[0].text, authored.comments[0].author], [1, '正文 []()', '原作者']);
    authored.appendTextComment = function(text) { this.comments.push({ type: 'TextNote', text, author: '原作者' }); };
    assert.strictEqual(clean(authored).removedMarkdownLinks, 1);
    assert.strictEqual(authored.comments[0].author, '原作者');
  },
  partial() {
    const card = note('partial', [url, '- []()', '保留']);
    const remove = card.removeCommentByIndex;
    card.removeCommentByIndex = function(index) { if (index === 1) remove.call(this, index); };
    const result = clean(card);
    assert.deepStrictEqual([result.changed, result.failed, result.removedMarkdownLinks, result.removedCardLinks], [1, 1, 1, 0]);
    assert.deepStrictEqual(card.comments.map(c => c.text), [url, '保留']);
    assert.match(result.statusMessage, /失败|未完成/);
  },
};
for (const run of process.argv[2] ? [cases[process.argv[2]]] : Object.values(cases)) run();
console.log("invalid link cleanup tests passed");
