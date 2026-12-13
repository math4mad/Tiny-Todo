# TaroBird × Tiny-Todo：双向适配的采纳建议

> 对照对象：TaroBird 1.7.0（Host/Bot/Conversation 架构）与 Tiny-Todo（TinyJS 桌面端 + React 19/RTK/Tailwind + txiki.js 后端 + SQLite/MCP）
> 目标：只吸收能强化「轻量个人任务 OS」的能力，不把 Tiny-Todo 改造成第二个 Agent 控制台

---

## 一、先明确两边的“体量差”

| 维度 | TaroBird | Tiny-Todo 现状 |
| --- | --- | --- |
| 产品核心 | 多主机、多 Bot 的 AI 工作台 | 个人任务管理 + 可选的 Agent 协作层 |
| 领域模型 | Host → Bot → 对话 → 任务/产物 | Project → Task/Memo → Room/Blackboard/Seat（可选） |
| 数据归属 | 能力属于主机，偏好在设备 | `library` 同步，`uiSlice` 设备本地（已具备雏形） |
| 通信 | 主机服务 + 多线路（LAN/Tailscale/VPS/Cloudflare） | 本机后端 + Tailscale 点对点同步 |
| 持久化 | 主机数据库 + 自动快照 + 保留天数 | SQLite（`DB_SCHEMA_VERSION = 1`）+ `todo.json` 导出 |
| 对外接口 | 应用内 UI 为主 | HTTP API + 20+ MCP 工具 + `tiny-todo://` 链接 |
| 工程规模 | 多端、多引擎、插件市场 | 前端约 3.1 万行、后端约 2 万行，组件偏大 |

结论：**Tiny-Todo 的“任务契约”和“MCP 可编程面”比 TaroBird 更贴合个人工作流；TaroBird 更强的是“运行可观测性、协作编排、设置治理、可恢复性”。采纳重点应放在后四项，而不是复制它的功能清单。**

---

## 二、TaroBird 五维拆解与可复用经验

### 2.1 架构设计

| TaroBird 做法 | 本质 | 可复用点 |
| --- | --- | --- |
| Host 统一承载 Bot、引擎、文件、语音、备份 | 能力与设备解耦 | Tiny-Todo 已有后端，可把“同步/备份/运行状态”明确归到后端，前端只做控制面 |
| 设置项明确标注“仅此设备 / 同步到其他设备 / 主机” | 数据作用域前置 | 直接解决 Tiny-Todo 中 `uiSlice` 与 `library` 混用带来的预期差 |
| 单一服务统一暴露 UI 与工具能力 | 一套状态、两种入口 | Tiny-Todo 已做到 UI/MCP 同队列，可再补“契约测试”固化 |
| 多线路抽象 + 延迟显示 + 自动选择 | 连接可替换 | 暂不需要多线路，但可把 peer 连接抽象成 `route`，为未来留缝 |
| 运行状态、资源、审计、日志分面板 | 可观测性产品化 | Tiny-Todo 目前只有 `/health`，可低成本升级为“运行状态”面板 |

### 2.2 交互体验

| TaroBird 做法 | 为什么有效 | 对 Tiny-Todo 的启示 |
| --- | --- | --- |
| 设置左侧 12 类导航 + 右侧内容 | 1040 行的单页滚动不可持续 | `SettingsDialog.tsx` 拆为“导航 + 分区面板” |
| 每个设置项配一句“作用/边界”说明 | 降低误配与支持成本 | 文案应是产品的一部分，而非注释 |
| 空态给出下一步动作 | 减少“空白焦虑” | 定时任务、归档、文件中心、协作面板统一空态规范 |
| 运行中任务可见 + “停止当前轮次” | 可控感 | 对话/协作面板补“停止/取消”，并限制同一任务并发 |
| 对话级模型覆盖且声明“不改默认” | 精细化与安全并存 | 房间/任务级模型覆盖，必须显式“恢复默认” |
| 消息级复制/引用/转发/导出 | 低成本高复用 | Tiny-Todo 聊天已有基础，可补“转发到项目/房间 + 导出 Markdown” |
| 多面板（ADHD） | 并行监控 | 仅作为可选视图，不做默认布局 |
| 列表密度、字号、配色、动态头像 | 桌面端质感 | Tiny-Todo 已有调色板，可补“密度/字号”而不增加新主题体系 |

### 2.3 轻量实现

TaroBird 的“重”来自多端与多引擎，但它的**实现手法**是轻的：

- 设置、运行状态、备份、审计都复用同一主机服务，不引入独立 sidecar；
- 功能按“能力开关 + 渐进披露”出现，未配置时只显示引导；
- 编排用模板（5 种协作方式）而不是让用户从零搭 DAG；
- 资源面板读取现有进程，不额外埋点；
- 备份只做数据库快照 + 保留天数，不做完整灾备系统。

这五点与 Tiny-Todo 的 TinyJS 单进程后端高度契合。

### 2.4 工程化

| 做法 | 价值 |
| --- | --- |
| 版本化发布说明 + 应用内更新 | 用户知道“改了什么” |
| 幂等脚本（`ensure_project`、`todo-init`） | 可重复执行，适合 Agent/CI |
| 数据快照 + 保留策略 | 出错可回退 |
| 健康检查 + 只读日志 + 审计 | 问题可定位 |
| 说明文档与实现同仓 | 降低接手成本 |

Tiny-Todo 已有 `Stage/` 文档、smoke 脚本、40+ 测试与幂等 `todo:init`，基础很好；缺口在**备份/恢复、审计、运行状态、迁移演练**。

### 2.5 用户价值匹配

TaroBird 真正卖的不是“功能多”，而是：**数据在自己手里、状态看得见、出错能恢复、换设备能接上**。这四点同样是一个长期使用的待办工具最稀缺的价值，也是最值得抄的部分。

---

## 三、双向适配原则

### 3.1 Tiny-Todo 应该吸收什么

只吸收满足以下四问的 TaroBird 经验：

1. 是否直接降低“任务丢失/状态不明”的风险？
2. 是否复用现有后端，不新增常驻进程与依赖？
3. 是否能在本地完全降级，不依赖云服务？
4. 是否能在一个功能目录内闭环，不扩散到全局？

### 3.2 Tiny-Todo 不该吸收什么

| 不采纳 | 理由 |
| --- | --- |
| 插件市场 / 第三方沙箱 | 与“轻量待办”定位冲突，安全与审核成本高 |
| 多主机 mesh / Cloudflare / VPS 中转面板 | 当前 Tailscale 点对点已够用，配置面过重 |
| 本地语音模型 / 云端转写 | 系统听写已可覆盖，收益低、体积大 |
| 模型额度聚合 | 依赖各供应商私有接口，维护成本高 |
| 跨主机转发 / 工单对话 | 属于团队协作场景，个人待办暂不需要 |
| 完整 ADHD 多面板作为默认 | 会破坏 Things 风格的专注感，只可作为可选视图 |

### 3.3 Tiny-Todo 反哺 TaroBird 的部分（保持自信）

- **任务即契约**：`tiny-todo://` 链接 + MCP 工具命名清晰，比 TaroBird 的对话驱动更适合“可追踪工作”。
- **单一 `todo.json` 可移植真相**：数据库可重建，迁移成本低。
- **Stage 文档驱动开发**：每个阶段的讨论、实现、验证同仓，值得保留为团队资产。
- **Things 风格的克制**：不做“万能工作台”，是产品差异点而非短板。

---

## 四、结构化采纳清单

优先级定义：
- **P0**：本阶段应做，低风险、直接提升可靠性或可维护性
- **P1**：下一阶段做，收益明确但需要少量设计
- **P2**：观察项，满足触发条件再做

### P0

| 编号 | 采纳方向 | TaroBird 参考 | Tiny-Todo 落地要点 | 预期收益 | 实现路径 |
| --- | --- | --- | --- | --- | --- |
| P0-1 | 设置分域与分区导航 | 12 类设置 + “仅此设备/同步/主机”标签 | 建立 `settingsRegistry`：`key / section / scope / default / i18n`；UI 由注册表渲染；scope 为 `device` 或 `library`；左侧导航 + 右侧面板 | 消除“改了为什么没同步”的困惑；设置页可维护 | 新增 `src/lib/settingsSchema.ts`；拆分 `src/components/SettingsDialog.tsx` 为 `settings/` 子目录；`uiSlice` 与 `librarySlice` 各加 scope 注释与测试 |
| P0-2 | 数据库快照与恢复 | 自动备份 + 保留天数 + 最近快照 | 启动后每日一份 `todo.db` 快照；保留 N 天（0 关闭）；迁移/清空前强制快照；设置页显示快照列表与“恢复” | 迁移失败、误删、Agent 并发写坏时可回退 | `backend/db.ts` 增加 `snapshotDb()`/`pruneSnapshots()`；`backend/storage.ts` 启动时调用；`backend/api/library.ts` 暴露状态；设置新增“数据与备份”分区；补 `tests/backup.test.ts` |
| P0-3 | 破坏性操作审计 | 主机终端开关写审计日志 | 对删除项目/任务、清空归档、轮换 MCP token、恢复快照写 `audit` 表（时间、来源 UI/MCP、对象、结果） | 出问题能回答“谁在什么时候删了什么” | `backend/db.ts` 增 `audit` 表；在 `backend/api/*` 与 `backend/mcp/tools/*` 的写路径统一包一层 `recordAudit()`；设置页提供只读最近 50 条 |
| P0-4 | 巨型组件拆分与体量预算 | 面板化、按功能分文件 | 先拆 `SettingsDialog`(1040)、`RoomsView`(1106)、`AgentAcademy`(1388)、`ChatThread`(681)；约定单组件 ≤ 400 行，超出必须拆 | 降低改动冲突与 review 成本，为后续功能腾空间 | 新建 `src/components/settings/`、`src/components/rooms/`、`src/components/academy/`；用现有测试保障行为不变；在 `AGENTS.MD` 写入体量约定 |
| P0-5 | 统一空态与引导文案 | 每个空态都给“下一步” | 抽出 `EmptyState`（标题、一句解释、主按钮、可选帮助链接）；覆盖定时任务/归档/文件/协作/搜索无结果 | 降低新用户迷路感，减少支持问题 | `src/components/ui/` 增 `EmptyState.tsx`；替换各面板散落空态；文案进 `i18n` 命名空间 |

### P1

| 编号 | 采纳方向 | TaroBird 参考 | Tiny-Todo 落地要点 | 预期收益 | 实现路径 |
| --- | --- | --- | --- | --- | --- |
| P1-1 | 运行状态面板 | Hub 运行时长、内存、连接数、日志/审计 | 扩展 `/health` 返回：版本、schema、DB 路径/大小、peer 状态、MCP 端口、活动 seat/任务、队列长度；新增只读“运行状态”面板 | 多 Agent 卡住时快速定位；避免“黑盒” | `backend/peerServer.ts` 与 `backend/mcp.ts` 的 `/health` 统一结构；`backend/mcpService.ts` 复用；前端 `Dock` 或设置页加入口；补 `tests/health.test.ts` |
| P1-2 | 协作预设 | Agent Bus 五种协作方式 | 把“单人委托/并行询问/串联步骤/回答后复核/研究团队”映射为 Room 预设：成员、发言顺序、是否复核、产物要求；预设只是模板，不新增编排引擎 | 降低多 Agent 使用门槛，复用现有 blackboard/rooms | `src/lib/roomPresets.ts`；`RoomsView` 新建流程加“从预设开始”；`backend/rooms.ts` 接受预设字段；补 `tests/roomPresets.test.ts` |
| P1-3 | 对话级模型覆盖与停止 | 对话级设置“不改默认”+ 停止当前轮次 | 在房间/任务详情提供模型与 effort 覆盖，显式“恢复默认”；为运行中的回复提供停止；同一任务请求做并发去重 | 成本可控、行为可预期 | `backend/modelGateway.ts` 读取 `override`；`src/components/chat/ChatComposer.tsx` 增加停止；`SeatBar`/`RoomsView` 暴露设置；补 `tests/modelGateway.test.ts` |
| P1-4 | 搜索、筛选、转发、导出 | 会话内搜索（关键词/日期/附件）、消息转发、导出 | 全局搜索已由 ⌘K 覆盖；补“任务/备忘录按日期、标签、状态筛选”；聊天消息支持转发到项目/房间与导出 Markdown | 信息可复用，减少手工复制 | `src/components/CommandPalette.tsx` 增加筛选子模式；`ChatMessageItem` 增加转发/导出；`src/lib/export.ts` 统一 Markdown 导出 |
| P1-5 | 通知分类与免打扰 | 回复完成/文件/需处理 + 勿扰时段 + 隐私 | 仅在“有 Agent 任务”时启用：完成、失败、需确认三类；支持免打扰与“隐藏详情”；默认关闭 | 不打扰，但关键失败不漏 | 后端事件总线发通知；`src/lib/notifications.ts`；设置新增“通知”分区；菜单栏计数复用 |
| P1-6 | 快捷键与命令面板统一 | 全局 `⌘+Shift+T`、`⌘F` | 汇总快捷键表；`⌘K` 命令面板支持“任务/项目/房间/设置项”；提供全局唤起窗口 | 桌面端效率与一致性 | `src/components/CommandPalette.tsx` 扩展命令源；设置增加“快捷键”只读表；`backend/machine.ts` 注册全局热键 |
| P1-7 | Skills/MCP 按项目统一查看 | Skills 与 MCP 面板按 Bot 聚合 | 项目页增加“Skills 与 MCP”页签，展示本项目已挂载 Skills、可调用 MCP、来源与状态；只读为主，写操作复用现有 MCP | 让 Agent 能力可见、可审计 | `src/components/ProjectSkills.tsx` 扩展；`backend/skillRoute.ts`、`backend/mcp.ts` 提供聚合接口；复用 `ProjectView` 数据驱动页签 |
| P1-8 | 数据迁移演练与回滚 | 升级前快照、失败可恢复 | 每次 `DB_SCHEMA_VERSION` 变更前自动快照；新增 `npm run db:restore` 与演练脚本；启动时若 schema 不匹配，先快照再重建 | 把“重导入”从风险变成流程 | `backend/db.ts` 迁移钩子；`scripts/db-restore.mjs`；`scripts/backend-smoke.mjs` 增加“删除 DB 后恢复”用例 |

### P2（观察，不默认做）

| 编号 | 方向 | 触发条件 | 说明 |
| --- | --- | --- | --- |
| P2-1 | 连接线路抽象（LAN/Tailscale/中转） | 出现非 Tailscale 的稳定远程需求 | 先抽象 `route` 接口与延迟显示，不急着做配置 UI |
| P2-2 | ADHD 多面板 | 房间/看板确有并行监控需求 | 作为可选视图，默认仍单栏 |
| P2-3 | 跨主机转发 | 出现明确的多人/多机协作场景 | 需先有身份与权限模型 |
| P2-4 | 定时任务 | 个人复盘/周报类重复任务变多 | 复用 Room + 计划器，不新建调度服务 |

---

## 五、三个重点方案的落地细化

### 5.1 设置注册表（P0-1）

目标：让“设置项”成为数据，而不是散落在 1040 行 JSX 里。

```ts
// src/lib/settingsSchema.ts
export type SettingScope = 'device' | 'library'

export type SettingDef = {
  key: string            // 同时作为 i18n key 后缀与持久化 key
  section: 'general' | 'appearance' | 'sync' | 'agents' | 'data' | 'mcp'
  scope: SettingScope
  control: 'toggle' | 'select' | 'segmented' | 'action'
  options?: { value: string; labelKey: string }[]
}

export const SETTINGS: SettingDef[] = [
  { key: 'theme', section: 'appearance', scope: 'device', control: 'segmented' },
  { key: 'peerSync', section: 'sync', scope: 'device', control: 'action' },
  { key: 'createOpenDetail', section: 'general', scope: 'device', control: 'toggle' },
  // ...
]
```

落地步骤：
1. 先盘点现有 `SettingsDialog` 的每个控件，登记 `key/section/scope`。
2. 用注册表渲染分区导航；未知 key 直接报错（避免漏配）。
3. 给每个 scope 加一句固定说明：`device` → “仅此设备”；`library` → “同步到其他设备”。
4. 补测试：所有 key 必须有 i18n、必须有 scope；`device` 项不得写 `library`。

### 5.2 备份与恢复（P0-2 / P1-8）

```text
启动 → 打开 DB
      ├─ 正常：检查今日快照，无则 snapshot
      ├─ schema 不匹配：先 snapshot → 重建 → 从 todo.json 导入 → 记录审计
      └─ DB 打不开：保留坏文件 → 从最近快照恢复 → 仍失败则从 todo.json 导入
```

实现要点：
- 快照文件命名 `todo-YYYYMMDD.db`，与 `todo.db` 同目录；保留天数来自设置。
- 恢复前再次快照当前库，避免“恢复把唯一可用副本覆盖”。
- 恢复后必须重新导出 `todo.json`，保持“可移植真相”一致。
- 设置页显示：最近快照时间、大小、份数、手动“立即备份/恢复”。

### 5.3 协作预设（P1-2）

```ts
// src/lib/roomPresets.ts
export const ROOM_PRESETS = [
  { id: 'delegate',  seats: 2, flow: 'single',   review: false },
  { id: 'parallel',  seats: 3, flow: 'parallel', review: false },
  { id: 'pipeline',  seats: 3, flow: 'serial',   review: false },
  { id: 'review',    seats: 3, flow: 'serial',   review: true  },
  { id: 'research',  seats: 4, flow: 'parallel', review: true  },
] as const
```

约束：
- 预设只填“成员数、顺序、是否复核、产物要求”，不引入 DAG 编辑器。
- 每个预设必须能一键改成自定义，避免“模板即限制”。
- 复用现有 blackboard 事件，不加新调度器。

---

## 六、工程化规范建议（与采纳项配套）

| 规范 | 具体做法 | 关联项 |
| --- | --- | --- |
| 组件体量预算 | 单文件 ≤ 400 行；超出拆目录；`oxlint` 自定义规则或 CI 脚本检查 | P0-4 |
| 设置项单一事实源 | 注册表驱动 UI、i18n、scope 测试 | P0-1 |
| 数据变更三件套 | schema 版本 + 迁移前快照 + 恢复脚本 | P0-2 / P1-8 |
| UI/MCP 契约测试 | 同一操作分别走 API 与 MCP，断言最终库一致 | P0-3 / P1-7 |
| 审计最小集 | 删除、恢复、token 轮换、权限变更 | P0-3 |
| 健康检查统一结构 | `/health` 返回固定字段，UI 只读渲染 | P1-1 |
| 无新常驻进程 | 所有能力复用 `backend/main.ts`；不引入 sidecar | 全部 |
| 依赖预算 | 新功能不新增运行时依赖；确需新增须说明替代方案 | 全部 |
| i18n 命名空间 | 按 `settings.*`、`rooms.*`、`errors.*` 拆分，避免单文件继续膨胀 | P0-1 / P0-5 |
| 文档同步 | 每项改动更新 `Stage/StageN.md` 与 `AGENTS.MD` | 全部 |

---

## 七、建议路线图（按依赖排序，不做时间承诺）

**第一阶段：稳住基本盘**
1. 设置注册表与分区导航（P0-1）
2. 快照/恢复与迁移演练（P0-2、P1-8）
3. 破坏性操作审计（P0-3）
4. 巨型组件拆分起步（P0-4）
5. 空态规范（P0-5）

**第二阶段：让 Agent 层可控**
1. 运行状态面板（P1-1）
2. 对话级模型覆盖与停止（P1-3）
3. 协作预设（P1-2）
4. Skills/MCP 项目视图（P1-7）

**第三阶段：效率与提醒**
1. 搜索/筛选/转发/导出（P1-4）
2. 通知分类与免打扰（P1-5）
3. 快捷键与命令面板统一（P1-6）

**观察项**：多线路、ADHD、跨主机、定时任务（P2）

---

## 八、验收指标

| 指标 | 目标 |
| --- | --- |
| 设置 scope 覆盖 | 100% 设置项有 `device/library` 标注与说明 |
| 恢复能力 | 删除/损坏 `todo.db` 后，能从快照或 `todo.json` 恢复，且审计有记录 |
| 迁移安全 | 每次 schema 变更前自动快照；演练脚本通过 |
| 组件体量 | 新增/重构组件 ≤ 400 行；超标清单归零 |
| UI/MCP 一致性 | 关键写操作契约测试通过 |
| 可观测性 | `/health` 字段稳定；运行状态面板能显示 DB、peer、MCP、活动任务 |
| 轻量约束 | 不新增常驻进程；不新增运行时依赖；默认视图不增加面板数量 |
| 测试 | 备份、恢复、审计、预设、模型覆盖均有单测；smoke 脚本覆盖启动/恢复 |

---

## 九、结论

TaroBird 值得 Tiny-Todo 学的不是“更多功能”，而是四件事：

1. **把作用域说清楚**（设备 / 同步 / 主机），让用户知道每个开关影响哪里；
2. **把状态摆出来**（运行、资源、健康、审计），让问题可定位；
3. **把数据兜住**（快照、保留、恢复、迁移演练），让误操作可回退；
4. **把复杂度收进模板**（协作预设、设置注册表），让能力可发现但不压迫。

Tiny-Todo 的优势在于“任务契约 + 本地优先 + 可编程 MCP”，这三点不应被 TaroBird 的广度稀释。按 P0 → P1 推进，先解决可靠性与可维护性，再选择性吸收协作与效率能力；插件市场、多主机 mesh、语音与额度聚合明确不采纳，保持“轻量个人任务 OS”的边界。
