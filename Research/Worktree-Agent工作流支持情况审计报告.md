# worktree / Agent 工作流支持情况审计报告

审计日期：2026-12-19
审计对象：Tiny-Todo 对「Agent 在 linked git worktree 中完成工作并推送到主分支」这一工作流的支持程度。
审计方式：静态代码审阅 + 当前仓库/工作树现场状态核对；未修改任何应用代码。

## 1. 现场事实

当前仓库的 `git worktree list --porcelain`：

| 工作树 | 分支 | HEAD | 说明 |
| --- | --- | --- | --- |
| `Tiny-Todo` | `main` | `cd6d128` | 主工作树，同时是 app 中 project `tinytodo` 的 `repo.target` |
| `Tiny-PM` | `work-by-trea` | `94f3bac` | 历史工作树 |
| `TIny-Todo-Agent-self-evolve` | `Agent-Self-Evolve` | `4b98d6b` | 本次 Agent 工作树（Stage 82 提交） |

- `main` 已包含工作树分支的提交 `4b98d6b`（`main` 只比它多一个 `cd6d128 chore(board): record Workbench P0-P1.5 cards, memos and commits`），但 `Agent-Self-Evolve` 分支尚未包含 `cd6d128`，已落后 1 个提交。
- `.ProjectTask/project.json` 与 `.ProjectTask/board.json` 都是**入库跟踪文件**，linked worktree 中各自有一份独立检出。
- 两棵树的 `board.json` 已出现漂移：worktree 版 `exportedAt=2026-12-19T03:44:12.839Z`、`libraryVersion=17`；主树版 `exportedAt=2026-12-19T08:09:46.089Z`、`libraryVersion=19`。
- 工作树当前工作区干净，说明"在 worktree 写代码 → 提交 → 推送到 main"在 **git 层面是通的**；问题是 app 能在多大程度上理解、承接和治理这个过程。

## 2. 结论摘要

**总体评价：app 目前只支持 worktree 的"桌面端只读查看"，不支持面向 Agent 的 worktree 工作流。** 本次 Agent 能在 worktree 完成并推送到 main，依赖的是外部工具（终端/T3/OpenCode）和 git 本身，而不是 app 的能力。

| 能力 | 状态 | 结论 |
| --- | --- | --- |
| 列出仓库全部工作树（分支 / HEAD / detached / locked / prunable / dirty） | ✅ 可用 | `git worktree list --porcelain` 解析完整 |
| Git 页工作树切换查看提交图 | ⚠️ 仅桌面端、只读、状态易过期 | chips 可点选，但只切换 Git 图；web/Tailscale 不可用 |
| 工作树文件夹被项目扫描识别 | ⚠️ 有基础识别 | `.git` 文件算仓库标记，但会产生 key 冲突噪音 |
| 创建 / 删除 / prune / lock / unlock worktree | ❌ 未实现 | 仅只读，Stage 37 明确留 P2 |
| 任务关联 worktree / 分支 | ❌ 未实现 | `Task` 只有 `commit`（+ machine/model），无 branch/worktree |
| Agent 派单 / 运行在指定 worktree | ❌ 未实现 | autopilot 与 seat MCP 的 cwd 固定为主树 `repo.target` |
| 运行清单反映工作树 | ⚠️ 只能反映主树 | `RunManifest` 固定采集主树 cwd 的 branch/dirty/diff |
| 主树与 worktree 的 board / 项目快照同步 | ❌ 未处理 | 只写主树；worktree 持有已跟踪的过期副本 |
| 工作树状态（ahead/behind/已合并/可清理） | ❌ 未实现 | 只有 dirty 布尔点 |
| 自动化测试 | ❌ 无 | 没有 `gitWorktrees` / worktree 扫描用例 |

**支持度定级：L1（只读展示）**；距离"Agent 工作流可感知、可关联、可治理"的 L3 还缺扫描修复、任务关联、运行隔离与同步策略。

## 3. 已具备的能力（可用部分）

1. **只读枚举与脏状态**
   - `backend/git.ts:419` `gitWorktrees()` 执行 `git -C <dir> worktree list --porcelain`，解析 `worktree/HEAD/branch/bare/detached/locked/prunable`，首块标为主工作树；对存在的非 bare / 非 prunable 树逐棵跑 `git status --porcelain` 得 `dirty`。
   - 共享类型：`src/shared/git.ts:54` `GitWorktree` / `GitWorktrees`。
   - tiny.api 入口：`backend/api/projects.ts:24` `git:worktrees`。
2. **Git 页工作树 chips**
   - `src/components/GitTree.tsx:191` 当工作树多于 1 棵时渲染 chips：`⌂ 主工作树` / `⑂ 附加树`，带脏点、locked / prunable 的 title 提示（prunable 半透明）。
   - 点选附加树后通过 `treeOverride` 以该目录重新调用 `git:graph`，分支徽标与 `HEAD` 装饰随目标树变化。
   - 提交图使用 `git log --all` 且工作树共享对象库，所以 worktree 分支上的提交本来就能出现在主树视图里；任务的 `task.commit` 前缀也仍能匹配到这些提交。
3. **扫描器能走到并识别 worktree 文件夹**
   - `backend/projectScan.ts:104` 把 `.git` 文件与 `.git` 目录都视为有仓库；因此位于扫描根下的 linked worktree 会被 `inspectFolder` 读出。
4. **应用本身可从 worktree 启动**
   - Stage 78 / Stage 80 已验证 `tinyjs dev` 可以直接在 `Agent-Self-Evolve` worktree 中运行；说明同一份源码读取与后端运行不排斥 worktree。

## 4. 缺口与风险

### 4.1 项目扫描把 linked worktree 当 key 冲突（P1，已有 open 卡覆盖）

- `src/shared/projectScan.ts:85-99` 先用库里已有项目的 `key → repo.target`（主树路径）做 `claimed`；扫描到 worktree 时它共享同一份 `.ProjectTask/project.json`（`key = tinytodo`），路径与主树不同，于是被推入 `plan.conflicts`，而不是被识别为"同一项目的 linked worktree"跳过或映射。
- 每次 `scan_projects` / `project:scan` 都会稳定产生一条冲突噪音；用户需要在 UI 里忽略它。若一台新机器先扫到 worktree 并采纳它作为项目路径，之后扫到主树又会反向冲突。
- 对应未完成任务：`task_64b8690e00f2`「M8b Worktree 管理落地与扫描冲突修复」。

### 4.2 没有创建 / 删除 / prune / 管理能力（P1，Stage 37 遗留）

- 只有 `git:worktrees` 只读接口；没有 `git:worktree:create` / `remove` / `prune` / `lock` / `unlock`。
- `prunable` 只能看不能一键清理；`locked` 只能提示。
- 缺少"分支已被其他工作树检出"、脏工作区、locked、未合并改动等结构化错误与确认流程；也没有 ahead/behind、是否已合并状态。
- 见 `Stage/Stage37.md:28-32` 的 P2 列表与 `task_64b8690e00f2`。

### 4.3 任务与 worktree / 分支没有关联（P1）

- `Task`（`src/shared/types.ts:67-131`）只有 `commit`（sha）、`machine`、`model`，没有 `branch` 或 `worktree` 字段；MCP `create_task` / `update_task` 也只有 `commit`，没有分支/工作树参数。
- 任务详情 `WorkSection` 只显示 commit / model / machine（`src/components/taskDetail/WorkSection.tsx`）。
- 结果：Agent 在 `Agent-Self-Evolve` 分支与 worktree 完成的工作，只能在卡片上写一个 commit sha；app 无法回答"这张卡是在哪个 worktree / 分支做的"、"这个 worktree 还有哪些未验收的卡"。

### 4.4 Agent 派单 / 运行固定在主树（P1，影响审计可信度）

- `src/lib/autopilot.ts:363`：派发给 seat 的 `cwd` 永远是 `project.repo.target`（主工作树）。
- `backend/mcp/tools/seats.ts:42-48`：外部 agent 通过 MCP 启动 seat 时，cwd 同样是已知项目的 `repo.target`；没有指定 worktree 的入口。
- `RunManifest`（`src/shared/types.ts:230-244`、`backend/runManifest.ts:71-90`）在 run 开始/结束时对传入的 `cwd` 采集 sha / branch / dirty / diff；前端传入的仍是主树路径（`src/lib/autopilot.ts:421`）。
- 后果：
  1. app 自己发起的运行不会进入 linked worktree；本次 Agent 工作流只能由外部客户端发起，app 对其过程不可见。
  2. 若 run 的进程实际在 worktree 改文件而清单按主树 `cwd` 采集，`branch`、`dirtyBefore/After`、`diff` 会描述主树而非实际工作树，形成误导性证据。
- 对应未完成任务：`task_268288fafc2c`「M8c 运行隔离与回滚：per-run worktree / snapshot」。

### 4.5 `.ProjectTask/board.json` 的 worktree 漂移与冲突风险（P1）

- `.ProjectTask/board.json`（约 1.5 MB）是入库文件；每个 worktree 检出各自独立的一份。
- app 的 `syncProjectBoards`（`backend/projectBoard.ts:126-155`）只遍历库里项目并写入 `project.repo.target` 主树，完全不知道 linked worktree，也不会同步/忽略 worktree 里的那份副本。
- 现场已验证漂移：worktree 版 `libraryVersion=17` / `exportedAt 03:44`，主树版 `libraryVersion=19` / `exportedAt 08:09`；worktree 分支落后 main 1 个提交（正是 board 记录提交）。
- 风险：
  - 在 worktree 工作的 Agent 若读 `.ProjectTask/board.json`，拿到的是陈旧任务/决议/咨询数据。
  - 从 worktree 提交 `board.json`、合并或推送时，容易产生大文件冲突，甚至用旧快照覆盖主树的新记录。
  - 应用每次保存都会重写主树的 `board.json`，使主树长期处于"随时产生未提交改动"的状态；worktree 分支同步时同样会遇到该文件。

### 4.6 非桌面（web / Tailscale）下工作树能力不可用（P2）

- `GitTree.tsx:119` 无条件调用 `call('git:worktrees', …)`；在浏览器模式下 `src/lib/bridge.ts:40-83` 的 `call` 默认分支返回 `undefined`，因此不会得到工作树列表，chips 不渲染。
- 即使绕过列表，浏览器下 `readGraph` 走 `/api/project/git?target=<worktree 路径>`；后端 `allowedRepo()` 用 `isKnownRepo`（`backend/projectAccess.ts:11-18`）只接受库中登记的 `project.repo.target`，worktree 路径不在其中，会返回 404 `Unknown project repo`。
- 结论：linked worktree 的查看只在桌面端有效，Tailscale / 手机 / 浏览器端无法使用。

### 4.7 状态刷新与切换范围有限（P2）

- `GitTree.tsx:116-129` 只在 `[open, kind, target]` 变化时读取 `git:worktrees`；头部刷新按钮只调用 `load(repo)` 重新拉提交图，不重拉工作树列表与 dirty 状态。面板打开期间新建的 worktree（例如本次新建的 `TIny-Todo-Agent-self-evolve`）或新变脏的树不会即时出现，需要关闭重开/切项目。
- 点选 chip 只切换 `GitTree` 内部的 `git:graph` 目标；项目文档、代码文件树、review diff、task commit diff 等仍以主树 `repo.target` 为准。因为对象库共享，历史类读取大多等价，但"当前文件内容"类视图不会切到 worktree。
- chip active 判断 `(treeOverride ?? target) === tree.path` 是原始字符串比较（`GitTree.tsx:197`）；若项目 `repo.target` 使用 `~` 或带尾斜杠，主树 chip 高亮会失配。

### 4.8 文档与测试缺位（P1）

- `docs/for-agents.md:803-804` 与 §16 只声明"单任务 worktree 提示是延后的 P2，不做自动创建、合并、清理"；没有给外部 Agent 的 worktree 工作流约定（如何命名 worktree、在哪记录分支、board 文件如何处理、谁负责清理）。
- 全仓 `tests/` 中没有任何针对 `gitWorktrees` 解析、`git:worktrees` API 或 linked worktree 扫描去冲突的用例（仅 `tests/research.test.ts` 的无关标题匹配到 "worktree"）。Stage 37 只有真实窗口手工验证记录；后续重构（如 Stage 80 的 run manifest、Stage 67 的 board sync）没有回归保护。

## 5. 对外部 Agent worktree 工作流的实际影响

对"Agent 在 `TIny-Todo-Agent-self-evolve` 完成、推送到 main"这一具体过程：

- ✅ 代码提交、分支推送、主树 `git log --all` 可见、任务 `commit` sha 匹配均正常。
- ✅ Git 页在桌面端能看到 3 棵树的 chips，并能切到 `Agent-Self-Evolve` 查看。前提是面板在 worktree 存在之后重新打开过。
- ✅ 应用可以从 worktree 源码启动 dev server / 测试（Stage 78 / 80 实测）。
- ⚠️ 扫描根时该 worktree 会被报为 `tinytodo` key 冲突。
- ⚠️ 任务、运行清单、提案等都无法记录"分支 = `Agent-Self-Evolve`、工作树 = `TIny-Todo-Agent-self-evolve`"，只剩 commit sha 可追踪。
- ❌ app 无法发起/引导 Agent 进入该 worktree，也无法在结束后检查是否已合并、提醒清理或安全删除。
- ❌ worktree 内 `.ProjectTask/board.json` 过期，且与主树版本已发生 schema/内容漂移；app 不会发现或同步。

## 6. 建议（按优先级）

1. **修复扫描冲突（M8b 内）**：在 `inspectFolder` 或共享 `planScan` 中识别 linked worktree（`.git` 为文件且 `gitdir` 指向主仓 `.git/worktrees/`，或用 `git rev-parse --git-common-dir` 得到同主仓），当 key 与主项目一致且共享同一 common git dir 时视为同一项目的工作树：跳过并单列 `worktrees` 信息，不计入 `conflicts`；补 `tests/projectScan.test.ts` 用例覆盖"主树 + linked worktree 同 key"。
2. **最小元数据关联（M8b）**：给 `Task` 增加可选 `branch` / `worktree`（或新增关联块）并在 MCP `update_task` / `create_task` 暴露；或至少让 `RunManifest` 记录 worktree 路径并能被任务详情展示；补 `gitWorktrees` 解析单测与 `git:worktrees` API 测试。
3. **明确 board 策略（M8b / 独立小票）**：决定 `.ProjectTask/board.json` 是否继续入库。建议 worktree 模式识别后：app 只同步主树；文档说明 board 快照以主树为准；或把该文件改为导出/忽略产物，避免两个工作树互相冲突。至少在 Agent 指南中约定"不要在 worktree 提交 board.json"。
4. **web / API 白名单**：让 `isKnownRepo` 接受已登记仓库的 linked worktree 路径（可通过后端解析 `worktree list` 校验，而不是放宽到任意路径），并给浏览器端补 `git:worktrees` 的 `/api/project/worktrees` 读取或降级提示。
5. **刷新与状态补全**：刷新按钮同时重拉工作树列表；chips 增加路径尾段以区分同名分支 / detached，路径比较做规范化；补 ahead/behind / 已合并信息，为后续 prune/remove 提供安全判断。
6. **运行隔离（M8c）**：先做 spike 验证 pi seat cwd 指向 linked worktree；run manifest 记录实际 cwd / worktree / branch；提供创建临时 worktree、成功后产出 patch/commit、失败可回滚、清理前确认的完整生命周期。
7. **管理操作与测试**：按 Stage 37 P2 设计 `git:worktree:create/remove/prune`，统一结构化错误（分支已检出、dirty、locked、prunable）与确认流；全部补单测/后端测试与一次真实窗口验证。

## 7. 关联记录

- `Stage/Stage37.md` — worktree 只读展示（调研报告 P1）及未做 P2。
- `Stage/Stage30.md` — Git worktree 调研与可行性报告。
- `Research/Workbench-Engineering-调研报告.md` — §Worktree 现状验证（2026-12-19）与 M8b / M8c 建议。
- 任务卡：`task_64b8690e00f2`（M8b Worktree 管理落地与扫描冲突修复，open）、`task_268288fafc2c`（M8c 运行隔离与回滚，open）。
- 本次实际工作树：`/Users/mac/Programming/TinyJS/Tiny-Todo-Projects/TIny-Todo-Agent-self-evolve`，分支 `Agent-Self-Evolve`，提交 `4b98d6b`（Stage 82）。
