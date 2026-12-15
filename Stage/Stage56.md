# Stage 56 — Done 准入、判定口径与项目级信任档位

> 路线图：`Stage/Stage53.md` 的「Learn from Agentic Coding」阶段三。
> 目标：没有证据的运行停在待验收；卡片显示判定档位与缺口；项目策略改一次对整个项目生效，Settings 只读可见。

## 做了什么

### 1. 项目级统一策略（`src/shared/projectPolicy.ts`）

把「agent 能自作主张到什么程度」（approval）和「进 Done 是否必须有证据」（verification）合并为一份 `ProjectPolicy`：

| 字段 | 取值 | 默认 |
| --- | --- | --- |
| `approval` | `read` / `confirm` / `trust` | `confirm` |
| `verification` | `required` / `optional` | `required` |

- 存储为 `projectId → 覆盖项`（`ProjectPolicyMap`），缺省字段回落默认值。
- `normalizeProjectPolicyMap` 只保留已知取值；`projectPolicyFor` 解析生效策略；`withProjectPolicy` 不可变更新单个字段。

### 2. 策略生效链路

- `backend/seatPrefs.ts`：持久化 `projectPolicy`（key `agents.seats`），新增 `effectiveSeatPolicy(seat, projectId)` 与 `verificationRequired(projectId)`。
  - 优先级：统一项目策略 → 旧的 per-seat 项目覆盖 → 全局 seat 策略 → `confirm`。
- `backend/api/seats.ts`：`seat:send` 改用 `effectiveSeatPolicy`；新增 `seats:policies`（只读已存策略，不探测 CLI）。
- `src/shared/execution.ts`：`guardrailsFor` 的 `GuardrailInput` 新增 `projectPolicy`，统一项目策略优先级最高。
- `src/lib/seats.ts`：`SeatState` / `setSeats` 支持 `projectPolicy`，新增 `seatPolicies()`。
- `src/lib/autopilot.ts`：派单前先 `seatPolicies()` 再调用 `guardrailsFor`，整项目的 approval 档位一次生效。
- `backend` 与 `src` 的 `SeatState` 同步新增 `projectPolicy` 字段。

### 3. Done 判定口径（`src/shared/rubric.ts`）

`gradeTask(task, run, { requireEvidence })` 给出四档判定：

| 档位 | 条件 | 可否验收 |
| --- | --- | --- |
| `complete` | 有证据、运行成功、必须项全部满足 | 可 |
| `mostly-complete` | 有证据、运行成功、有必须项未满足 | 可（缺口留在卡片上） |
| `needs-rework` | 无证据 / 运行失败或被取消 / 命令或测试失败 | 否，只能退回 |
| `needs-human` | 没有 agent 运行（人工交付），或项目策略放行证据要求 | 可（人工签字） |

- 「无证据的运行被挡在待验收」是硬规则：除项目策略显式 `verification: 'optional'` 外，只能退回返工。
- `latestRunForTask` 按 `startedAt` 取最新且未删除的运行。

### 4. Done 门禁与验收面板

- `src/store/librarySlice.ts`：`taskReviewResolved` 的 accept 分支用 `gradeTask` 判定，`!canAccept` 时直接返回原 state，卡片留在待验收；`requireEvidence: false` 仅由验收面板在项目策略为 `optional` 时显式传入。
- `src/components/taskDetail/ReviewPanel.tsx`：
  - 头部显示判定档位徽标（complete / mostly complete / needs rework / needs human）。
  - 新增「缺口与原因」块，列出缺证据、运行失败/取消/进行中、失败命令、失败测试、未满足必须项。
  - 不可验收时禁用「通过」按钮并显示原因，退回仍可用。
- 不改 `complete_task` 既有语义，门禁只约束 autopilot / Done 路径。

### 5. 策略入口与只读视图

- `src/components/SeatBar.tsx`：原来的 per-seat 策略下拉合并为单一「项目策略」下拉（Approval 三档 + Verification 两档），修改后立即写回并更新本地状态。
- `src/components/settings/AgentSettings.tsx`：新增 `ProjectPolicySettings` 只读块，列出各项目生效的 approval / verification，未覆盖项标注「默认」。
- `src/i18n/translations.ts`：补齐判定档位、缺口原因、项目策略与设置只读文案（中英文）。
- 备注：旧的全局/ per-seat 策略数据保留兼容，统一项目策略优先级更高；`settings.projectPolicy*` 为只读，写入口只有项目标题栏。

### 6. 测试

- `tests/rubric.test.ts`（11 个用例）：四档判定、无证据硬规则、optional 人工放行、失败命令/测试、`latestRunForTask`、reducer 门禁（无证据停在 doing、显式 `requireEvidence:false` 放行、有证据正常进 Done）。
- `tests/projectPolicy.test.ts`（8 个用例）：归一化与默认值、`withProjectPolicy` 不可变合并、`guardrailsFor` 统一策略优先级与回落链。

## 验证

- `npx tsc -b` 通过
- `npm test`：62 文件 / 626 测试通过（原 606 + 新增 19 + 其他）
- `npm run lint`：0 errors（2 个既有 warning）
- `npm run build` 通过
