# Stage 32 — 卡片上的 URI / 聊天入口 + AI Elements 风格的输入框

关联任务：`tiny-todo://projects/tinytodo/tasks/task_203818011bdb`

## 需求

1. Task card 增加 **URI 拷贝** 按钮和 **跳转至 Chat** 按钮；
2. 跳转时带着 URI，直接填入 chat 输入框；
3. chat 页面的 prompt input 改用 shadcn/ai-elements 的 `prompt-input`。

## 实现

### 1. 卡片按钮（`TaskRow`）

悬浮在卡片上时出现三个小按钮（原来的 `@` / `⋯` 右侧）：

| 按钮 | 行为 |
|---|---|
| 📋 Copy to-do URI | `taskUri(project, task.id)` 写剪贴板 + toast（复用 `task.linkCopied`） |
| 💬 Open in chat | `uiActions.openProjectChat({ projectId, text: '@pi ' + uri + ' ' })` —— 默认交给 pi 坐席 |
| 📌 置顶（列表行） | 之前只有右键菜单，现在卡片上也能一键切换 |

没有项目的待办点「Open in chat」会提示「先给这条待办指定项目」。

### 2. 跳转 + 预填

`uiSlice` 新增：

```ts
chatPrelude: { key: string; text: string } | null   // 一次性草稿
openProjectChat({ projectId, text })                // 切到 view=project + tab=chat + 填草稿
chatPreludeTaken()                                  // 输入框取走后清空
```

`ChatThread` 在挂载/`prelude` 变化时按 `project:<id>` / `task:<id>` 匹配自己的 scope，
取出文本填进 `draft` 并清空 prelude —— 之后就是普通草稿，用户可以直接补指令或回车发送。

### 3. PromptInput（ai-elements API 的本地实现）

`src/components/ai-elements/prompt-input.tsx`，按 registry 的 API 拆分：

```
<PromptInput value onValueChange onSubmit status>
  <PromptInputHeader/>   提及菜单（mention popover）挂这里
  <PromptInputBody>
    <PromptInputTextarea/>   自适应高度（上限 112px）、Enter 发送 / Shift+Enter 换行
    <PromptInputSubmit/>     状态驱动：ready 时 ↑；streaming 时转圈/停止
  </PromptInputBody>
  <PromptInputFooter><PromptInputTools/><PromptInputButton/></PromptInputFooter>
</PromptInput>
```

- `PromptInputMessage = { text, files }`，`status: ready | submitted | streaming | error`；
- 表单化（`<form>`）→ 原生回车提交语义，子组件的 `preventDefault()` 可拦截
  （`@` 补全用方向键/回车选中时不会顺带发送）；
- 暂不支持附件与模型选择：坐席聊天没有附件通道，模型在设置里选。

`ChatComposer` 改为在其上组装：`@` 补全弹层放 `PromptInputHeader`，内置 agent 的
chips 放 `PromptInputTools`，按钮与提示语在 `PromptInputFooter`。

### 4. 新建待办的两种行为

设置 →「新建待办」：**弹出详情**（默认）/ **直接添加**。

- `uiSlice.createOpenDetail`（默认 `true`），落在 app store 的 `task.createOpenDetail`；
- `useCreateTask` 建完任务后按它决定是否 `selectTask` + `setDetailOpen(true)`；
  快速添加、看板列头 `+`、⌘K 都走同一个 hook，所以三处行为一致；
- 建完自动**选中标题**（`uiSlice.selectTitleFor`），直接打字就是替换占位符
  「New to-do」。注意：详情面板是 Radix Dialog，它会在挂载后把焦点抢到第一个字段，
  所以选中动作放在**两帧之后**（`requestAnimationFrame` ×2）才不会被清掉 —— 这是实测出来的。

### 5. 「Open in chat」的默认坐席

按项目**实际就位**的坐席选：pi 已就位 → `@pi`；否则 opencode 就位 → `@opencode`；
都没就位 → 仍填 `@pi`（发送时聊天会提示去标题旁启用）。

## 验证（真实窗口，辅助功能驱动）

- 项目 → Board → 任一卡片 → 点「Open in chat」：
  view 切到 `project#chat`，输入框里的值是
  `@pi tiny-todo://projects/tinytodo/tasks/task_5e96cc5a9d18 `（截图 + AX 确认，带尾随空格）；
  前缀是普通文本，可改成 `@opencode` 或删掉再发；
- 输入框已换成新组件（screenshot：圆形 ↑ 提交按钮、chips 移到输入框下方）；
- 65 张卡片各有一组按钮（AX 树里 65 个 "Open in chat"），说明列表/看板都生效；
- 新建（默认「弹出详情」）：QuickAdd 输入标题回车 → 右侧详情面板自动打开（`Close details`
  按钮出现、标题在详情里的 textarea 中）；
- 标题自动全选：探针日志 `[select-title] 0-15 of 15 active=true`（整段选中且焦点在标题框）；
- 切到「直接添加」后同样操作 → 详情**不**打开；设置写入
  `task.createOpenDetail`（真→假都持久化）；验证后已恢复默认（true）并删掉两个探针任务；
- `npx tsc -b`、`npm run build`、`npx vitest run`（227 passed）、oxlint 全绿。
