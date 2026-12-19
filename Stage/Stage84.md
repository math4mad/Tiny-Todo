# Stage 84 — per-run worktree 运行隔离与回滚（M8c）

关联任务：`tiny-todo://projects/tinytodo/tasks/task_268288fafc2c`（M8c）
前置：[`Stage/Stage80.md`](Stage80.md)（M3 运行清单）、[`Stage/Stage83.md`](Stage83.md)（M8b worktree 管理）
设计依据：[`Research/Workbench-Engineering-调研报告.md`](../Research/Workbench-Engineering-调研报告.md) M8

## 需求

改变 pi autopilot 直接在项目主工作树 cwd 改文件的行为：每次 autopilot run 使用独立 git worktree / 分支（或最小快照回滚），失败 / 取消不污染主工作树；运行清单记录工作区路径 / 分支 / 前后 sha / 清理状态；并发任务文件不互相覆盖；失败可经确认回滚。

## Spike 验证

- **TinyJS 后端 spawn git 可用**：`backend/git.ts` / `backend/runWorkspace.ts` 仍以 `tjs.spawn(['git', ...])` argv 直接调用；`tests/runWorkspace.test.ts` 用真实临时 git 仓库（Node adapter 模拟 `tjs.spawn/stat/readFile`）跑通 `worktree add`、`status`、`commit`、`reset --hard`、`clean -fd`、`worktree remove`、`branch -d`。
- **pi session cwd 切换兼容性**：pi 进程 cwd 在 spawn 时固定；`seatRuntime.ensurePiSession` 若同一 thread 已存在进程且 `cwd` 变化，会关闭旧进程、按已保存的 `sessionPath` 在新 worktree 中重新 spawn 并续接会话（新增 `tests/seatRuntime.test.ts` 用例验证新进程 `cwd` 与 session 文件参数）。本机 `pi` 命令存在（`/Users/mac/bin/pi`）；smoke 环境不实际发起模型调用。
- **生命周期衔接**：autopilot 仍保持每项目单飞 + FIFO 队列（旧测试全部保留）；每个 run 的 worktree 路径 / 分支由唯一 `runId` 生成，互不覆盖；完成 / 错误 / 停止路径统一走 `finish(false|true)` → `seat:manifest { ok }` 收尾。

## 实现

### 1. 共享模型与清单

- `src/shared/types.ts`：新增 `RunWorkspaceMode`、`RunWorkspaceCleanup`、`RunWorkspace`；`RunManifest.workspace?: RunWorkspace | null`（optional additive，不改 `LIBRARY_VERSION` / DB 表）。
- `src/shared/runManifest.ts`：`normalizeRunWorkspace`（路径/分支长度裁剪、cleanup 枚举、rolledBackAt 时间校验）、`normalizeRunManifest` / `buildRunManifest` 仅在存在时带上 `workspace`（旧清单输出不变）；新增 `RunWorkspaceRollbackResult`。
- `backend/runManifest.ts`：`endRunManifest` 支持传入已采集的 `end` 快照与 `workspace` 元数据（清理 worktree 前完成 diff / lockfile 采集）。

### 2. 后端 per-run worktree（`backend/runWorkspace.ts`）

- `createRunWorkspace(runId, mainCwd, home, { label })`
  - 非 git 目录：返回 `mode: 'shared'` 工作区（保持旧行为，不阻塞 autopilot）；
  - git 仓库：读取主树 HEAD `baseSha` / `baseBranch` / `mainDirtyBefore`，在 `<main>-run-<runId短>` 创建新 worktree，分支 `agent/run-<runId>`（复用 M8b `gitWorktreeCreate`，不 `--force`）。
- `prepareRunWorkspace(runId, { ok })`
  - run 成功且 worktree 有未提交改动：在 run 分支内 `git add -A` + `git commit`（固定 fallback identity，`commit.gpgsign=false`），记录 `autoCommitted: true`；
  - 采集结束快照（相对 `baseSha` 的 diff、dirty、endSha）；
  - 无任何提交/改动：`cleanup: 'cleaned'`（可安全清理）；有改动/提交：`cleanup: 'kept'`（保留待验收）；失败/取消不自动提交，有改动同样 `kept`，主树不被触碰。
- `cleanupRunWorkspace(runId)`：仅对 clean worktree 调用 M8b `gitWorktreeRemove`（无 `--force`），再 `git branch -d` 安全删分支；失败则清单把 `cleanup` 回退为 `kept`。
- `rollbackRunWorkspace({ mainCwd, path, branch, baseSha })`：用户显式确认后 `reset --hard baseSha` + `clean -fd`，再移除 worktree、`branch -d` 删除 run 分支；只操作 run worktree，不改主树。
- `backend/api/seats.ts`
  - `seat:send` 新参数 `isolate?: boolean`、`label?: string`：创建 workspace、以 worktree 路径作为 pi `cwd` 和 manifest 起点，返回 `workspace`；rejected/steered/异常时清理新工作区；
  - `seat:manifest` 新参数 `ok?: boolean`：收尾 workspace、清理或保留，并把 `workspace` 写入清单；
  - 新 handler `seat:workspace:rollback`（handler 总数 68 → 69，`scripts/backend-smoke.mjs` 同步）；
  - `backend/seatRuntime.ts`：同 thread 切换 cwd 时重启 pi 进程并 resume 会话，避免复用旧 cwd 进程。

### 3. 前端 autopilot 与 UI

- `src/lib/seatChat.ts`：`sendSeatMessage` 支持 `isolate` / `label` / 返回 `workspace`；`seatRunManifest` 传 `ok`；新增 `rollbackRunWorkspace`。
- `src/lib/autopilot.ts`
  - autopilot 派单带 `isolate: true`、`label: task.title`；
  - 若后端返回 worktree workspace：自动把 `branch` / `worktree` 写入卡片，并把 `AutopilotLive.workspace` 发布给 SeatBar / 卡片实时状态；
  - 收尾 `seatRunManifest` 传 worktree `cwd`（无 workspace 时仍为主树 cwd）和 `ok`；manifest 通过既有 `mergeManifestIntoVerification` 写入。
- `src/store/uiSlice.ts`：`AutopilotLive.workspace?: { path, branch }`。
- `src/components/SeatBar.tsx`：运行中按钮显示 `running · <branch>`，title 显示 worktree 路径。
- `src/components/taskDetail/SeatArea.tsx`：运行中显示当前工作树 / 分支；结束显示 `RunManifestSummary`；失败且 workspace `kept` 时显示「回滚工作区」按钮，确认（`tiny.dialog.confirm` / `window.confirm`）后调用回滚并更新 run manifest 为 `rolled_back`。
- `src/components/taskDetail/RunManifestSummary.tsx`：展示 workspace 模式、分支、cleanup 状态、autoCommitted、主树初始 dirty 与路径；交付包 `TaskPackView` 复用同一组件。
- `src/i18n/translations.ts`：en / zh 补齐 workspace 清单与回滚文案。

### 4. 文档

- `docs/for-agents.md`：§16 更新 worktree 说明；§17 新增 Stage 84 per-run workspace / rollback 契约。
- 本 Stage 记录。

## 测试与验证

新增 / 更新：

- `tests/runWorkspace.test.ts`（5 用例，真实临时 git 仓库）：隔离 worktree 创建与主树未污染；成功自动提交并保留；无改动清理；失败脏工作区保留且 `cleanupRunWorkspace` 拒绝删除、rollback 恢复；主树 dirty 隔离；非 git 共享回退。
- `tests/seatRuntime.test.ts` 新增 1 用例：同 thread 切换 cwd 重启 pi 并用 session 文件 resume。
- `tests/autopilotFlow.test.ts` 新增 2 用例 + fake bridge 扩展：isolate 参数、卡片 branch/worktree 更新、live workspace、manifest cwd/workspace/`ok:true`；失败 run `ok:false` 且保留 workspace。
- `tests/runManifest.test.ts` 新增 1 用例：workspace normalize / build / manifest / library 持久化与旧清单无 workspace 兼容。

命令结果：

- `npm test`：86 文件 / 825 passed（含 `check:size`：127 files none over 400 lines）。
- `npx tsc -b --pretty false`、`npx tsc -p backend/tsconfig.json --noEmit --pretty false`：通过。
- `npm run lint`：仅 2 条既有 warning（`MentionMenu.tsx`、`MemoEditor.tsx`），无新增。
- `npm run smoke:backend`：BACKEND SMOKE OK（api handler 69，`seat:workspace:rollback` 存在）。
- `npm run build`：通过（Vite 构建成功）。

## 不做 / 边界

- 不做容器 / 虚拟机级 hermetic sandbox。
- 不自动 merge / 推送 / 发布；run 分支保留待人工验收与合并。
- 不删除未合并改动的 worktree：自动清理只发生在无 commit 且工作区干净的 run；有改动一律保留；回滚仅在用户显式确认后执行。
- 不改 `LIBRARY_VERSION` / SQLite 表结构 / MCP 工具数量；不做审批记录持久化（M8 另一子项，另行排期）。
