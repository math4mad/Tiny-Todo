# Stage 35 — 按项目的坐席权限

关联：Stage 31 坐席、Stage 31 S3 策略；清单第 3 项。

## 需求

一个坐席在一个项目里可以「完全信任」，在另一个项目里只能「先问我」——
策略需要项目级覆盖，而不是全局一刀切。

## 实现

- `src/shared/seats.ts`
  - `policyFor(seat, global, projectPolicies, projectId)`：**项目覆盖 → 全局 → `confirm`**；
  - `normalizeProjectPolicies()`：只保留已知 projectId / seat / policy。
- app store：`agents.seats.projectPolicies`（与全局 `policies` 并列，同一把钥匙）；
- `seats:set` 接受 `projectPolicies`，`seats:info` 一并返回；
- `seat:send` 增加 `projectId`，后端按该项目解析策略：
  - pi：**spawn 时**生效（`--tools read,grep,find,ls` 或加载闸门扩展）；
  - opencode/ACP：权限请求到达时按策略放行/拒绝（`trust` 自动允许）。
- UI：坐席 chip 旁多一个 `只读 / 询问 / 信任` 的小按钮，菜单只改**当前项目**的该坐席。

## 验证

- `tests/seats.test.ts` 增 3 个（覆盖优先级、null project、非法值过滤）；
- `npx vitest run` 251 passed；tsc/build/lint 全绿。

## 边界

- pi 的策略在会话进程启动时固定，改策略后需要 `seat:stop` 或等空闲回收才会重新 spawn；
- 全局策略仍是默认值，项目覆盖只影响该项目。
