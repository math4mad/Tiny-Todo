# Stage 55 — 生命周期审计与卡片时间线

> 路线图：`Stage/Stage53.md` 的「Learn from Agentic Coding」阶段二。
> 目标：把审计从「只记删除」扩展为「卡片完整生命周期」，并在卡片上还原时间线。

## 做了什么

### 1. 从 diff 推断生命周期（`backend/audit.ts`）

新增 `diffLifecycle(before, after, source)`，继续复用保存路径现有的 library diff
推断通道，不新增写前查询、不改保存协议，因此 UI 保存、MCP 调用、对端同步
都会自动产生同样的审计行：

| action | 触发条件 |
| --- | --- |
| `task.create` | 新出现的卡片 |
| `task.restore` | `deletedAt` 被清掉的卡片 |
| `task.reopen` | `completed` → `open` |
| `task.dispatch` | 新增一条 `AgentRun`（target = run.taskId） |
| `task.run` | 运行从 `running` 进入终态（detail 带状态与耗时） |
| `task.verify` | 运行首次出现/更新 `verification`（detail 只带计数） |
| `task.submit` | `reviewAt` 被置上（提交验收） |
| `task.accept` | `reviewAt` 清掉且 `completed` / `done` |
| `task.reject` | `reviewAt` 清掉、未完成且带 `reviewNote` |

### 2. 只记元数据

- 卡片标题截断 80 字符；不写 `notes`、memo 正文、`prompt`、`output`、`error`、
  驳回原因正文、命令输出与测试 summary 正文。
- 证据 detail 只有计数：`commands 2 (1 failed) · tests 12/12 · diff 3f +20/-5 · agent`。

### 3. 按卡片查询与时间线

- `backend/db.ts`：`auditForTarget(target, limit)` + `audit_target` 索引。
- `backend/api/library.ts`：新增 IPC `audit:task`（最多 100 条，新的在前）。
- `src/components/taskDetail/TaskTimeline.tsx`：挂在 `TaskDetail` 底部，展示
  「动作 + 来源 + 失败标记 + 元数据 + 时间」，按时间正序读就是
  派单 → 运行 → 验证 → 提审 → 验收。
- `AuditSettings` 与 i18n 同步补上新动作的中英文标签。

### 4. 测试

`tests/lifecycleAudit.test.ts`（6 个用例）覆盖创建、派单→运行→证据、失败运行、
提交/验收/驳回/重开、恢复与删除隔离，以及 notes/memo/prompt/output/驳回原因
不出现在任何事件里的断言。

## 验证

- `npx tsc -b` 通过
- `npm test`：60 文件 / 606 测试通过（原 600 + 新增 6）
- `npm run lint`：0 errors
- `npm run build` 通过
