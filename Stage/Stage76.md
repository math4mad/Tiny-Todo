# Stage 76 — 提案「中长期计划」栏（backlog）

关联任务：`tiny-todo://projects/tinytodo/tasks/task_f7793e99e12a`
关联提案：`tiny-todo://projects/tinytodo/proposals/proposal_ec4a79974d68`、`proposal_2686c30a3ffa`

## 需求

调研里已经提出、但现在不做的提案（如人类信箱 P1.5 / P2）需要有预留位置，不能放掉；希望在提案页单独有一个「中长期计划」栏，与进行中、可收尾分开。

## 实现

- `src/shared/types.ts`：`ProposalStatus` 新增 `backlog`，`PROPOSAL_STATUSES` 顺序为 `backlog / drafting / active / done / archived`。
- `src/shared/library.ts`：`normalizeProposal` 保留 `backlog`（旧未知值仍回落 `drafting`）。
- `src/shared/proposals.ts`：
  - 状态机：`backlog` 可提升为 `drafting` / `active`、可归档、全部卡片完成时可 `done`；`drafting / active / archived` 可移入 `backlog`；`done` 不可直接回 `backlog`。
  - `splitProposalRows` 返回三区 `{ active, backlog, closing }`；`backlog` 不参与 `proposalReadyToClose`，不会误入可收尾区。
- `src/components/ProposalsPanel.tsx`：进行中列表下方新增「中长期计划 (n)」折叠栏（与可收尾栏同样的展开动画）。
- `src/components/proposals/ProposalCard.tsx`：状态徽标/文案新增 `backlog`（「中长期 / long-term」）。
- `src/components/proposals/ProposalStatusMenu.tsx`：状态菜单支持「移至中长期计划」「开始推进（进行中）」「转为草稿」；进行中未收尾的提案也能打开状态菜单。
- `backend/mcp/tools/proposals.ts`：`list_proposals` / `create_proposal` / `update_proposal` 的 enum 改为 `PROPOSAL_STATUSES`，支持直接创建和管理 `backlog` 提案。
- `src/i18n/translations.ts`：补齐 en / zh 文案。
- 记录：`Research/人类信箱调研报告.md` 增加落地说明；P1.5 / P2 已建为 `backlog` 提案。

## 验证

- `npm test`：64 文件 / 624 passed（含新增 backlog 规范化、三区拆分、状态机用例；`check:size` 100 文件无超限）
- `npx tsc -b` 通过
- `npx tsc -p backend/tsconfig.json --noEmit` 通过
- `npx oxlint` 0 error（2 条既有 warning）
- `npm run build` 通过
