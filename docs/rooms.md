# 房间（Room）与五种协作预设（P1-2）

房间是「人 + Agent 围绕话题协作」的容器：一块黑板、若干话题、话题下的帖子，
以及一张记录这个房间怎么协作的模板。它刻意不做编排——模板只声明**能力**
（席位规模、执行形态、是否复核、要留下什么产物），执行仍然复用同一条
`summonRoom` 路径，因此没有引入 DAG、队列或新的调度器。

本文档分三部分：Room 概念的边界、五种模板的配置、以及扩展与接口。

## 一、Room 概念的边界

### 1. 数据模型

```
RoomBoard
├── RoomTopic     话题：一次讨论的标题与状态
│   └── RoomPost  帖子：讨论正文，唯一的共享记忆
└── RoomAgentCard 外部 A2A Agent 卡片：这个房间可以召唤谁
```

| 概念 | 类型 | 归属 | 生命周期 | 一句话职责 |
|---|---|---|---|---|
| 房间 | `RoomBoard` | 顶层，`rooms[]` | 手动新建 / 从 ChatRoom 导入；软删除 | 容器 + 协作模板 |
| 话题 | `RoomTopic` | `roomId` | 可 `open` / `resolved`；软删除 | 一次讨论的边界 |
| 帖子 | `RoomPost` | `roomId` + `topicId` | 追加写，不编辑 | 黑板上的共享记忆 |
| Agent 卡片 | `RoomAgentCard` | `roomId` | 增删；`enabled` 控制是否可召唤 | 外部 A2A 端点的登记 |
| 模板 | `RoomPresetState` | 房间字段 | 随房间 | 这个房间怎么协作 |

**房间不拥有 Agent。** 内置 Agent 来自全局 Agent 池（`agents[]`），召唤时由调用方
传入 `agentIds`；`RoomAgentCard` 只是「这个房间额外能通过 A2A 找到谁」的登记表。
因此同一个 Agent 可以同时服务多个房间，房间删除不会删掉 Agent。

**房间不拥有会话。** Agent 的一次执行（Session / run）是运行态，落在调度器与
任务聊天里；房间只保存执行后写回的帖子。这让黑板保持纯 JSON，可以整库同步。

### 2. 黑板 = 共享记忆

`summonRoom` 构造 prompt 时读取该话题**最近 `ROOM_SUMMON_CONTEXT_POSTS`（20）条帖子**，
拼成上下文交给调度器。所以：

- **并行步骤**：同一步里的多个 Agent 同时拿到同一份历史，彼此看不到对方的回复；
- **串行步骤**：后一步执行时，前一步的回复已经写进黑板，天然成为它的上下文。

这就是**全部**的协作机制——没有消息总线、没有共享内存、没有中途仲裁。串行流程的
「传递」由时间顺序保证，而不是由字段引用保证。

### 3. 什么不属于 Room

| 能力 | 归属 | 为什么放在外面 |
|---|---|---|
| 任务 / 看板 / 到期时间 | `tasks[]` | 作业管理是另一个域，房间只讨论 |
| Agent 模型、provider、API key | `agents[]` / `agentModels[]` | 跨房间复用，属于全局资源 |
| 执行队列、并发、重试 | 调度器（`dispatchAgents`） | 房间不调度，只描述步骤 |
| 权限、席位策略 | `seats.ts` | 与 CLI 坐席绑定，和房间模板无关 |
| 产物落盘 | 无 | 当前只做「提示 + 验收清单」，不解析 Agent 输出 |

### 4. 生命周期与失败语义

- 房间可以**没有话题**：模板与席位照常可读，只是不能运行（前端 `canRun` 要求已选话题）。
- 话题可以**没有帖子**：第一次召唤会把话题标题当上下文。
- 同一个话题**同时只允许一次召唤**：`summonRoom` 有并发锁，第二次直接报 `already running`。
- 一次召唤最多 **4 个 Agent**（`ROOM_SUMMON_MAX_AGENTS`），模板席位上限与之对齐
  （`ROOM_PRESET_MAX_SEATS = 4`）。
- Agent 失败不是异常：失败会写成 `role: 'system'` 的帖子，模板流程继续往下走。

## 二、五种协作模板

### 1. 一览

| id | 名称 | 席位 | flow | 复核 | 步骤（席位） | 必交产物 | 适用 |
|---|---|---|---|---|---|---|---|
| `delegate` | 单人委托 | 1 | single | 否 | `execute`(1) | decision | 小、边界清楚的任务 |
| `parallel` | 并行征询 | 3 | parallel | 否 | `answers`(3) | comparison | 需要多视角对比 |
| `pipeline` | 串行流水线 | 3 | serial | 否 | `plan`(1) → `build`(1) → `deliver`(1) | steps, deliverable | 从想法到可交付 |
| `review` | 结论 + 复核 | 3 | serial | 是 | `draft`(1) → `critique`(1) → `final`(1) | review, decision | 怕出错的判断 |
| `research` | 调研小组 | 4 | parallel | 是 | `research`(3) → `synthesize`(1) | sources, summary | 多角度调研 + 汇总 |

**席位按「参与的 Agent 数」计，不含人类。** 每个预设满足
`sum(step.seats) === seats` 且 `seats ≤ 4`，测试里有对应断言。

> 口径说明：调研草图里 `delegate` 曾写作 2 席（提案 + 决策）。落地时收敛为 **1 席**，
> 因为「单人委托」的价值就是最短路径；需要提案 + 决策时用 `review`（3 席）或
> 自定义 `serial` + 复核，而不是把两段流程塞进一个「委托」语义里。

### 2. 每种的步骤与指令

指令会追加到召唤 prompt 末尾（`本次步骤的额外要求：…`），不覆盖原有角色提示。

**delegate**

| 步骤 | 指令 |
|---|---|
| execute | 直接完成任务，给出可执行的结论与关键依据；不要复述话题背景。 |

**parallel**

| 步骤 | 指令 |
|---|---|
| answers | 独立回答这个问题，不要参考房间里其他 Agent 的结论；先给结论，再给依据。 |

**pipeline**

| 步骤 | 指令 |
|---|---|
| plan | 第一步：拆解任务，给出步骤清单与每步的产出；只做规划，不展开实现。 |
| build | 第二步：按上一步的步骤清单推进，补齐关键细节与实现方案。 |
| deliver | 第三步：把前面的讨论汇总成可交付的最终产物，去掉过程性内容。 |

**review**

| 步骤 | 指令 |
|---|---|
| draft | 先给出你的初稿结论，并标明不确定之处。 |
| critique | 复核上一条回复：指出事实错误、遗漏的前提与风险，不要重写全文。 |
| final | 结合复核意见给出最终结论，并说明采纳或拒绝了哪些修改。 |

**research**

| 步骤 | 指令 |
|---|---|
| research（3 席并发） | 各自负责一个方面做调研：给出要点、证据来源与不确定项，不要与其他 Agent 重复。 |
| synthesize | 汇总并复核上面的调研：去重、标注分歧，给出结论与仍待验证的问题。 |

### 3. 配置字段

模板持久化在房间上，形如：

```ts
interface RoomPresetState {
  presetId: RoomPresetId | null   // 指向目录；null = 自定义
  seats: number                   // 1..4
  flow: 'single' | 'parallel' | 'serial'
  review: boolean                 // true 时至少 2 席，最后 1 席专做复核
  artifacts: RoomPresetArtifactId[]
}
```

- **目录预设**（`presetId !== null`）：四个字段是目录定义的快照，`roomPresetPlan`
  直接读目录，模板升级自动生效。
- **自定义**（`presetId === null`）：四个字段是唯一事实来源，目录怎么改都不影响它。

`artifacts` 是可选的验收清单，前端用 `*` 标出必交项；**当前不做强制校验**，
只是提醒 Agent 与人该产出什么。

### 4. 自定义模板怎么展开

`customPlan` 按 `flow` 生成步骤：

| flow | 步骤形态 | review 时 |
|---|---|---|
| `single` | 一步、1 席 | 追加复核步（席位随之 ≥2） |
| `parallel` | 一步、`seats` 席并发 | 前 `seats-1` 席并发，最后 1 席复核 |
| `serial` | `seats` 步、每步 1 席 | 前 `seats-1` 步串行，最后 1 步复核 |

Review 的复核步复用与 `review` 预设相同的 `REVIEW_INSTRUCTION`，保证语义一致。

### 5. 执行：Agent 池 → 步骤

`roomPresetAssignments(preset, agentIds)` 按顺序把 Agent 池切给每一步：

```ts
// parallel：3 个 Agent 一步并发
[{ step: answers, agentIds: ['a', 'b', 'c'] }]

// pipeline：每个 Agent 负责一步，顺序执行
[{ step: plan,    agentIds: ['a'] },
 { step: build,   agentIds: ['b'] },
 { step: deliver, agentIds: ['c'] }]
```

池子不够时返回的分配会比步骤少——前端据此**整轮拒绝**并提示
`rooms.presetNeedsAgents`（需要几个 Agent），而不是跑一半留下一个看起来完成、
实际缺步骤的房间。前端
`handleRunPreset` 按分配顺序**串行**调用 `summonRoomAgents`，每步结束后刷新一次
数据，让下一步读到新帖子。

## 三、扩展与接口

### 1. 新增一个目录预设

只改 `src/lib/roomPresets.ts`：

1. 在 `RoomPresetId`（`src/shared/types.ts`）加 id；
2. 在 `ROOM_PRESETS` 加一条定义（`seats`、`flow`、`review`、`artifacts`、`steps`）；
3. 在 `src/i18n/translations.ts` 补 `rooms.preset.<id>.name/hint`。

`normalizeRoomPresetState` 与 `roomPresetPlan` 会自动识别；不需要改后端、迁移数据或
改前端组件。旧的 `presetId` 若被删除，归一化会把它当成自定义，不会崩。

### 2. 新增 flow 或产物

- 新 `flow`：同时改 `RoomPresetFlow`、`FLOWS`、`customPlan` 的分支，以及
  `rooms.presetFlow.<flow>` 文案。
- 新 `artifacts`：改 `RoomPresetArtifactId`、`ARTIFACT_IDS`、`rooms.artifact.<id>` 文案。
  两者都是受控枚举 + guard（`isRoomPresetFlow` / `isRoomPresetArtifactId`），
  未知值在归一化时被过滤，不会污染存储。

### 3. 接口

**桌面 tiny API**

| 通道 | 输入 | 说明 |
|---|---|---|
| `room:create` | `{ title, presetId? }` | 标题必填；`presetId` 省略则从自定义开始 |
| `room:preset` | `{ roomId, presetId?, seats?, flow?, review?, artifacts? }` | `presetId` 省略=不变；`null`=转自定义；单项覆盖=转自定义 |
| `room:summon` | `{ topicId, agentIds, instruction? }` | `instruction` 追加到 prompt 末尾 |

**HTTP（网页端 / `src/lib/bridge.ts`）**

```bash
POST /api/rooms          {"title":"发布评审","presetId":"review"}
POST /api/rooms/preset   {"roomId":"room_x","presetId":null}
POST /api/rooms/summon   {"topicId":"rtopic_x","agentIds":["a","b"],"instruction":"…"}
```

非法的 `presetId` / `flow` / `artifacts` 会被降级（`presetId` 变 `null`、其余被过滤），
其余情况返回 400 并带错误信息。

**MCP 工具**

- `room_create { title, presetId? }`
- `room_preset { room, presetId?, seats?, flow?, review?, artifacts? }`
  - `room` 可传 id，也可传标题片段；返回 `{ ok, room, preset: <执行计划> }`
- `room_summon { topic, agentIds, instruction? }`

`preset` 返回的是 `roomPresetPlan(...)`，也就是展开后的 `seats / flow / review /
artifacts / steps`，Agent 可以直接照着它逐步骤召唤。

### 4. 已知边界与后续方向

这些是**有意**留白的，等对 Room 的理解再深一层时再决定：

- 没有 DAG / 分支：模板只能表达线性步骤与单步并发。
- 没有跨步骤产物校验：`artifacts` 只是清单，不解析 Agent 输出、不阻断流程。
- 并行分支没有隔离话题：3 个 Agent 写在同一个话题里，靠指令要求「不参考他人结论」，
  但先完成的回复仍可能被后完成的 Agent 看到（同一话题、同一黑板）。
- 没有重试与重跑单步：整个模板要么跑完，要么停在失败的那一步。
- 没有模板版本号：目录定义变更即对所有 `presetId` 房间生效；需要冻结时用「改为自定义」。

## 四、测试

| 文件 | 覆盖 |
|---|---|
| `tests/roomPresets.test.ts` | 目录完整性、席位和、flow 形态、复核步骤、guard、归一化、执行计划、分配切分 |
| `tests/rooms.test.ts` | 房间写入/召唤 + `room presets` 分组：建房间、切预设、转自定义、单项覆盖、非法输入、`instruction` 注入 |

```bash
npx vitest run tests/roomPresets.test.ts tests/rooms.test.ts
```
