const { runtimePath } = require("./support/runtime-paths");
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const runtime = path.resolve(process.argv[2] || path.join(__dirname, "../src"));

function loadHelper(swallowNativeException = false) {
  const groups = [];
  const noRefreshGroups = [];
  const refreshes = [];
  const context = {
    console,
    MNUtil: {
      currentNotebookId: "current-topic",
      undoGroupingNotRefresh(block, notebookId, trigger) {
        noRefreshGroups.push({ notebookId, trigger: JSON.parse(JSON.stringify(trigger)) });
        try { block(); } catch (error) { if (!swallowNativeException) throw error; }
      },
    },
    Application: {
      sharedInstance() {
        return {
          refreshAfterDBChanged(notebookId) {
            refreshes.push(notebookId);
          },
        };
      },
    },
    UndoManager: {
      sharedInstance() {
        return {
          undoGrouping(actionName, notebookId, block) {
            groups.push({ actionName, notebookId });
            try { block(); } catch (error) { if (!swallowNativeException) throw error; }
          },
        };
      },
    },
  };
  vm.createContext(context);
  const source = fs.readFileSync(runtimePath("UndoGroupingHelper.js", runtime), "utf8");
  vm.runInContext(source, context, { filename: "UndoGroupingHelper.js" });
  return {
    context,
    helper: context.__MN_UNDO_GROUPING_MNCommentManagerAddon,
    groups,
    noRefreshGroups,
    refreshes,
  };
}

{
  const { helper, groups, noRefreshGroups, refreshes } = loadHelper();
  const noteA = { notebookId: "topic-a" };
  const noteB = { notebookId: "topic-b" };
  const events = [];

  helper.run("outer", { note: noteA }, () => {
    events.push("outer");
    helper.run("inner", { note: noteB }, () => {
      events.push("inner");
    });
  });

  assert.deepStrictEqual(events, ["outer", "inner"]);
  assert.deepStrictEqual(groups, []);
  assert.deepStrictEqual(noRefreshGroups, [{
    notebookId: "topic-a",
    trigger: { feature: "mncommentmanager.outer.noGlobalDBRefresh" },
  }]);
  assert.deepStrictEqual(refreshes, []);
}

{
  const { helper, groups, noRefreshGroups, refreshes } = loadHelper();
  assert.throws(() => {
    helper.run("broken", { notes: [{ notebookId: "topic-a" }, { notebookId: "topic-a" }] }, () => {
      throw new Error("boom");
    });
  }, /boom/);

  assert.deepStrictEqual(groups, []);
  assert.deepStrictEqual(noRefreshGroups, [{
    notebookId: "topic-a",
    trigger: { feature: "mncommentmanager.broken.noGlobalDBRefresh" },
  }]);
  assert.deepStrictEqual(refreshes, []);
}

{
  const { helper } = loadHelper(true);
  assert.throws(() => helper.run('native-callback-error', {notebookId:'topic-a'}, () => {
    throw new Error('native callback failed');
  }), /native callback failed/, 'native callback exceptions must reach the mutation caller');
}

for (const path of ['mnutil', 'undo-manager']) {
  const { context, helper } = loadHelper();
  let saved, calls = 0;
  const fn = () => ++calls;
  const install = invoke => {
    if (path === 'mnutil') context.MNUtil.undoGroupingNotRefresh = invoke;
    else {
      delete context.MNUtil.undoGroupingNotRefresh;
      context.UndoManager.sharedInstance = () => ({ undoGrouping: (_name, _id, block) => invoke(block) });
    }
  };
  install(block => { saved = block; });
  assert.throws(() => helper.run('skipped', fn), /撤销分组未执行/);
  saved();
  assert.equal(calls, 0, 'a callback received after the group closed cannot mutate');
  install(block => { block(); block(); });
  assert.equal(helper.run('repeated', fn), 1);
  assert.equal(calls, 1);
}
console.log("undo helper tests passed");
