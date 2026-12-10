# Stage 28 — 项目超时挂起

关联任务：`tiny-todo://projects/tinytodo/tasks/task_c51e36fa2618`（为项目设置超时挂起功能）

## 需求

1. 每个项目可选「空闲多久挂起」：**1 周 / 2 周 / 1 个月 / 从不**；
2. 超过该时间**没有开发提交**的项目自动挂起，状态可见，**移入「已挂起」区**；
3. 状态可手动切换（挂起 / 恢复）；
4. 挂起的项目**不再扫描 `README`/`AGENTS`/`Stage/`/`Snapshot` 目录**。

## 实现

### 1. 状态在实体上，不是另一个列表

`Project` 新字段（`src/shared/types.ts`）：

| 字段 | 含义 |
|---|---|
| `suspendAfterDays` | 空闲多少天后挂起；`null` = 不自动挂起 |
| `suspendedAt` | 非空 = 已挂起 |
| `suspendedBy` | `auto`（检查挂的） / `manual`（人挂的） |

`normalizeProject()` 兜底：老数据没有这些字段 → `null`；有 `suspendedAt` 但没有
`suspendedBy` → 视作 `manual`（保守：不自动唤醒）。

### 2. 判定规则 —— `src/shared/suspend.ts`（纯函数，13 个单测）

```
activity = max(最后一次提交, 该项目最新任务的 updatedAt, createdAt)
挂起     = 设了窗口 && now - activity ≥ 窗口 && 未挂起
恢复     = suspendedBy === 'auto' && 挂起之后有新提交
```

- 手动挂起**永不**自动恢复：用户说了睡，只有用户能叫醒。
- 看板还在动的项目不会睡着（任务更新时间也是活跃信号）。
- 没有 repo 的项目、以及没有设置窗口的项目不参与自动检查。

### 3. 提交时间来自 git —— `backend/git.ts` `lastCommitTimes()`

每个项目一次 `git log -1 --format=%cI`（子进程 argv，不走 shell），拿不到就返回
`null`（目录不在、不是仓库、远端 URL），由 `createdAt` 兜底。上限 500 个项目。

`tiny.api` 新增 `project:activity { repos } → { commits }`。

### 4. 页面

- `src/lib/projectSuspend.ts`：`evaluateSuspend()`（调后端 → `planSuspend()` → 派发
  `projectUpdated`）和 `setProjectSuspended()`（手动）。
- `App.tsx`：首次库加载后跑一次，之后每 6 小时一次。
- 侧栏：项目行抽成 `ProjectNavRow`；挂起的项目从所属区域/无区域列表里移出，
  进入底部**已挂起**分区（月亮图标、置灰、不再显示彩色圆点）。右键菜单新增
  「挂起项目 / 恢复项目」。
- 项目对话框：新增「空闲后挂起」四选一（从不 / 1 周 / 2 周 / 1 个月）。
- `useProjectDocs`：`suspendedAt` 非空时**根本不发** `project:docs` 请求；
  Overview / Stages / Snapshots 三个页面统一显示挂起说明 + 「恢复项目」按钮。

### 5. MCP

`create_project` / `ensure_project` 接受 `suspendAfterDays`（0 或省略 = 不变），
所以 agent 建项目时就能定好休眠策略。

### 6. `.ProjectTask/project.json`

文件格式同步支持 `suspendAfterDays`：项目文件夹可以声明自己的空闲窗口，
扫描采纳时写进项目（`projectFileDiffers()` 参与比较）。

## 验证

- `npx tsc -b`、backend 单独 tsc、`npm run build` 全绿。
- `npx vitest run`：**170 passed**（新增 `tests/suspend.test.ts` 13 个：窗口钳制、
  活跃度取最大、挂起/不挂起、手动不自动恢复、自动恢复、删除项目跳过、
  只检查有窗口的本地 repo）。
- 实机（运行中的 app，`/api/library`）：
  1. 把 `tiny-game`（最后提交 5 天前）临时设为 `suspendAfterDays: 1`；
  2. 重启 app → 自动挂起：`suspendedAt: 2026-12-10T02:58:30Z, suspendedBy: auto`；
  3. 杯具对照：`tinytodo`（今天有提交、未设窗口）保持活跃；
  4. 已把 `tiny-game` 恢复为默认（三个字段清空）。

## 边界

- 远端 repo（`kind: remote`）没有本地提交时间，不参与自动挂起。
- 空闲判定只看「提交 / 任务更新 / 创建时间」，不看文件 mtime —— 编辑代码但没提交
  不算活跃，这正是需求里「没有进行开发提交」的含义。
- 挂起只影响文档扫描；Git 页、看板、聊天、MCP 全部照常可用。
