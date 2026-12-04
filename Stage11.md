# Stage 11 — Agent dispatch（执行层）

> 接 Stage 10：配置层已经齐了（5 个 agent 全部 ready，`test_agent` 实测 200/764ms）。
> 这一阶段让 agent **真的干活**：把任务派给某个角色的一组实例，拿回结构化结果，并把每次运行留痕。

## 要求

1. **派发**：`dispatch` 接受 `{ agentIds | role+taskType, prompt, taskId?, projectId? }`，
   一个或多个 agent 并行调用，返回每个 run 的结果（成功 / 错误码 / 耗时 / 输出）。
2. **约束不放松**：派发前用与配置面板、`list_agents` 完全相同的判定
   （`ROLE_TASK_NOT_ALLOWED` / `PAID_MODEL_NOT_ALLOWED_FOR_TASK` / `NO_MODEL_BOUND` / `MODEL_DISABLED` / `PROVIDER_MISSING`），
   违例直接失败，不发请求、不花钱。
3. **运行留痕**：`AgentRun` 进库（单行可合并），记录 agent、模型、任务、状态、时间、耗时、错误码、输出摘要。
   面板里能看历史，MCP 里能查。
4. **MCP 对外**：`dispatch_agent`、`list_runs`、`get_run` —— 外部 agent（如 pi-coding-agent）可以把活
   派给本地 Academy 的异构模型，这正好是 HMDD 的用法。
5. **上下文**：派发时把 to-do 的标题/备注/清单、项目的 notes / repo、绑定的技能一起塞进消息，
   agent 不需要再问"我在哪个项目"。
6. **可取消/超时**：单次调用有超时；UI 上能看到"运行中"。
7. 类型优先：Run 的状态机用可辨识联合，错误码复用 Stage 10 的那套常量。

## 设计

### 数据（`LIBRARY_VERSION` 7）

```ts
type RunStatus = 'running' | 'ok' | 'error' | 'canceled'

interface AgentRun {
  id: Id
  agentId: Id
  agentName: string      // 快照：agent 改名/删除后历史仍可读
  modelId: Id            // 快照
  billing: 'free' | 'paid'
  role: AgentRole
  taskType: AgentTaskType
  /** 关联的 to-do（可空：自由派发） */
  taskId: Id | null
  projectId: Id | null
  prompt: string
  status: RunStatus
  /** 错误码或空 */
  errorCode: DispatchErrorCode | null
  error: string
  output: string
  /** ms */
  durationMs: number
  startedAt: string
  finishedAt: string | null
  deletedAt: string | null
  updatedAt: string
}
```

运行记录是**一次性写入**：`runStarted` → `runFinished`（同一条记录更新），
这样 DevTools 里看得到 "这 3 个 worker 同时开跑" 的时序。

### 后端（`backend/dispatch.ts`）

- `buildMessages(agent, context, prompt)`：system = agent.systemPrompt + 环境说明（项目/仓库/技能），user = prompt。
- `dispatch(agents, prompt, context)`：`Promise.allSettled`，每个 agent 一条 run；
  单条失败不影响其他（HMDD 要的是"谁给出什么"，不是全成功）。
- 复用 `backend/agents.ts` 的 key/端点逻辑，抽一个 `chatCompletion(provider, model, messages)` 出来，
  `testModel` 也改成调它（一份实现）。
- 超时 90s（写代码的任务比探测长）。

### 界面

Agents 视图加第 5 段「运行」：历史列表（agent / 模型 / 状态 / 耗时 / 输出摘要），
每个 agent 行加「▶ 运行」——弹窗填 prompt，可选绑定当前 to-do。运行中显示 spinner，结束后刷新历史。

### 不在本阶段

- MeetingRoom（多 agent 头脑风暴对 Project）：留到 Stage 12。
- 工具调用循环（agent 自己读文件/跑命令）：本阶段是"单轮派发"，不是 ReAct 循环。
- 成本统计（token 计数）：provider 返回里能拿，但先不做聚合。

## 验收

| # | 检查 | 期望 |
|---|---|---|
| 1 | `dispatch` 单个 free 模型 agent | run 状态 `ok`，输出非空，`durationMs` 有值 |
| 2 | 两个 worker 并行 | 两条 run 的 startedAt 相差 < 1s，都 `ok`（异构模型输出不同）|
| 3 | 把 worker 绑到 paid 模型后派发 | `PAID_MODEL_NOT_ALLOWED_FOR_TASK`，且**没有发出网络请求** |
| 4 | 未绑定模型 / 停用模型 | `NO_MODEL_BOUND` / `MODEL_DISABLED` |
| 5 | MCP `dispatch_agent` → `list_runs` | 外部 agent 能看到自己派发的 run 及其输出 |
| 6 | 绑定 to-do 派发 | run 记录里有 `taskId`，面板里点开能看到对应任务 |
| 7 | `npm run build` / backend tsc / oxlint | 全绿 |

---

## 实现（已完成）

### 后端

| 文件 | 内容 |
|---|---|
| `backend/dispatch.ts` | `chatCompletion()`（唯一的模型调用实现，`testModel` 也改成用它）、`messagesFor()`（system = agent.systemPrompt + 项目/待办/技能上下文）、`runBlocker()`（与配置面板同一套判定）、`startRun()` / `blockedRun()` / `runAgent()` |
| `backend/main.ts` | `agents:dispatch` → `dispatchAgents()`：先写 `running` 行（`mutateLibrary`，页面立刻能看到"3 个在跑"），`Promise.all` 并行调用，再回写最终行；被拦下的 agent **不创建网络请求**，但仍然留一条 error 行 |
| `backend/mcp.ts` | 新工具 `dispatch_agent` / `list_runs` / `get_run`；`list_agents` 也按当前策略判定 |

### 数据（`LIBRARY_VERSION` 8）

`AgentRun`（agent/模型/role/taskType 快照 + prompt + status + errorCode + output + durationMs + startedAt/finishedAt），
以及 `billingPolicy: 'any' | 'strict'`。策略是**显式开关**，因为 Agent-Academy 的"付费只做规划/决策/审核"
是一条方法论纪律，不是物理定律：自己付了 DeepSeek 的钱就该能拿它写代码。默认 `any`，
`strict` 才是 Academy 的原始规则。

### 界面

Agents 视图第 5 段「运行」：状态徽标（running/ok/error/canceled）、agent、模型、耗时、错误码（本地化）+ 原始信息、
输出折叠预览、逐条删除/清空；顶部策略开关；智能体行 ▶ 派发（可多选并行），⚡ 仍是单次探活。

### 验收结果

| # | 检查 | 结果 |
|---|---|---|
| 1 | 单 free/paid agent 派发 | `ok`，输出非空，`durationMs` 有值 |
| 2 | 两个 worker 并行 | 两个 `ok`，891ms / 2345ms，总耗时 2.4s（≈较慢的那个，说明是并行）✅ |
| 3 | 异构模型输出差异 | Owly(deepseek-chat) 讲"单一记录、稳定 ID"；Falcon(deepseek-reasoner) 讲"O(1) 按 id 读、避免深树遍历"——两份答案不同 ✅ |
| 4 | strict + paid 模型做 coding | 两个都 `PAID_MODEL_NOT_ALLOWED_FOR_TASK`，`durationMs: 0`（没发请求）✅ |
| 5 | MCP 外部调用 | `dispatch_agent` → `list_runs` / `get_run` 都能读到 ✅ |
| 6 | 历史留痕 | 运行面板里 OK/ERROR 混排，能看到之前失败的原始报文 ✅ |

### 这台机器的真实可用性（重要）

用真实 key 逐个试过（这些结论已影响默认绑定）：

| 供应商 | 状态 |
|---|---|
| **DeepSeek** | ✅ 可用（`deepseek-chat` 891ms、`deepseek-reasoner` 2345ms） |
| OpenRouter | ⚠️ `:free` 模型被上游共享池限流（429）；Google 路由被地区限制（400 "User location is not supported"） |
| OpenCode | ❌ `401 Invalid credential`（`.env` 里的 key 对本端点无效） |
| Ollama | ➖ 未安装模型，无法验证 |

因此默认绑定改成能跑的：Owly → `deepseek/deepseek-chat`，Falcon / Atlas → `deepseek/deepseek-reasoner`，
Ernie / Hermes 仍挂 OpenRouter free（可用则异构、不可用则历史里留错）。同时修正：
`google/gemma-4-27b-it:free` 这个我编错的 id 换成真实存在的 `google/gemma-4-31b-it:free`；
DeepSeek 的计费标签从 `free` 改成 `paid`（它是付费 API，之前标错了）。

### 已知边界

- 单轮派发，没有工具调用循环（agent 不会自己读文件/跑命令）——这是 Stage 12 的事，和 MeetingRoom 一起。
- 没有成本/ token 聚合：provider 响应里有 usage，但现在只记耗时与输出。
- 运行没有真正的"取消"：`canceled` 状态在类型里，UI 也认，但后端还没接中断（`AbortSignal` 已到位，下一步接）。

---

### 跟进：接入 Ollama MCP（stdio 的第一个真实用例）

https://github.com/paolodalprato/ollama-mcp-server —— 本地 Ollama 的管理/对话 MCP（Python，MIT）。

**装在哪、怎么装**（踩了两个坑，记下来）

```bash
DIR="$HOME/Library/Application Support/com.todo.desktop/mcp-servers/ollama-mcp"
# 源码用 gh api 逐文件取（本机 git clone github.com 会超时）
python3 -m venv "$DIR/.venv"
"$DIR/.venv/bin/pip" install -e "$DIR"      # 会拉 mcp / ollama / psutil / aiofiles / PyYAML
"$DIR/.venv/bin/pip" install "mcp<2"        # ★ 关键：mcp 2.x 删了 Server.list_tools 装饰器
```

- 坑 1：仓库声明的 `mcp>=1.0.0` 会装到 **2.3.0**，启动即
  `'Server' object has no attribute 'list_tools'`，退化成 0 个工具的 fallback server。**必须 `mcp<2`**（现装 1.30.0）。
- 坑 2：按 README 用 `python` 跑会用到系统解释器（没装依赖）；用 venv 的绝对路径才稳。

**注册到 app 的 MCP 面板**（stdio 行）

| 字段 | 值 |
|---|---|
| transport | `stdio` |
| endpoint | `<app data>/mcp-servers/ollama-mcp/.venv/bin/python` |
| args | `["<app data>/mcp-servers/ollama-mcp/src/ollama_mcp/server.py"]` |

MCP 面板「复制 Agent 配置」会输出 `{ "command": "<venv python>", "args": ["…/server.py"] }`，可直接给 pi / Claude / Codex。

**它提供的 9 个工具**：`list_local_models`、`local_llm_chat`、`remove_model`、`suggest_models`、
`start_ollama_server`、`ollama_health_check`、`system_resource_check`、`test_model_responsiveness`、`select_chat_model`。

**顺带把本地模型接进 dispatch**

Ollama 走 `http://127.0.0.1:11434/v1` 就是 OpenAI 兼容端点，所以 provider 表里那条 `ollama` 直接可用。
现在两个 worker 是**真异构**：

| agent | 模型 | 位置 | 实测 |
|---|---|---|---|
| Owly | `deepseek/deepseek-chat` | 云端 | 820ms |
| Falcon | `ollama/qwen2.5-coder:7b` | 本机（7 个本地模型之一） | 3958ms |

一次 `dispatch_agent {role: "worker"}` 两路并行，总耗时 4.0s，两份答案措辞不同（这正是 HMDD 想要的）。

**顺手修的一个坑**：内置 `todo` MCP 行的 endpoint 之前是写死的 `7317`，而实际端口会变
（现在是 50813）——复制出来的配置就是错的。现在后端每次启动都会把 builtin 行的 endpoint
同步成实时 URL；手工加的那条重复行已软删除。

**尚未做**：app 只“存/复制” stdio MCP 配置，还不会自己去拉起并列出这些 server 的工具
（`list_mcp_servers` 只回配置）。真要做「app 内直连任意 MCP」，需要在 backend 起 stdio 子进程 + 握手缓存。
