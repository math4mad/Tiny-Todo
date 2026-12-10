# Stage 38 — 待验收区（Doing 列的下半部分）

关联任务：`tiny-todo://projects/tinytodo/tasks/task_ed01e2bf1812`（拖到 DOING 即开工）
决定：策略默认 `confirm`；一个项目默认绑一个执行者但可切换；
**不新增列**，Doing 下半部分作为「待验收」。

## 数据结构：不复杂，就一个可空时间戳

```ts
Task.reviewAt: string | null   // null = 不在待验收
```

- 不新增 `stage` —— 看板列、选择器、拖拽、MCP 的 stage 语义全都不用动；
- 「做完了但等人看一眼」= `stage: 'doing'` + `reviewAt` 有值；
- **老数据不用迁移**：没有这个字段就是 `null`，按「进行中」显示
  （`normalizeTask` 里 `nullableStr(raw.reviewAt)`）。

## 实现

- `src/shared/review.ts`（纯函数，可测）
  - `splitDoing(tasks)` → `{ active, review }`（待验收按交活时间倒序）；
  - `waitingLabel(reviewAt)` → `now / 18m / 3h / 2d`。
- `librarySlice`：
  - `taskReviewRequested(id)`：设置 `reviewAt`（交活）；
  - `taskReviewResolved({id, accept})`：通过 → `stage:'done'` + 清空 `reviewAt`；
    退回 → 清空 `reviewAt`（留在 Doing，继续做）。
- 看板（`KanbanBoard`）：Doing 列 = 上半「进行中」+ 分隔线 + 下半
  **TO REVIEW / 待验收**（计数、空态提示），卡片拖拽行为不变。
- 卡片：待验收时显示 `待验收` 小徽标；右键菜单多出
  「提交验收 / 通过（完成）/ 退回继续」。
- 详情面板：`reviewAt` 有值时顶部一条黄色提示条 + **通过 / 退回** 两个按钮。
- MCP：`create_task` / `update_task` 接受 `review: true|false`；
  `present_task` 返回 `reviewAt` —— agent 可以直接「交活」。

## 验证

- `tests/review.test.ts`（4）：分组与排序、缺字段的老任务算进行中、
  `waitingLabel` 的 now/m/h/d、`reviewAt` 过 normalize 不丢；
- `npx vitest run` **263 passed**；tsc/build/lint 全绿；
- 真实窗口：看板 Doing 列出现 `TO REVIEW 1` 分区，探针卡片落在下半部分
  （上半仍是两进行中的卡）；探针随后删除。
- 顺带把早前自动化误点的坐席策略复位为默认 `confirm`（store 里
  `policies`/`projectPolicies` 已清空）。

## 下一步（同一任务的 B/C 段）

- **B**：拖到 Doing 且项目 `autoOnAgent` 开启 → 起一次 `AgentRun` →
  用任务 Chat 的坐席会话执行 → 结束写 `reviewAt`（= 交活）而不是直接 Done；
- **C**：排队、失败不重试、opencode 同路；「通过后自动 Done」已是当前行为。
