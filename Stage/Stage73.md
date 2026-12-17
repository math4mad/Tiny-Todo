# Stage 73 — Focus on Task Manager（收缩 Agent Harness，pi-only）

关联任务：`tiny-todo://projects/tinytodo/tasks/task_7cd803ac42b8`（Focus on Task Manager）
备用分支：`backup/full-feature-before-task-focus`（指向删改前的完整功能代码 `5f0c5b8`）

## 需求

把分散在 Agent Harness 上的功能撤掉，聚焦任务管理聚合工作台：

1. 去掉 agent 配置（含 dock 中的 agents / mcp 入口）、多 model、多 provider；
2. 只保留全局 Siri-like agent 的 dock 项与配置，且只支持 pi agent；其他 provider 通过 pi 自身接入；
   保留任务拖动触发 pi 执行卡片与卡片运行状态；
3. 删除与 ChatRoom-4-Agent 关联的全部代码，包括启动/回收该 app 的逻辑；
4. 删除项目中的 Chat 部分；
5. 删改前的完整功能代码保留在备用分支。

## 实现

### 1. 删除 Agent Academy / 多模型 / 多 provider

- 删除前端 `AgentAcademy`、`academy/*`、`modelPicker/*`、`SeatDefaultModelChip`、
  `AgentSettings` 中的多 seat 探测、`DefaultModelSettings`，以及 `lib/agents`、
  `modelDefaults`、`modelManifest`、`modelPicker`、`providerVisual`、`providerWizard`、
  `shared/agents`、`modelPrefs`、`modelSelection`。
- 删除后端 `agents.ts`、`agentDispatch.ts`、`dispatch.ts`、`providerKeys.ts`、
  `modelDefaults.ts`、`modelGateway.ts`、`modelResources.ts`、`api/agents.ts`、`api/modelDefaults.ts`、
  `mcp/tools/agents.ts`；MCP 只保留运行记录/证据工具 `list_runs` / `get_run` /
  `record_verification`（`backend/mcp/tools/runs.ts`）。
- 环境变量读取从 `backend/agents.ts` 抽成 `backend/env.ts`（`loadEnv` / `detectProjectRoot`），
  供 T3 MCP 配置继续使用；provider key 的 Keychain 管理随配置功能一并删除。
- `Library` / SQLite 去掉 `agentProviders` / `agentModels` / `agents` / `mcpServers` /
  `billingPolicy` / `agentsSeededAt` 等字段与表；保留 `agentRuns` 作为卡片运行记录。
- Blackboard 面板去掉 `model_*` 工具与本地模型资源面板；保留黑板协作任务/共享状态/事件。

### 2. pi-only 坐席与全局助手

- `SeatId` 收敛为 `'pi'`；删除 `opencodeAcp.ts`、`opencodeArgs`、`sendOpencode`、
  `trae.ts`、`api/chat.ts` 的 Trae 执行与 `executor` 中的 `agent:*` / `seat:opencode`。
- `AutopilotConfig` 简化为 `{ prompt: string }`（执行者固定 pi）；任务拖入 Doing 或拖到 dock
  仍会写入 `AgentRun`、启动 pi seat、流式更新卡片、完成后进入待验收；权限门仍由人工确认。
- 全局 Assistant 后端 `backend/assistant.ts` 改为通过 `seatRuntime.sendPi` 执行
  （独立会话 `assistant#pi`，cwd 为 app data，只读 `read` 工具策略），保留流式输出、停止、
  动作白名单解析、确认写入、undo 栈与 audit；记录 `AgentRun` 时不再依赖 provider/model 配置。
- Assistant 设置去掉 model picker 与 maxSteps；`assistant:quick` 为 dock 快捷问题走同一 pi 会话。
- Settings → `Pi agent & MCP` 只保留 pi 状态/模型/权限、项目策略只读视图与 Todo MCP 服务器配置；
  dock 的 settings 入口打开该分区。

### 3. 删除 ChatRoom-4-Agent 集成

- 删除 `chatroomService.ts`、`chatroom.ts`、`chatRoomBridge.ts`、`roomImport.ts`、`rooms.ts`、
  `surrogate.ts`、`api/rooms.ts`、`mcp/tools/rooms.ts`、`mcp/chat.ts` 与相关 mcp present 函数；
- `bootstrap.ts` 不再 `ensureChatRoom` / `shutdownChatRoom`，`storage.ts` 删除 `roomStore`；
- `backend/mcp.ts` 删除 `/api/room*`、`/api/chatroom/*`、`/api/chat/*` 路由与相关 options；
- `Library` / SQLite 去掉 rooms / roomTopics / roomPosts / roomAgentCards。

### 4. 删除项目 Chat

- 删除 `src/components/chat/*`、`src/hooks/useChat*`、`shared/chat*.ts`、`lib/seatChat` 中的
  context/quote/attachment 参数；`lib/bridge.ts` 删除 chat/rooms bridge 函数；
- 删除项目 `chat` tab、TaskDetail/TaskRow/ProposalCard/MemoSection/ProjectInitDialog 的
  “引用到对话/在 chat 打开/发给坐席”入口，以及 TaskList/KanbanBoard 的 chat 拖拽 MIME；
- `SeatArea` 不再渲染 `ChatThread`，改为展示最新 pi 运行（状态、耗时、错误、输出）；
- 路由/视图去掉 `rooms` / `agents` / `project.tab.chat` / `project.tab.mcp`；
  dock 去掉 rooms / agents / mcp 项，保留全局 DockAgent 与其余任务管理入口。

## 验证

- `npm test`：**64 文件 / 617 passed**（`check:size` 无超限文件，无 LEGACY 告警）；
- `npm run build` 通过；
- `npm run lint` 通过（仅 2 条既有 warning）；
- `npx tsc -p backend/tsconfig.json --noEmit` 通过；
- `npm run smoke:backend` 通过（API handler 数更新为 62，db schema 4）。
