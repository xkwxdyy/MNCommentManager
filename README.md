# MN Comment Manager

在 MarginNote 中搜索、排序、合并评论，或把评论提取到子卡片。要在多张卡片上重复同样的操作，可以把步骤保存为工作流。

[下载正式版](https://github.com/xkwxdyy/MNCommentManager/releases/latest) · [入门视频](https://www.bilibili.com/video/BV1rpEA6fEau/) · [反馈问题](https://github.com/xkwxdyy/MNCommentManager/issues)

![评论管理器：查看、排序、合并与提取卡片评论](./assets/readme/hero.svg)

## 界面预览

<picture>
  <source media="(max-width: 600px) and (prefers-color-scheme: dark)" srcset="./assets/readme/comment-panel-mobile-dark.png">
  <source media="(max-width: 600px)" srcset="./assets/readme/comment-panel-mobile-light.png">
  <source media="(prefers-color-scheme: dark)" srcset="./assets/readme/comment-panel-dark.png">
  <img src="./assets/readme/comment-panel-light.png" width="100%" alt="评论管理器浏览器演示：搜索和类型筛选、评论列表，以及底部所选评论的操作入口。">
</picture>

浏览器演示使用示例数据，不连接 MarginNote。各设备的验收情况见下方“兼容性与使用边界”。

## 安装与快速上手

请使用 **MarginNote 4.2.3** 或更高版本。

1. 安装并启用 MN Utils。
2. 从[正式发布页](https://github.com/xkwxdyy/MNCommentManager/releases/latest)下载该版本的 `.mnaddon` 安装包，导入 MarginNote。
3. 启用评论管理器，选中一张卡片，打开“评论管理”，试着搜索一条评论。
4. 删除、提取和批量处理会改变卡片内容。首次使用时，请先用测试卡片核对范围和结果。

MN Utils 是必需依赖；评论管理器不内置 `MNUtil` 或 `MNNote` 的副本。

[入门视频](https://www.bilibili.com/video/BV1rpEA6fEau/)介绍基本使用方式。[项目介绍视频](https://www.bilibili.com/video/BV1vHnE6YEhe/)提供功能概览。面板顶栏的问号图标也可以打开视频选择：优先使用已启用的 MNBrowser，其次使用可用学习集的研究浏览器，最后使用系统浏览器。

## 常用操作

### 阅读与定位

按类型筛选评论，或搜索正文。列表会显示每条评论的类型、位置和链接。即使评论折叠成摘要或缩略图，仍能搜到完整正文。

### 选择与整理

可以单选、多选，也可以选中连续范围。选中后，可复制文本或图片、跳转到关联卡片、编辑文本、合并为 Markdown 评论，或把评论提取到子卡片。

删除前请核对选区。对于纯卡片链接，长按可选择双向删除，同时移除目标卡片中的反向链接。

要调整顺序，可将所选评论上移、下移或移到指定位置。在卡片旁的快捷面板中，点按箭头逐条移动，长按可连续预览相邻评论，松手后才会移动。也可以拖动中间的手柄跨多条评论移动。列表有变化时，请重新选择。

### 快速追加评论

快捷输入支持普通文本和 Markdown，会记住上次使用的模式。

- 在桌面快捷输入窗口，按 Enter 提交，按 Shift+Enter 换行。
- 在 iPhone 和 iPad 上，按回车换行，点按顶栏的“添加”按钮提交。

未提交的草稿只保留在当前窗口会话中，重启应用后会丢失。如果还不能确认是否保存成功，窗口会保留原提交内容。请先检查目标卡片上的评论，避免重复提交。

评论管理和添加评论按钮可分别配置点按与长按动作。

### 重复处理多张卡片

把操作步骤保存为工作流后，可以调整顺序，再应用到多张卡片。每张卡片各自执行同一组步骤，不会把不同卡片的评论合到一起。

## 兼容性与使用边界

- **评论折叠**　如果当前 MarginNote 不支持折叠，其他功能仍可使用。
- **MN5 原生卡片菜单**属于内测宿主的可选接入方式。MN Utils 和评论管理器需要全局启用，并获得当前场景的运行许可；场景模板可保存许可和命令，无需额外放置工具栏按钮。
- **已有动态入口**保留自定义动作；原生菜单覆盖范围无法确认时，动态入口继续保留。接入步骤与重复入口规则见[原生卡片菜单](docs/guides/README.native-card-menu.md)。
- **MN5 验收范围**目前为 Mac 卡片菜单。旧宿主、iPad、iPhone、文档摘录菜单、键盘与 VoiceOver 的完整验收仍待完成。当前源码中的功能不一定包含在既有同版本安装包中。

<details>
<summary>评论折叠与撤销规则</summary>

### 折叠后的选择行为

折叠按钮在每条评论的复选框左侧。点已选评论的折叠按钮，会一起折叠或展开所有已选评论，包括隐藏项。点未选评论的按钮，只处理该条。保存成功后保留选区。原生摘录不参与折叠。

折叠切换会保持被点击评论的标题可见。底部“更多”菜单提供移动、处理、删除及包含隐藏评论的全选操作。

### 批量折叠与一致性

多卡片编辑器和工作流会逐卡读取评论列表版本。每次调用最多处理 200 条评论，超出时整次拒绝，不会分批写入。

写入失败后，插件会重新读取列表，在下次写入前清除过期选择。

### 工作流的撤销分组

如果工作流没有折叠或展开步骤，可以一次撤销整个工作流。否则，每个折叠或展开步骤单独撤销，其余相邻步骤一起撤销。

</details>

<details>
<summary>开发、扩展与发布配置</summary>

### 本地开发

项目固定使用 pnpm 10.34.7。安装依赖后可启动开发模式或构建安装包。

```bash
pnpm install
pnpm dev
pnpm build
```

`pnpm dev` 同时启动网页开发服务和插件实时部署监听，运行前需要确认本地 MarginNote 开发环境。正式构建生成网页资源与 `.mnaddon` 安装包，文件名中的版本取自项目清单。

### 代码位置

- `src/main.js` 与 `src/addon/MNCommentManagerAddon.js`：JavaScriptCore 入口、生命周期与工具栏命令。
- `src/bridge/WebPanelController.js` 与 `src/bridge/WebBridgeCommands.js`：浮动面板及原生通信。
- `src/comments/data/CommentData.js` 与 `src/comments/editing/CommentMutations.js`：评论读取、能力检测与内容修改。
- `src/workflows/CommentWorkflowStore.js`、`src/workflows/CommentWorkflowRegistry.js`、`src/workflows/CommentWorkflowRunner.js` 与 `src/workflows/CommentWorkflowMenu.js`：工作流存储、动作注册、逐卡执行及菜单。
- `web/`：React 与 Vite 前端源码。
- `src/update-fallback/`：更新清单和结构化更新日志的备用数据。

工作流以 JSON 保存在 MarginNote 文档目录中。调用 `foldSelectedComments` 或 `unfoldSelectedComments` 时，插件会转换从零开始的评论下标并核对列表版本。MarginNote 负责保存、回滚、刷新和撤销。

### 更新元数据

安装包上传至正式分发目录后，使用对应文件的下载地址和标识生成清单。以下参数需要替换为当前上传结果。

```bash
pnpm manifest -- \
  --download-url "<当前安装包的下载地址>" \
  --file-id "<当前安装包的文件标识>"
```

清单写入 `debug/123pan/mncommentmanager.json`，备用清单位于 `src/update-fallback/mncommentmanager.json`。`changelogUrl` 指向 MNUtils 使用的[结构化更新日志](https://api.xkwxdyy.cn/update/mncommentmanager_changelog.json)。发布前需要同步 `src/update-fallback/mncommentmanager_changelog.json` 与对应版本的实际变化。

插件标识：`marginnote.extension.mncommentmanager`。

</details>

## 反馈与问题跟踪

请在 [GitHub Issues](https://github.com/xkwxdyy/MNCommentManager/issues) 中附上设备、MarginNote 和插件版本、复现步骤及预期结果。截图前请遮住私人笔记。
