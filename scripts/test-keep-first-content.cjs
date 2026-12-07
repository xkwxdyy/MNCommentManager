const { runtimePath } = require("./support/runtime-paths");
const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const runtime = process.argv[2] || path.join(__dirname, '../src');
const row = text => ({type: 'TextNote', text});

function setup() {
  const cards = new Map(), hud = [], groups = [];
  let encodes = 0;
  const media = {base64Encoding() { encodes++; return 'ZmFrZQ=='; }};
  function card(id, values, extra) {
    const raw = {noteId: id, notebookId: 'book', comments: values.map(row), excerptText:'', ...extra};
    raw.removeCommentByIndex = index => raw.comments.splice(index,1);
    const wrapped = {note:raw, noteId:id, get comments() {return raw.comments;},
      removeCommentsByIndices(indices) {indices.slice().sort((a,b)=>b-a).forEach(i=>raw.removeCommentByIndex(i));}};
    cards.set(id,wrapped);
    return wrapped;
  }
  const a = card('A',['首条','尾一','尾二']), b = card('B',['甲','乙'],{excerptText:'主摘录'});
  const undo = {run(label,_opts,f) {groups.push(label);return f();}};
  const util = {confirm: async()=>true, showHUD: m=>hud.push(m), getMediaByHash:()=>media};
  const ctx = vm.createContext({console:{log(){}}, MNUtil:util, __MN_UNDO_GROUPING_MNCommentManagerAddon:undo,
    __MN_NOTE_ACCESS_MNCommentManagerAddon:{byId:id=>cards.get(id),parentId:()=>'',siblingIndex:()=>-1}, __MN_COMMENT_WORKFLOW_STORE__:{get:()=>null}});
  for(const file of ['CommentData','CommentMutations','CommentWorkflowRegistry','CommentWorkflowRunner','BatchCommentActions']) {
    vm.runInContext(fs.readFileSync(runtimePath(file+'.js', runtime),'utf8'),ctx);
  }
  const mutations=ctx.__MN_COMMENT_MUTATIONS__, addon={batchCommentContext:{token:'batch',notes:[a,b]}};
  const keep=(notes=[a,b])=>mutations.keepFirstContentForNotes(notes,{allowSingle:true});
  const menu=()=>ctx.__MN_BATCH_COMMENT_ACTIONS__.runKeepFirstContent(addon,null);
  const workflow=(steps=['keepFirstContent'])=>ctx.__MN_COMMENT_WORKFLOW_RUNNER__.run(addon,{id:'fixture',name:'验收',scope:'batch',steps:steps.map(actionId=>({actionId}))},{token:'batch'});
  return {a,b,cards,card,ctx,util,hud,groups,media,encodes:()=>encodes,undo,keep,menu,workflow};
}

test('preserves the original first comment and excerpt; both kinds of card are counted',()=>{
  const t=setup();Object.assign(t.a.comments[0],{field:'标签',markdown:true});const survivor={...t.a.comments[0]};
  const r=t.keep();assert.deepEqual(t.a.comments,[survivor]);assert.equal(t.b.note.excerptText,'主摘录');assert.deepEqual(t.b.comments,[]);
  assert.equal(r.changed,2);assert.equal(r.removedComments,4);
});

test('a recognized blank-writing placeholder never stands in for the first comment',()=>{
  const t=setup();t.a.note.excerptPic={paint:'blank',selLst:[{pageNo:10001}]};t.a.isBlankNote=true;
  t.keep([t.a]);assert.deepEqual(t.a.comments,[row('首条')]);
});

test('menu preview and execution agree for a hash-only excerpt without fetching image bytes',async()=>{
  const t=setup();t.a.excerptType='image';t.a.excerpt={type:'image',imageHash:'hash'};
  let preview='';t.util.confirm=async(_t,m)=>{preview=m;return true;};
  const r=await t.menu();assert.match(preview,/预计删除 5 条评论/);assert.equal(r.removedComments,5);assert.equal(t.encodes(),0);
});

test('when a card already has the right content the native menu opens no dialog or undo group',async()=>{
  const t=setup();t.a.note.comments=[row('唯一')];t.b.note.comments=[];let prompts=0;t.util.confirm=async()=>{prompts++;return true;};
  await t.menu();assert.equal(prompts,0);assert.equal(t.groups.length,0);
});

test('a refused or partially applied native batch reports observed removals and leaves retryable survivors',()=>{
  const t=setup();t.a.removeCommentsByIndices=()=>{t.a.note.removeCommentByIndex(2);};t.b.removeCommentsByIndices=()=>{};
  const r=t.keep();assert.equal(r.changed,0);assert.equal(r.failed,2);assert.equal(r.removedComments,1);assert.match(t.hud.at(-1),/失败 2/);
  assert.deepEqual(t.a.comments,[row('首条'),row('尾一')]);delete t.a.removeCommentsByIndices;delete t.b.removeCommentsByIndices;
  const retry=t.keep();assert.equal(retry.removedComments,3);assert.deepEqual(t.a.comments,[row('首条')]);
});

test('a throw after all intended writes is recognized by the entire surviving row',()=>{
  const t=setup();t.a.removeCommentsByIndices=()=>{t.a.note.comments.splice(1);throw Error('写后抛错');};
  const r=t.keep([t.a]);assert.equal(r.failed,0);assert.equal(r.changed,1);assert.equal(r.removedComments,2);
});

test('the right remaining count with the wrong row never reports success',()=>{
  const t=setup();t.a.removeCommentsByIndices=()=>{t.a.note.comments.splice(0,2);};
  const r=t.keep([t.a]);assert.equal(r.failed,1);assert.equal(r.changed,0);assert.equal(r.removedComments,0);
});

test('same-length replacement after confirmation stops the menu without touching either card',async()=>{
  const t=setup();t.util.confirm=async()=>{t.b.comments[0].field='已更换';return true;};
  await assert.rejects(t.menu(),/已变化/);assert.equal(t.a.comments.length,3);assert.equal(t.b.comments.length,2);
});

test('an excerpt added at undo entry cannot change a keep-one plan into delete-all',async()=>{
  const t=setup();const run=t.undo.run;t.undo.run=(label,opts,f)=>run(label,opts,()=>{if(label==='批量保留第一条内容')t.a.note.excerptText='刚添加';return f();});
  const r=await t.workflow();assert.equal(r.completed,false);assert.equal(t.a.comments.length,3);assert.equal(t.b.comments.length,2);
});

test('workflow rejects stale cards before an earlier mutating step runs',async()=>{
  const t=setup();let calls=0;t.ctx.__MN_COMMENT_MUTATIONS__.clearAllCommentsForNotes=()=>{calls++;return {failed:0};};
  t.util.confirm=async()=>{t.a.comments.reverse();return true;};const r=await t.workflow(['clearAllComments','keepFirstContent']);
  assert.equal(r.completed,false);assert.equal(calls,0);assert.equal(t.a.comments.length,3);
});

test('the first comment survives when earlier steps legitimately replace a card and keep-first is repeated',async()=>{
  const t=setup();const replacement=t.card('C',['新卡首条','新卡尾条']);
  t.ctx.__MN_COMMENT_MUTATIONS__.convertNotesToNoExcerptForNotes=()=>({convertedNoteMap:{A:'C'}});
  const r=await t.workflow(['convertNotesToNoExcerpt','keepFirstContent','keepFirstContent']);
  assert.equal(r.completed,true);assert.deepEqual(replacement.comments,[row('新卡首条')]);assert.equal(t.a.comments.length,3);
  assert.equal(r.stepResults[2].result.removedComments,0);
});

test('ordinary page images, native audio and data-only media still count as first content',()=>{
  const t=setup();const picture=t.card('P',['尾'],{excerptPic:{paint:'picture',selLst:[{pageNo:12}]}});
  const audio=t.card('S',['尾'],{excerptPic:{video:'audio',video_ext:'mp3'}});
  const data=t.card('D',['尾']);data.excerptType='image';data.excerptPicData=t.media;
  const r=t.keep([picture,audio,data]);assert.equal(r.excerptCleared,3);assert.equal(r.removedComments,3);assert.equal(t.encodes(),0);
});

test('uncertain synthetic-page metadata stops the whole batch before deletion',()=>{
  const t=setup();t.b.note.excerptText='';t.b.note.excerptPic={paint:'unknown',selLst:[{pageNo:10005}]};
  assert.throws(()=>t.keep(),/无法确认留白卡/);assert.equal(t.a.comments.length,3);assert.equal(t.b.comments.length,2);
});
