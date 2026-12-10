# Stage 30 — 调研（Research）成为项目里的一等公民

关联任务：`tiny-todo://projects/tinytodo/tasks/task_33d959e33b2b`

## 需求

1. 带 `Research`（💻 调研）标签的 task，应该在**项目 tab 里单独列出**；
2. 调研类任务「做完了」，但它留下的 **memo 才是待确认 / 待落地**的内容。两个方案：
   - 方案1：新建一条 feature task，关联到已完成的调研项；
   - 方案2：建 `Research Memo` tab 记录调研结果，关联到已完成的调研项。

两个方案并不冲突，所以都做了：**独立的 Research 页**（方案2 的形态）+ **从 memo
一键派生后续 feature task 并回链**（方案1 的形态，不自动创建，避免噪音）。

## 实现

### 1. 字段：`Task.sourceTaskId` + `Task.sourceMemoId`

```ts
/** 这个待办是从哪个调研任务派生出来的 */
sourceTaskId: Id | null
```

普通实体字段：`normalizeTask` / `makeTask` / MCP `create_task`、`update_task`、
`presentTask` 都支持。参与合并与同步，无需额外存储。

`sourceMemoId` 记录「这条后续是从哪条 memo 派生的」——**一条 memo 只派生一条后续**。
它存在之前建的后续任务没有这个字段，`followUpForMemo()` 会退回用 notes 里的
`tiny-todo://memos/<id>` 链接识别，所以老数据也不会被重复派生。

### 2. 规则 —— `src/shared/tags.ts` + `src/shared/research.ts`（纯函数）

- `isResearchTag(tag)`：`preset === 'research'` **或** 标题（去 emoji、忽略大小写）
  是 `research` / `调研` —— 预置标签出现之前手工建的 `Research` 也算。
- `groupResearch(library, projectId)`：把调研任务分成
  - `open`（还在查）
  - `done`（已有结论，按完成时间倒序）

  每项带 `memos`（pinned 优先、再按更新时间倒序）和 `followUps`
  （`sourceTaskId` 指回来的后续任务）。**两个分组都按「置顶 → 手动序」排**，
  已完成的项目不会因为刚完成就跳到最前。
- `followUpDraft(research, memo, project)`：后续任务的标题与正文
  - 标题：`落地：<memo 标题 | 调研标题>`
  - 正文：`来源调研：<task uri>` + `来源 memo：tiny-todo://memos/<id>` + memo 正文
    （上限 4000 字，超出时注明“完整内容见原 memo”）
- 选择器 `selectProjectResearch`（`store/selectors/views.ts`）从**整个库**构建，
  不受看板过滤器影响 —— 调研是阅读视图，不是一列。

### 3. UI —— 项目页新增 **Research / 调研** 页签

位置在 `Board` 与 `Chat` 之间（`PROJECT_TABS` + `ProjectView.TABS`）。

- 「进行中」：调研任务行 + 已有 memo 数 + 阶段；展开看 memo 预览（点开进入编辑器）。
- 「已有结论」：已完成的调研，每行显示完成时间、memo、后续任务数。
  - 每条 memo 右侧 **生成后续**：按 `followUpDraft` 建一条 `✨ Feature` 待办
    （`stage: todo`、`sourceTaskId` 指向调研任务、`sourceMemoId` 指向这条 memo），toast 提示；
    已经派生过的 memo 换成 **已派生** 标记，点击打开那条任务，重复点击不会建第二条；
  - 任务没有 memo 时禁用并提示「在它上面写 memo 就是结论」；
  - 已有后续任务时在行内列出（点击直接打开），不再显示按钮。
- 空状态写明「给待办打上 💻 调研 标签就会出现在这里」。

## 验证

- `npx tsc -b`、backend tsc、`npm run build`、`npm run lint` 全绿。
- `npx vitest run`：**202 passed**，新增 `tests/research.test.ts`（18 个）：
  预设/手建/中英文标签识别、项目范围与全库范围、open/done 分组、两组排序、
  memo pinned 排序、删除任务与删除 memo 的过滤、后续任务回链、
  `followUpForMemo`（字段命中 / 旧数据 notes 兜底 / 不串到别的 memo）、
  `followUpDraft` 的标题/双链路/截断/空 memo。
- 实机（运行中的 app，真实库）：
  ```
  research tags: [ 'tag_4a65899fa058=💻 Research' ]
  open: 1   - sync: peers[] 多对端同步（星型 → 网状） | memos=0
  done: 3   - 调研Git worktree 的 实现和显示 | memos=1 «Git worktree 调研 + 接入可行性报告»
            - 分布式项目文件存储信息      | memos=1
            - 调研-已完成Trea的集成       | memos=1
  ```
  用 MCP 建了一条 `sourceTaskId=task_6acd397af65a` 的后续任务后，同一脚本显示该调研
  的 `followUps=1` —— 回链可用；验证后已删除探测任务。

## 边界

- 调研页只读 + 派生活动，不改变任务所在列：调研任务仍然出现在 Board / List 里
  （「单独列出」= 有独立页面，不是从别处移除）。
- 派生不会自动发生：调研完成时只提示「memo 是待确认内容」，点一下才建后续任务。
- 一条 memo 只派生一条后续任务（`sourceMemoId` 判定，旧数据用 notes 链路兜底）；
  不同 memo 仍可各自派生。
