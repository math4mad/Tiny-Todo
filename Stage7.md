# Stage 7 — Integrate Git tree  visulization功能

##  要求
1. 只有项目需要展示git tree
2. 所以现在项目 类型需要添加rmote repo addr 或者 local repo addr
3. 可视化有 ：
4.       1. https://mermaid.js.org/syntax/gitgraph.html
5.       2. https://github.com/nicoespeon/gitgraph.js/
         3. 你搜索，寻找比较好的app
6.  显示本项目的 git tree

---

## 实现（已完成）

| 层 | 文件 | 做什么 |
|---|---|---|
| 数据 | `src/shared/types.ts` | `Project.repo: RepoRef \| null`，`RepoRef = { kind: 'local' \| 'remote', target }`；`LIBRARY_VERSION` 4 → 5 |
| 迁移 | `src/shared/library.ts` | `normalizeProject` 读 `repo`，老数据（无该字段）自动补 `null` |
| 契约 | `src/shared/git.ts` | `GitCommit` / `GitGraph` 页面 ↔ 后端载荷，`MAX_COMMITS = 250` |
| 后端 | `backend/git.ts` | `tjs.spawn('git', …)`（argv 数组，不经 shell）：本地目录就地读；远程先 `clone --bare --filter=blob:none` 到 app 缓存，之后 `fetch` 刷新 |
| 后端 | `backend/main.ts` | `api['git:graph']` |
| 后端 | `backend/mcp.ts` | `create_project` / `ensure_project` 接受 `repo`（对象或裸字符串），`list_projects` 回 `repo` |
| 布局 | `src/lib/gitGraph.ts` | 单遍车道分配（`git log --date-order` 的列期望算法）+ 起止行贝塞尔连线 |
| 界面 | `src/components/GitTree.tsx` | 只看 `Project` 有 `repo` 时出现；连接/更换/断开仓库、刷新、折叠、refs 徽标、相对时间 |
| 挂载 | `src/components/TaskList.tsx` | 项目视图里放在技能区上方 |

### 为什么没用 mermaid gitGraph / gitgraph.js

- **mermaid `gitGraph`** 是声明式绘图 DSL（写 `commit` / `branch` / `merge` 指令），不是从 DAG 渲染：真实仓库的 parent 顺序、octopus merge、跨分支引用都没法无损映射，还要额外拉 ~1 MB 依赖。
- **gitgraph.js** 同样是“你告诉它画什么”，并且需要自己的 commit 元数据；停更多年，风格也不跟 app 主题。
- **自绘**：`git log` 的 `%H %P %D` 已经够用，车道算法 ~100 行，SVG 现画，零依赖、跟随明暗主题、行高由我们自己决定（和列表文字对齐）。

### 已知边界

- 远程仓库依赖网络；本机当前连不上 github.com，远程分支只做了代码路径覆盖，未在真机验证成功克隆。
- 历史窗口 250 条，超出时底部提示“仅显示最新 N 个提交”。
