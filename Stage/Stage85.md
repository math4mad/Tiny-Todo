# Stage 85 — Stage 文档 URI 与任务卡审计链接

关联任务：`tiny-todo://projects/tinytodo/tasks/task_e6b3c9091193`「Stage 文件夹内的Stage文件也要赋予URI」

## 需求

Stage 文件夹里的每个 `Stage/*.md` 都要有可寻址 URI，并能在任务卡片的提交信息中引用，使“提交信息 + Stage 审计信息”聚合在同一张卡片内，可点击/深链打开对应 Stage 文档。

## 实现

### 1. Stage URI 契约（`src/shared/uri.ts`）

- 新增 `stageUri(project, file)`：生成 `tiny-todo://projects/<key>/stages/<file>`；接受 `Stage84.md` 或 `Stage/Stage84.md`，规范形式使用文件名。
- `TodoRoute` 新增 `{ kind: 'stage', project, stage }`：
  - `parseTodoRoute` 解析 `/projects/<key>/stages/<StageN.md>`（支持编码的相对路径 `Stage%2FStageN.md`）；`/projects/<key>/stages` 仍是项目 Stages tab。
  - `buildTodoRouteUri` / `routeHash` / `parseRouteHash` 支持 stage 路由（hash：`#/projects/<key>/stages/Stage84.md`）。
  - `parseTodoUri` 旧兼容形状仍返回 project。

### 2. 路由、深链与 UI

- `src/store/uiSlice.ts`：新增 `focusedStage: string | null`、`focusStage` action；切视图 / 切项目 tab 时清空。
- `src/lib/router.ts` / `src/store/selectors/router.ts`：Stages tab 且有 `focusedStage` 时派生 `stage` 路由；`routeStillValid` 校验项目与 stage 非空；刷新 / hash 恢复打开对应文档。
- `src/lib/todoLinks.ts`：`applyTodoRoute` 处理 stage URI → 切换项目 + `stages` tab + `focusStage`。
- `src/components/StagesPanel.tsx`
  - 每行新增「复制阶段 URI」按钮（`navigator.clipboard` 成功 toast `已复制 <uri>`，失败 toast 展示 URI 供手选）；
  - 打开 / 关闭文档走 `focusStage` 路由状态（不再是局部 state），支持 URI 深链打开；
  - 目标 Stage 文件不存在时 toast 并回到 Stages tab。
- `src/shared/docs.ts`：新增纯函数 `matchStageDoc(stages, ref)`（按文件名 / `Stage/` 相对路径、大小写不敏感匹配）。
- Markdown 引用：`src/lib/entityRefs.ts` / `src/lib/markdown/*` 支持 stage URI 解析成 `stage` chip（标签为文件名，带文档图标）；notes / memo 中粘贴 Stage URI 可直接点击打开。

### 3. 任务卡提交信息聚合

- `Task` 新增 `stageUri: string`（additive，默认空串，不改 `LIBRARY_VERSION` / DB 表）：
  - `normalizeTask`、`makeTask`、assistant 创建默认值、`presentTask`、`board.json` 导入导出自动带字段。
  - MCP `create_task` / `update_task` 接受 `stageUri`（string / null，清空写空串）；工具描述与派单 prompt 交付要求提示写回 `stageUri`。
  - `WorkSection`（提交信息区）在 commit 下方新增 Stage URI 输入与「打开阶段文档」按钮；有值即可点击走 `navigateTodoLink` 打开对应 Stage 对话框。
- `docs/for-agents.md`：§1 Stage 说明、任务更新示例、§20 新契约；`docs/routes.md` URI 表与 hash 示例同步。

### 4. MCP 资源

- `backend/mcp.ts`：`resources/templates/list` 增加 `tiny-todo://projects/{projectKey}/stages/{stageFile}`；`resources/read` 按项目本地仓库 `projectDocs` 读取并返回对应 Stage 文件 markdown 正文（`text/markdown`）；未知项目 / 无本地目录 / 文件不存在返回 JSON-RPC 错误。

## 测试与验证

新增 / 更新：

- `tests/uriRoutes.test.ts`：stage 路由 URI/hash 往返、`stageUri` helper、编码相对路径、`/stages` tab 与 stage 路由区分、`deriveTodoRoute` focusedStage、`routeStillValid` stage。
- `tests/todoLinks.test.ts`：stage URI 应用动作序列（setView / setProjectTab stages / focusStage）与未知项目 toast。
- `tests/markdown.test.ts`：Stage URI 渲染为 `md-ref-stage` 文件名 chip。
- `tests/stageList.test.ts`：`matchStageDoc` 文件名/相对路径/缺失匹配。
- `tests/taskAccounting.test.ts`：MCP `create_task` / `update_task` 记录与清空 `stageUri`。

命令结果：

- `npm test`：86 文件 / 828 passed（含 `check:size`：127 files none over 400 lines）。
- `npx tsc -b --pretty false`、`npx tsc -p backend/tsconfig.json --noEmit --pretty false`：通过。
- `npm run lint`：仅 2 条既有 warning（`MentionMenu.tsx`、`MemoEditor.tsx`），无新增。
- `npm run build`：通过（Vite 构建成功）。
- `npm run smoke:backend`：BACKEND SMOKE OK（api handler 69）。

## 不做 / 边界

- 不新增 Stage 数据库实体 / 表；Stage 文件仍以项目仓库 `Stage/*.md` 为真源，按需读取。
- 不把 Stage 文件加入 `@` mention 候选（Stage 列表在仓库文件系统，不在 Library 中）；URI 在 Stages 页复制、在任务卡 `stageUri` 字段引用。
- 不自动根据 commit 猜测 Stage 文件；`stageUri` 显式写入（由人或 agent 通过 UI / MCP 设置）。
- 不改 `LIBRARY_VERSION`、MCP 工具数量、已有任务的默认展示（无 `stageUri` 不渲染额外行）。
