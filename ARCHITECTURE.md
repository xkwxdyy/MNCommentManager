# MNCommentManager 开发入口

从 `src/mnaddon.json` 核对插件标识、宿主最低版本、手写面板和事件。
`src/main.js` 按包内路径加载 JavaScriptCore 模块，只有此处调用 JSB.require。
`build/payload.json` 决定发布内容，新增运行时模块须同步检查清单和加载顺序。

## 一次评论操作的路径

1. `web/src/App.jsx` 维护选择、当前卡片、订阅、手势和弹窗，渲染层调用 MNBridge。
2. `web/src/lib/mnBridge.js` 通过 mnaddon://bridge?payload= 发送请求。
3. `src/bridge/WebPanelController.js` 接收请求，`WebBridgeCommands.js` 分发命令。
4. `src/comments/editing/CommentMutations.js` 执行评论修改并生成卡片链接。
   app:// 是宿主版本名之后的链接片段，例如 marginnote4app://note/。
5. 回执返回面板。异步更新需核对卡片标识和折叠版本，业务数据由原生端保存。

## 修改位置

- 工作流草稿、签名与退出判断在 `web/src/lib/workflowDraft.js`。
- 批量失败摘要和设置回执在 `web/src/lib/batchFeedback.js`。
- 评论筛选、分组、折叠和格式剪贴板在 `web/src/lib/commentProjection.js`。
- 面板焦点与输入事件辅助函数在 `web/src/lib/panelInteraction.js`。
- 原生交互在 `src/native-ui/`，快速评论在 `src/quick-input/`。
- 共享能力探测母版由 `shared/shared-lock.json` 固定，未加入运行时。
  禁止随包分发 MNUtils。原生类名与面板契约见 `contracts/ipc-contract.json`。

## 验证

使用 Node 24。运行 `npm run check` 做快速检查，`npm test` 跑完整离线套件。
`npm run test:runtime-isolation` 单独检查宿主依赖隔离。
`npm run pack` 调用原发布构建器。不要手改生成的 Web 资源。
行数上限和根目录安装包数量见 `ci/arch-ratchet.json`。
离线检查不能验证宿主手势、共装时类注册或设备上的回执时序。
