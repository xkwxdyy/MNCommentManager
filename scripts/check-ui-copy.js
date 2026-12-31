"use strict";
const fs = require("node:fs");
const { execFileSync } = require("node:child_process");
const { createRequire } = require("node:module");

// Use Vite's locked parser, including in pnpm's isolated dependency layout.
const exceptions = [
  { control: "web/src/components/CommentModules.jsx#p.正文", text: "也能识别 HtmlMD 标题。", reason: "HtmlMD 为兼容的标题格式名" },
];
const banned = new Set(["即时生效", "去掉所有链接", "确认去掉所有链接？", "重试同次提交",
  "自动隐藏重复动态入口", "回车换行，点按顶栏添加评论", "设置操作参数"]);
const contracts = [
  ["web/src/App.jsx", "dynamic-button-preview-summary", /\$\{visibleButtonIds.length\} \/ \$\{buttonOrder.length\}/, "可见与全部按钮数"],
  ["src/workflows/CommentWorkflowRunner.js", "message", /将对\s*\$\{context.notes.length\} 张卡片执行 \$\{workflow.steps.length\} 个步骤/, "卡片数和步骤数"],
  ["src/workflows/CommentWorkflowRunner.js", "message", /可能需要分次撤销/, "分次撤销提醒"],
  ["src/workflows/CommentWorkflowRunner.js", "summary", /未完成，在第 .*failedStep.*步停止。.*可能已经修改卡片/, "部分执行及停止步骤"],
  ["web/src/App.jsx", "workflow-delete-description", /自定义工作流删除后无法恢复/, "不可恢复提醒"],
  ["web/src/App.jsx", "execute", /\$\{state.noteIds\?\.length \|\| 0\} 张卡片/, "执行卡片数"],
  ["src/workflows/CommentWorkflowStore.js", "Error", /无法确认工作流是否已保存。草稿已保留，请先核对工作流列表/, "保存未确认提醒"],
];

function scan(file, source, changed, rules = contracts, exemptions = exceptions) {
  const { parseSync } = createRequire(require.resolve("vite"))("rolldown/experimental");
  const { program, errors } = parseSync(file, source);
  if (errors.length) throw Error(file + " 未扫描，无法解析 " + errors[0].message);
  const failures = [], hints = [], pending = rules.filter(([path]) => path === file);
  const raw = n => source.slice(n.start, n.end);
  function visit(n, control = "", prop = "") {
    if (!n || typeof n !== "object") return;
    if (Array.isArray(n)) return n.forEach(child => visit(child, control, prop));
    if (n.type === "VariableDeclarator") control = n.id.name;
    if (n.type === "JSXElement") {
      const open = n.openingElement;
      const attr = key => open.attributes.find(a => a.name?.name === key)?.value;
      control = attr("id")?.value || attr("onClick")?.expression?.name || attr("className")?.value || attr("className")?.expression?.quasis?.[0].value.cooked || open.name.name;
      prop = "正文";
      const copy = key => attr(key)?.value;
      const mismatch = copy("aria-label") && copy("title") && !copy("title").startsWith(copy("aria-label"));
      const mixed = attr("aria-label") && attr("title") && !!copy("aria-label") !== !!copy("title");
      if ((mismatch || mixed) && changed(n.start, open.end))
        hints.push(file + ":" + source.slice(0,n.start).split("\n").length + " 检查标题与辅助名称是否一致");
    }
    if (n.type === "JSXAttribute") {
      prop = n.name.name;
      if (!["aria-label","title","placeholder","alt","label","body","description"].includes(prop)) return;
    }
    if (n.type === "Property") {
      prop = n.key.name;
      if (!/^(title|label|message|body|checkboxLabel|description|placeholder)$/.test(prop)) prop = "";
    }
    if (n.type === "CallExpression" || n.type === "NewExpression") {
      const method = n.callee.name || n.callee.property?.name;
      if (/^(log|debug|warn|error|send)$/.test(method)) return;
      if (/^(showHUD|confirm|alert|notifyStatus|tableItem|item|Error|label|button|setError)$/.test(method)) {
        control = method;
        prop = "提示";
      }
    }
    if (["VariableDeclarator","JSXElement","NewExpression"].includes(n.type)) {
      for (let i = pending.length - 1; i >= 0; i--) {
        if (pending[i][1] === control && pending[i][2].test(raw(n))) pending.splice(i, 1);
      }
    }
    if (prop && ["Literal","TemplateLiteral","JSXText","MemberExpression"].includes(n.type)) {
      const copy = (typeof n.value === "string" ? n.value : raw(n)).trim();
      const key = file + "#" + control + "." + prop;
      if (banned.has(copy) || (n.type === "TemplateLiteral" && !n.expressions.length && banned.has(n.quasis[0].value.cooked))) failures.push(key + " 禁用旧句 " + copy);
      if (changed(n.start,n.end) && !exemptions.some(e => e.control === key && e.text === copy && e.reason?.trim())) {
        const reason = /(?:error|err|cause|exception)\.message|String\((?:error|err|e)\)/i.test(copy) ? "异常直出"
          : /推荐|赋能|一键|搞定|^处理$|^操作$|^AI$/.test(copy) ? "核对动作含义"
          : /[\u4e00-\u9fff]/.test(copy) && /[a-z]{2,}/i.test(copy.replace(/\$\{[^}]+\}|\b(?:API|OCR|Markdown|HTML|Pin|MarginNote|AI|ID|Esc|Enter|Shift|URL|PDF)\b/gi,"")) ? "核对中英混排" : "";
        if (reason && (n.type !== "MemberExpression" || reason === "异常直出"))
          hints.push(key + ":" + source.slice(0,n.start).split("\n").length + " " + reason);
      }
    }
    for (const child of Object.values(n)) visit(child, control, prop);
  }
  visit(program);
  for (const [,id,,description] of pending) failures.push(file + "#" + id + " 缺少" + description);
  return { failures, hints: [...new Set(hints)] };
}

if (require.main === module) {
  try {
    const files = fs.globSync(["src/**/*.js","web/src/**/*.{js,jsx,mjs}"], {exclude:["src/web-dist/**","**/*.test.*","web/src/test/**"]});
    for (const [file] of contracts) if (!files.includes(file)) throw Error(file + " 未扫描");
    const git = (...args) => execFileSync("git",args,{encoding:"utf8"});
    const changes = new Map();
    const refs = git("for-each-ref","--format=%(refname)","refs/heads/main").trim();
    const head = git("rev-parse","HEAD").trim();
    const base = refs && git("rev-parse",refs).trim() !== head
      ? git("merge-base","HEAD",refs).trim() : git("rev-list","-1","--skip=1","HEAD").trim() || head;
    let current;
    for (const line of git("diff","--no-ext-diff","--diff-filter=d","-U0",base,"--","src","web/src").split("\n")) {
      if (line.startsWith("+++ b/")) changes.set(current = line.slice(6), []);
      const hunk = line.match(/^@@ .*?\+(\d+)(?:,(\d+))? @@/);
      if (hunk) changes.get(current).push([Number(hunk[1]), Number(hunk[2] ?? 1)]);
    }
    for (const file of git("ls-files","--others","--exclude-standard","--","src","web/src").split("\n")) changes.set(file,[[1,Infinity]]);
    let count = 0;
    for (const file of files) {
      const source = fs.readFileSync(file,"utf8");
      const offsets = [0];
      for (const match of source.matchAll(/\n/g)) offsets.push(match.index + 1);
      const ranges = (changes.get(file) || []).map(([line,size]) => [offsets[line-1], offsets[line-1+size] ?? source.length]);
      const result = scan(file, source, (start,end) => ranges.some(([a,b]) => start < b && end > a && b > a));
      for (const hint of result.hints) console.warn("提示",hint);
      for (const error of result.failures) console.error("阻止",error);
      count += result.failures.length;
    }
    console.log("文案检查", files.length, "个文件，阻止",count,"项");
    if (count) process.exitCode = 1;
  } catch (error) {
    console.error("文案未完整扫描", error.message);
    process.exitCode = 1;
  }
}
module.exports = { scan };
