const { runtimePath } = require("./support/runtime-paths");
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const runtime = process.argv[2] || path.join(__dirname, '../src');
const sourceId = '11111111-1111-1111-1111-111111111111';
const targetId = '22222222-2222-2222-2222-222222222222';
const url = id => 'marginnote4app://note/' + id;
const row = text => ({type:'TextNote',text});
const link = id => row(url(id));

function setup(sourceRows, targetRows) {
  const lookups = [], writes = [], messages = [];
  const undo = {run(_a,_b,f){return f();}};
  function note(id, comments) {
    return { noteId:id, comments, removeCommentByIndex(i) { writes.push([id,i]); this.comments.splice(i,1); } };
  }
  const source = note(sourceId, sourceRows), target = note(targetId, targetRows);
  const notes = new Map([[sourceId,source],[targetId,target]]);
  const ctx = vm.createContext({ console:{log(){}}, MNUtil:{showHUD(m){messages.push(m);},getMediaByHash(){return null;}},
    __MN_UNDO_GROUPING_MNCommentManagerAddon:undo,
    __MN_NOTE_ACCESS_MNCommentManagerAddon:{byId(id){lookups.push(id);return notes.get(id);},parentId(){return '';}} });
  for(const mod of ['CommentModuleRules','CommentFoldState','CommentData','CommentMutations','WebBridgeCommands']) {
    vm.runInContext(fs.readFileSync(runtimePath(mod+'.js', runtime),'utf8'),ctx);
  }
  const data = ctx.__MN_COMMENT_DATA__, commands = ctx.__MN_WEB_BRIDGE_COMMANDS_MNCommentManagerAddon.commands;
  const snapshot = () => data.getNoteSnapshot(source);
  const selection = indices => ctx.__MN_COMMENT_MODULE_RULES__.structureSignature(snapshot().comments.filter(c => indices.includes(c.index)));
  const preview = (indices,expectedSelection) => commands.countReverseLinks({}, {noteId:sourceId,indices,expectedSelection});
  const remove = (indices,receipt,expectedSelection) => commands.deleteBidirectionalLinks({}, {noteId:sourceId,indices,expectedSignature:receipt?.signature,expectedSelection});
  return {source,target,notes,undo,lookups,writes,messages,snapshot,preview,selection,remove};
}

test('duplicate destinations are counted and written once, keeping following target comments',()=>{
  const t=setup([link(targetId),link(targetId)],[link(sourceId),row('留在目标卡')]);
  const preview=t.preview([0,1]);
  t.remove([0,1],preview);
  assert.deepEqual(t.target.comments,[row('留在目标卡')]);
  assert.equal(preview.reverseCount,1);
  assert.equal(t.source.comments.length,0);
});

test('only standalone card link TextNotes count in either direction',()=>{
  const protectedRows=[
    {type:'PaintNote',paint:'image',text:url(sourceId)}, {type:'HtmlNote',text:url(sourceId)},
    {type:'LinkNote',text:url(sourceId)}, row(url(sourceId)+'/summary?x=1'),
    row(url(sourceId)+'?page=1\n说明'),row('[行内]('+url(sourceId)+')'),
  ];
  const t=setup([link(targetId)],[...protectedRows, row('- '+url(sourceId)+'?page=1')]);
  assert.equal(t.snapshot().comments[0].reverseLinkCount,1);
  const preview=t.preview([0]);
  t.remove([0],preview);
  assert.deepEqual(t.target.comments,protectedRows);
});

test('self links remove just the selected rows on this card',()=>{
  const t=setup([link(sourceId),row('保留'),link(sourceId)],[]);
  const preview=t.preview([0]);
  t.remove([0],preview);
  assert.deepEqual(t.source.comments,[row('保留'),link(sourceId)]);
  assert.equal(preview.reverseCount,0);
});

test('a replaced backlink with the same URL and count invalidates confirmation',()=>{
  const t=setup([link(targetId)],[{...link(sourceId),mnCommentId:'old'}]);
  const receipt=t.preview([0]);
  t.target.comments[0]={...link(sourceId),mnCommentId:'new'};
  assert.throws(()=>t.remove([0],receipt), e=>e.code==='COMMENT_CHANGED');
  assert.equal(t.writes.length,0);
});

test('a stale source at gesture start, a malformed index or a missing preview cannot authorize deletion',()=>{
  const t=setup([{...link(targetId),mnCommentId:'old'}],[link(sourceId)]);
  const shown=t.selection([0]);
  t.source.comments[0].mnCommentId='new';
  assert.throws(()=>t.preview([0],shown),e=>e.code==='COMMENT_CHANGED');
  assert.throws(()=>t.preview(['0x']));
  assert.throws(()=>t.remove([0],{}));
  assert.equal(t.writes.length,0);
});

test('target write failure stops before deleting source links, and partial progress is reported',()=>{
  const t=setup([link(targetId)],[link(sourceId),link(sourceId)]);
  const receipt=t.preview([0]); let calls=0;
  t.target.removeCommentByIndex=function(i){if(calls++===0)this.comments.splice(i,1);};
  assert.throws(()=>t.remove([0],receipt),/已.*1 条反向链接/);
  assert.equal(t.source.comments.length,1);
  assert.equal(t.target.comments.length,1);
  assert.equal(t.messages.length,0);
  t.target.removeCommentByIndex=function(i){this.comments.splice(i,1);};
  t.remove([0],t.preview([0]));
  assert.equal(t.source.comments.length,0);
});

test('a completed native write followed by an exception is verified before continuing',()=>{
  const t=setup([link(targetId)],[link(sourceId),row('保留')]);
  const receipt=t.preview([0]);
  t.target.removeCommentByIndex=function(i){this.comments.splice(i,1); throw Error('late');};
  t.remove([0],receipt);
  assert.deepEqual(t.target.comments,[row('保留')]);
  assert.equal(t.source.comments.length,0);
});

test('panel snapshot and preview each resolve a repeated destination once',()=>{
  const t=setup(Array.from({length:32},()=>link(targetId)),[link(sourceId)]);
  t.snapshot();assert.equal(t.lookups.filter(id=>id===targetId).length,1);
  t.lookups.length=0;
  assert.equal(t.preview(Array.from({length:32},(_,i)=>i)).reverseCount,1);
  assert.equal(t.lookups.filter(id=>id===targetId).length,1);
});

test('a new backlink at native undo-group entry invalidates the plan before any removal',()=>{
  const t=setup([link(targetId)],[link(sourceId)]);
  const receipt=t.preview([0]);
  t.undo.run=(_label,_options,apply)=>{t.target.comments.push(link(sourceId));return apply();};
  assert.throws(()=>t.remove([0],receipt), e=>e.code==='COMMENT_CHANGED');
  assert.deepEqual(t.writes,[]);
});

test('a snapshot without a source id never reports ordinary target comments as backlinks',()=>{
  const t=setup([link(targetId)],[row('文本'),row('第二条')]);
  t.source.noteId='';
  assert.equal(t.snapshot().comments[0].reverseLinkCount,0);
});
