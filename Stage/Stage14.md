## Stage 14 — 提交详情搬进右侧栏

Stage 12 的第二轮回把「提交 → 待办」做成**内联展开**：点一行提交，树的下方长出一块面板，
列出该提交带来的待办。实际用下来三个问题：

1. 面板撑在历史里，点一条提交整个树就跳一下，滚到哪一版提交全靠运气；
2. 待办列表挤在 26px 行高下面，模型/机器 chip 一多就换行；
3. 右侧明明有一个详情栏（待办在那儿），提交的信息却没地方放，同一个「点开看看」有两种交互。

所以改成：**Git 树只负责「哪条提交」，右侧栏负责「这条提交是什么」。**

## 要求

1. Project 页 Git 树点击每一条提交 → 右侧栏显示该提交详情（sha / 作者 / 时间 / 正文 / 文件改动）；
2. 同一个栏里显示关联待办，点待办 → 换成待办详情；
3. 树本身不再撑开、不再跳，选中行高亮保留；
4. 原来的「把当前待办关联到该提交」一键操作不能丢。

## 实现

```
Git 树（左）                         右侧栏（右）
点一行提交 ──selectCommit──►  CommitDetail  ──点待办──►  TaskDetail
              {projectId,hash}                     (selectTask 清掉 selectedCommit)
```

- **状态**：`ui.selectedCommit = { projectId, hash } | null` + `selectCommit`（`uiSlice`）。
  存 pair 而不是 hash：同一个 sha 可能同时存在于两个项目的历史里，右栏要同时知道
  「读哪段历史」和「列哪个项目的待办」。`selectTask` / `setView` / `selectSkill` 都会清它
  —— 右栏同一时刻只显示一件事，而点了待办，待办就是更具体的答案。
- **选中着待办时点提交**：`selectedTaskId` 故意保留，于是提交详情底部出现
  「关联『x』到该提交」，一键写 7 位短 sha + toast（Stage 12 的能力原样搬过来）。
- **后端** `gitCommitDetail()`（`backend/git.ts`），api `git:commit`：
  - `git show -s --pretty=format:<%H%x1f%P%x1f%an%x1f%ae%x1f%at%x1f%D%x1f%s%x1f%b>` → 元数据 + 正文；
  - `git show --numstat -M` 与 `git show --name-status -M` 各跑一次，**按序 zip**成 `files[]`
    （两次输出是同一次 diff 的同一顺序）：`status` 取 A/M/D/R，`additions/deletions` 取 numstat，
    `-` 视为二进制，rename 用 name-status 的新路径（numstat 给的是 `old => new`）；
  - hash 只接受 `^[0-9a-f]{4,40}$`，因此它只可能是参数，不可能是 `--upload-pack` 之类的 flag；
  - 本地仓库原地读，远程读 `git:graph` 已经克隆好的裸库（`app.paths().cache`）。
- **右栏** `src/components/CommitDetail.tsx`：360px，和 `TaskDetail` 同一套动效/配色/边框；
  header 是 `COMMIT · <short sha> · <project>` + 复制完整 sha + 关闭；正文
  `N files changed / +A −D`、逐文件 `A/M/D/R` 字母 + 目录淡色 + 行数、refs 徽标、`merge` 标记。
- **App 布局**：`selectedCommit ? <CommitDetail/> : <TaskDetail/>`，二选一，不会并排 720px。
- **i18n**：`commit.*` 9 个键，中英各一份。

## 验证（真机 + 直连）

- `git:commit` 直连真仓库（tjs 跑打包后的 `backend/git.ts`）：`be6399b` → subject/author/refs 正确、
  正文 `Add per-project list, board and Git tabs; …`、28 个文件、`+794 −213`、
  `assets/icon.png` 标为 `binary`；`zzz` → `Not a commit hash`；`deadbeefdead` → git 原始报错
  （`ambiguous argument`）原样回显，不抛异常。
- `npm run build` ✓ ｜ 前端 `tsc -b` ✓ ｜ 后端 `tsc --noEmit` ✓ ｜ `oxlint` 0 error。

## 备注

- 目录整理：本阶段起所有阶段文档都收进 `Stage/`，根目录只留代码与 `AGENTS.md`。
- 共享层没动（`Task` 无新字段），所以 `Tiny-Todo-Expo` 那份拷过去的 `src/shared` / `src/store`
  不需要同步。
- 没做的：提交详情里的**逐行 diff**（只给了文件级统计）；`git show` 的 blob 要额外一次
  `--patch`，等真需要读代码时再加。
