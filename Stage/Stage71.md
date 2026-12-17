# Stage 71 — 提案状态机修复（archived 可恢复 / 补记完成）

关联任务：`tiny-todo://projects/tinytodo/tasks/task_c520d38f4af7`

## 需求

`proposal_869032bc8ba4`（P0）改为 `archived` 后，卡片上的收尾菜单消失，无法改为 `done` 或回到 `active`，归档成了单向终点。

- 已归档提案可恢复为 `active` / `drafting`；
- 已归档提案可在名下卡片全部完成时直接补记为 `done`；
- 归档只改提案状态，不改 derived progress 与子卡状态；
- 提供状态切换 UI 与后端 / reducer 校验，并补测试。

## 实现

### 1. 共享状态机 —— `src/shared/proposals.ts`

- 抽出 `proposalProgressFromTasks(tasks)`，`proposalProgress(library, id)` 改为调用它；
  新增 `proposalAllTasksDone(progress)`（至少一张卡且全部 completed）。
- 新增 `canTransitionProposalStatus(from, to, progress)`：
  - `archived` → `active` / `drafting` 始终允许；`archived` → `done` 仅当全部卡片完成；
  - `done` → `active`（重新开启）/ `archived`；
  - `drafting` / `active` → `archived`；→ `done` 仅当全部卡片完成；
  - `drafting` → `active`；同状态为不改动；
  - 其余流转（如 `archived` → `done` 但仍有未完成卡片、`active` → `drafting`、`done` → `drafting`）拒绝。

### 2. 校验路径

- **页面 reducer**（`src/store/librarySlice.ts` `proposalUpdated`）：变更 `status` 前按当前提案名下未删除卡片的进度校验；非法流转整条忽略，不修改状态与任务。
- **MCP**（`backend/mcp/tools/proposals.ts` `update_proposal`）：`status` 与当前不同且不满足状态机时抛 `RpcToolError`；成功只更新提案行，不触碰任务。更新工具描述说明归档可恢复与完成条件。

### 3. 状态切换 UI —— `src/components/proposals/ProposalStatusMenu.tsx`

- 从 `ProposalCard.tsx` 抽出状态菜单，组件预算保持 ≤400 行。
- 可收尾的 `active` / `drafting` 提案仍显示「收尾」菜单（标记完成 / 归档）。
- `archived` 提案显示「状态」菜单：标记完成（仅全部卡片完成时出现）、恢复为进行中、恢复为草稿。
- `done` 提案显示「状态」菜单：重新开启为进行中、归档。
- `ProposalCard` 的徽章仍用有效状态展示；归档后 `ready to close` 徽章隐藏，但状态菜单始终可用。
- i18n 新增 en/zh 文案：`proposal.statusMenu`、`proposal.statusMenuHint`、`proposal.restoreActive`、`proposal.restoreDraft`、`proposal.reopenActive`。

## 验证

- `tests/proposals.test.ts` 新增 4 项（共 24 项）：
  - reducer：`archived` → `active` / `drafting` / `done` 均生效，任务仍为 completed、derived progress 仍为 100%；
  - reducer：`archived` 但仍有 open 卡片时 `done` 被忽略，状态与任务不变；
  - 状态机纯函数：归档恢复、补记完成门禁、`done` 重开、`active`/`drafting` 规则与非法流转；
  - MCP：`archived` → `done` / `active` / `drafting` 成功且进度保持 2/2；未完成时拒绝 `archived` → `done` 与 `active` → `done`。
- `npm test`：**83 文件 / 836 测试全部通过**。
- `npm run build`、`npm run lint`（仅既有 2 条 warning）、`npm run check:size`（162 文件全部 ≤400 行）通过。
- `npx tsc -p backend/tsconfig.json --noEmit`：本次触碰文件无新增错误。
- dev app 后端重新构建并启动，`/health` 正常。

## 边界

- 归档只改提案行的 `status`，不写任务、不重算/落库 progress（progress 始终由卡片实时推导）。
- `archived` → `done` 需要至少一张卡且全部 completed；空提案不可直接标完成。
- 仍不允许 `archived` → `done` 时自动关闭未完成卡片；先完成卡片或恢复为 `active` 再继续推进。
