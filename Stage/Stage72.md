# Stage 72 — P1-1 T3 Code MCP 只读封装与 thread 解析

关联任务：`tiny-todo://projects/tinytodo/tasks/task_14258d04ede4`
Proposal：`tiny-todo://projects/tinytodo/proposals/proposal_9b37673cc1a7`（P1 — 工具循环、会话与权限）
前置：[Stage 69](./Stage69.md)（共享 `dispatchTodoTool` 服务层与只读工具循环）

## 需求

在已有 `backend/mcp/dispatch.ts` 服务层之上，为 TinyTodo 全局 Assistant 提供 T3 Code 的只读发现能力：

1. 封装 T3 Code MCP 客户端（配置读取 endpoint/token，不硬编码）；
2. `listThreads({ projectId?, allProjects? })`；
3. `resolveTargetThread({ todoProject, taskIds, hint })`，多候选不猜，返回 `candidates`；
4. 失败返回结构化错误码 `unreachable` / `auth` / `no_match`，不抛裸异常；
5. 纯单测使用 mock MCP 响应覆盖唯一匹配、多候选、无匹配与鉴权失败。

边界：不调用 launch/send/update 等写工具，不接 WebSocket / events stream，不改动作卡 UI，
不使用 Computer Use / 模拟键鼠 / 剪贴板。

## 实现

### 1. 配置 —— `backend/t3/config.ts`、`backend/t3/loadConfig.ts`

- 读取 `T3_MCP_URL`、`T3_MCP_BEARER_TOKEN`：生产加载器复用 `backend/agents.ts` 的
  `loadEnv`（进程环境 / app data `.env` / 用户 config `.env` / Keychain 层）；
- 未设置 `T3_MCP_URL` 时回退到 T3 自己的 `~/.t3/userdata/server-runtime.json`，
  用 `origin`（或 `host` + `port`）+ `/mcp` 拼出 endpoint；可用 `T3_MCP_RUNTIME_FILE` 覆盖路径；
- token 没有隐式回退，缺失时返回 `{ ok: false, code: 'auth' }`；
- endpoint 缺失/损坏返回 `{ ok: false, code: 'unreachable' }`；
- 配置解析为纯函数，单测不需要 `tjs`。

### 2. 只读 MCP 客户端 —— `backend/t3/client.ts`

- Streamable HTTP JSON-RPC：`initialize` → `notifications/initialized` → `tools/call`，
  自动保存并回传 `mcp-session-id`；请求头与 T3 pi 扩展保持一致
  （`Authorization: Bearer ...`、`mcp-protocol-version: 2025-06-18`、
  `accept: application/json, text/event-stream`）；
- 支持普通 JSON 与 SSE（`text/event-stream`）响应，解析 `structuredContent`
  或 `content[0].text` JSON；
- 客户端**没有通用 `callTool`**，只暴露 `listProjects()` 与 `listThreads()`，
  内部白名单仅允许 `t3_project_list` / `t3_thread_list`，因此无法触发写工具；
- 线程摘要固定输出 `projectId` / `threadId` / `title` / `status`，并带
  `link` / `updatedAt` / `settled` / 父子关系 / `itemCount` 等可选字段；
- 自动分页（`nextCursor`，最多 20 页，每页 100）；
- 错误分类：
  - HTTP 401/403、tool `isError` 文案含鉴权关键词 → `auth`；
  - 网络异常、超时（默认 8s）、HTTP 非 2xx、非法 JSON/响应结构 → `unreachable`。

### 3. 发现服务 —— `backend/t3/service.ts`、`backend/t3/index.ts`

- `createT3ReadService({ config | client, fetchImpl?, taskContext?, store? })`：
  - `listThreads({ projectId?, allProjects? })`：指定 `projectId` 时按项目列线程；
    未指定时默认传 `allProjects: true`（TinyTodo 不在 T3 thread 上下文中，T3 要求二选一）；
  - `resolveTargetThread({ todoProject, taskIds, hint })`：
    1. `t3_project_list` 拉项目，按 `id` / `title` / `workspaceRoot` 末级目录做
       `compact` 比较（`TinyTodo` 与 `Tiny-Todo` 都能匹配），支持唯一/多个候选项目；
    2. 按匹配项目调用 `t3_thread_list`；
    3. 通过 `taskContext`（默认从 `McpStore.read()` 读 `library.tasks` 标题）与 `hint`
       构建上下文词，按标题包含 / 标题相似 / 中英文 token 重合打分；
       过滤 `relationshipToParent = subagent`；无上下文词时按更新时间返回全部线程候选；
    4. 唯一高分候选返回 `{ ok: true, match: 'single', thread, candidates, projectIds }`；
       多候选返回 `{ ok: true, match: 'multiple', candidates, projectIds }`（不含 `thread`，
       不自动选一个）；无项目/无线程/无命中返回 `{ ok: false, code: 'no_match' }`；
- 所有公开方法返回联合结果对象，不抛裸异常。

### 4. 与既有 `dispatchTodoTool` 的关系

- `backend/mcp/dispatch.ts` 仍是 app 工具的统一服务层（`createTodoToolDispatcher`），
  HTTP MCP 与 Assistant 共用；本 Stage 只新增 `/t3` 只读发现服务，不改 dispatcher 行为、
  不改 Assistant 工具白名单与 UI；
- P1-2 可在确认卡与 `t3_thread_launch/send` 写派发中复用 `createT3ReadService`，
  并可按需注入 `store` 复用任务上下文。

## 验证

- `npm test`：**84 文件 / 853 passed**；
  - 新增 `tests/t3Mcp.test.ts` 17 项：
    - 配置：env、runtime `origin` 回退、缺 endpoint/auth 错误、runtime 路径覆盖；
    - 客户端：initialize/notification/tools-call 头与会话、SSE 解析、
      401/403 → `auth`、网络/503 → `unreachable`、仅发送只读工具；
    - 服务：`listThreads` 项目/allProjects 参数、唯一匹配、多候选不猜、
      无匹配（无项目/无上下文/空项目）、鉴权/不可达、缺 token 不发网络请求；
    - 纯函数：项目名归一化匹配、上下文词去重、相关性排序并过滤 subagent。
- `npm run build` 通过；`npm run lint` 仅既有 2 条 warning；`npm run check:size` 通过；
- `npx tsc -p backend/tsconfig.json --noEmit` 本次新增文件无错误；
- 本地真实 T3 MCP（`http://127.0.0.1:3773/mcp`）无有效 MCP 凭证返回 401
  `invalid_mcp_credential`，客户端映射为 `auth`。

## 边界

- 需要用户配置有效的 `T3_MCP_BEARER_TOKEN`（T3 当前 `/mcp` 凭证按会话/来源签发），
  本 Stage 不自动调用 `t3 auth` 派生或持久化 token；
- 仅只读发现，不创建/发送/更新线程，不订阅 T3 events；
- 只按线程标题与任务标题匹配（未调用 `t3_thread_search` 扫描消息正文），
  后续需要正文搜索时可在只读工具白名单内扩展。
