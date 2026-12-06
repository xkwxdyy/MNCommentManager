const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const store = new Map();
const context = {
  console: { log() {} },
  NSUserDefaults: {
    standardUserDefaults() {
      return {
        objectForKey(key) { return store.get(key); },
        setBoolForKey(value, key) { store.set(key, value); },
        setObjectForKey(value, key) { store.set(key, value); },
      };
    },
  },
};
vm.createContext(context);
vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "src", "CommentActionSettings.js"), "utf8"), context);

const settings = context.__MN_COMMENT_ACTION_SETTINGS__;
assert.deepStrictEqual(JSON.parse(JSON.stringify(settings.getSettings())), {
  showBatchButton: true,
  enableDynamicSingleCardButton: true,
  autoHideNativeDuplicates: true,
  showManagementButton: true,
  showMoveCommentButton: true,
  dynamicButtonOrder: ["management", "add", "move"],
  mergeToExcerptDefault: false,
  showImageExcerptText: false,
  showExcerptMoveNotice: true,
  showQuickCommentButton: true,
  managementTapAction: "manager", managementHoldAction: "menu", addTapAction: "quickInput", addHoldAction: "menu",
});
assert.deepStrictEqual(JSON.parse(JSON.stringify(settings.updateSettings({ showBatchButton: false }))), {
  showBatchButton: false,
  enableDynamicSingleCardButton: true,
  autoHideNativeDuplicates: true,
  showManagementButton: true,
  showMoveCommentButton: true,
  dynamicButtonOrder: ["management", "add", "move"],
  mergeToExcerptDefault: false,
  showImageExcerptText: false,
  showExcerptMoveNotice: true,
  showQuickCommentButton: true,
  managementTapAction: "manager", managementHoldAction: "menu", addTapAction: "quickInput", addHoldAction: "menu",
});
assert.deepStrictEqual(JSON.parse(JSON.stringify(settings.updateSettings({ enableDynamicSingleCardButton: false }))), {
  showBatchButton: false,
  enableDynamicSingleCardButton: false,
  autoHideNativeDuplicates: true,
  showManagementButton: true,
  showMoveCommentButton: true,
  dynamicButtonOrder: ["management", "add", "move"],
  mergeToExcerptDefault: false,
  showImageExcerptText: false,
  showExcerptMoveNotice: true,
  showQuickCommentButton: true,
  managementTapAction: "manager", managementHoldAction: "menu", addTapAction: "quickInput", addHoldAction: "menu",
});
assert.deepStrictEqual(JSON.parse(JSON.stringify(settings.updateSettings({ mergeToExcerptDefault: true }))), {
  showBatchButton: false,
  enableDynamicSingleCardButton: false,
  autoHideNativeDuplicates: true,
  showManagementButton: true,
  showMoveCommentButton: true,
  dynamicButtonOrder: ["management", "add", "move"],
  mergeToExcerptDefault: true,
  showImageExcerptText: false,
  showExcerptMoveNotice: true,
  showQuickCommentButton: true,
  managementTapAction: "manager", managementHoldAction: "menu", addTapAction: "quickInput", addHoldAction: "menu",
});
assert.strictEqual(settings.updateSettings({ showImageExcerptText: true }).showImageExcerptText, true);
assert.strictEqual(store.get("mncommentmanager_show_image_excerpt_text"), true);
// Reload the module to verify the preference survives a new plugin session.
vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "src", "CommentActionSettings.js"), "utf8"), context);
assert.strictEqual(context.__MN_COMMENT_ACTION_SETTINGS__.getSettings().showImageExcerptText, true);
assert.strictEqual(settings.updateSettings({ showImageExcerptText: "false" }).showImageExcerptText, true);
assert.strictEqual(settings.updateSettings({ showImageExcerptText: false }).showImageExcerptText, false);
assert.strictEqual(store.get("mncommentmanager_show_image_excerpt_text"), false);
assert.strictEqual(settings.getSettings().mergeToExcerptDefault, true);
console.log("comment action settings tests passed");

assert.strictEqual(settings.updateSettings({ managementTapAction: "quickInput", addHoldAction: "none", showQuickCommentButton: false }).managementTapAction, "quickInput");
vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "src", "CommentActionSettings.js"), "utf8"), context);
assert.strictEqual(context.__MN_COMMENT_ACTION_SETTINGS__.getSettings().addHoldAction, "none");
assert.strictEqual(context.__MN_COMMENT_ACTION_SETTINGS__.getSettings().showQuickCommentButton, false);
assert.throws(() => settings.updateSettings({ managementTapAction: "invalid" }), /动作无效/);
store.set("mncommentmanager_addTapAction", "outdated");
assert.strictEqual(settings.getSettings().addTapAction, "quickInput");

assert.strictEqual(settings.getQuickCommentMarkdown(), false);
settings.setQuickCommentMarkdown(true);
assert.strictEqual(store.get('mncommentmanager_quick_comment_markdown'), true);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'src', 'CommentActionSettings.js'), 'utf8'), context);
assert.strictEqual(context.__MN_COMMENT_ACTION_SETTINGS__.getQuickCommentMarkdown(), true);
settings.setQuickCommentMarkdown(false);
assert.strictEqual(settings.getQuickCommentMarkdown(), false);
assert.throws(() => settings.setQuickCommentMarkdown('true'), /参数无效/);
store.set('mncommentmanager_quick_comment_markdown', { boolValue() { return false; } });
assert.strictEqual(settings.getQuickCommentMarkdown(), false);

assert.strictEqual(settings.updateSettings({ showExcerptMoveNotice: false }).showExcerptMoveNotice, false);
assert.strictEqual(store.get("mncommentmanager_show_excerpt_move_notice"), false);
vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "src", "CommentActionSettings.js"), "utf8"), context);
assert.strictEqual(context.__MN_COMMENT_ACTION_SETTINGS__.getSettings().showExcerptMoveNotice, false);
assert.strictEqual(settings.updateSettings({ showExcerptMoveNotice: "true" }).showExcerptMoveNotice, false);
assert.strictEqual(settings.updateSettings({ showExcerptMoveNotice: true }).showExcerptMoveNotice, true);

const order = ["move", "add", "management"];
settings.updateSettings({ showManagementButton: false, showMoveCommentButton: false, dynamicButtonOrder: order });
vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "src", "CommentActionSettings.js"), "utf8"), context);
const reloaded = context.__MN_COMMENT_ACTION_SETTINGS__.getSettings();
assert.strictEqual(reloaded.showManagementButton, false);
assert.strictEqual(reloaded.showMoveCommentButton, false);
assert.deepStrictEqual(Array.from(reloaded.dynamicButtonOrder), order);
assert.strictEqual(typeof store.get("mncommentmanager_dynamic_button_order"), "string");
for (const invalid of [[], ["add"], ["move", "add", "add"], ["move", "add", "unknown"], "move,add,management", null]) {
  assert.throws(() => settings.updateSettings({ showManagementButton: true, dynamicButtonOrder: invalid }), /顺序无效/);
  assert.strictEqual(settings.getSettings().showManagementButton, false, "invalid order must fail before any setting is written");
}
for (const raw of ["not json", "[]", '["move","add","add"]']) {
  store.set("mncommentmanager_dynamic_button_order", raw);
  assert.deepStrictEqual(Array.from(settings.getSettings().dynamicButtonOrder), ["management", "add", "move"]);
}
console.log("dynamic button preferences survive reload and reject invalid order");

function failingPreferences(failure) {
  const values = new Map(), calls = { open: 0 };
  function set(value, key) {
    if (key.endsWith('show_move_comment_button') && failure === 'ignore') return;
    values.set(key, value);
    if (key.endsWith('show_move_comment_button') && failure === 'throw-after') throw new Error('写入中断');
  }
  const native = { objectForKey(key) {
    if (failure === 'read' && key.endsWith('show_move_comment_button')) throw new Error('读取中断');
    return values.get(key);
  }, setBoolForKey: set, setObjectForKey: set, removeObjectForKey(key) { values.delete(key); } };
  const ctx = vm.createContext({ console: { log() {} }, NSUserDefaults: {
    standardUserDefaults() { calls.open++; return native; },
  } });
  for (const file of ['CommentActionSettings', 'WebBridgeCommands']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'src', file + '.js'), 'utf8'), ctx);
  }
  return { values, calls, api: ctx.__MN_COMMENT_ACTION_SETTINGS__, commands: ctx.__MN_WEB_BRIDGE_COMMANDS_MNCommentManagerAddon.commands };
}
for (const failure of ['ignore', 'throw-after']) {
  const f = failingPreferences(failure);
  f.values.set('mncommentmanager_show_batch_button', true);
  assert.throws(() => f.api.updateSettings({ showBatchButton: false, showManagementButton: false, showMoveCommentButton: false }));
  assert.deepStrictEqual([...f.values], [['mncommentmanager_show_batch_button', true]]);
}
{
  const f = failingPreferences('read');
  assert.equal(f.api.getSettings().showMoveCommentButton, true);
  assert.throws(() => f.commands.getActionButtonSettings({}), /读取/);
  assert.throws(() => f.api.updateSettings({ showManagementButton: false }), /读取/);
  assert.equal(f.values.size, 0, 'a failed full receipt restores already written preferences');
}
{
  const f = failingPreferences();
  f.api.getSettings();
  assert.equal(f.calls.open, 1, 'one NSUserDefaults acquisition per full settings read');
  f.values.set('mncommentmanager_dynamic_button_order', ['move', 'management', 'add']);
  assert.deepEqual(Array.from(f.api.getSettings().dynamicButtonOrder), ['move', 'management', 'add']);
  for (const legacy of ['false', '0', 'NO']) {
    f.values.set('mncommentmanager_show_batch_button', legacy);
    assert.equal(f.api.getSettings().showBatchButton, false);
    assert.equal(f.values.get('mncommentmanager_show_batch_button'), legacy);
  }
}
