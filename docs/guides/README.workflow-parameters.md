# 工作流动作参数

从 2026-09-22 起，动作可以用 `parameterSchema` 数组声明参数。原生动作注册表定义并校验参数，WebView 通过 `getActionCatalog` 获取独立的 JSON 副本。合并评论动作已使用这套配置。

```js
registerAction({
  id: "example.repeat",
  title: "示例动作",
  scope: "both",
  parameterSchema: [
    { key: "count", label: "次数", type: "number", min: 1, max: 10, integer: true, default: 1 },
    { key: "enabled", label: "启用", type: "boolean", default: true },
    { key: "text", label: "文本", type: "string", maxLength: 256 },
    { key: "mode", label: "模式", type: "enum", required: true, choices: [
      { value: "a", label: "模式 A" }, { value: "b", label: "模式 B" }
    ] }
  ],
  run(context, options) { /* options 已通过 Native 校验 */ }
}, "example.patch");
```

- 每个动作最多声明 24 个参数。`key` 必须以字母开头，只能包含字母、数字和下划线。不能重名或使用原型相关名称。
- 支持 `string`、`boolean`、`number` 和 `enum`。注册表会检查类型、默认值、数值范围、字符串长度和枚举成员。字符串不会自动转成数字或布尔值。参数不能包含可执行脚本。
- 字符串 `escapedNewlines: true` 沿用原合并表单的 `\n` 换行输入。
- `required` 表示缺省且无 default 时拒绝执行。可选值可清除或恢复默认；默认值在 Native 执行校验时应用。
- 声明了 `parameterSchema` 的动作会拒绝未知参数。未声明的旧扩展仍保留原有 JSON `options`。
- 保存、预览和执行时都会校验参数。执行时，所有步骤通过校验后才会请求确认并分组撤销。确认期间修改原始 `options` 不会改变本次执行的参数。
- WebView 只保留草稿，通过 bridge 将配置交给插件保存。

验证：`node scripts/test-workflow-parameters.js`、`node_modules/.bin/vitest run web/src/components/WorkflowParameters.test.jsx`。VM/DOM 测试和构建不替代 MarginNote 设备验收。
