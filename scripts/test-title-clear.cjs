const { runtimePath } = require("./support/runtime-paths");
const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const runtime = process.argv[2] || path.join(__dirname, '../src');
function setup() {
  const registry = new Map(), hud = [], refresh = [], groups = [];
  function card(id, title, behavior = 'write') {
    const raw = {noteId: id, notebookId: 'book', comments: [{type: 'TextNote', text: '保留评论'}]};
    let stored = title;
    Object.defineProperty(raw, 'noteTitle', {get() {return stored;}, set(value) {
      if (behavior === 'refuse') return;
      stored = value;
      if (behavior === 'late') throw Error('写入后抛错');
    }});
    const wrapped = {note: raw, noteId: id, notebookId: 'book', get noteTitle() {return raw.noteTitle;},
      set noteTitle(value) {raw.noteTitle = value;}, refresh() {refresh.push(id);} };
    registry.set(id, wrapped);
    return wrapped;
  }
  const undo = {run(label, _opts, apply) {groups.push(label);return apply();}};
  const util = {confirm: async () => true, showHUD(text) {hud.push(text);}, refreshAfterDBChanged() {refresh.push('book');}};
  const ctx = vm.createContext({console:{log(){}}, MNUtil:util, __MN_UNDO_GROUPING_MNCommentManagerAddon:undo,
    __MN_COMMENT_DATA__:{getWrappedNoteById: id=>registry.get(id), getNoteSnapshot: note=>({noteId:note.noteId})},
    __MN_NOTE_ACCESS_MNCommentManagerAddon:{parentId:()=>'',siblingIndex:()=>-1}, __MN_COMMENT_WORKFLOW_STORE__:{get:()=>null}});
  for (const file of ['CommentMutations','CommentWorkflowRegistry','CommentWorkflowRunner','BatchCommentActions']) {
    vm.runInContext(fs.readFileSync(runtimePath(file + '.js', runtime), 'utf8'), ctx);
  }
  const a = card('A', '标题 A'), b = card('B', '标题 B');
  const addon = {batchCommentContext: {token:'test',notes:[a,b]}};
  const clear = (notes, opts) => ctx.__MN_COMMENT_MUTATIONS__.clearAllTitlesForNotes(notes, {allowSingle:true,...opts});
  const workflow = (steps = ['clearAllTitles']) => ctx.__MN_COMMENT_WORKFLOW_RUNNER__.run(addon,
    {id:'local',name:'测试标题',scope:'batch',steps:steps.map(actionId=>({actionId}))}, {token:'test'});
  return {card, a, b, addon, registry, undo, util, ctx, clear, workflow, hud, refresh, groups};
}

test('native refusal is reported while independently verified clears succeed', () => {
  const t = setup(); const refused = t.card('C','保留','refuse');
  const result = t.clear([t.a, refused, t.a]);
  assert.equal(result.changed,1); assert.equal(result.failed,1); assert.equal(result.errors[0].noteId,'C');
  assert.equal(refused.noteTitle,'保留'); assert.equal(t.a.noteTitle,''); assert.match(t.hud.at(-1),/失败 1/);
  assert.deepEqual(t.refresh,['A','book']);
});

test('a host exception after a verified write counts as completed', () => {
  const t = setup(); const late = t.card('C','旧名','late');const result=t.clear([late]);
  assert.equal(late.noteTitle,'');assert.equal(result.changed,1);assert.equal(result.failed,0);
});

test('a title consisting only of whitespace is cleared, empty titles skip Undo and write', () => {
  const t = setup(); const space=t.card('C',' \t'), empty=t.card('D',null);
  const stats=t.clear([space,empty]);assert.equal(stats.changed,1);assert.equal(stats.blankTitle,1);
  const before=t.groups.length;const result=t.clear([space,empty]);assert.equal(result.blankTitle,2);assert.equal(t.groups.length,before);
});

test('confirmation cannot clear a concurrent rename in the last card or write an earlier card', async () => {
  const t=setup();t.util.confirm=async()=>{t.b.noteTitle='新标题';return true;};
  const result=await t.workflow();assert.equal(result.completed,false);assert.equal(t.a.noteTitle,'标题 A');assert.equal(t.b.noteTitle,'新标题');
});

test('a title changed before execution stops earlier workflow steps too', async () => {
  const t=setup();let called=false;
  t.ctx.__MN_COMMENT_MUTATIONS__.clearAllCommentsForNotes=()=>{called=true;return {failed:0};};
  t.util.confirm=async()=>{t.b.noteTitle='新标题';return true;};
  const result=await t.workflow(['clearAllComments','clearAllTitles']);assert.equal(result.completed,false);assert.equal(called,false);
});

test('a change inside the native undo callback invalidates the whole confirmation', async () => {
  const t=setup(); const run=t.undo.run;
  t.undo.run=(label,opts,f)=>run(label,opts,()=>{if(label==='批量清空标题')t.a.noteTitle='迟到修改';return f();});
  const result=await t.workflow();assert.equal(result.completed,false);assert.equal(t.a.noteTitle,'迟到修改');assert.equal(t.b.noteTitle,'标题 B');
});

test('a refused clear stops the following workflow step', async () => {
  const t=setup();t.addon.batchCommentContext.notes[1]=t.card('B','保留','refuse');let after=false;
  t.ctx.__MN_COMMENT_MUTATIONS__.clearAllCommentsForNotes=()=>{after=true;return {failed:0};};
  const result=await t.workflow(['clearAllTitles','clearAllComments']);assert.equal(after,false);assert.equal(result.failedStep.index,0);
});

test('planned card replacement and repeated clear use the current workflow targets', async () => {
  const t=setup();const c=t.card('C','转换后的标题');
  t.ctx.__MN_COMMENT_MUTATIONS__.convertNotesToNoExcerptForNotes=()=>({convertedNoteMap:{A:'C'}});
  const result=await t.workflow(['convertNotesToNoExcerpt','clearAllTitles','clearAllTitles']);
  assert.equal(result.completed,true);assert.equal(t.a.noteTitle,'标题 A');assert.equal(c.noteTitle,'');assert.equal(t.b.noteTitle,'');
  assert.equal(result.stepResults.at(-1).result.blankTitle,2);
});

test('legacy multi-card menu checks both the confirmed titles and the selection', async () => {
  for (const change of ['rename','switch']) {
    const t=setup();
    t.util.confirm=async()=>{
      if (change==='rename') t.b.noteTitle='稍后写入';
      else t.addon.batchCommentContext={token:'another',notes:[t.a,t.card('C','第三张')]};
      return true;
    };
    await assert.rejects(t.ctx.__MN_BATCH_COMMENT_ACTIONS__.runClearAllTitles(t.addon,null), /已变化/);
    assert.equal(t.a.noteTitle,'标题 A');assert.equal(t.b.noteTitle,change==='rename'?'稍后写入':'标题 B');
  }
});

test('a detached wrapper is never acknowledged as a persisted clear', () => {
  const t=setup();const live=t.card('A','现标题');
  const result=t.clear([t.a]);assert.equal(result.changed,1);assert.equal(live.noteTitle,'');assert.equal(t.a.noteTitle,'标题 A');
});

test('a card disappearing while confirmation is open stops before clearing either title', async () => {
  const t=setup();t.util.confirm=async()=>{t.registry.delete('B');return true;};
  const result=await t.workflow();assert.equal(result.completed,false);assert.equal(t.a.noteTitle,'标题 A');assert.equal(t.b.noteTitle,'标题 B');
});

test('an already empty batch does not open a confirmation or undo group', async () => {
  const t=setup();t.a.noteTitle='';t.b.noteTitle='';let prompts=0;t.util.confirm=async()=>{prompts++;return true;};
  const result=await t.ctx.__MN_BATCH_COMMENT_ACTIONS__.runClearAllTitles(t.addon,null);
  assert.equal(result.blankTitle,2);assert.equal(t.groups.length,0);assert.equal(prompts,0);
});
