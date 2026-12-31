var __MN_COMMENT_ACTION_SETTINGS__ = (function () {
  const booleans = {
    showBatchButton: ["mncommentmanager_show_batch_button", true],
    enableDynamicSingleCardButton: ["mncommentmanager_enable_dynamic_single_card_button", true],
    autoHideNativeDuplicates: ["mncommentmanager_auto_hide_native_duplicates", true],
    showManagementButton: ["mncommentmanager_show_management_button", true],
    showMoveCommentButton: ["mncommentmanager_show_move_comment_button", true],
    mergeToExcerptDefault: ["mncommentmanager_merge_to_excerpt_default", false],
    showImageExcerptText: ["mncommentmanager_show_image_excerpt_text", false],
    showExcerptMoveNotice: ["mncommentmanager_show_excerpt_move_notice", true],
    showQuickCommentButton: ["mncommentmanager_show_quick_comment_button", true],
  };
  const BUTTON_ORDER_KEY = "mncommentmanager_dynamic_button_order";
  const BUTTON_ORDER = ["management", "add", "move"];
  const QUICK_COMMENT_MARKDOWN_KEY = "mncommentmanager_quick_comment_markdown";
  const ACTION_DEFAULTS = { managementTapAction: "manager", managementHoldAction: "menu", addTapAction: "quickInput", addHoldAction: "menu" };
  const ACTIONS = ["manager", "quickInput", "menu", "none"];

  function booleanValue(value, fallback) {
    if (value == null) return fallback;
    if (typeof value.boolValue === "function") return !!value.boolValue();
    if (typeof value === "boolean" || typeof value === "number") return !!value;
    if (typeof value === "string") {
      if (/^(true|yes|1)$/i.test(value)) return true;
      if (/^(false|no|0)$/i.test(value)) return false;
    }
    return fallback;
  }

  function validButtonOrder(value) {
    return Array.isArray(value) && value.length === BUTTON_ORDER.length && BUTTON_ORDER.every(id => value.includes(id));
  }

  function readSettings(store, strict) {
    function read(key) {
      if (!store) return null;
      try { return store.objectForKey(key); }
      catch (error) { if (strict) throw error; return null; }
    }
    const result = {};
    Object.keys(booleans).forEach(name => {
      const [key, fallback] = booleans[name];
      result[name] = booleanValue(read(key), fallback);
    });
    const rawOrder = read(BUTTON_ORDER_KEY);
    let order = rawOrder;
    if (!Array.isArray(order)) {
      try { order = JSON.parse(String(rawOrder)); } catch (_) {}
    }
    result.dynamicButtonOrder = validButtonOrder(order) ? order : BUTTON_ORDER.slice();
    Object.keys(ACTION_DEFAULTS).forEach(name => {
      const action = String(read("mncommentmanager_" + name) || "");
      result[name] = ACTIONS.includes(action) ? action : ACTION_DEFAULTS[name];
    });
    return result;
  }

  function getSettings(strict = false) {
    let store;
    try { store = NSUserDefaults.standardUserDefaults(); }
    catch (error) { if (strict) throw error; }
    if (strict && !store) throw new Error("无法读取浮动按钮设置");
    return readSettings(store, strict);
  }

  function matchesStored(actual, expected) {
    if (expected == null) return actual == null;
    if (Array.isArray(expected)) return Array.isArray(actual) && actual.length === expected.length && expected.every((id, index) => id === actual[index]);
    if (typeof expected === "boolean") return booleanValue(actual, null) === expected;
    if (typeof expected.boolValue === "function") return booleanValue(actual, null) === !!expected.boolValue();
    return actual === expected;
  }

  function writeChanges(store, changes, returnSettings = false) {
    const entries = changes.map(([key, value]) => ({ key, value, before: store.objectForKey(key) }));
    const attempted = [];
    try {
      for (const entry of entries) {
        attempted.push(entry);
        if (typeof entry.value === "boolean") store.setBoolForKey(entry.value, entry.key);
        else store.setObjectForKey(entry.value, entry.key);
      }
      for (const { key, value } of entries) {
        if (!matchesStored(store.objectForKey(key), value)) throw new Error("重新读取的偏好设置与保存时不同");
      }
      if (returnSettings) return readSettings(store, true);
    } catch (error) {
      let restored = true;
      for (const { key, value, before } of attempted.reverse()) {
        try {
          const current = store.objectForKey(key);
          if (matchesStored(current, before)) continue;
          // A later external edit must not be overwritten by compensation.
          if (!matchesStored(current, value)) { restored = false; continue; }
          if (before == null) store.removeObjectForKey(key);
          else store.setObjectForKey(before, key);
          if (!matchesStored(store.objectForKey(key), before)) restored = false;
        } catch (_) { restored = false; }
      }
      if (!restored) throw new Error("偏好设置未全部恢复，请重新打开核对：" + (error.message || error));
      throw error;
    }
  }

  function updateSettings(raw) {
    const next = raw && typeof raw === "object" ? raw : {};
    const changes = [];
    Object.keys(booleans).forEach(name => {
      if (typeof next[name] === "boolean") changes.push([booleans[name][0], next[name]]);
    });
    if (next.dynamicButtonOrder !== undefined) {
      if (!validButtonOrder(next.dynamicButtonOrder)) throw new Error("浮动按钮顺序无效");
      changes.push([BUTTON_ORDER_KEY, JSON.stringify(next.dynamicButtonOrder)]);
    }
    Object.keys(ACTION_DEFAULTS).forEach(name => {
      if (next[name] === undefined) return;
      if (!ACTIONS.includes(next[name])) throw new Error("浮动按钮动作无效");
      changes.push(["mncommentmanager_" + name, next[name]]);
    });
    const store = NSUserDefaults.standardUserDefaults();
    return writeChanges(store, changes, true);
  }

  function getQuickCommentMarkdown() {
    try { return booleanValue(NSUserDefaults.standardUserDefaults().objectForKey(QUICK_COMMENT_MARKDOWN_KEY), false); }
    catch (_) { return false; }
  }

  function setQuickCommentMarkdown(value) {
    if (typeof value !== "boolean") throw new Error("Markdown 偏好参数无效");
    try { writeChanges(NSUserDefaults.standardUserDefaults(), [[QUICK_COMMENT_MARKDOWN_KEY, value]]); }
    catch (error) { throw new Error("Markdown 偏好未保存，请重试：" + (error.message || error)); }
  }

  return { getQuickCommentMarkdown, setQuickCommentMarkdown, getSettings, updateSettings };
})();
