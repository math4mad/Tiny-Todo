# Stage 53 — Learn from Agentic Coding：可信台账的路线图

别名：Agentic Coding 借鉴。提案 `Learn from Agentic Coding`（`proposal_65bbf2c8f148`），
调研卡 `task_414c564ff1d6`，读书笔记 `memo_3f1349813f1e`。
来源：Kaven Ward, *Agentic Coding: Building Reliable Software with AI Agents*（2026）第一章
「From Code Completion to Agentic Coding」——用 Books 打开 EPUB 通读全章。

> 本阶段是**路线图**；**阶段一已落地**（见「阶段一 · 实现记录」），其余三阶段
> 仍按卡片依次推进：阶段二 `task_ef15e567cb84` →
> 阶段三 `task_5a7702878231` → 阶段四 `task_dd728d5ca14b`。

## 讨论

第一章不教方法，只**界定范式**，并指出下一阶段的瓶颈在哪里。八条要点里最要紧的四条：

1. **三种范式**：补全（2021 Copilot）→ 对话（2022 ChatGPT）→ Agentic Coding。
   区分它们的关键**不是模型强弱，而是任务范围、上下文、对环境的操作权限**。
   书中原话：补全的局限「不是模型能力问题，是交互模式问题」。
2. **Vibe Coding 的边界**：擅长把模糊想法快速变成能跑的代码，回答「现在能不能做出来」；
   但不回答「这个实现是否值得长期信任」——它降低了想法到代码的门槛，**没有移除**
   需求分析、架构设计、测试验证、持续维护这些工程问题。
3. **Vibe Engineering 是真实的中间态**：保留 AI 的生成速度，同时引入足够的基本工程结构
   支撑长期维护。这不是取舍关系，而是「有价值的那部分工程」。
4. **中心命题**：*generation is no longer scarce — verification is*。生成成本骤降后，
   主要约束从「怎么写得更快」转向「怎么判断生成出来的东西可不可信」——验证、评审、
   治理、问责追踪。可信性被定义成**可落地的工程属性**：结果可验证、过程可追溯、
   关键决策可审计、出错时系统能定位并纠正；且要求在**假定 AI 会出错**的前提下达成可靠。

另有一条容易被忽略但直接相关：**三种范式长期并存**，按任务性质选择，不是互相替代的序列。

### 映射到 Tiny-Todo

Tiny-Todo 已经把「生成侧」做满了，问题正在于此：它现在更像一个「带 agent 能力的待办」，
而不是「可信的 agentic 工作台」。

| 书的主张 | Tiny-Todo 现状 | 缺口 |
| --- | --- | --- |
| 三种范式并存 | 随手记 / chat 座位 / autopilot 派单 | 已具备，是产品优势，但产品语言没体现 |
| Vibe Engineering 过渡层 | Stage 43-52 的工程约束（400 行预算、check-size、smoke、db:drill） | **我们的强项**，比书里的「过渡层」还靠前 |
| 验证取代自评 | `AgentRun` 只有 prompt/status/error/output/durationMs | **没有证据字段**：跑了什么命令、退出码、diff 摘要，全靠 agent 自述 |
| 明确的规格 | `Task` 有 title/notes/checklist | checklist 不是验收标准，没绑定到运行 |
| 人工监督 | `reviewAt` + 看板待验收半栏 | 有门禁，但**驳回不写原因**、**证据不可见** |
| 过程可追溯 | audit 只记删除类动作 + db.snapshot/restore | 创建/派发/运行/验证/验收/驳回**没有全链路时间线** |
| 治理与问责 | `ApprovalMode` read/confirm/trust | 权限有，**完成标准没有**：agent 可自评通过就进 Done |
| 上下文管理 | `defaultPrompt` 固定四步 | 派单 prompt 不含该卡片的验收标准与项目规则 |
| 经验成为记忆 | Stage/*.md + skills:sync | 失败经验没有回流路径（书第四章「学习悖论」） |

一句话结论：**已过「能不能生成」阶段，缺的是「怎么证明它真的做对了」。**

### 意图描述（建议定成这样）

> Tiny-Todo 不是「更好用的待办」，而是**人机协作的可信台账**。
> 人负责给意图和验收，Agent 负责生成与执行，Tiny-Todo 负责**留下可验证、
> 可追溯、可审计的证据，并在证据不足时挡住「完成」**。
> 三种交互范式并存——随手记是补全级，chat 是对话级，autopilot 是 agentic 级——
> 但无论哪条路径，**Done 的含义统一为「可解释、可验证、可维护、可演进」**。

配套的产品定义升级：**Done 不再是状态，是一个有 rubric 的判定**。

| 判定 | 含义 |
| --- | --- |
| 完成 | 有证据，且证据对得上验收标准 |
| 基本完成 | 证据充分但有已知缺口，缺口写进卡片 |
| 需返工 | 证据不足或与验收标准冲突，带原因 |
| 待人工 | 无法自动判定，必须人签字 |

现在的 `reviewAt` 只有「接受 / 退回」两态，缺「退回原因」和「证据呈现」。

## 实现路线（四阶段）

按「证据 → 门禁 → 追溯 → 治理」推进，每阶段有可验收落点。

### 阶段一 · 验证成为一等公民

1. **验收标准上卡**：新增 `acceptance` 概念（可复用现有 checklist，但带「必须满足 /
   建议满足」标记），并进 `Task`；agent 不得自行修改验收标准（防止自评漂移）。
2. **运行带证据**：`AgentRun` 增 `verification` 字段——命令列表、退出码、测试摘要、
   diff 统计、证据来源；由 agent 执行后回写，不靠备注里的自述。
3. **待验收先看证据**：验收面板展示命令输出 / 测试结果 / 改动摘要，而不是先读自述。
4. **驳回必须写原因**，原因回灌给 agent 作为下一次上下文。

### 阶段一 · 实现记录

2026-12-14 落地（卡片 `task_7e4e2f0177b4`）：

- **验收标准上卡**：`ChecklistItem.required` 标出「必须满足」。详情里每条 checklist
  可切换必须 / 建议；旧库没有这个字段，一律按建议读，不会凭空多出「必须未满足」。
  MCP 的 `update_task` 本来就不接受 checklist，agent 改不了验收标准。
- **运行带证据**：`AgentRun.verification` 只存元数据——命令、退出码、测试计数、
  改动统计、来源与记录时间；`normalizeRunVerification` 会把命令压成一行并截断，
  计数不为负，正文一律丢弃。
- **agent 回写**：MCP 新增 `record_verification`，给 `runId` 或 `taskId`（落到该
  卡片最近一次运行）。空证据直接拒绝，避免「我跑过了」式自述被当成证据。
- **待验收先看证据**：`ReviewPanel` 先列证据（命令 / 退出码、测试、diff），再列
  必须标准与未满足条数；没有证据就明说没有，而不是让人去读自述。
- **退回必须写原因**：`Task.reviewNote` 保存最近一次退回原因，验收通过后清空；
  卡片菜单的「退回」改为进详情填写。派单 prompt 自动附上验收标准、上次退回原因
  和 `record_verification` 要求。
- **一致性**：任何路径进 Done（勾选、拖拽、MCP 完成）都清掉 `reviewAt` /
  `reviewNote`，不再留下过期的待验收标记。
- `LIBRARY_VERSION` 15、`DB_SCHEMA_VERSION` 4：新字段只进 SQLite 的 `payload`，
  升版本是为了走 P1-8 的迁移前快照。

主要文件：`src/shared/types.ts`、`src/shared/review.ts`、
`src/components/taskDetail/{ReviewPanel,Checklist}.tsx`、`src/lib/autopilot.ts`、
`backend/mcp/tools/agents.ts`、`backend/mcp/present.ts`；用例
`tests/reviewEvidence.test.ts`。

### 阶段二 · 全链路可追溯

5. audit 从「只有删除」扩到**生命周期**：创建 / 派发 / 运行 / 验证 / 验收 / 驳回 / 重开
   都入 audit，沿用既有 `AuditSource`（ui / mcp / peer / system）与 `AuditResult`。
6. 每张卡片一条**时间线视图**：谁、何时、动了什么、依据是什么。

### 阶段三 · 治理与「Done」的硬边界

7. **未经证据验证不得自动进 Done**：autopilot 只能推进到待验收；进 Done 需人工签字
   或满足自动判定条件。
8. **Done 的 rubric** 落地（完成 / 基本完成 / 需返工 / 待人工）。
9. 项目级信任等级：把现有 `ApprovalMode` 与「验证要求」合并成一个项目策略。

### 阶段四 · 上下文与记忆

10. 派单 prompt 由卡片生成：目标 + 验收标准 + 项目规则 + 上次驳回原因。
11. 失败经验回流：驳回原因和反复出现的失败自动汇入项目 Stage 文档 / skills。

多 agent 协作（房间、黑板）已有雏形，按书的第三部分**排在最后**——先把单 agent 的
验证闭环做扎实，否则协作只会放大不可信。

## 关键决定

- **先证据、后门禁**。没有证据的门禁只是形式：挡住「自评通过」而挡不住「自评得很像」。
  所以阶段一必须先落地 `verification` 字段，阶段三才有意义。
- **证据只写元数据**。命令、退出码、摘要、diff 统计，不写正文——沿用 P0-3 审计的既有
  约定，避免 evidence 变成第二份内容存储。
- **`complete_task` 语义不动**。门禁只约束 autopilot 路径；MCP 侧显式完成是人的决定，
  不该被静默拦截。
- **rubric 四档先落在卡片上**。阶段三先做成可读的状态标注，不急着做自动判定器——
  人工判定先跑一段时间，才知道哪一档真的需要自动化。
- **多 agent 放最后**。房间 / 黑板已有雏形，但协作会放大不可信；单 agent 的证据链没立住
  之前，扩协作面只会让问题更难定位。

## 边界

- 不改现有保存与同步路径（debounced save / iCloud / peer sync）。
- 组件文件 ≤400 行；新面板按既有做法拆进 `src/components/settings/` 等子目录。
- 迁移涉及 `AgentRun` 结构变化，走 `DB_SCHEMA_VERSION` + 迁移前快照（P1-8 已就位）。
- 不引入新的运行时依赖。

## 验证

阶段一已验证；阶段二至四各自验收时重跑同一组命令：

```
npx tsc -b                    # 通过
npm run lint                  # 0 error（1 条既有 MemoEditor 警告）
npm test                      # 56 文件 / 570 用例通过
npm run build                 # 通过
node scripts/check-size.mjs   # 全部 ≤400 行（TaskRow 549 在 LEGACY 上限内）
```

## 已知取舍

- 四阶段严格顺序推进，不并行：阶段二依赖阶段一的证据，阶段三依赖阶段二的审计。
- 阶段四的「失败经验回流」是模糊目标，形态待定（Stage 文档、skills、还是单独的
  经验条目），到时再定。
- 书里第三到第六部分（agent 工作循环、多 agent、软件基础设施、开发者角色）尚未展开阅读，
  本路线图只依据第一章。

## 参考

- 调研卡：`tiny-todo://projects/tinytodo/tasks/task_414c564ff1d6`
- 读书笔记：`tiny-todo://memos/memo_3f1349813f1e`
- 原书：`~/Library/Mobile Documents/com~apple~Preview/Documents/☁️AI-Agents/Agentic Coding-Kaven Ward-2026.epub`
- 同类实践：Nib 借鉴见 [Stage52.md](Stage52.md)（自研渲染器与可编辑预览）。
