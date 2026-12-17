# Stage 77 — 人类信箱 P0 + P1（待决队列 / 决议记录）

关联任务：`tiny-todo://projects/tinytodo/tasks/task_f7793e99e12a`
关联提案：`tiny-todo://projects/tinytodo/proposals/proposal_dff033dd490f`（P0）、`proposal_32efa9e9b722`（P1）
设计依据：[`Research/人类信箱调研报告.md`](../Research/人类信箱调研报告.md)

## 需求

按调研报告的 P0 / P1 落地「最小人类信箱」：

- **P0**：不改库结构，新增跨项目的「待决」视图，聚合待验收卡片、失败运行与可收尾提案，展示证据摘要并支持快捷处理。
- **P1**：验收通过 / 退回与提案收尾写入可同步的决议记录（Resolution Record），任务详情显示决议时间线。

## 实现

### P0 — 待决队列（Decisions）

- `src/shared/decisions.ts`：纯读模型 `collectDecisionItems(library, options)`。
  - `review`：`reviewAt != null` 的 open 卡片，接入 `gradeTask`（按项目策略 `verification` 决定是否要求证据）、证据摘要、未满足必须项、等待时长、`tiny-todo://` 链接。
  - `run-failed`：`stage === 'doing'` 且无 `reviewAt`，最新 run 为 `error / canceled` 的卡片（待验收卡不重复出现）。
  - `proposal-ready`：`proposalReadyToClose` 的提案；`backlog` 提案不进入待决。
  - 排序：返工待验收 → 失败运行 → 普通待验收 → 可收尾提案；同级按 priority、等待时间。
- `src/store/selectors/decisions.ts`：`selectDecisionItems` / `selectDecisionCount`。
- 新视图 `decisions`：
  - `src/store/uiSlice.ts` `ViewKind` 增加 `decisions`；`src/shared/uri.ts` `TODO_VIEW_KINDS` 增加 `decisions`（`tiny-todo://decisions` / `#/decisions`）。
  - `src/router/viewRegistry.tsx` 注册 `DecisionsView`；`src/components/sidebar/navItems.ts` 侧栏第一项加入「待决」并显示数量徽标；`Header` 显示待决数量；`CommandPalette` 可跳转；`App.tsx` 菜单/快捷键映射加入。
  - `src/components/DecisionsView.tsx` + `src/components/decisions/{useDecisions,DecisionCard,DecisionEvidence}.tsx`：卡片显示类型/判定档位/项目/等待时长/证据摘要；动作复用 `taskReviewResolved`（带 `requireEvidence` 与项目策略一致），退回与失败项打开任务详情，提案收尾打开项目提案页并定位。
- 文案：en / zh 同步补齐。

### P1 — 决议记录（Resolution Record）

- 类型与存储：
  - `src/shared/types.ts`：新增 `ResolutionKind / ResolutionDecision / ResolutionGrade / ResolutionRecord`，`Library.resolutions`，`LIBRARY_VERSION` 15 → 16。
  - `src/shared/resolutions.ts`：`createResolutionRecord`、`resolutionsForTask`、`resolutionsForProposal`。
  - `src/shared/library.ts`：`normalizeResolution`、`byResolutionThenCreated`，`normalizeLibrary` / `mergeLibraries` 支持 `resolutions`（按 id + `updatedAt` LWW 合并）。
  - `src/store/librarySlice.ts`：`resolutionsAdapter`；`taskReviewResolved` 在通过/退回时写记录（含 grade、runId、证据元数据、退回原因）；`proposalUpdated` 在进入 `done / archived` 时写 `proposal-close`（移入 `backlog` 不写）。
  - `src/store/selectors/entities.ts`：`selectAllResolutions` / `selectResolutions`，`selectLibrary` 带出 `resolutions`。
  - `backend/db.ts`：`resolutions` 表 + 索引、`SPECS` 映射，`DB_SCHEMA_VERSION` 4 → 5（旧库自动建表 + 迁移前快照）；`scripts/backend-smoke.mjs` 期望 schema 更新为 5。
  - `src/shared/projectBoard.ts`：`board.json` 导出/解析/导入决议记录（导入时把 `projectId` 重映射到本地项目，幂等合并；旧 board 缺字段读为空数组）。
  - `backend/mcp/tools/proposals.ts`：MCP `update_proposal` 进入 `done / archived` 同样写决议记录。
  - `backend/mcp/tools/runs.ts`：新增 `list_resolutions`（按 taskId / proposalId / project 过滤）；加入助手只读工具白名单。
- UI：`src/components/taskDetail/ResolutionTimeline.tsx` 在任务详情显示决议时间线（类型、判定档位、退回原因、证据摘要、时间）。
- 文档：`docs/routes.md` 静态视图补 `decisions`；`docs/for-agents.md` 说明 `board.json` 含决议记录；调研报告补落地说明。
- 数据：P0/P1 提案已建为 active 并完成，对应任务卡完成。

## 验证

- `npm test`：**66 文件 / 638 passed**（新增 `tests/decisions.test.ts`、`tests/resolutions.test.ts`；`check:size` 通过，无超限文件）
- `npx tsc -b` 通过
- `npx tsc -p backend/tsconfig.json --noEmit` 通过
- `npx oxlint` 0 error（仅 2 条既有 warning）
- `npm run build` 通过
- `npm run smoke:backend` 通过（db schema 5，rows 含 `resolutions: 0`）
