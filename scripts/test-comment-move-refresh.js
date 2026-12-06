const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

function runScenario(command, useApplicationFallback = false) {
  const events = [];
  const note = {
    noteId: "NOTE-1",
    notebookId: "NOTEBOOK-1",
    comments: [
      { type: "TextNote", text: "first" },
      { type: "TextNote", text: "second" },
      { type: "TextNote", text: "third" },
    ],
    moveComment(fromIndex, toIndex, refresh) {
      events.push(`move:${fromIndex}:${toIndex}:${refresh}`);
      const [comment] = this.comments.splice(fromIndex, 1);
      this.comments.splice(toIndex, 0, comment);
    },
    removeCommentByIndex(index) {
      events.push(`remove:${index}`);
      this.comments.splice(index, 1);
    },
    refresh() {
      events.push("note-refresh");
    },
  };

  const mnUtil = {
    currentNotebookId: "CURRENT-NOTEBOOK",
    showHUD(message) {
      events.push(`hud:${message}`);
    },
  };
  if (!useApplicationFallback) {
    mnUtil.refreshAfterDBChanged = function (notebookId) {
      events.push(`mnutil-db-refresh:${notebookId}`);
    };
  }

  const context = vm.createContext({
    console,
    MNUtil: mnUtil,
    Application: useApplicationFallback ? {
      sharedInstance() {
        return {
          refreshAfterDBChanged(notebookId) {
            events.push(`application-db-refresh:${notebookId}`);
          },
        };
      },
    } : undefined,
    __MN_UNDO_GROUPING_MNCommentManagerAddon: {
      run(actionName, options, block) {
        const anchor = options.note || (Array.isArray(options.notes) ? options.notes[0] : null);
        events.push(`undo-start:${actionName}:${anchor && anchor.noteId}`);
        block();
        events.push(`undo-end:${actionName}`);
      },
    },
    __MN_COMMENT_DATA__: {
      getWrappedNoteById(noteId) {
        return noteId === note.noteId ? note : null;
      },
      getNoteSnapshot(target) {
        return {
          noteId: target.noteId,
          excerpt: { present: false },
          comments: target.comments.map((comment, index) => ({
            index,
            type: "textComment",
            text: comment.text,
            capabilities: { canMove: true, canDelete: true },
          })),
        };
      },
    },
  });
  const source = fs.readFileSync(path.join(__dirname, "../src/CommentMutations.js"), "utf8");
  vm.runInContext(source, context, { filename: "CommentMutations.js" });

  if (command === "moveComments") {
    context.__MN_COMMENT_MUTATIONS__.moveComments("NOTE-1", [1], 0);
  } else if (command === "deleteComments") {
    context.__MN_COMMENT_MUTATIONS__.deleteComments("NOTE-1", [1]);
  } else if (command === "clearAllCommentsForNotes") {
    context.__MN_COMMENT_MUTATIONS__.clearAllCommentsForNotes([note], { allowSingle: true });
  } else if (command === "moveContentSelection") {
    context.__MN_COMMENT_MUTATIONS__.moveContentSelection(
      "NOTE-1",
      { excerptSelected: false, commentIndices: [1] },
      0,
    );
  } else {
    context.__MN_COMMENT_MUTATIONS__.deleteContentSelection(
      "NOTE-1",
      { excerptSelected: false, commentIndices: [1] },
    );
  }
  return { events, note };
}

function runBidirectionalDeleteScenario() {
  const events = [];
  const sourceId = "11111111-1111-1111-1111-111111111111";
  const targetId = "22222222-2222-2222-2222-222222222222";
  const source = {
    noteId: sourceId,
    notebookId: "NOTEBOOK-SOURCE",
    comments: [
      { type: "TextNote", text: "keep" },
      { type: "TextNote", text: `marginnote4app://note/${targetId}` },
    ],
    removeCommentByIndex(index) {
      events.push(`remove-source:${index}`);
      this.comments.splice(index, 1);
    },
    refresh() {
      events.push("note-refresh-source");
    },
  };
  const target = {
    noteId: targetId,
    notebookId: "NOTEBOOK-TARGET",
    comments: [{ type: "TextNote", text: `marginnote4app://note/${sourceId}` }],
    removeCommentByIndex(index) {
      events.push(`remove-target:${index}`);
      this.comments.splice(index, 1);
    },
    refresh() {
      events.push("note-refresh-target");
    },
  };
  const context = vm.createContext({
    console,
    MNUtil: {
      refreshAfterDBChanged(notebookId) {
        events.push(`mnutil-db-refresh:${notebookId}`);
      },
      showHUD(message) {
        events.push(`hud:${message}`);
      },
    },
    __MN_UNDO_GROUPING_MNCommentManagerAddon: {
      run(actionName, options, block) {
        events.push(`undo-start:${actionName}:${options.note.noteId}`);
        block();
        events.push(`undo-end:${actionName}`);
      },
    },
    __MN_COMMENT_DATA__: {
      getWrappedNoteById(noteId) {
        if (noteId === sourceId) return source;
        if (noteId === targetId) return target;
        return null;
      },
      directCardLinkId(raw) { return this.extractPureMarginNoteLink(raw.text)?.noteId || ""; },
      extractPureMarginNoteLink(text) {
        const match = String(text || "").match(/^marginnote4app:\/\/note\/([0-9A-F-]{36})$/i);
        return match ? { noteId: match[1].toUpperCase(), url: text } : null;
      },
      getNoteSnapshot(note) {
        return {
          noteId: note.noteId,
          comments: note.comments.map((comment, index) => ({
            index,
            type: index === 1 || note === target ? "linkComment" : "textComment",
            text: comment.text,
            linkedNoteId: note === source && index === 1 ? targetId : sourceId,
            capabilities: { canBidirectionalDelete: true },
          })),
        };
      },
    },
  });
  const sourceCode = fs.readFileSync(path.join(__dirname, "../src/CommentMutations.js"), "utf8");
  vm.runInContext(sourceCode, context, { filename: "CommentMutations.js" });
  const api = context.__MN_COMMENT_MUTATIONS__;
  const preview = api.previewBidirectionalLinks(sourceId, [1]);
  api.deleteBidirectionalLinks(sourceId, [1], preview.signature);
  return { events, source, target };
}

{
  const { events, note } = runScenario("moveComments");
  assert.deepStrictEqual(events, [
    "undo-start:移动评论:NOTE-1",
    "move:1:0:false",
    "note-refresh",
    "undo-end:移动评论",
    "mnutil-db-refresh:NOTEBOOK-1",
  ]);
  assert.deepStrictEqual(note.comments.map((comment) => comment.text), ["second", "first", "third"]);
}

{
  const { events, note } = runScenario("moveContentSelection");
  assert.deepStrictEqual(events, [
    "undo-start:移动内容:NOTE-1",
    "move:1:0:false",
    "note-refresh",
    "undo-end:移动内容",
    "mnutil-db-refresh:NOTEBOOK-1",
    "hud:内容位置已更新",
  ]);
  assert.deepStrictEqual(note.comments.map((comment) => comment.text), ["second", "first", "third"]);
}

{
  const { events, note } = runScenario("deleteComments");
  assert.deepStrictEqual(events, [
    "undo-start:删除评论:NOTE-1",
    "remove:1",
    "note-refresh",
    "undo-end:删除评论",
    "mnutil-db-refresh:NOTEBOOK-1",
    "hud:已删除 1 条评论",
  ]);
  assert.deepStrictEqual(note.comments.map((comment) => comment.text), ["first", "third"]);
}

{
  const { events, note } = runScenario("clearAllCommentsForNotes");
  assert.deepStrictEqual(events, [
    "undo-start:批量清空评论:NOTE-1",
    "remove:2",
    "remove:1",
    "remove:0",
    "note-refresh",
    "undo-end:批量清空评论",
    "mnutil-db-refresh:NOTEBOOK-1",
    "hud:已清空 1/1 张卡片的评论，删除 3 条",
  ]);
  assert.deepStrictEqual(note.comments, []);
}

{
  const { events, source, target } = runBidirectionalDeleteScenario();
  assert.deepStrictEqual(events, [
    "undo-start:删除双向链接评论:11111111-1111-1111-1111-111111111111",
    "remove-target:0",
    "remove-source:1",
    "note-refresh-target",
    "note-refresh-source",
    "undo-end:删除双向链接评论",
    "mnutil-db-refresh:NOTEBOOK-TARGET",
    "mnutil-db-refresh:NOTEBOOK-SOURCE",
    "hud:已删除 1 条链接评论，并清理 1 条反向链接",
  ]);
  assert.deepStrictEqual(source.comments.map((comment) => comment.text), ["keep"]);
  assert.deepStrictEqual(target.comments, []);
}

{
  const { events, note } = runScenario("deleteContentSelection");
  assert.deepStrictEqual(events, [
    "undo-start:删除内容:NOTE-1",
    "remove:1",
    "note-refresh",
    "undo-end:删除内容",
    "mnutil-db-refresh:NOTEBOOK-1",
    "hud:已删除 1 项内容",
  ]);
  assert.deepStrictEqual(note.comments.map((comment) => comment.text), ["first", "third"]);
}

{
  const { events } = runScenario("moveComments", true);
  assert(events.includes("application-db-refresh:NOTEBOOK-1"));
}

console.log("comment move refresh regression ok");

function reorderFixture() {
  const writes = [];
  const note = {
    noteId: 'order', comments: Array.from('ABCDEF', text => ({ type: 'TextNote', text, mnCommentId: text })),
    sortCommentsByNewIndices(destinations) {
      writes.push(Array.from(destinations));
      const before = this.comments.slice();
      destinations.forEach((destination, source) => { this.comments[destination] = before[source]; });
    },
    moveComment(from, to) { writes.push([from, to]); this.comments.splice(to, 0, this.comments.splice(from, 1)[0]); },
  };
  const context = vm.createContext({ console, MNUtil: { showHUD() {} },
    __MN_NOTE_ACCESS_MNCommentManagerAddon: { byId: () => note, parentId: () => 'parent' },
    __MN_UNDO_GROUPING_MNCommentManagerAddon: { run(_name, _opts, callback) { callback(); } } });
  for (const module of ['CommentModuleRules', 'CommentFoldState', 'CommentData', 'CommentMutations', 'WebBridgeCommands']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '../src', module + '.js'), 'utf8'), context);
  }
  return { note, writes, api: context.__MN_COMMENT_MUTATIONS__, rules: context.__MN_COMMENT_MODULE_RULES__,
    commands: context.__MN_WEB_BRIDGE_COMMANDS_MNCommentManagerAddon.commands,
    snapshot: () => context.__MN_COMMENT_DATA__.getNoteSnapshot(note) };
}

function reorderedCases() {
  const cases = {
    bulk() {
      const { api, note, writes } = reorderFixture();
      const moved = api.moveComments('order', [0, 2, 4], 6);
      assert.equal(note.comments.map(c => c.text).join(''), 'BDFACE');
      assert.deepEqual(Array.from(moved.selectedIndices), [3, 4, 5]);
      assert.equal(writes.length, 1, 'a bulk permutation needs one native write');
      writes.length = 0;
      api.reverseCommentIndices('order', [0, 2, 5]);
      assert.equal(note.comments.map(c => c.text).join(''), 'EDFACB');
      assert.equal(writes.length, 1);
    },
    legacyFailure() {
      for (const committedBeforeThrow of [false, true]) {
        const { api, note } = reorderFixture();
        delete note.sortCommentsByNewIndices;
        const move = note.moveComment;
        let attempts = 0;
        note.moveComment = function(from, to) {
          attempts++;
          if (attempts !== 2 || committedBeforeThrow) move.call(this, from, to);
          if (attempts === 2) throw new Error('宿主移动中断');
        };
        assert.throws(() => api.moveComments('order', [0, 2, 4], 6), /中断/);
        assert.equal(note.comments.map(c => c.text).join(''), 'ABCDEF');
      }
    },
    nativeReceipt() {
      const { api, note, writes } = reorderFixture();
      const sort = note.sortCommentsByNewIndices;
      note.sortCommentsByNewIndices = function(destinations) {
        sort.call(this, destinations);
        throw new Error('回调中断');
      };
      assert.deepEqual(Array.from(api.moveComments('order', [1], 0).selectedIndices), [0]);
      assert.equal(writes.length, 1);
      assert.equal(note.comments.map(c => c.text).join(''), 'BACDEF');
    },
    invalidReverse() {
      const { api, note, writes } = reorderFixture();
      assert.throws(() => api.reverseCommentIndices('order', [0, 99]));
      assert.equal(writes.length, 0);
      assert.equal(note.comments.map(c => c.text).join(''), 'ABCDEF');
    },
    ignored() {
      for (const action of [
        api => api.moveComments('order', [0], 4),
        api => api.moveModuleBodyComments('order', [0, 3], 2),
        api => api.moveContentSelection('order', { commentIndices: [0] }, 4),
        api => api.reverseCommentIndices('order', [0, 4]),
      ]) {
        const { api, note } = reorderFixture();
        note.moveComment = note.sortCommentsByNewIndices = () => {};
        assert.throws(() => action(api), /顺序|移动|排序/);
      }
    },
    identity() {
      const { note, snapshot, rules } = reorderFixture();
      note.comments[1].text = note.comments[0].text;
      const before = rules.structureSignature(snapshot().comments);
      [note.comments[0], note.comments[1]] = [note.comments[1], note.comments[0]];
      assert.notEqual(rules.structureSignature(snapshot().comments), before, 'identical text, distinct stable IDs');
    },
    oldSelection() {
      const { note, writes, commands, snapshot, rules } = reorderFixture();
      const expectedStructure = rules.structureSignature(snapshot().comments);
      note.comments.reverse();
      assert.throws(() => commands.moveContentSelection({}, {noteId:'order', selection:{commentIndices:[0]}, targetIndex:4,
        expectedStructure, expectedRevision:''}), /变化|刷新/);
      assert.equal(writes.length, 0);
    },
    malformedSelection() {
      for (const invalid of ['1x', 1.5, -1]) {
        const { commands, writes, note } = reorderFixture();
        assert.throws(() => commands.moveContentSelection({}, { noteId: 'order',
          selection: { commentIndices: [0, invalid] }, targetIndex: 6 }), /位置/);
        assert.deepEqual(writes, []);
        assert.equal(note.comments.map(c => c.text).join(''), 'ABCDEF');
      }
    },
    replacedExcerptWithoutPreview() {
      const { commands, snapshot, rules, note, writes } = reorderFixture();
      note.excerpt = { type: 'image', imageHash: 'first-asset' };
      const before = snapshot();
      assert.equal(before.excerpt.imageBase64, '');
      const payload = { noteId: 'order', selection: { excerptSelected: true, commentIndices: [] },
        targetIndex: 7, expectedStructure: rules.structureSignature(before.comments),
        expectedRevision: before.commentFold.revision || '', expectedExcerpt: rules.excerptMoveSignature(before.excerpt) };
      note.excerpt.imageHash = 'replacement-asset';
      assert.throws(() => commands.moveContentSelection({}, payload), error => error.code === 'COMMENT_CHANGED');
      assert.deepEqual(writes, []);
    },
  };
  for (const check of Object.values(cases)) check();
}
reorderedCases();
