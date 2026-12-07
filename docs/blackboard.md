# 多 Agent 黑板（Stage 18）

黑板是 Agent 之间**共享状态 + 协同任务 + 结果汇总**的协调层：多个 Agent 通过标准化接口
读写同一份状态、领取任务、上报进度，冲突由仲裁策略处理。模型适配层把
**OpenRouter / Ollama / oMLX** 统一成一份 OpenAI 兼容调用；本地模型由资源管控器
统一做并发限制、内存分级告警与按需卸载。前端新增「黑板」页展示三栏：协同任务、
共享状态、资源与事件。

## 结构

| 层 | 文件 | 职责 |
|---|---|---|
| 共享类型 | `src/shared/blackboard.ts` | 条目/任务/事件/快照/默认配置 |
| 黑板引擎 | `backend/blackboard.ts` | 读写、冲突仲裁、任务生命周期、订阅、事件环形缓冲 |
| 模型网关 | `backend/modelGateway.ts` | 三类 provider 统一请求/响应、参数映射、错误码 |
| 资源管控 | `backend/modelResources.ts` | 并发信号量、内存分级、告警去重、LRU 卸载、Ollama 卸载 |
| 接口层 | `backend/blackboardApi.ts` | 工具定义 + handler（MCP 与 UI 共用） |
| 事件日志 | `backend/blackboardEvents.ts` | 内存 sink；可选 SQLite sink（动态加载 `tjs:sqlite`） |
| 前端面板 | `src/components/BlackboardView.tsx` | 任务/状态/事件/资源三栏可视化 |
| 测试 | `tests/*.test.ts` | 34 个用例（Vitest） |
| 联调脚本 | `scripts/blackboard-smoke.mjs` | 三类模型 + 黑板全流程真实联调 |

## 黑板接口

条目：

- `write(key, value, actor, { expectedVersion, tags })` — 乐观并发；版本不匹配按策略处理：
  - `reject`（默认）：返回 `{ ok:false, conflict }`，并发 `entry.conflict` 事件；
  - `last-write-wins`：覆盖；
  - `merge`：双方都是普通对象时浅合并。
- `read(key)` / `listEntries(prefix)` / `deleteEntry(key, actor)`

任务：

- `publishTask({ title, payload, priority }, actor)` → `task.published`
- `claimTask(id, agent)` — 原子认领，只有 `open` 可领，重复认领失败
- `updateProgress(id, progress, actor, patch)` — 进度 0–100，状态转 `running`
- `completeTask(id, result, actor)` / `failTask(id, error, actor)` / `cancelTask(id, actor)`
- `aggregate(ids?)` — 状态计数、总进度、结果列表

订阅与快照：

- `subscribe(fn)` — 进程内事件订阅（MCP 客户端用 `blackboard_snapshot` 的 cursor 增量拉取）
- `snapshot(cursor)` — 状态 + 游标之后的事件；事件环形缓冲默认 500 条
- `open() / close() / reset()` — 生命周期；关闭后写入返回错误

## MCP 工具

`blackboard_read / list / write / snapshot / publish_task / claim_task / progress /
complete_task / fail_task / aggregate / lifecycle`，以及
`model_providers / model_chat / model_resource_status / model_unload`。

示例（curl，token 见 `~/Library/Application Support/com.todo.desktop/mcp.json`）：

```bash
curl -s http://127.0.0.1:58468/mcp \
  -H "authorization: Bearer $TOKEN" -H 'content-type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"blackboard_publish_task","arguments":{"title":"整理接口","actor":"planner"}}}'
```

## 模型适配与配置

统一走 `POST {baseURL}/chat/completions`，参数 `temperature / top_p / max_tokens / stop`
仅在提供时下发。OpenRouter 额外发送 `HTTP-Referer` 与 `X-Title`。

| 环境变量 | 说明 | 默认 |
|---|---|---|
| `OPENROUTER_API_KEY` | OpenRouter key | 无（必填） |
| `OPENROUTER_BASE_URL` / `OPENROUTER_MODEL` | 覆盖地址/模型 | `https://openrouter.ai/api/v1` / `liquid/lfm-3-1.7b:free` |
| `OLLAMA_BASE_URL` / `OLLAMA_MODEL` | Ollama 地址/模型 | `http://127.0.0.1:11434/v1` / `ornith-1.5:9b` |
| `OMLX_BASE_URL` / `OMLX_MODEL` | oMLX 地址/模型 | `http://127.0.0.1:8080/v1` / `mlx-community/Qwen2.5-3B-Instruct-4bit` |
| `OLLAMA_API_KEY` / `OMLX_API_KEY` | 本地服务若开启鉴权 | 空 |
| `BLACKBOARD_MEMORY_LIMIT_MB` | 本地模型内存阈值（RSS 上限） | `6144` |
| `BLACKBOARD_CONCURRENCY` | 本地模型并发上限 | `4` |

> 本地 provider（ollama / omlx）的 `model_chat` 会经过 `ResourceManager`：并发排队 →
> 记录已加载模型 → 执行前后采样内存 → 超过 `warningRatio(0.75)` 告警、超过
> `criticalRatio(0.9)` 卸载最久未用模型。远端 OpenRouter 不受并发/内存限制。

错误码：`MISSING_API_KEY / PROVIDER_UNAVAILABLE / MODEL_CALL_FAILED / TIMEOUT`。

## 前端

侧边栏新增「黑板」入口（`LayoutDashboard` 图标）。面板每 3 秒拉取 `blackboard:state`，
可发布任务、认领、完成、写入共享状态；资源栏展示内存等级、活跃/排队、已加载模型；
事件栏展示最近 60 条事件。浏览器预览模式无后端，只显示空态提示。

## 测试

```bash
npm test                 # 34 个单测（黑板/网关/资源）
npm run smoke:blackboard # 三类模型 + 黑板全流程真实联调（需后端在跑）
```

联调脚本读取 `~/Library/Application Support/com.todo.desktop/mcp.json` 的地址与 token，
依次：重置黑板 → 为每个 provider 发布/认领/进度/调用模型/完成 → 冲突仲裁验证 →
`aggregate` 一致性校验 → 资源状态。可只跑部分 provider：

```bash
PROVIDERS=openrouter,ollama npm run smoke:blackboard
```

本地服务准备：

```bash
ollama serve                       # 11434
ollama list                        # 选择一个小模型，如 strands-decider:2b
omlx start                         # 或 omlx serve --help 查看模型与端口
```

## Git 私有库同步（Stage 19）

网页端/多设备同步可以走 Git 私有仓库，绕开 iCloud。准备一个已 clone 的私有仓库
工作副本，在其根目录放 `todo.json`，然后设置：

| 环境变量 | 说明 | 默认 |
|---|---|---|
| `TODO_GIT_SYNC_DIR` | 仓库工作副本绝对路径（设了就启用） | 空（关闭） |
| `TODO_GIT_SYNC_REMOTE` | 远端名 | `origin` |
| `TODO_GIT_SYNC_BRANCH` | 分支 | `main` |
| `TODO_GIT_SYNC_INTERVAL_MS` | 自动同步间隔（最小 60s） | `300000` |
| `TODO_DEVICE_ID` | 提交信息里的设备名 | `device` |

每轮同步严格按「**fetch → reset --hard 到远端 → 内存合并 → 写回 → commit → push**」执行，
不在文本层做 Git merge，因此不会出现 `<<<<<<< HEAD` 冲突；push 被另一台设备抢先时
自动重拉、再合并、重试一次。合并复用 `mergeLibraries`（按 `id` + `updatedAt` 取新）。

MCP：`sync_status`、`sync_now`；黑板面板右上角也有「立即同步」按钮。

```bash
# 一次性准备
git clone git@github.com:you/tiny-todo-sync.git ~/tiny-todo-sync
echo '{"tasks":[],"projects":[]}' > ~/tiny-todo-sync/todo.json
cd ~/tiny-todo-sync && git add todo.json && git commit -m init && git push

# .env
TODO_GIT_SYNC_DIR=/Users/you/tiny-todo-sync
TODO_DEVICE_ID=macbook-m2
```

### 项目展示包（Stage 20，网页端看文档 / GitTree）

网页端没有文件系统与 `.git`，因此每轮同步会把项目预生成成小文件：

```
projects/index.json
projects/<key>/docs.json        # README / AGENTS / Stage 文本（不含本机路径）
projects/<key>/git.json         # 复用 git:graph 的提交图
projects/<key>/snapshots/*.png  # 快照图片
```

私有同步库仍只放 `todo.json` + `projects/`；若要让**网页端**读取，再配置一个
只含 `projects/` 的**公开镜像仓库**（浏览器无法读私有库，也不应把个人任务公开）：

| 环境变量 | 说明 | 默认 |
|---|---|---|
| `TODO_SYNC_WEB_DIR` | 公开镜像仓库的工作副本绝对路径（只镜像 `projects/`） | 空（不发布） |
| `VITE_SYNC_WEB_BASE` | 前端读取基址，如 `https://raw.githubusercontent.com/<you>/tiny-todo-pages/main` | 本仓库 raw 地址 |

```bash
# 公开镜像仓库（只放展示数据）
git clone git@github.com:you/tiny-todo-pages.git ~/tiny-todo-pages

# .env
TODO_SYNC_WEB_DIR=/Users/you/tiny-todo-pages
VITE_SYNC_WEB_BASE=https://raw.githubusercontent.com/you/tiny-todo-pages/main
```

网页端在 `!isDesktop` 时依次读取 `docs.json` / `git.json`，快照直接用公开 URL；
桌面端保持原有本地读取路径，不受影响。

## 可观测与错误处理

- MCP 每次调用都会触发 `onActivity`（`mcp:activity` 推送，前端可显示）。
- 黑板事件带 `seq / type / actor / at / data`，可用于回溯协同过程。
- 资源告警同等级 30 秒去重，避免刷屏。
- 引擎关闭后写入/认领返回错误而不是抛异常；MCP handler 对非法参数抛 `RpcToolError`。
- 可选 SQLite 事件日志：`createSqliteEventSink(path)`，表 `blackboard_events`；
  非 txiki 环境自动退化为内存 sink。
