# Stage 78 — Workbench P0 人类侧：交付包 + 增量评审（M1 + M2）

关联提案：`tiny-todo://projects/tinytodo/proposals/proposal_9efc842caa80`
关联任务：`task_0ad20d23deb2`（M1）、`task_63fda1cdc9cf`（M2）、`task_f1e72fb4ce1c`（Step 1 收口）
设计依据：[`Research/Workbench-Engineering-调研报告.md`](../Research/Workbench-Engineering-调研报告.md) M1 / M2 / Step 1

## 需求

- **M1 交付包（Readiness Pack）**：把分散在 ReviewPanel、TaskDiffDialog、ResolutionTimeline、TaskDetail、ProposalsPanel 的信息聚合成一屏决策摘要，待决队列可直接展开；不新增表 / 不新增 MCP 工具，证据只取元数据。
- **M2 增量评审（Delta-first）**：以最近一次 `ResolutionRecord.decidedAt`（或显式基线）为基线，展示自上次决议后的变化：新 run、新证据、测试 / diff 变化、判定变化、清单 / 必须项变化、commit 变化、卡片编辑；提案级展示新增 / 完成子卡与子提案。
- **Step 1 收口**：i18n en/zh 缺键、组件预算、全量测试 / 类型 / lint / build 与 Stage 文档。

## 实现

### 1. 共享读模型（不 bump LIBRARY_VERSION）

- `src/shared/readiness.ts`
  - `buildTaskPack(library, taskId, { requireEvidence?, since? })` → `TaskReadinessPack`：
    - Decision requested（复用 `decisionChoices`、`decisionKind`）
    - Risk & verdict（`gradeTask` 档位、`canAccept`、issues、`unmetRequired`、priority / deadline / waitingSince / reviewNote）
    - Evidence outcomes（`evidenceCounts`、命令 / 失败 / 测试 / diff / 失败定位 / source）
    - Provenance & links（runId / status / duration、commit / machine / model、记录时间、task / proposal / memo / diff 链接，memo 只带标题与 URI，不含正文）
    - `lastResolution`、`delta`
  - `buildProposalPack(library, proposalId, { requireEvidenceFor?, since? })` → 聚合子卡 pack、progress、needsReview / failedRuns / unmetRequired、最近提案决议、提案 delta 与链接。
- `src/shared/deltaReview.ts`
  - `buildTaskDelta(library, taskId, { since?, requireEvidence? })` → `{ baselineAt, source, changes }`，change kind 覆盖 `new-runs / new-evidence / tests-changed / diff-changed / grade-changed / checklist-changed / required-changed / commit-changed / card-edited`。
  - `buildProposalDelta(library, proposalId, { since? })` → `proposal-tasks-added / proposal-tasks-completed / proposal-children-added`。
  - 旧决议没有 snapshot 时退化为时间戳 + grade / evidence 对比，不伪造正文 diff。

### 2. 决议基线快照（可选、向后兼容）

- `src/shared/types.ts`：新增 `ResolutionSnapshot`（checklistDone / 清单与必须项计数 / commit / runId / evidenceRecordedAt / tests 与 diff 计数），`ResolutionRecord.snapshot?` 可选；`LIBRARY_VERSION` 仍为 17。
- `src/shared/resolutions.ts`：`snapshotForTask(task, run)`；`createResolutionRecord` 写入可选 snapshot。
- `src/store/librarySlice.ts`：`taskReviewResolved` 通过 / 退回时随决议写入 `snapshotForTask(task, run)`。
- `src/shared/library.ts`：`normalizeResolutionSnapshot` 清洗旧数据 / 非法值；`normalizeResolution` 保留 snapshot；`board.json` 导出 / 导入经同一 normalize 自动携带（未新增表 / 字段列）。
- 既有 `record_verification` 与证据元数据边界未变。

### 3. UI

- `src/components/readiness/TaskPackView.tsx`：任务交付包（Decision / Risk & verdict / Evidence outcomes / Provenance & links / Last decision / Delta），组件只接 pack 与链接回调。
- `src/components/readiness/ProposalPackView.tsx`：提案交付包（进度、待验收 / 失败计数、子卡摘要 + 证据 + delta、最近决议）。
- `src/components/readiness/DeltaChanges.tsx`：`DeltaBadge`（决策卡 / 任务详情头部的「自上次决议后 N 项变化」）与 `DeltaChangeList`。
- `src/components/decisions/DecisionPack.tsx`：按 `DecisionItem` 构建 task / proposal pack；diff 链接打开既有 `TaskDiffDialog`，proposal / memo 链接走 `navigateTodoLink`。
- `src/components/decisions/DecisionCard.tsx`：增加 delta 徽标与可折叠「查看交付包 / 收起交付包」，展开渲染 `DecisionPack`。
- `src/components/taskDetail/ReadinessPanel.tsx`：任务详情顶部的可折叠交付包摘要（在 ReviewPanel 上方），按设备级项目策略读取 `verification`，默认折叠以保持渐进披露。
- `src/components/TaskDetail.tsx`：挂载 `ReadinessPanel`（key 随 task 重置展开状态）。
- `src/i18n/translations.ts`：en / zh 补齐 readiness / delta 文案；`README.md` 增加功能说明。

### 4. 不做 / 边界

- 不新增 `packets` / `readiness` 表，不改 `LIBRARY_VERSION`、SQLite schema、MCP 工具数或同步协议。
- 不显示命令输出正文、日志、stack trace 或 memo 正文。
- 不新增路由 / 深链；沿用现有 `tiny-todo://` 链接与 `TaskDiffDialog`。

## 验证

- 新增 `tests/readiness.test.ts`（6 用例）：缺失 / 删除任务返回 null、完整交付包与证据元数据（不含 memo 正文）、缺失证据在 strict / optional 下的判定与选择、失败运行分类、提案聚合、子卡计数与逐卡策略。
- 新增 `tests/deltaReview.test.ts`（6 用例）：无基线、reducer 写入 snapshot + 全量变化（run / evidence / tests / diff / grade / checklist / required / commit / card-edited）、显式基线、旧决议无 snapshot 兼容、snapshot normalize、提案 delta。
- `npx vitest run tests/readiness.test.ts tests/deltaReview.test.ts tests/decisions.test.ts tests/resolutions.test.ts`：4 文件 / 31 passed。
- `npx vitest run`（含 `check:size`）：76 文件 / 755 passed。
- `node scripts/check-size.mjs`：117 files checked, none over 400 lines。
- `npx tsc -b --pretty false`：通过。
- `npx tsc -p backend/tsconfig.json --noEmit --pretty false`：通过。
- `npm run lint`：通过（仅 2 条既有 warning：`MemoEditor.tsx:102`、`MentionMenu.tsx:88`）。
- `npm run build`：通过。
- dev server 从当前 `Agent-Self-Evolve` worktree 启动（`tinyjs dev`），Vite HMR 日志无编译错误。

## 度量基线（手工，M10 未做）

- 待决等待：当前可由 `collectDecisionItems` 的 `waitingSince`（`reviewAt` / run `finishedAt`）估算 `now - waitingSince`。
- 历史决策时长：`ResolutionRecord.decidedAt` 与同记录 `evidence.recordedAt` / `runId` 对应 `AgentRun.finishedAt` 的差值作为代理（`Task.reviewAt` 在决议时被清空，精确时长留给 M10 从 audit / 未来快照字段补齐）。
- 人类介入率：可先用 `ResolutionRecord` 中 `evidence.source === 'manual'` 或 `evidence === null` 的比例做粗基线。
