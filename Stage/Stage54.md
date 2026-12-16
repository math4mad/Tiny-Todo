# Stage 54 — 重构：分离关注点，支持多 Agent 协同开发（任务书）

状态：待执行
范围：开发期代码库结构；产品侧 blackboard / proposals 不动
记录同步：Todo `tinytodo` 项目；每完成一步在本文补「实现 / 验证」小节

## 1. 目标与约束

- 目标：让多个 Agent 能并行改这个仓库而不互相踩踏。
- 现状痛点：中心文件冲突（`src/shared/types.ts` 被 111 个文件引用、`src/store/librarySlice.ts` 41 个、`src/i18n/translations.ts` 9 个）与需求归属不清。
- 约束：可重塑内部类型 / store 形状 / 模块导出；**持久化格式与对外 HTTP/MCP API 冻结**。
- 其他：不引入 workspace；不设覆盖率门槛；不追加大规模一次性搬迁。

## 2. 成功标准 / 收口条件

1. `npm test` 通过（含 `check:size` + 新增 `check:boundaries`）。
2. 11 个域均具备：`index.ts` 公开入口、契约测试、`docs/agent-map/<domain>.md`。
3. 边界规则表 `LEGACY` 存量清零，或每项有明确 owner 与移除计划。
4. 试跑一次真实并行：两个 Agent 各自完成一个域的改动并合入，冲突只出现在显式集成点。

## 3. 结构决定

### 3.1 主轴
- 按**垂直特性域**切；域内按「纯逻辑（类型/纯函数）/ IO 适配 / UI」分层，纯逻辑不 import React 与 IO。
- 域清单（11 个）：
  `tasks`、`notes`、`markdown`、`rooms-chat`、`blackboard`、`proposals-academy`、
  `links-library`、`git-code`、`projects`、`notifications-shortcuts`、`seats-agents`
- 共享内核（单一 owner，不属任何域）：domain 基础类型（Task / Project / Agent 等纯类型）、`ui` kit、`lib/utils`、`i18n` 桶、入口/路由、store 组合根、`projectApi` 客户端。
- 域切片同时覆盖 `src/` 与 `backend/`（同一域跨前后端）。
- 路径约定：`src/<domain>/…`、`backend/<domain>/…`；内核文件位置不动。

### 3.2 中心文件用 facade，不搬 import
- `src/shared/types.ts` → `src/shared/types/<domain>.ts`，原路径改为 re-export 桶。
- `src/store/librarySlice.ts` → `src/store/slices/<domain>.ts`（RTK slice 组合），原路径 re-export 桶。
- `src/i18n/translations.ts` → `src/i18n/<domain>.ts`，原路径 re-export 桶。
- 现有 import 一律不动；新代码只引域路径；原路径只增不改。

### 3.3 边界强制
- 自写 `scripts/check-boundaries.mjs`（零新依赖），规则表显式写出「哪些域可被谁 import、域内纯逻辑不可 import React/IO」，失败信息直接指出应该放到哪里。
- 接入 `npm test`，与 `check-size` 并列。
- 存量违规进 `LEGACY`（参照 `scripts/check-size.mjs`），只减不增；回归合规即移除条目。

### 3.4 契约与归属
- 契约测试（每域一份）：
  - 域入口 `index.ts` 的导出集合；
  - store 该域 actions/selectors 的关键行为；
  - 后端该域工具的入出参形状。
  域内实现可任意改，契约测试必须绿。
- 归属卡：每域一份 `docs/agent-map/<domain>.md`：路径、公开入口、允许依赖、验证命令、当前归属；`docs/agent-map/INDEX.md` 只增不改。

### 3.5 协同工作流
- 每 Agent 独立 git worktree + 分支。
- 一个切片同一时间只有一个写者；按域分配任务。
- 共享集成点（共享内核、store 组合根、入口/路由、i18n 桶）单一 owner；改动先改契约 + 测试，再通知其他 Agent。
- 合入门禁：`npm test`（含 `check:size` + `check:boundaries`）+ 域契约测试。
- 文档走 `Stage/StageN.md`，任务同步写 Todo `tinytodo` 项目。

## 4. 切片与顺序

S1–S3 串行（单 Agent，唯一写者）；S4 才并行。

### S1 骨架（行为零变化）
- 新增 `scripts/check-boundaries.mjs` 与规则表（初始存量全进 `LEGACY`）。
- `package.json`：`check:boundaries`；`test` 串上它。
- 建 `docs/agent-map/INDEX.md` 与 11 份 `<domain>.md` 模板。
- 建域入口目录骨架（`src/<domain>/index.ts` 等空壳/re-export，不搬文件）。
- 验收：`npm test` 绿；check:boundaries 能对一条故意越界 import 报错并经 LEGACY 机制放行存量。

### S2 共享内核 facade
- 拆 `src/shared/types/*`、`src/store/slices/*`、`src/i18n/*`，原文件变 re-export 桶。
- 验收：现有 import 零改动；`npm test` 绿；新增代码若改域文件即视为该域契约变更。

### S3 试点域：`markdown`
- 全链路落地：域入口、契约测试、归属卡、边界规则开放、文件迁入 `src/markdown/`。
- 验收：作为 S4 的流程样板；`npm test` 绿。

### S4 其余域并行
参考顺序（无依赖者先放行）：
1. `notifications-shortcuts`、`git-code`、`links-library`（无依赖）
2. `tasks`、`notes`
3. `rooms-chat`、`blackboard`、`proposals-academy`、`seats-agents`
4. `projects`

每域交付：文件迁入 `src/<domain>/`、`backend/<domain>/`；`index.ts`；契约测试；`docs/agent-map/<domain>.md` 填实；`LEGACY` 中该域条目清零；该域相关测试归位。

## 5. 明确不做

- 不改产品侧 blackboard / proposals / seats 功能行为。
- 不改持久化格式、`tiny-todo.json`、HTTP/MCP API。
- 不引入 npm workspaces、dependency-cruiser、覆盖率门槛。
- 不一次性移动全部文件（搬迁随所属域切片进行）。

## 6. 执行前检查

- [ ] 用户确认本任务书
- [ ] 从 S1 开始，每步完成后更新本文「实现 / 验证」并同步 Todo 任务

## 7. 实现 / 验证记录

（待填）
