# Stage 82 — Workbench P1.5：人类信箱 · 结构化咨询请求（M4 / request_decision）

关联提案：`tiny-todo://projects/tinytodo/proposals/proposal_ec4a79974d68`
关联任务：`task_078b5e7b24eb`（M4）
设计依据：[`Research/Workbench-Engineering-调研报告.md`](../Research/Workbench-Engineering-调研报告.md) M4 / [`Research/人类信箱调研报告.md`](../Research/人类信箱调研报告.md) P1.5

## 需求

让外部 / 内部 Agent 能异步向人提出需要拍板的问题（问题、选项、推荐、风险说明、证据链接），进入「待决」队列；人选择选项（可附备注）后写 `ResolutionRecord(kind: consult-answered)`，Agent 可读回答案与理由。安全权限确认门保持同步，不迁移为异步。

## 实现

### 数据模型与同步

- `src/shared/types.ts`：`LIBRARY_VERSION 18→19`；新增 `ConsultationStatus`、`ConsultationOption`、`ConsultationAnswer`、`Consultation`；`ResolutionKind` 增加 `consult-answered`，`ResolutionDecision` 增加 `answered`；`Library.consultations[]`。
- `src/shared/consultations.ts`：`CONSULTATION_LIMITS`、`normalizeConsultation`、`createConsultation`（选项上限 4 / 标签非空 / 自动生成 option id）、`answerConsultation`（仅 open + 合法 option）、evidenceLinks 去重截断 5 条。
- `src/shared/resolutions.ts`：`decisionForKind('consult-answered') → 'answered'`。
- `src/shared/library.ts`：`normalizeResolution` 支持新 kind / `answered`；`normalizeLibrary` 读写裁剪 `consultations`；`mergeLibraries` 按 id + updatedAt LWW；`byConsultationThenCreated`。
- `backend/db.ts`：`DB_SCHEMA_VERSION 6→7`；`consultations` 表 + `task_id` / `project_id` / `proposal_id` / `status` 索引；`SPECS` 增加 `consultations`。
- `src/shared/projectBoard.ts`：`ProjectBoardFile.consultations` 导出 / 解析 / 导入（projectId 重映射、幂等、imported.consultations 计数）；`latestStamp` 纳入 consultations。
- `src/store/librarySlice.ts` / `src/store/selectors/entities.ts`：`consultationsAdapter`、`consultationCreated`、`consultationAnswered`（更新状态/answer/resolutionId 并写入 consult-answered ResolutionRecord）、`selectConsultations` 等并纳入 `selectLibrary`。

### 待决读模型与 UI

- `src/shared/decisions.ts`：`DecisionKind` 增加 `consult`、`DecisionChoiceId` 增加 `answer`；`DecisionItem` 增加 `consultationId` / `consultation`；open consultation → `consult:<id>` 项（question / options / recommendation / riskNote / blocking priority 3 / evidence links / 关联 task 证据与 URI）；`decisionChoices` 返回 `answer`；`decisionRank` 将 consult 排在 failed 与普通 review 之间；`countDecisionItems` 增加 `consult`。
- `src/shared/health.ts`：`HealthDecisions.consult` 字段 + 默认 0。
- `src/components/decisions/ConsultationCard.tsx`：咨询卡片 — 阻塞/咨询徽标、项目、等待时长、问题、建议、风险、关联证据摘要与证据链接、打开任务/提案、选项单选列表（tradeoff + 推荐徽标）、可选备注、提交回答。
- `src/components/decisions/DecisionCard.tsx`：`kind === 'consult'` 交给 `ConsultationCard`；补齐类型映射。
- `src/components/taskDetail/ResolutionTimeline.tsx` / readiness 视图映射：`consult-answered` 标签与回答备注展示。
- `src/i18n/translations.ts`：en / zh 补齐咨询卡片、resolution、MCP family 文案；`README.md`、`docs/for-agents.md`（§11、§19）、`Research/人类信箱调研报告.md` 落地说明更新；`scripts/backend-smoke.mjs` schema 断言 7。

### MCP 工具与治理

- 新增 `backend/mcp/tools/consultations.ts`：
  - `ask_human`：校验 question / options 1–4 / label 非空 / 目标（taskId / proposalId / project）并推导 projectId / taskId / proposalId，创建 open consultation。
  - `list_consultations` / `get_consultation`（只读；加入 Assistant 只读白名单）。
  - `answer_consultation`：校验 open + 合法 option，写 `ResolutionRecord(kind: consult-answered, decision: answered, note: "<option> — <note>")` 并更新 `resolutionId`；重复回答 / 未知 option 拒绝。
- `src/shared/mcpTools.ts`：新增 `consultations` family（11 families）与 4 个工具元数据（工具总数 59→63）；`backend/mcp/dispatch.ts` 接入 handler 与工具列表；`settings.mcpFamily.consultations` en/zh 文案。

### 不做 / 边界

- 不把 pi 权限确认 / Assistant 写入确认异步化；不新增角色路由 / 通知轰炸 / 聊天流。
- 回答仅通过选项 + 短备注；不存日志或大段正文；证据链接仅字符串 URI 列表（≤5）。

## 验证

- 新增 `tests/consultations.test.ts`（9 用例）：normalize / create 限制（≤4 选项、evidenceLinks ≤5、answered 无 answer 回退 open）、answer 校验、LWW merge、board.json 重映射、待决队列 consult 项 + 计数 + choices、reducer 回答写 consult-answered 决议、MCP ask/list/get/answer + 全部非法输入拒绝、Assistant 只读白名单、i18n keys。
- 更新既有测试：MCP 工具计数 63 / family 11、`LIBRARY_VERSION 19`、`HealthDecisions.consult` 默认与透传、board imported 含 consultations、`tests/mcpModules.test.ts` 接入 consultations 模块。
- `npm test`：83 文件 / 797 passed（含 `check:size` 124 files none over 400 lines）。
- `npx tsc -b --pretty false`、`npx tsc -p backend/tsconfig.json --noEmit --pretty false`、`npm run lint`（仅 2 条既有 warning）、`npm run build` 通过。
- `npm run smoke:backend` 通过（`db:info` schema 7、`consultations` 行计数、API handler 65）。
