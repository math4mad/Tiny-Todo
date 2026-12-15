# Stage 57 — 按卡片生成派单 prompt 与失败经验回流

> 路线图：`Stage/Stage53.md` 的「Learn from Agentic Coding」阶段四。
> 目标：派单 prompt 由卡片生成（目标 + 验收标准 + 项目规则 + 上次退回原因），替换固定四步话术；被退回的失败经验自动汇入项目文档。

## 做了什么

### 1. 卡片驱动的派单 prompt（`src/shared/dispatch.ts`）

`buildDispatchPrompt({ uri, task, rules, customPrompt })` 生成结构化 prompt：

| 小节 | 来源 | 上限 |
| --- | --- | --- |
| 开场话术 | 项目自定义 prompt（可选） | 600 字 |
| 目标 | 卡片标题 + 备注正文 | 标题 120 / 备注 500 字 |
| 验收标准 | checklist 的必须项（标注「必须」）与可选项，最多 12 条 | 800 字 |
| 项目规则 | 项目仓库 `AGENTS.MD` 正文 | 1000 字 |
| 上次退回原因 | 卡片 `reviewNote`（被退回后写回） | 300 字 |
| 交付要求 | 固定 4 条（最小改动、`record_verification` 回写、备注与 `update_task`、不确定先问） | 固定 |

- 总长度硬上限 `DISPATCH_PROMPT_LIMIT = 4000` 字符，每块独立截断，不整库倾倒、不塞整篇 notes。
- 没有 `AGENTS.MD` / 读不到规则时给默认指引（读 AGENTS.MD、README.md、Stage/init.md 与最近的 Stage 文档）。
- 没有退回原因时不出现「上次退回原因」小节。
- 自定义 prompt 仍可覆盖开场话术，但卡片上下文始终跟着走。

### 2. 派单接线（`src/lib/autopilot.ts`）

- `defaultPrompt(uri, task?, rules?)` 改为委托 `buildDispatchPrompt`，替换原来的固定四步话术。
- 新增 `projectRules(project)`：desktop 走 `project:docs` IPC、web 走 `fetchProjectDocs`，取 `agents.text`；失败静默回落默认指引。
- `maybeStartAutopilot` 派单时：`buildDispatchPrompt({ uri, task, rules, customPrompt: config.prompt })`。
  - 被退回后第二次派单，卡片上由 `taskReviewResolved(reject)` 写入的 `reviewNote` 会自动进入「上次退回原因」。

### 3. 失败经验回流（`backend/lessons.ts`）

卡片被退回（保存 diff 中 `reviewAt` 从有到无且 `stage` 回到 `doing`）时，把经验追加到项目仓库的 `Stage/Lessons.md`：

```
# Lessons — 失败经验回流

> 每次卡片被退回，这里自动追加一行：日期 · 卡片 · 运行摘要 · 退回原因（Stage/Lessons.md）。

- 2026-12-14 · 验收证据 · run error；失败命令 npm test；失败测试 2/10 · 退回原因：缺少测试证据
```

- `rejectionEntries(before, after)`：纯函数，识别退回并附带最新未删除 run 的失败摘要（run 非 ok、失败命令、失败测试）。
- `lessonLines(entries)` / `appendLessonLines(existing, lines)`：生成 Markdown 行，按整行去重追加，新文件自动带说明头。
- `recordLessons(app, before, after)`：只处理 `repo.kind === 'local'` 的项目，`~` 目标展开为 home；目录不存在时自动创建；写盘失败只打日志不阻塞保存。
- 接入两处保存路径：`backend/api/library.ts` 的 UI `save` 与 `backend/storage.ts` 的 `mutateLibrary`（MCP / 同步写）。

### 4. 测试

- `tests/dispatchPrompt.test.ts`（5 个用例）：四块内容齐全、无退回原因/无规则时的降级、自定义 prompt 保留上下文、超长输入被截断且总长 ≤ 4000、`clipText`/`rulesExcerpt`。
- `tests/lessons.test.ts`（5 个用例）：退回识别、普通保存/验收通过/空原因不记录、run 失败摘要、lesson 行格式、去重追加与新建文件头。

## 验证

- `npx tsc -b` 通过
- `npm test`：64 文件 / 636 测试通过
- `npm run lint`：0 errors（2 个既有 warning）
- `npm run build` 通过
