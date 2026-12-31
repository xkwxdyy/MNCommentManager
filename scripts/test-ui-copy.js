"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { scan } = require("./check-ui-copy");
const check = (source, exceptions) => scan("panel.jsx", source, () => true, [], exceptions);
const clean = { failures: [], hints: [] };
assert.deepEqual(check('<button>AI 服务来源</button>'), clean);
assert.deepEqual(check('console.log("AI Source 已设置为…")'), clean);
assert.equal(check('MNUtil.showHUD("AI Source 已设置为…")').hints.length, 1);
assert.equal(check('<button aria-label="重试同次提交"/>').failures.length, 1);
assert.equal(check('<button title="移除" aria-label="添加"/>').hints.length, 1);
assert.equal(check('MNUtil.showHUD(error.message)').hints.length, 1);
const exception = { control: "panel.jsx#reset.aria-label", text: "AI Source 来源", reason: "保留外部名称" };
assert.deepEqual(check('<button id="reset" aria-label="AI Source 来源"/>', [exception]), clean);
assert.equal(check('<button id="save" aria-label="AI Source 来源"/>', [exception]).hints.length, 1);
assert.equal(check('<button id="reset" aria-label="AI Source 来源"/>', [{...exception,reason:""}]).hints.length, 1);
assert.equal(check('<button title={label} aria-label="保存"/>').hints.length, 1);
assert.equal(check('MNUtil.showHUD(`即时生效`)').failures.length, 1);
assert.throws(() => check("<button"), /未扫描/);
const reset = source => scan("panel.jsx", source, () => true, [["panel.jsx","reset",/覆盖已有统计/,"覆盖警示"]]);
assert.deepEqual(reset('<button id="reset">重置将覆盖已有统计</button>'), clean);
assert.equal(reset('<button id="reset">重置</button>').failures.length, 1);
for (const [file, loss] of [
  ["src/workflows/CommentWorkflowRunner.js", "将对 ${context.notes.length}"],
  ["src/workflows/CommentWorkflowRunner.js", "可能需要分次撤销"],
  ["src/workflows/CommentWorkflowRunner.js", "可能已经修改卡片"],
  ["web/src/App.jsx", "${visibleButtonIds.length}"],
  ["web/src/App.jsx", "自定义工作流删除后无法恢复"],
  ["web/src/App.jsx", "（修改 ${state.noteIds?.length || 0} 张卡片）"],
  ["src/workflows/CommentWorkflowStore.js", "草稿已保留，请先核对工作流列表"],
]) {
  const source = fs.readFileSync(file,"utf8");
  assert.deepEqual(scan(file,source,() => false), clean);
  assert.equal(scan(file,source.replace(loss,""),() => false).failures.length,1,loss);
}
// A deletion sorts before the modified control. Its /dev/null hunk has no new lines.
const { execFileSync, spawnSync } = require("node:child_process");
const path = require("node:path");
const cwd = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "mn-copy-"));
try {
  const git = (...args) => execFileSync("git", args, { cwd });
  git("init", "-q", "-b", "fixture");
  for (const file of ["src/workflows/CommentWorkflowRunner.js", "src/workflows/CommentWorkflowStore.js", "web/src/App.jsx"]) {
    const target = path.join(cwd, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(file, target);
  }
  const removed = path.join(cwd, "src/first.js");
  fs.writeFileSync(removed, "const first = 1;\n");
  git("add", ".");
  git("-c", "user.name=Fixture", "-c", "user.email=fixture@localhost", "-c", "commit.gpgsign=false", "commit", "-qm", "baseline");
  fs.unlinkSync(removed);
  fs.appendFileSync(path.join(cwd, "web/src/App.jsx"), '\nMNUtil.showHUD("AI Source 已设置为…");\n');
  const result = spawnSync(process.execPath, [require.resolve("./check-ui-copy")], { cwd, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stderr, /web\/src\/App.jsx.*核对中英混排/);
} finally {
  fs.rmSync(cwd, { recursive: true, force: true });
}
console.log("UI copy fixtures passed");
