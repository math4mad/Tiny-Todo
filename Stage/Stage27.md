# Stage 27 — 同步改为 Tailscale 点对点（移除 iCloud）

前置：Stage 13（SQLite + JSON 导出）、Stage 26（`.ProjectTask` 分布式项目文件）

## 需求

iCloud Drive 不再作为同步机制。库只存在本机，两个 app 实例通过 **Tailscale**
直接交换整个库，实体级合并（last-write-wins），后台定时 + 手动 Pull/Push。

## 为什么换

Stage 26 的现场就是理由：iCloud 会对**单个文件**返回 `EPERM`（`todo.json.tmp`
和 `todo.db` 被锁死），写入失败后又没有任何手段修复 —— 只能去 Finder 手动删文件。
设备之间的同步不该依赖一个我们无法诊断、无法重试的第三方守护进程。

## 实现

### 1. 存储：只在本机

`backend/main.ts` `resolveStorage()` 不再探测 iCloud，`syncDir = paths.data`
（`~/Library/Application Support/com.todo.desktop`），删掉了 `tjs.watch` 文件
监听（没有别的进程会写它了）。

**一次性迁移** `importLegacyStorage()`：本地 `todo.json` 不存在、而旧的
`~/Library/Mobile Documents/com~apple~CloudDocs/Todo/todo.json` 存在时，**复制**
（不是移动）过来，`todo.db` 顺手一起复制。旧目录原样保留，降级回旧版本仍可用。

### 2. 对端服务 —— `backend/peerServer.ts`

和 MCP 服务器**分开**：MCP 继续只听 127.0.0.1（agent 都在这台机器上），
同步服务绑定 Tailscale 地址（`tailscale ip -4`，拿不到才退回 `0.0.0.0`），
端口 `7318`（占用时自动换）。

```
GET  /health          → {"ok":true,"name":"todo-sync"}
GET  /sync/library    → 本机库（Bearer：本机 sync token）
POST /sync/library    → 合并请求体，保存，返回合并后的库
```

没有 token 一律 401。

### 3. 同步流程 —— `backend/peerSync.ts`

| 模式 | 做什么 |
|---|---|
| `pull` | `GET /sync/library` → `mergeLibraries(本地, 对端)` → 保存 |
| `push` | `POST /sync/library`（发本地）→ 对端合并并返回 → 保存合并结果 |
| `both` | pull；仅当 `hasPendingChange()` 为真时再 push |

- 保存走 `mutateLibrary`，和 MCP 写库同一条队列 → 页面收到 `sync:remote`，
  立即合并显示（不需要刷新）。
- 15s 超时；失败不抛异常，返回 `{ ok:false, message, at }` 存进设置里。
- 后台同步：开启后启动 20s 一次静默同步，之后按 `intervalMinutes`（1–180，默认
  15）循环，单飞（`running` 守卫）避免慢对端堆叠。

### 4. 本机设置（app store，不进库）

`sync.token`（本机身份，首次启动生成）、`sync.port`、`sync.peerUrl`、
`sync.peerToken`、`sync.auto`、`sync.intervalMinutes`、`sync.lastAt`、
`sync.lastResult`。

token 属于这台机器，绝对路径也属于这台机器 —— 所以都不写进 library。

### 5. 页面

- `src/lib/peerSync.ts`：`peerInfo()` / `setPeer()` / `runPeerSync()`（薄封装）。
- Settings 拆成两段：
  - **存储**：本地路径、SQLite 行数/大小、显示在 Finder、立即保存；
  - **同步 · Tailscale**：本机 endpoint + token（复制按钮，给另一台设备用）、
    对端 endpoint/token 输入、后台同步开关与分钟数、Pull / Push / Sync now、
    上次同步时间与结果。
- 侧栏状态只区分 local / browser（不再有 iCloud）。
- 托盘「同步」菜单 = 保存 + 与对端 both 同步。

## 验证

- `npx tsc -b`、`npm run build` 通过；backend 单独 tsc 无新增错误。
- `npx vitest run`：**157 passed**（新增 `tests/peerSync.test.ts` 11 个：endpoint
  映射、间隔钳制、`hasPendingChange`、合并摘要）。
- 实机（本机 `100.82.35.124:7318`）：
  - 启动日志 `todo sync: peer server on http://100.82.35.124:7318`；
  - `GET /sync/library` → 200 / 343381 B；无 token → **401**；
  - 把同一份库 `POST` 回去 → 200，`tasks 112 → 112`、id 集合完全一致（合并幂等，
    不产生重复行）；
  - 迁移：本地库缺失时从旧 iCloud 目录复制，恢复后 `tasks 112 / projects 16 /
    memos 53`。

## 边界

- 一次只对一个对端（`peerUrl` 单值）。多设备星型拓扑可以后续加 `peers[]`。
- 合并粒度是实体（task/memo/project/…），同一实体两边都改则按 `updatedAt` 取胜，
  字段级合并仍然没有。
- `.ProjectTask/project.json`、扫描根目录、同步设置都是本机的，不参与同步 ——
  项目文件跟着代码走，本来就是另一条通道。
