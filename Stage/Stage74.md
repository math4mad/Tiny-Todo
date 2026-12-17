# Stage 74 — 有子卡的父提案在所有子任务完成后折叠

关联任务：`tiny-todo://projects/tinytodo/tasks/task_4ff89fe63ab3`
关联提案：`tiny-todo://projects/tinytodo/proposals/proposal_c9fc6e9cbbd3`

## 需求

有子卡的 task（父提案 / 父行）在子卡的任务全部完成后，应进入「可收尾」折叠区。

实际案例：`proposal_c9fc6e9cbbd3`（Siri 式全局 Agent）自身没有挂任务卡，
工作全部拆在三个子提案里：P0 `done`，P1/P2 名下任务全部完成（100%）。
但父提案 `progress.total === 0`，`closableProposal(parent)` 恒为 false，
导致整行一直留在进行中主区，无法折叠。

## 实现

- `src/shared/proposals.ts` 的 `proposalRowClosable`：
  - 无子提案时仍按单卡 `closableProposal` 判断；
  - 有子提案时，父层若自身可收尾（已 done/archived，或自有任务全部完成），
    或父层本身没有直属任务卡（`progress.total === 0`），且所有子提案都
    处于可收尾态，则整行可折入 `closing` 区。
  - 父层仍有未完成任务时，即使子提案全部完成也不折叠。

## 验证

- 新增 `tests/proposals.test.ts` 2 个用例：
  1. 无直属任务卡的父提案在所有子提案完成时 `proposalRowClosable` 为真并进入 `closing`；
     父层自有任务未完成时仍留在 `active`；
  2. 子提案未全部完成时，无任务卡的父提案留在主区。
- `npm test`：64 文件 / 619 passed；
- `npm run build`、`npm run lint`（仅 2 条既有 warning）、`npm run check:size` 均通过。
