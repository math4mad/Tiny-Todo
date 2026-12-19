# Stage 80 — Workbench P0 执行侧：自动证据 + 运行自述（M3 + M9）

关联提案：`tiny-todo://projects/tinytodo/proposals/proposal_d04aa4ff8c8c`
关联任务：`task_69214f7b3d7b`（M3）、`task_7603aff9935e`（M9）、`task_fd7ecb2b07cf`（Step 2 收口）
设计依据：[`Research/Workbench-Engineering-调研报告.md`](../Research/Workbench-Engineering-调研报告.md) M3 / M9 / Step 2

## 需求

- **M3 自动证据采集与运行清单**：`RunVerification` 追加可选 `manifest`；后端在 pi run 开始 / 结束采集 git sha、branch、dirty、diff、环境版本、lockfile 摘要、工具调用计数；`record_verification` 与自动证据合并互不覆盖；UI 区分自动观测与 Agent 自报。元数据边界：无日志正文 / stack / secrets / 工具参数。
- **M9 运行自述**：`AgentRun.progress` 可选 `{ state, doing, intent, nextRisks, updatedAt }`；MCP 新工具 `report_run_progress`；`get_run` / `list_runs` 返回；派单 prompt 提示按阶段回报；Decisions 增加只读「进行中」分区（不计入待决数量），任务详情展示 progress。
- **Step 2 收口**：文档 / MCP 工具治理 / 全量验证与 Stage 记录。

## 实现

### 1. 共享模型

- `src/shared/types.ts`
  - 新增 `RunToolCallCount`、`RunEnvVersions`、`RunManifest`、`RunProgressState`、`RunProgress`。
  - `RunVerification.source` 扩展 `'run'`，新增可选 `manifest?: RunManifest`；`hasRunEvidence` 将 `manifest` 计入证据。
  - `AgentRun.progress?: RunProgress | null` 可选字段。
- `src/shared/runManifest.ts`
  - `summarizeToolCalls`（start=total / end=ok / error=error，同名聚合，按 total 降序，最多 20 个名称）；
  - `buildRunManifest`（start/end snapshot + env + digest + tools + diff）；
  - `normalizeRunManifest`（裁剪字符串 / 数字 / 数组，旧数据缺字段安全）；
  - `verificationFromManifest`、`mergeManifestIntoVerification`、`mergeAgentIntoVerification`；
  - `parseNumstat`（解析 `git diff --numstat`，二进制文件只计文件数）。
- `src/shared/runProgress.ts`：状态枚举、长度限制（doing 200 / intent 300 / risks 5×200）、`normalizeRunProgress`。
- `src/shared/inFlight.ts`：`collectInFlightRuns(library, now)` 只读读模型，加入 task/project 标题与 stale 标记（超过 `SEAT_RUN_STALE_MS`）。
- `src/shared/library.ts`：`normalizeRunVerification` 保留 `manifest` 与 `source: 'run'`；`normalizeAgentRun` 保留合法 `progress`；`LIBRARY_VERSION` 仍为 17。

### 2. 后端自动采集

- `backend/runManifest.ts`
  - `beginRunManifest(runId, cwd)` 开始采集 git start snapshot（sha / branch / dirty）；
  - `endRunManifest(runId, cwd, { appVersion, tools })` 读取 start promise，采集 end snapshot 并以 start sha 为基线计算 `git diff --numstat`；读取 `node` / `pi` 短版本（缓存）；读取 lockfile（`package-lock.json` / `pnpm-lock.yaml` / `yarn.lock` / `bun.lockb` / `bun.lock`）并以动态 `tjs:hashing` sha256 取前 16 位（失败回退 FNV-1a，不引入 Node 依赖）；工具事件用 `summarizeToolCalls` 汇总；
  - 非 git 目录返回 null 快照，manifest 仍包含 cwd / env / 工具统计。
- `backend/api/seats.ts`
  - `seat:send` 在 `sendPi` 前 `beginRunManifest`；rejected / steered / throw 时 `cancelRunManifest`；
  - 新增 `seat:manifest` API：接收 `{ runId, cwd, tools }`，读取 `app.info().version` 后返回 `RunManifest`。

### 3. 前端接线

- `src/lib/seatChat.ts`：`seatRunManifest` 调 `seat:manifest`（desktop only，失败返回 null）。
- `src/lib/autopilot.ts`
  - 监听 tool 事件累积 `trackedTools`；
  - `finish` 在 run 结束前异步请求 manifest，`normalizeRunManifest` 后用 `mergeManifestIntoVerification` 合并已有证据，随 `runFinished` 写入 `verification`；失败 / 取消 / 超时路径同样采集；
  - 自动证据 best-effort：请求失败不影响 run 收尾 / 队列推进。
- `src/lib/seatChat.ts` / `src/shared/dispatch.ts`：派单交付要求加入 `report_run_progress`（阶段变化时回报，不必每次工具调用都报）。

### 4. MCP 工具

- `backend/mcp/tools/runs.ts`
  - 新增 `report_run_progress`（runs family，write）：`state` 必填（`RUN_PROGRESS_STATES`），`doing` / `intent` / `nextRisks` 可选；支持 `runId` 或 `taskId`（目标卡最近 run）；写入 `AgentRun.progress` 并更新 `updatedAt`；非法 state / 缺失目标抛 `RpcToolError`；
  - `list_runs` 返回 `progress`；`get_run` 返回完整 run（含 progress / verification.manifest）；
  - `record_verification` 使用 `mergeAgentIntoVerification` 合并，保留自动 `manifest` 与自动 `diff`（入参缺 diff 时回退已有 diff）。
- `src/shared/mcpTools.ts`：登记 `report_run_progress: { family: 'runs', access: 'write' }`（MCP 工具总数 54 → 55）。

### 5. UI

- `src/components/taskDetail/RunManifestSummary.tsx`：自动运行清单摘要（git range / branch / dirty / env / lockfile / tools / cwd / capturedAt）。
- `src/components/taskDetail/ReviewPanel.tsx`：`review.source.run` 文案、自动清单徽标 + `RunManifestSummary`。
- `src/components/decisions/DecisionEvidence.tsx`：`source === 'run'` 高亮 + `auto manifest` 徽标。
- `src/components/readiness/TaskPackView.tsx`：证据区展示 `RunManifestSummary`。
- `src/components/readiness/RunProgressView.tsx`：状态徽标 + doing / intent / nextRisks + 更新时间。
- `src/components/decisions/InFlightRuns.tsx` + `DecisionsView.tsx`：只读「进行中（n）」分区，显示项目 / 任务、progress、打开卡片；stale 高亮；不计入待决计数。
- `src/components/taskDetail/SeatArea.tsx`：run 记录下方展示 `RunProgressView`。
- `src/i18n/translations.ts`：en / zh 补齐 manifest / progress / in-flight 文案；`README.md`、`docs/for-agents.md`（§17）更新。

## 验证

- 新增 `tests/runManifest.test.ts`（6 用例）：工具汇总、manifest 构造、normalize 边界、library normalize + `hasRunEvidence`、自动/Agent 双向合并、numstat（含二进制）。
- 新增 `tests/runManifestBackend.test.ts`（2 用例）：fake tjs 跑真实 `beginRunManifest` / `endRunManifest` 采集（git start/end、diff、版本、工具计数；非 git 目录空字段）。
- 新增 `tests/runProgress.test.ts`（8 用例）：progress normalize 边界、AgentRun.progress normalize、`collectInFlightRuns`（join / stale / 排除结束与删除）、MCP `report_run_progress`（写入最近 run / 非法状态 / 缺失目标 / list_runs 返回）、`record_verification` 保留 auto manifest/diff、i18n 键。
- 更新 `tests/autopilotFlow.test.ts`：fake `seat:manifest` 返回 manifest，验证 run 结束后 `AgentRun.verification` 含 `source: 'run'`、diff、manifest 与 toolCalls（tool 事件追踪）。
- 更新 MCP 工具计数测试 54 → 55（`tests/mcpTools.test.ts`、`tests/mcpGovernance.test.ts`、`tests/taskAccounting.test.ts`、`tests/health.test.ts`）。
- `npx vitest run`（含 `check:size`）：79 文件 / 772 passed（新增 3 个测试文件：`runManifest.test.ts` 6、`runManifestBackend.test.ts` 2、`runProgress.test.ts` 8；`autopilotFlow.test.ts` 新增 manifest 断言）。
- `npx tsc -b --pretty false`、`npx tsc -p backend/tsconfig.json --noEmit --pretty false`、`npm run lint`（仅 2 条既有 warning）、`npm run build` 通过。
- `npm run smoke:backend` 通过（更新 `seat:manifest` handler 存在断言与 API handler 计数 65；db schema 仍 5）。
- dev server 从当前 `Agent-Self-Evolve` worktree 重新启动，加载新 backend；`/health` 正常，`mcp.json` 指向当前 MCP 端口。
