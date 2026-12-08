# Stage 23 — ChatRoom 生命周期合并（一起启动，一起退出）

关联任务：`tiny-todo://projects/tinytodo/tasks/task_9a300a72b9ae`
前置：Stage 20（黑板镜像）、Stage 22（外部 A2A 代理卡）

## 需求

Stage 22 只打通了协议：卡片能调 ChatRoom 的 `/a2a`，但两个应用仍要各自启动。
「同一产品、两个进程」还缺最后一环——Tiny-Todo 启动时把 ChatRoom 拉起来，
退出时只回收自己拉起的那一个：

1. 启动先探活 `http://127.0.0.1:8797/health`，已经有人在跑就不再起第二个；
2. 没跑就按可解析的顺序启动，等 `/health` 通过才算成功；
3. **只停自己拉起的进程**；外部启动的实例只报告，绝不 kill；
4. 主窗口退出（`onBeforeQuit` / `onQuit`）时 SIGTERM 子进程；
5. 起不来就降级：Rooms 页显示原因，仍可手动启动/停止，不阻塞应用启动。

## 实现

### 1. `backend/chatroom.ts`（新增，纯逻辑 + 注入依赖）

- `parseChatRoomConfig`：`{ autoStart, url, command }`，默认 `autoStart: true`、
  `http://127.0.0.1:8797`；URL 只接受 loopback（`127.0.0.1` / `localhost` / `[::1]`），
  非法值回退默认，避免把探活/启动指向别人的机器。
- `probeChatRoom`：`GET /health`，800ms `AbortController` 超时、`redirect: 'error'`、
  非 2xx / 非 JSON / `ok:false` / 连接失败一律视为「没起来」，不抛异常。
- `resolveLaunchTarget`，按顺序：
  1. 设置里的 `command`（空格分隔 argv，不经 shell）；
  2. 环境变量 `CHATROOM_LAUNCH`；
  3. 已安装应用 `/Applications/ChatRoom-4-Agent.app/Contents/MacOS/ChatRoom-4-Agent`
     （也看 `~/Applications`）；
  4. 开发副本：`~/.tinyjs/bin/tjs run <repo>/.build/app/entry.js`，
     且要求 5273 的 Vite 先响应（否则会开一个空白窗口），并显式注入
     `TINYJS_LAUNCHER=~/.tinyjs/native/launcher-macos`（`tjs run entry.js`
     缺这个变量会直接报错）。
     `<repo>` 来自库里 `chatroom-4-agent` 项目的 local repo（Stage 20 注册的那个），
     不写死路径。
- `chatRoomRepoPath(library)`：从镜像项目取本机 checkout。
- `createChatRoomSupervisor`：状态机 `stopped → starting → running | error`，
  - `start()`：先探活（已在跑就直接返回 `managed:false`）；spawn 后每 400ms 探一次，
    最多 12s；超时/进程提前退出 → SIGTERM、`error` 里带上子进程最后 4 行输出；
  - `stop()`：只对 `child` 动手，SIGTERM → 3s 宽限 → SIGKILL；
    没有 child 时探活并返回「外部启动」提示；
  - `shutdownSync()`：`onBeforeQuit`/`onQuit` 用的同步 SIGTERM；
  - `appendLog`：stdout/stderr 尾部（上限 4 KB），只用于错误信息；
  - `configure`：合并校验并 `persist` 到 `chatroom.config`。

### 2. 接线（`backend/main.ts`）

- `ensureChatRoom(app)` 在 `init()` 里 fire-and-forget：读配置 → 构造 supervisor →
  `boot()`（探活；`autoStart` 才启动）。**不 await**，启动失败不会卡住窗口。
- spawn 时把 `TINYJS_LAUNCHER` 等 target env 合并进当前 `tjs.env`，
  并把 stdout/stderr 读进 supervisor 的日志尾巴。
- 新增 tiny API：`chatroom:status` / `chatroom:refresh` / `chatroom:start` /
  `chatroom:stop` / `chatroom:configure`（URL 非 loopback 直接报错）。
- 导出 `onBeforeQuit` / `onQuit`：`chatRoom?.shutdownSync()`。

### 3. 四个 MCP 工具

`chatroom_status`（实时探活）、`chatroom_start`、`chatroom_stop`、
`chatroom_configure { autoStart?, url?, command? }`，委托给 main.ts 的 supervisor。
Agent 因此可以自己检查/拉起服务，而不是只看到「连接失败」。

### 4. Rooms 页状态条（`src/components/RoomsView.tsx`）

- 标题栏多一个胶囊：状态点 + `A2A 运行中 / 启动中 / 已停止 / 异常`，
  悬停显示 URL、pid、是否本应用拉起；`启动/停止` 按钮；`自动` 开关
  （写回 `autoStart`）。
- 10s 轮询 `chatroom:refresh`；错误/提示显示在标题下方一条窄条里（红色仅 error）。
- 浏览器构建不显示该控件（没有后端可拉起），桌面端才出现。

## 验证

- `npx vitest run`：**11 个文件 108 用例全过**。`tests/chatroom.test.ts` 22 例：
  配置/URL 校验、探活四种失败形状、不探非 loopback、启动目标四级回退、
  已运行不 spawn、autoStart 关闭、spawn→轮询→running、超时杀子进程并带日志、
  无目标降级、SIGTERM→SIGKILL、外部实例不杀、配置持久化、退出同步 kill。
- `npm run build` 通过；`npm run lint` 无 error。
- 真实进程（`tinyjs dev`，macOS，ChatRoom 开发副本已存在）：
  1. 启动 Tiny-Todo → `chatroom_status` 返回
     `running / managed:true / pid 14134 / source:"dev" / agents:9`，
     ChatRoom 窗口被自动拉起（health 200）；
  2. **真实 A2A 调用**：注册卡片 `Atlas (ChatRoom)`
     （`agentId: atlas`，`skill: atlas-orchestrator`）→ `room_summon`
     → 6.9s 后帖子落下：
     「Tiny-Todo 通过 A2A 协议调用了我，触发了合并冒烟测试流程。」
     `via: surrogate`、`provider: a2a`；
  3. `chatroom_stop` → `stopped/managed:false/pid:null`，`/health` 立刻变 000；
  4. `chatroom_start` → 新 pid 14970，health 恢复；
  5. **外部实例保护**：手动在 8797 起一个假 health 服务 → `chatroom_status`
     返回 `running / managed:false / agents:6`；`chatroom_stop` 返回
     「由外部启动…」且服务仍是 200，进程没被杀；
  6. 关掉假服务后 `chatroom_start` → `running / managed:true / pid 18466`。

## 说明与后续

- `chatroom_status` 现在会真探活（800ms），不再返回缓存状态；
  页面用 `chatroom:refresh` 轮询，`chatroom:status` 仍是不阻塞的缓存快照。
- 开发副本必须同时满足：ChatRoom 的 Vite（5273）在跑、`.build/app/entry.js` 存在。
  只满足一半时启动目标返回 null，UI 提示「未就绪」，不会开一个空白窗口。
- 打包后的 Tiny-Todo 拉起的是本机安装的 ChatRoom `.app`；本机没装，
  所以「已安装应用」这条分支只做了单测，没有真机验证。
- 父进程被 SIGKILL（不是正常退出）时子进程可能残留：还没有 pidfile/守护进程回收。
  正常退出（托盘 Quit、Cmd+Q、`app.quit()`）走 `onBeforeQuit`/`onQuit`。
- 开发模式下自动启动会打开 ChatRoom 窗口（它的 A2A 在页面 `board:load` 时才起）；
  这是「同时启动」的预期行为，不想看窗口就把 `autoStart` 关掉。
- Windows/Linux 的安装路径分支未实现（macOS 优先）；`TINYJS_LAUNCHER` 也只解析了
  macOS 的 `launcher-macos`。
- 顺手修了开发体验：`esbuild` 进 devDependencies。此前项目里没有本地 esbuild，
  `tinyjs dev` 每次改后端都走 `npx esbuild`（约 60s，且旧进程刚被替换时会触发
  `ESRCH` 让 dev CLI 退出）；现在重启是秒级。
