#  Add Agent-Academy migrate to this project

> project at :/Users/mac/Programming/Agent-Academy
参见该项目的AGENTS.MD文件的说明
现在随着本项目的推进， 整个Agent的模型配置,定制skill以及赋予系统prompt 都可以集中完成。这比Agent-Academy的的设想有高了一层。 
## 要求
1. 只从该项目迁移出Agent配置的内容.BrainStorm的部分可以先不动
2. 该项目的agent Provider考虑的是免费提供， 本项目免费和收费兼顾， 区别开。 Provider 默认：DeepSeek, ant-ling, openrouter,opencode ,可以手动添加
3. 完成Agent 调用MCP的配置。
4. Agent调用MCP的调配是全局的， 其他的全局调用的MCP也可以单独建立一个dock item 展示
5.（Option）多Agent的头脑风暴（MeetingRoom）也可以放到这里。 对应一个Project

## branch 
working at  stage10-add-agent-academy  branch

---

## 实现（已完成）

迁移范围：**只搬 Agent-Academy 的配置部分**（providers / models / agent profiles / MCP 服务），
BrainStorm 的 MeetingRoom 留到后续。

### 数据模型（`src/shared/types.ts`，`LIBRARY_VERSION` 6）

| 实体 | 关键字段 |
|---|---|
| `AgentProvider` | `id`(slug), `kind:'openai-compatible'`, `baseURL`, `apiKeyEnv`（**变量名**，不是 key）, `apiKeyRequired`, `builtin` |
| `AgentModel` | `id = ${providerId}/${providerModelId}`（与调用日志可对账）, `billing:'free'\|'paid'`, `enabled`, `contextWindow?` |
| `AgentProfile` | `name`, `role`(7 种), `taskType`(6 种), `modelId`, `systemPrompt`, `mcpServerIds`, `enabled` |
| `McpServer` | `transport:'http'\|'stdio'`, `endpoint`, `args`, `tokenEnv`, `builtin` |

约束从 Agent-Academy 原样保留，并前移到配置阶段（`selectors/agents.ts`、MCP `list_agents` 同源）：
`ROLE_TASK_NOT_ALLOWED`、`PAID_MODEL_NOT_ALLOWED_FOR_TASK`（付费模型只能 plan/decision/review）、
`NO_MODEL_BOUND`、`MODEL_DISABLED`、`PROVIDER_MISSING`。

### 密钥：只认 `.env`，永不入库

- 库里只有变量名；`backend/agents.ts` 从 `${tjs.cwd}/.env` → `app.paths().data/.env` → `~/.config/todo/env` 依次读取（后者覆盖前者），进程环境兜底。
- 只返回"有没有 key、实际匹配到的变量名"，绝不返回值。`agents:env` / MCP `provider_status` 都是这个契约。
- `.env` 已加进 `.gitignore`（`!.env.example` 保留样例）。
- 变量名容错：大小写/标点归一化后再比；最后兜底一条"前缀是本 provider 且以 apikey 结尾"的规则，
  所以 `.env` 里写的 `OPENCODER_API_kEY`（拼写漂移）也能对上 `OPENCODE_API_KEY`。

### 默认配置（`src/shared/agents.ts` + `src/lib/agents.ts`）

- **供应商**：DeepSeek、Ant Ling、OpenRouter、OpenCode、Ollama(local)，全部 OpenAI 兼容。
- **模型**：11 个，免费优先（8 free / 3 paid），付费的标注出来但不默认使用。
- **智能体**：按 HMDD 的"同角色多实例 × 异构模型"惯例给了 5 个 —— Owly / Falcon（worker，不同模型）、
  Ernie（code reviewer）、Hermes（fusion）、Atlas（orchestrator）。
- 只播种一次（`agentsSeededAt` 单向闩），之后归用户所有；`agentsSeeded` reducer 幂等。

### 界面（`src/components/AgentAcademy.tsx`）

新增 `agents` 视图，四段：供应商 / 模型 / 智能体 / MCP。
Dock 多了两个 item：**智能体**（Bot）与 **MCP**（Plug，直接落到 MCP 段）——满足"全局 MCP 单独一个 dock 入口"。
每行 hover 出编辑/删除；智能体行有"可用/错误码"徽标与 ▶ 测试按钮。

### Agent ↔ MCP

- 智能体可多选全局 MCP 服务（默认播 `Todo` 内置服务）；
- MCP 段每个服务都能"复制 Agent 配置"，输出 Claude/Codex/pi 通用的 `mcpServers` JSON
  （stdio 给 command+args+env，http 给 url+Authorization 占位符）；
- MCP 工具新增：`list_agents`、`provider_status`、`test_agent`、`list_mcp_servers`。

### 验证

| 检查 | 结果 |
|---|---|
| `npm run build` / `tsc -p backend` / `oxlint` | ✅ |
| 默认播种 | 5 providers / 11 models（8 free, 3 paid）/ 5 agents / 1 MCP，入库并 `agentsSeededAt` 置位 ✅ |
| 付费约束 | 把 worker 绑到 `deepseek/deepseek-reasoner`（paid）→ `PAID_MODEL_NOT_ALLOWED_FOR_TASK` ✅ |
| 密钥读取 | `provider_status` → deepseek/antling/openrouter/**opencode(OPENCODER_API_kEY)** 全部 `present=true` ✅ |
| 真实模型调用 | MCP `test_agent worker-owly` → `ok:true, status:200, ms:764, text:"ready"` ✅ |

### 已知边界

- 尚未实现"派发任务给 agent 执行"（dispatch / 并行 worker / 评审融合），这一步属于 HMDD 的执行层，
  配置层已就绪（模型绑定、系统提示词、MCP 名单都在库里）。
- MeetingRoom（多 Agent 头脑风暴）按要求暂缓；`discussant / brainstorm-reviewer / summarizer`
  三个角色与对应任务类型已预留，接入时按 Project 归属即可。
- 模型"付费/免费"是人工标注的字段，没有按 provider 账单校验。

### 让别的 agent 连上这个 MCP（排障）

服务只监听 `127.0.0.1`，并且**每次启动可能换端口、在设置里"重新生成令牌"会换 token**，
所以外部 agent 最常见的失败就是「端口/令牌过期」→ 401 或连不上。现在：

- 启动/轮换令牌后会把连接信息写到
  `~/Library/Application Support/com.todo.desktop/mcp.json`：
  `{ url, sseUrl, token, authorization, health, config }`（`config` 可直接粘进客户端的 `mcpServers`）。
- `GET /health` 不需要鉴权，用来判断"服务到底活着没"。
- 401 的响应体现在会直接告诉你该去哪拿令牌。
- 两种鉴权都支持：`Authorization: Bearer <token>` 或 URL 上的 `?token=<token>`；
  传输也给了两条：streamable HTTP（`/mcp`）与旧的 SSE（`/sse` + `/messages`）。
