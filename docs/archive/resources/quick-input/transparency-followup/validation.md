# MN5 透明问题后续排查

日期：2026-10-13。关联 [Issue #71](https://github.com/xkwxdyy/MNCommentManager/issues/71)。

## 已知事实与判断边界

用户再次反馈快速输入框整体高度透明；截图中的标题、正文和按钮同时变淡。此前调整学习视图内部的插入位置未解决实际问题。本机观察也出现其他插件面板整体变淡，但直接挂到窗口的日志面板清晰可见。该差异支持检查学习内容视图的显示处理；目前没有取得宿主修改透明度的调用或有效的透明度日志，不能把该判断写成已确认根因。

此前的独立工作目录已不存在。此次从 v0.1.26 和完整的 keyboard-safety-review/implementation.patch 恢复验证副本，原工作目录的工作流业务源码及同步冲突均保留。

本机安装文件另已被 0.1.25 工作流测试版替换。该版本的 main.js 没有加载 QuickCommentController，不能把现有磁盘文件视为完整的快速输入审查版。此前运行中的窗口是否仍使用旧控制器，尚未取得决定性证据。安装历史已从“支持工作流菜单自定义”聊天和本机文件核实。

## 局部修复方案

输入框挂到其所属窗口，位于学习区域所属的窗口子视图上方，保留其他窗口覆盖视图顺序。布局把学习区域的 bounds 转换为同一窗口的坐标，输入框继续覆盖学习区域；重复打开不强制移到最顶层。无法识别窗口归属时沿用原内容定位方案。代码不修改宿主或其他插件的透明度，已有关闭动画、键盘事件和草稿逻辑继续保留。

新增模拟在旧代码下首先因输入框仍位于学习视图内而失败。修复后，学习区域的父视图透明度降低不会影响输入框；偏移、尺寸变化、重复打开、宿主覆盖顺序及主动关闭渐隐均通过。这些结果证明局部方案的代码行为，不能替代 MN5 实际显示验收。

## 本次验证

快速输入前端专项45项、原生输入、键盘、退场回归及120轮草稿安全模拟通过。模拟中40次保存新增40条评论，80次草稿重开和80次提交重放均符合预期，240个迟到请求被拒绝。新控制器已人工复读并通过语法检查。

测试包以先前快速输入审查包为基础，仅替换 QuickCommentController.js；其他包内资源逐字节相同。ZIP 完整性、35个文件和全部 JavaScript 文件语法检查通过。包体摘要见 [package-report.json](package-report.json)。

测试包为 [mn-comment-manager-v0.1.26-quick-input-window-test.mnaddon](../../../dist/mn-comment-manager-v0.1.26-quick-input-window-test.mnaddon)。完整原生源码为 [QuickCommentController.js](QuickCommentController.js)，增量补丁为 [window-placement.patch](window-placement.patch)，新增回归为 [test-quick-comment-window-placement.js](test-quick-comment-window-placement.js)。复验时先从 v0.1.26 应用此前的完整审查补丁，再应用此次增量补丁，并把新增回归放到 scripts 目录执行。

## 安装影响与待验收

开发准备阶段未安装、提交、推送或发布。用户随后明确要求安装并测试；该独立测试包已安装并暂时替换工作流测试版，完整备份与恢复位置见下述安装记录。该操作未修改评论或工作流数据，原工作目录的源码整合尚未执行。

安装方向已确认。仍待在 MN5 实际界面检查刚打开、输入中、重复打开、切换界面、尺寸变化和收起键盘后的显示。真实 iPad、iPhone 以及 MN4 回归仍待验收，Issue 保持开放。

排查结论和待验收状态已同步到 [Issue #71 的后续记录](https://github.com/xkwxdyy/MNCommentManager/issues/71#issuecomment-6141663634)。

## 本次安装与复测

用户明确要求安装并测试后，当前0.1.25工作流测试版已完整备份，备份中的文件逐字节核验通过。测试包通过MarginNote原生导入和替换流程安装；宿主提示新版本立即生效，35个安装文件与包内资源一致，无额外文件。安装报告及完整备份位置见 [local-install-report.json](local-install-report.json)。

本轮从实际安装包解压并执行原生模拟，窗口层级、输入、键盘、退场和120轮草稿安全回归通过；前端专项45项再次通过。真实宿主主面板已打开，并正确读取验收卡片。测试期间没有提交真实评论。

用户补充：面板主动拖拽后会重新处于最顶层并恢复显示。该反馈支持继续检查视图排列与显示状态之间的关系；MarginNote是否存在相关缺陷尚未证实。此次未修改主面板拖拽实现。

本机界面自动化能够读取窗口、截图并操作原生按钮，但卡片坐标点击持续返回 noWindowsAvailable。窗口重新定位、前置及重新绑定后仍未完成坐标操作，因此快速输入实际显示与拖拽前后对比未取得完整证据。该限制不影响已经核实的安装文件和自动回归结果。真实iPad、iPhone及相关宿主显示验收继续保留，Issue保持开放。

安装包内浏览器回归随后通过，覆盖桌面、手机、平板、低高度、深浅主题与减少动态效果，检查输入、关闭后草稿恢复和模拟提交；页面未报告脚本错误。结果见 [installed-package-browser/report.json](installed-package-browser/report.json)。

临时浏览器测试服务已停止。本次安装和测试结果已同步到 [Issue #71](https://github.com/xkwxdyy/MNCommentManager/issues/71#issuecomment-6143244491)。

## 宿主开发者说明补充

2026-10-13，用户转贴开发者说明：MN5顶部胶囊保护区域与插件视图重叠时，宿主降低透明度。hg 21156、21171报告将上限由0.25提高为0.6并增加有限次数提示，代码完成不代表已经上线。此前把层级本身视为主要原因的判断由该说明修正；窗口挂载测试仍不能作为透明问题已解决的证据。说明原文见 [host-developer-report.md](host-developer-report.md)，后续方案见 [host-protection-prd.md](host-protection-prd.md)。该方案尚未确认或实施。
