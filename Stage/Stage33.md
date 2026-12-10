# Stage 33 — 在 app 里直接初始化项目

关联任务：`tiny-todo://projects/tinytodo/tasks/task_7a175bb8413a`

## 需求

1. 用 `docs/for-agents.md` 的内容做一套**初始化脚本**；
2. 侧栏「项目」标题右侧的 `+` 换成**显眼按钮**（Add / 添加，中英切换）；
3. 弹窗：**项目路径 / 选择路径**、**项目名称**、**冲突检测**、**README 输入框**、
   **初始化文件结构预览**、**语言与架构**（手输或粘贴）→ 写成 `Stage/init.md`，
   最后给用户一段**操作提示词**。

## 实现

### 1. 规则与字节 —— `src/shared/projectInit.ts`（纯函数）

- `buildPlan(input, context)`：把路径/名称/README/选型 + 磁盘现状变成
  `InitPlan { files[], conflicts[], canInit }`；
- `initFiles(input, plan)`：每个文件的确切内容（预览与实际写入用同一份，
  所以预览不会骗人）；
- `initPrompt(...)`：给坐席的提示词（已有什么、选型、接下来四步）。

冲突检测（`severity` 决定能否继续）：

| kind | 级别 | 触发 |
|---|---|---|
| `relative-path` | **block** | 不是 `/…` 或 `~/…`（否则会建到 app 的 cwd 里） |
| `not-a-folder` | **block** | 路径是一个文件 |
| `already-initialised` | **block** | 已有 `.ProjectTask/` |
| `key-taken` | **block** | 库里已有同名 key |
| `folder-not-empty` | warn | 目录里已有内容（只补缺失文件，不覆盖） |
| `folder-missing` | warn | 目录还不存在（会连父目录一起创建） |

### 2. 落盘 —— `backend/projectInit.ts`

`planProjectInit()` 读盘给弹窗；`runProjectInit()` 创建
`.ProjectTask/project.json`、`README.md`、`AGENTS.MD`、`Stage/init.md`、
`Snapshot/.gitkeep`，**已存在的文件一律跳过**（`skipped` 里报告），
需要时 `git init --quiet`。tiny.api：`project:initPlan` / `project:init`。

### 3. 弹窗 —— `ProjectInitDialog`

- 目录（含**原生选择目录**按钮）、名称、key、README、语言与架构、git 开关；
- 输入变化 250ms 防抖调 `project:initPlan` → 显示**文件树预览**与冲突列表，
  有 block 级冲突时「创建项目」禁用；
- 成功后：显示创建/跳过的文件，以及**提示词**（复制 / **发给 @pi**——
  自动扫描采纳新项目，再跳该项目 Chat 并把提示词填进输入框）。

### 3.5 立刻采纳（无需等扫描）

`project:init` 成功后直接用 Stage 26 的 `planScan()` 把刚写的
`.ProjectTask/project.json` 采纳进库，并把 `projectId` 返回给弹窗 ——
**即使目录在扫描根之外**（例如 `/tmp/...`）也会立刻出现在侧栏，
「发给 @pi」因此总能打开那个项目的 Chat。

### 4. 侧栏

「PROJECTS」标题右侧由 hover 才出现的小 `+` 换成常驻的
**`+ Add`／`+ 添加`** 按钮（`bg-accent-soft` 的强调样式），点开上面的弹窗。

## 验证

- `npx vitest run`：**248 passed**，其中
  - `tests/projectInit.test.ts`（15）：计划结构与冲突矩阵、key 推导、
    文件内容、提示词；
  - `tests/projectInitBackend.test.ts`（6，用内存 `tjs` 桩）：
    新建目录时 5 个文件全部创建、**不覆盖已存在文件**、
    已有 `.ProjectTask` 时拒绝、相对路径拒绝、已是 git 仓库时跳过 `git init`、
    `planProjectInit` 读盘报告 `folder-not-empty` + `key-taken`。
- **端到端（真实窗口，输入法切到英文后）**：`+ Add` → 填 `/tmp/proj-init-probe2`
  → 预览 → Create project → 磁盘上出现
  `.ProjectTask/project.json`、`README.md`、`AGENTS.MD`、`Stage/init.md`、
  `Snapshot/.gitkeep`，并完成了 `git init`；库里**立刻**多出
  `proj-init-probe2`（repo 指向 `/tmp/proj-init-probe2`）。探针已清理。
- 真实窗口（辅助功能驱动）：侧栏 `+ Add` 常驻；点开弹窗，输入 `/…` 后
  **WILL BE CREATED** 预览正好是
  `proj-init-probe/ ├── .ProjectTask/project.json ├── README.md ├── AGENTS.MD
  ├── Stage/init.md └── Snapshot/.gitkeep`；填入相对路径后出现阻塞冲突、
  「Create project」变灰 —— 即新加的 `relative-path` 校验在 UI 里生效。

## 已知边界 / 待办

- 弹窗只做**单个**项目；批量导入交给「项目文件夹」扫描（Stage 26）。
- 预览里的 `bytes` 字段为后续「文件大小提示」留着，目前 UI 未展示。
- 提示词模板硬编码在 `initPrompt()`；若要跟 `docs/for-agents.md` 完全同步，
  下一步可以改成读取该文档生成（当前内容按文档第 5 节清单写死，改动时两处要一起改）。
