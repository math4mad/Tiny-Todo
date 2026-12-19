# Stage 83 — Worktree 管理落地与扫描冲突修复（M8b）

关联任务：`tiny-todo://projects/tinytodo/tasks/task_64b8690e00f2`（M8b）
关联报告：[`Research/Worktree-Agent工作流支持情况审计报告.md`](../Research/Worktree-Agent工作流支持情况审计报告.md)、[`Research/Workbench-Engineering-调研报告.md`](../Research/Workbench-Engineering-调研报告.md) M8
前置：[`Stage/Stage37.md`](Stage37.md)（worktree 只读展示）

## 需求

把 worktree 从「桌面端只读展示」推进到可管理、可关联、不干扰项目扫描；同时修复 `Agent-Self-Evolve` linked worktree 实测暴露的问题，不引入自动合并 / 自动提交 / 强制删除。

## 实现

### 1. 扫描识别 linked worktree（不再报 key 冲突）

- `src/shared/projectScan.ts`
  - `ScannedFolder.worktreeOf?: string | null`；新增纯函数 `parseGitdirPointer(text)` 与 `linkedWorktreeMainPath(gitDir)`（从 `gitdir: <main>/.git/worktrees/<name>` 推导主工作树路径；bare 仓库 / 普通 `.git` 目录返回 `null`）。
  - `planScan`：linked worktree 以主树路径作为 canonical path 参与 `claimed` / `existing` / `projectFileDiffers` / 创建目标判断，不再产生 key 冲突；只扫到 worktree 时映射到主树路径；主树与 worktree 同时被扫时主树副本优先且同一项目只产生一条 update。
  - `projectsWithoutFile`：linked worktree 中被共享的 `.ProjectTask/project.json` 也视为覆盖主树项目。
- `backend/projectScan.ts` `inspectFolder`：`.git` 为文件时（≤4KB）读取 `gitdir:` 指针并算出 `worktreeOf`；`.git` 为目录时不设置。

### 2. Git worktree 管理后端 API（显式、无 `--force`）

- `src/shared/worktrees.ts`：`parseWorktreeList`（从 `backend/git.ts` 抽出的纯解析）、`classifyWorktreeGitError`（git stderr → 结构化错误码）、`worktreePathTail`。
- `src/shared/git.ts`：`WorktreeErrorCode`（`remote/not_found/branch_checked_out/branch_invalid/path_exists/dirty/is_main/locked/prunable/git_failed`）与 `GitWorktreeResult`。
- `backend/git.ts`
  - `gitWorktrees` 复用 `parseWorktreeList`，行为不变（逐树 dirty）。
  - `gitWorktreeCreate(repo, { branch, path? }, home)`：校验本地仓库、分支名（`check-ref-format --branch`）、分支未被任何工作树检出、目标路径不存在；已有本地分支则 attach，否则 `worktree add -b <branch> <path>`；未传 path 时默认主树同级 `<main>-<branch>`；成功返回刷新后的列表与 `worktreePath/branch`。
  - `gitWorktreeRemove(repo, { path }, home)`：拒绝 main / prunable / locked / 目录缺失 / dirty（`git status --porcelain` 非空）；只执行 `git worktree remove <path>`（不传 `--force`），保留分支，不删除用户改动。
  - `gitWorktreePrune(repo, home)`：`git worktree prune` 清理目录已丢失的失效记录并返回刷新后的列表。
- `backend/api/projects.ts`：新增 tiny.api handler `git:worktree:create` / `git:worktree:remove` / `git:worktree:prune`（handler 总数 65 → 68，`scripts/backend-smoke.mjs` 同步更新并校验存在）。

### 3. 任务与分支 / worktree 最小关联

- `src/shared/types.ts` `Task` 新增 `branch: string`、`worktree: string`（默认空串；additive，不改 `LIBRARY_VERSION`、不新增表/列）。
- `src/shared/library.ts` `normalizeTask`、`src/lib/tasks.ts` `makeTask`、`src/shared/assistant.ts` 创建任务默认值、`backend/mcp/present.ts` `presentTask` 透传。
- `backend/mcp/tools/tasks.ts`：`create_task` / `update_task` schema 增加 `branch`、`worktree`（空串/null 清空），描述同步。
- `src/components/taskDetail/WorkSection.tsx`：工作区增加 branch / worktree 两个可编辑输入；`src/i18n/translations.ts` en/zh 占位文案。
- `.ProjectTask/board.json` 通过 `normalizeTask` 自动带出/读入新字段。

### 4. Git 页 UI：chips 增强 + 创建工作树 / 删除 / prune 确认流

- 组件拆分（维持 400 行预算）：`GitTree.tsx` 514 → 374 行，从 `scripts/check-size.mjs` `LEGACY` 移除；`RepoForm` 移到 `src/components/git/RepoForm.tsx`；新增 `useWorktrees.ts`（列表加载 / 显式操作 / 刷新）与 `Worktrees.tsx`。
- `WorktreeChips`：分支或 `detached` / `bare` + 路径尾段区分同名树，保留脏点，title 含完整路径与 dirty / locked / prunable；多树 chips + `工作树 (n)` 管理开关；刷新按钮同时重拉工作树列表并重载当前查看的树（修掉旧刷新只重拉主树图的问题）。
- `WorktreePanel`：显式输入分支与可选路径 → 二次确认后创建；列出全部树（主/附加、分支、路径、dirty/locked/prunable 徽标）；对非主非 prunable 树提供删除按钮（二次确认，成功后若正查看该树则回到主树）；存在 prunable 时显示一键 `Prune (n)` 按钮（二次确认，清理后若当前树已不存在则回到主树）；结构化错误映射为 en/zh 可读提示；操作失败保留列表不变。
- 所有 create / remove / prune 均走确认对话框（桌面 `tiny.dialog.confirm`，浏览器回退 `window.confirm`）；说明文案明确不自动合并 / 推送 / 强制删除。
- i18n：en/zh 新增 worktree 管理、确认、结果与错误文案。

### 5. 文档

- `docs/for-agents.md`：任务字段更新为 `commit/branch/worktree/machine/model`；§16 新增 Git worktrees 说明（桌面端显式管理、无自动 merge/cleanup、扫描把 linked worktree 视为主树、`board.json` 只由主树写、Agent 不要提交 worktree 中的旧副本）。
- 本 Stage 记录。

## 测试与验证

新增：

- `tests/worktree.test.ts`（6 用例）：porcelain 解析（main/linked/detached/bare/locked/prunable）、git 错误分类、路径尾段、`.git` 指针解析。
- `tests/worktreeBackend.test.ts`（8 用例）：fake tjs 下 create 分支已检出 / 新分支自动路径（断言无 `--force`、cwd 正确）/ 路径已存在；remove dirty/locked/prunable/main 全部拒绝且不调用 remove；remove clean 保留分支；prune 刷新列表；`inspectFolder` 识别 `.git` 文件 worktreeOf 与普通 `.git` 目录。
- `tests/projectScan.test.ts` 增补 4 用例：主树 + worktree 不再冲突、主树副本优先且单条 update、worktree-only 映射主树路径、`projectsWithoutFile` 把 worktree 视为覆盖主树。

现场验证（真实仓库，2026-12-19）：

- `scanProjectFolders(['/Users/mac/Programming/TinyJS/Tiny-Todo-Projects'])`：识别 `TIny-Todo-Agent-self-evolve` 的 `worktreeOf=/Users/mac/Programming/TinyJS/Tiny-Todo-Projects/Tiny-Todo`；`planScan` 的 `conflicts` 为空数组（修复前为两个路径冲突）。

命令结果：

- `npm test`：85 文件 / 816 passed（含 `check:size`：127 files none over 400 lines，`GitTree.tsx` 已移出 `LEGACY`）。
- `npx tsc -b --pretty false`、`npx tsc -p backend/tsconfig.json --noEmit --pretty false`：通过。
- `npm run lint`：仅 2 条既有 warning（`MentionMenu.tsx`、`MemoEditor.tsx`），无新增。
- `npm run build`：通过（Vite 构建成功）。
- `npm run smoke:backend`：BACKEND SMOKE OK（api handler 68，worktree handlers 存在）。
- MCP 字段测试：`tests/taskAccounting.test.ts` 新增 create/update_task 的 `branch` / `worktree` 记录与清空用例。

## 不做 / 边界

- 不做多仓库 linked folders；不做自动合并 / 自动提交 / 自动推送 / 自动清理。
- 不把 worktree 创建做成后台隐式行为（必须显式表单 + 确认）。
- 不提供 `--force` 删除路径，不删除分支，不触碰未提交改动。
- 不做 M8c 的 per-run worktree / snapshot（派单 cwd 仍为主树）；不改 `LIBRARY_VERSION`、不新增 DB 表/列或 MCP 工具。
- 浏览器 / Tailscale 端暂不提供 worktree 管理入口（与既有 `git:worktrees` 仅桌面一致）。
