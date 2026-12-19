# Stage 81 — Workbench P1：计划账本、可寻址评论与介入留痕（M5 + M6 + M7）

关联提案：`tiny-todo://projects/tinytodo/proposals/proposal_b421b4c608a2`
关联任务：`task_04144ef0ce08`（M5）、`task_2d7fc3438c14`（M6）、`task_d6b4f268b632`（M7）、`task_d19b5847812c`（Step 3 收口）
设计依据：[`Research/Workbench-Engineering-调研报告.md`](../Research/Workbench-Engineering-调研报告.md) M5 / M6 / M7 / Step 3

## 需求

- **M5 计划账本与分歧图**：派生读模型对比概念计划（checklist）与执行情况（runs / evidence / commit / resolutions / interventions），识别分歧并支持接受（写 `ResolutionRecord(kind: divergence-accepted)`）或要求解释（写锚定评论）；MCP `get_plan_ledger` 只读；UI 在交付包内折叠展示。
- **M6 可寻址评审评论**：`ReviewComment` 实体（锚点 / 状态 / 作者 / resolution delta）；library `reviewComments[]`、`LIBRARY_VERSION 17→18`、SQLite `review_comments` 表 + schema `5→6`、`board.json` 导出/导入重映射、LWW 同步；MCP `list_review_comments` / `add_review_comment` / `resolve_review_comment` + capabilities/mcpPolicy + Assistant 只读白名单；任务详情评论 UI 与未解决计数。
- **M7 可追踪直接介入**：`ResolutionRecord(kind: human-intervention, intervention { target, beforeHash, afterHash, intent, linkedCommentId, updatesExecutedPlan })`；Doing / 待验收时人编辑字段弹出可选原因；ResolutionTimeline + 计划账本展示；下一轮派单 prompt 附带介入记录。
- **Step 3 收口**：schema 升级（18 / 6）、MCP 治理（新 `comments` family，工具 55→59）、文档 / i18n / 全量验证与 Stage 记录。

## 实现

### 数据模型与同步

- `src/shared/types.ts`
  - `LIBRARY_VERSION = 18`；`Library.reviewComments: ReviewComment[]`。
  - `ResolutionKind` 扩展 `divergence-accepted` / `human-intervention`；`InterventionRecord`、`ResolutionRecord.intervention?`。
  - `ReviewComment` / `ReviewCommentAnchor` / `ReviewCommentDelta` / `ReviewCommentResolution` / `ReviewCommentStatus` / `ReviewCommentAnchorKind`。
- `src/shared/reviewComments.ts`：常量（anchor kinds / statuses / limits）、`normalizeReviewComment`、`createReviewComment`、`resolveReviewComment`、`normalizeCommentDelta`、`hasCommentDelta`、`commentsForTask`、`commentsForProposal`、`openCommentCount`。
- `src/shared/library.ts`：`normalizeResolution` 支持新 kind + `intervention`；`normalizeLibrary` 读写/裁剪/排序 `reviewComments`；`mergeLibraries` 按 id + updatedAt LWW；`byReviewCommentThenCreated`。
- `backend/db.ts`：`DB_SCHEMA_VERSION = 6`；`review_comments` 表 + `task_id` / `project_id` / `proposal_id` / `status` 索引；`SPECS` 增加 `reviewComments`。
- `src/shared/projectBoard.ts`：`ProjectBoardFile.reviewComments` 导出/解析/导入（projectId 重映射、幂等、imported 计数）；`latestStamp` 纳入评论。
- `src/store/librarySlice.ts` / `src/store/selectors/entities.ts`：`reviewCommentsAdapter`、`reviewCommentCreated` / `reviewCommentUpdated`、`divergenceAccepted`、`humanInterventionRecorded`、相关选择器并纳入 `selectLibrary`。

### M5 计划账本

- `src/shared/planLedger.ts`：`buildTaskPlanLedger(library, taskId)` → `{ conceptual, executed, divergences, interventions }`；分歧类型：`unmet-required`、`missing-evidence`、`checklist-changed`（对比最近带 snapshot 的决议）、`failed-run-retry`、`commit-without-evidence`；`divergence-accepted` 决议以 `note = divergence id` 关联。
- `backend/mcp/tools/runs.ts`：`get_plan_ledger { task }` 只读工具（family `runs`），加入 Assistant 只读白名单。
- `src/components/readiness/PlanLedgerView.tsx`：交付包内 `<details>`；概念 / 执行摘要、分歧列表与「接受偏差」「要求解释」（创建 plan-step 评论）、介入历史。
- `src/components/readiness/TaskPackView.tsx`、`ProposalPackView.tsx`、`ReviewPanel.tsx`：交付包/验收面板展示未解决评论数。

### M6 可寻址评审评论

- `backend/mcp/tools/comments.ts`：`list_review_comments` / `add_review_comment` / `resolve_review_comment`；校验目标、anchor kind、body、空 delta、已解决重复解决；add 固定 author `agent`；resolve 固定 `resolvedBy: agent`。
- `backend/mcp/dispatch.ts`：接入 `commentsTools` / `handleComments`，Assistant 只读白名单加入 `list_review_comments`；`src/shared/mcpTools.ts` 新增 `comments` family（`MCP_TOOL_FAMILIES` 10 项）与 3 个工具元数据（`resolve_review_comment` 等 write），`capabilities` / 设置页 `settings.mcpFamily.comments` 文案同步。
- `src/components/taskDetail/ReviewComments.tsx`：任务详情评论区 — 锚点下拉（任务备注 / 最近 run 证据 / commit diff / 提案目标 / 清单项）、新增评论、列表（anchor/author/status/body/resolution）、带 delta 表单的解决流程（note 必填，commit / runId / evidenceAdded / checklistChanged / planStep 至少一项）。
- `src/components/taskDetail/ReviewPanel.tsx` / `TaskPackView` / `ProposalPackView`：未解决评论徽标；交付包展示评论数。
- `src/components/TaskDetail.tsx`：挂载 `<ReviewComments task={task} />`。

### M7 可追踪直接介入

- `src/shared/intervention.ts`：`interventionTarget`、`interventionValue`、`hashIntervention`（短 FNV-1a，不存内容）。
- `src/hooks/useIntervention.ts`：Doing/open 或待验收状态下捕获 title/notes/checklist/commit 变化；同一任务连续编辑保留首次 `beforeHash`、更新 `afterHash`；跳过按任务记住并重置。
- `src/components/taskDetail/InterventionPrompt.tsx` + `TaskDetail.tsx`：可选一句话原因提示，保存 dispatch `humanInterventionRecorded`。
- `src/components/taskDetail/ResolutionTimeline.tsx`：新 kind 标签与介入 / 偏差详述；`TaskPackView` / `ProposalPackView` 补 RESOLUTION_KIND 映射。
- `src/shared/dispatch.ts` + `src/lib/autopilot.ts`：`interventions` 摘要（最近 5 条、600 字内）进入派单 prompt `## 人工介入记录`。
- `src/i18n/translations.ts`：en / zh 补齐 plan ledger / comments / intervention / resolution 文案；`README.md`、`docs/for-agents.md`（§11 计数、§17 版本说明、§18）更新；`scripts/backend-smoke.mjs` schema 断言 6。

### 不做 / 边界

- v1 评论锚定到 checklist item / task notes / run evidence / commit diff 文件 / proposal goal / plan step；不做 CodeMirror 行内评论 / 自由聊天流。
- 不自动合并 / 不改验收门禁；偏差接受写决议记录，解释请求写评论，退回仍走 ReviewPanel 的带原因退回。
- 不存储日志 / stack / memo 正文；评论 delta 只存引用 id 与布尔计数。

## 验证

- 新增 `tests/planLedger.test.ts`（6 用例）：无任务 null、概念/执行/介入、五类分歧检测、accepted 决议消解、checklist snapshot 变化、MCP `get_plan_ledger` + 只读白名单。
- 新增 `tests/reviewComments.test.ts`（5 用例）：create/normalize 限制、resolve + delta 必填、LWW merge、`board.json` 导出/导入重映射、MCP add/list/resolve/重复解决拒绝/非法输入拒绝/只读白名单。
- 新增 `tests/intervention.test.ts`（5 用例）：目标映射与哈希、reducer 写入两种新决议、normalize 新 kind/intervention、dispatch prompt 注入与长度上限、en/zh 文案键。
- 更新 MCP 工具计数 55→59、family 9→10（`tests/mcpTools.test.ts`、`tests/mcpGovernance.test.ts`、`tests/taskAccounting.test.ts`、`tests/health.test.ts`）；`tests/mcpModules.test.ts` 接入 comments 模块；`tests/projectBoard.test.ts` imported 对象含 reviewComments；`tests/reviewEvidence.test.ts` / `tests/taskAccounting.test.ts` LIBRARY_VERSION 18。
- `npm test`：82 文件 / 788 passed（含 check:size 123 files none over 400；`TaskDetail.tsx` 399 行）。
- `npx tsc -b --pretty false`、`npx tsc -p backend/tsconfig.json --noEmit --pretty false`、`npm run lint`（仅 2 条既有 warning）、`npm run build` 通过。
- `npm run smoke:backend` 通过（`db:info` schema 6、`review_comments` 行计数、API handler 65）。
