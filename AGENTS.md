# MarginNote 插件开发规则（AI 必读）

## 工作区指南

开始仓库任务前，从该仓库的 Git 根沿父目录向上查找。将同时包含 `AGENTS.md` 和 `MarginNote Addon/Tooling/internal/config/workspace-catalog.json` 的目录识别为 MarginNote Develop 工作区。同一任务首次开始前读取该目录的 `AGENTS.md` 一次。独立检出找不到该工作区时，按本仓库指南继续。

## 总则

- 本目录是 MarginNote 插件开发项目。除 `web/` 目录外，运行环境与前端 / Node 不同，不要按浏览器假设做实现。
- 保持谨慎：把每次输出当作“尝试”，先验证再扩展；优先小步改动、可回滚。

## 开发约定（oil-dev）

- 快测：`node scripts/test-{target}.js`、`npm run check:docs-hygiene`
- 重测：`node ci/run-checks.mjs ci/commands.json`
- 门禁：`npm run build`、`npm run check:docs-hygiene`、`node ci/run-checks.mjs ci/commands.json`
- 高风险：`src/addon/MNCommentManagerAddon.js`、`src/bridge/WebBridgeCommands.js`、`src/**/Comment*.js`、`build/payload.json`、`scripts/build-release.js`、`ci/`
- 禁改：`src/web-dist/`、`docs/archive/`
- 文件上限：`800`

## 文档生命周期与路由表

- **根目录白名单**：仅保留 `AGENTS.md`、`CLAUDE.md`、`README.md`、`DESIGN.md`、`CHANGELOG.md`。禁止向根目录散落审查/开发草稿，或新建 `dev-notes/`、`plans/`、`docs/reviews/`、`docs/plans/`。
- **过程文档去向**：进行中的临时草稿与日志放 `.tmp/`（不入 Git，结案即清）；已完结特性调研与审查文档统一迁入 `docs/archive/`（已由 `.ignore` 屏蔽日常检索），不作为现行规范依据。
- **现行权威入口**：
  - 界面与组件设计：[DESIGN.md](DESIGN.md)
  - 批量评论操作规范：[批量折叠与一致性](README.md#批量折叠与一致性)。工作区补充开发说明见本地 `docs/batch-comment-actions.md`
  - 发布记录：[Resources/releases/](Resources/releases/)
  - 卡片菜单与工作流说明：[原生卡片菜单](docs/guides/README.native-card-menu.md) / [工作流参数](docs/guides/README.workflow-parameters.md)

## 文档查阅与证据

- 仅在本次改动涉及不确定的 MarginNote 原生 API 或 JavaScriptCore 行为时查阅对应文档；纯文案、CSS、普通 WebView 逻辑和规则文本维护不触发原生文档加载。
- 先检查相关本地实现、`Frameworks` 头文件和现有测试；需要文档时使用可用的 mn-docs MCP，或查阅 https://mn-docs.museday.top 的相关章节。已核实且未变化的内容在同一任务中复用，无需固定先读两篇概览。
- MCP 缺失不阻塞已有证据支持的工作；仅在任务确实需要且其他证据不足时处理文档接入。
- 不猜测未知 API 的形状或副作用。查证后仍缺少决定性证据时，只暂停依赖它的部分，继续独立工作，并向用户提出一个具体问题。

## 运行时与能力差异（不要按前端思维）

- 插件运行在 JavaScriptCore 环境：没有浏览器的 `window`、`document`、`fetch`、`localStorage`、`setTimeout`、`setInterval` 等。
- 网络请求不要用 `fetch`：按文档使用系统导出的网络 API（如 NSURLConnection 相关）与回调，响应体常见为 `NSData`。
- 环境无 Base64 解码等常用工具；涉及 `NSData` 转文本或 JSON 时，严格按文档做，不要自行臆断可用 API。

## 结构与加载规则（强制）

- `src/` 原生源码按职责分层。`build/payload.json` 声明源码和生成的 Web 文件对应的包内路径。发布构建从临时目录读取清单中的 `src/web-dist/` 条目。新增或移动运行时文件时同步该清单。打包排除规则由 `build/payload-policy.json` 维护。发布包中的 Web 开发地址必须为空。`src/main.js` 中的 `JSB.require(...)` 使用包内路径。
- `main.js` 只做入口与导入：只允许在 `main.js` 调用 `JSB.require(...)`，且只允许使用 `JSB.require(...)`，不得使用 `require` 或 `import`。`JSB.require(...)` 的引入进入全局作用域，作用于所有脚本。
- 不要在 `main.js` 里定义业务函数或方法；所有实现放到独立文件，再由 `main.js` 通过 `JSB.require(...)` 导入。
- 除 `main.js` 外，任何文件禁止调用 `JSB.require(...)`，避免重复或污染全局导入行为。
- 优先用 ES6 语法（除非与运行时不兼容）；保持文件职责单一，不要把 UI、数据、命令处理混在一起。
- MarginNote 插件共享同一全局上下文，所有可能暴露到全局的标识符必须使用插件级前缀，或放入 IIFE 闭包避免泄漏。

## 全局与入口对象要点

- 入口通常是 `JSB.newAddon=function(mainPath){...}`，并返回插件实例。
- `self` 仅在实例方法内可用，代表当前插件实例；不要在模块顶层假设 `self` 存在。
- 常用全局注入对象以文档为准：`JSB`、`Application`、`Database`、`Note`、`UndoManager` 等；不确定就先查文档再用。

## 需求澄清

- 先从上下文、现有入口、配置和代码推断需求。明确且可逆的局部任务直接执行。
- 仅当无法推断的信息会实质改变产物、范围或安全性时，先问一个关键问题；回答后简短复述并继续，不追加确认回合。
- 已授权按假设继续时说明假设即可；外部写入、发布、破坏性操作仍需相应授权。

## 调试与验证

- 日志统一用 `console.log`，不要用 `JSB.log`。
- 构建无语法校验功能；改动后至少做一次人工检查（重新阅读代码）。

## Web 页面

- `web/` 目录下是 React 项目，通过 Vite 构建，作为面板嵌入 MarginNote。
- `web/` 里的代码运行在浏览器 WebView 环境中，可以使用 React、DOM、`window`、`document` 等前端能力；`src/` 里的插件代码运行在 JavaScriptCore 环境中，不要混用两边 API。
- 前端页面与插件层通过 bridge 通信，前端统一从 `web/src/lib/mnBridge.js` 引入 `MNBridge` 并调用 `MNBridge.send(command, payload)`。
- 新增 bridge 命令时：
  - 前端页面只负责按约定发送 `command`
  - 插件侧在 `src/bridge/WebBridgeCommands.js` 中添加同名命令函数
- 不要在前端页面里直接假设可以访问 MarginNote 原生对象，如 `Application`、`Database`、`Note`、`JSB`；这类能力只能在 `src/` 里的插件脚本中使用。
- 不要修改 `src/web-dist/`，而应当修改 `web/` 目录下的文件。

## Web 持久化规则（强制）

- WebView 前端不是业务数据真源；用户数据、插件配置、导入导出预设、API Key、任务/收藏/映射关系等持久化数据必须通过 bridge 交给 `src/` 插件层保存。
- 在 MarginNote WebView 中，`localStorage` 不能作为长期存储。它可能在某些加载方式下跨页面保留，但受 origin、文件路径、WebView 生命周期、插件更新或重装影响，不能承担长期可信的数据边界。
- `web/` 中禁止把业务数据写入 `localStorage`、`sessionStorage`、`indexedDB`、`CacheStorage` 或 Service Worker 缓存；这些最多用于可丢失的 UI 状态，如当前 tab、折叠状态、搜索草稿。
- 小型开关、面板显示状态、窗口 frame、最近模式优先用 `NSUserDefaults`，key 必须带插件级前缀。
- 结构化数据、列表、导出预设、用户生成内容优先保存到 `Application.sharedInstance().documentPath + "/<AddonId>/"` 下的 JSON 文件。
- 临时上传、分块传输、中间文件放到 `Application.sharedInstance().tempPath + "/<AddonId>/"`，完成后校验并移动到 `documentPath`。
- JSON 文件读写优先使用 `NSJSONSerialization` + `NSData.writeToFileAtomically(path, true)`；读取时处理空文件、非法 JSON、schema 版本迁移和默认值兜底。
- 写 `NSUserDefaults` 时不要传 `undefined`、`null`、函数、循环对象或未验证的 Native 对象；结构化小对象优先 `JSON.stringify` 后保存字符串，读取时 `JSON.parse` 兜底。
- 新增 Web 持久化需求时，先在 `src/bridge/WebBridgeCommands.js` 增加命令，再在插件侧存储模块实现读写，Web 侧只能调用 `MNBridge.send(command, payload)`。
- 如果历史版本已经使用 `localStorage` 保存业务数据，只允许做一次性迁移：读取 allowlist key，发 bridge 写入 Native，成功后清理旧 key；迁移后不得继续双写。

## 缺陷跟踪入口

- 对应仓库为 `xkwxdyy/MNCommentManager`。涉及跨插件或历史行为时，检查本仓和有权访问的历史 Issues，确认是否已有相同问题。
- 在 MarginNote Develop 中按共享指南登记。需要共用脚本时，读取工作区根下的 `MarginNote Addon/Tooling/internal/skills/agents/github-issue-tracker/SKILL.md`。独立检出可用本地 `gh` 处理已获授权的 Issue。

## 测试版安装与重启

- 本机安装与重启按当前会话的操作权限执行。使用已通过验证的测试安装包。
- 参考工作区根下 `MarginNote Addon/Tooling/internal/workflows/build.zsh` 的安装流程，使用已验证的 `.mnaddon` 包和包内 `addonid` 定位目标，不复制可能包含旧网页产物的源码目录。
- 安装前备份现有插件文件，正常退出应用后替换对应插件目录；安装后核对文件与包内资源一致，再启动 MarginNote。正常退出失败时保留现有安装，不因该约定自动强制结束应用。
- 正式发布、推送、上传或更新其他插件需按各自范围执行。

## 专用验收数据

- Mac 功能验收使用独立的学习集、测试卡片及评论。按当前会话的操作权限写入，并在写入前说明范围。
