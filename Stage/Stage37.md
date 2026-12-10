# Stage 37 — worktree 只读展示（调研报告 P1）

关联：`task_6acd397af65a` 的可行性报告（P1 只读）；清单第 5 项。

## 实现

- `src/shared/git.ts`：`GitWorktree { path, head, branch, isMain, bare, detached,
  locked, prunable, dirty }` 与 `GitWorktrees`；
- `backend/git.ts` `gitWorktrees(repo, home)`：
  - 本地仓库跑 `git worktree list --porcelain`，按空行分块解析
    `worktree/HEAD/branch/bare/detached/locked/prunable`，第一块 = 主工作树；
  - 每个存在的树再跑一次 `status --porcelain` 得到脏标记（不含 bare/prunable）；
  - 远端仓库直接返回「没有工作树」。
- tiny.api：`git:worktrees`；
- `GitTree`：仓库不止一棵树时，在文件头那一行渲染 chips——
  `⌂ 主工作树分支` / `⑂ 附加树分支`，带脏点、`locked`/`prunable` 提示；
  点 chip 用该目录重跑 `git:graph`（`treeOverride`），分支徽标与提交图随之切换。

## 验证（真实窗口）

本项目有两棵树：`Tiny-Todo`（`add-Distribution-Files-Sys`）与
`Tiny-PM`（`work-by-trea`）。

- Git 页出现两枚 chip：`⌂ add-Distribution-Files-Sys`、`⑂ work-by-trea`；
- 点 `⑂ work-by-trea` → 分支徽标变成 `work-by-trea`，图里高亮
  `94f3bac Stage13-database HEAD work-by-trea` —— 切换真的换了目录，不只是换标签。

## 未做（P2，等需要时）

- 创建 / 删除 worktree（要确认流程与「分支已被检出」的错误处理）；
- `prunable` 的一键清理；
- 任务与工作树的关联（`task.branch`）。
