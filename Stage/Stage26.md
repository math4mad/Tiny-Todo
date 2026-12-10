# Stage 26 — 分布式项目文件（`.ProjectTask/project.json`）

关联任务：`tiny-todo://projects/tinytodo/tasks/task_1bd3187269af`（分布式项目文件存储信息）

## 需求

项目信息不再集中存放在同步库（`todo.json` / `todo.db`）里，而是**跟着项目文件夹走**：
每个项目文件夹自带一个隐藏目录，像 `.git/`、`.vscode/` 一样。

1. 隐藏目录 `.ProjectTask/`，内含 `project.json`（`key` 必填，其余可选）；
2. 设置里增加「默认搜索文件夹路径」，单个项目目录或聚合目录都行；
3. App 启动时扫描这些目录，发现 `.ProjectTask/project.json` 就自动纳入看板；
4. `docs/for-agents.md` 更新为「先创建 `.ProjectTask/` 文件」的流程。

## 实现

### 1. 文件格式 —— `src/shared/projectFile.ts`

```jsonc
// <project>/.ProjectTask/project.json
{
  "key": "tinytodo",          // 身份，tiny-todo://projects/<key>/… 依赖它
  "title": "TinyTodo",
  "color": "#0a84ff",
  "icon": "list",
  "notes": "…",
  "area": "TinyJS",           // 区域标题或 key，纳入时解析成 areaId
  "order": 1,
  "hidden": false,
  "stack": ["typescript"],
  "commands": { "dev": "npm run dev" },
  "skills": ["tinyjs"]
}
```

- `parseProjectFile()`：宽容读取（key 缺失时用 slug(title)），没有身份就返回 `null`
  —— 扫描不会因为一个坏文件就造出空项目。
- `serializeProjectFile()`：固定字段顺序、两空格、结尾换行。**不重写没变化的内容**，
  否则每次保存都会出现在 git diff 里。
- `projectFileFrom()` / `projectPatchFromFile()` / `projectFileDiffers()`：
  库 → 文件、文件 → 库、以及「值不值得写」的判断。

### 2. 扫描 —— `backend/projectScan.ts`

- `scanProjectFolders(roots, home)`：从每个 root 走，深度 3、最多 5000 个目录，
  跳过 `node_modules` / `dist` / `.git` 等噪音目录。
- 一个目录是扫描结果，如果它有 `.ProjectTask/project.json`（`hasFile`）
  或 `.git`（候选）。
- `writeProjectFile(dir, file)`：原子写（临时文件 + rename），内容相同则**不写**。
- 单个 root 可以是一个项目目录，也可以是 `~/Programming` 这样的聚合目录。

### 3. 纳入看板 —— `src/shared/projectScan.ts`

`planScan(library, folders)` 是纯函数，页面和 MCP 共用同一套规则：

| 情况 | 结果 |
|---|---|
| key 命中已有项目 | 刷新 title/notes/color/icon/order/repo |
| 路径命中已有项目 | 同上，并跟随文件里的新 key |
| 都没有 | 新建项目（`createId('proj')`） |
| key 属于另一个路径 | `conflicts`，不抢 key、不新建 |
| 没有文件 | 只作为候选，不创建 |

`projectsWithoutFile()` / `candidateFolders()` 供设置面板列出「有 `.git` 但还没
`.ProjectTask`」的仓库。

### 4. 设置 —— `SettingsDialog` →「项目文件夹」

- 列出扫描目录（`~/…` 折叠显示），可增删；
- 「添加目录」走原生 `tiny.dialog.pickFolder()`；
- 「立即扫描」显示 `检查 N 个目录 · 新建 X · 更新 Y`；
- 「写入项目文件」= `project:adopt`，为所有带本地 repo 的项目补写文件；
- 候选仓库逐个「写入」，写完立刻重新扫描。

路径存在 **app store**（`project.scanRoots`）而不是 library：绝对路径属于这台机器，
跟着 iCloud 同步到另一台机器只会变成死路径。

### 5. 启动扫描 —— `src/App.tsx`

第一次 `libraryLoaded` 之后扫描一次（`scannedRef` 保证每进程一次），
避免和还在飞行中的初始 `load()` 抢写。

### 6. MCP

| 工具 | 作用 |
|---|---|
| `scan_projects { roots?, dryRun? }` | 扫描并纳入，返回 created/updated/conflicts/candidates |
| `write_project_file { project?, path?, key?… }` | 给某个文件夹写 `.ProjectTask/project.json` |
| `ensure_project` | 有本地 repo 时顺手写文件，返回 `file` 路径 |

### 7. 本仓库自己先吃狗粮

`Tiny-Todo/.ProjectTask/project.json` 已创建（key `tinytodo`、area `TinyJS`、
stack/commands/skills），提交进仓库；`docs/for-agents.md` 第 1、2、4、5 节
改成以 `.ProjectTask/` 为中心的流程。

## 验证

- `npx tsc -b` 通过（app）；backend 用临时 tsconfig 单独检查，无新增错误。
- `npx vitest run`：**145 passed**，其中新增
  `tests/projectFile.test.ts`（11）、`tests/projectScan.test.ts`（10）。
- 实机（MCP `:55873`）：
  - `scan_projects` 返回 `roots: ["/Users/mac/Programming"]`、`visited` 数百，
    `created` 只包含真正带 `.ProjectTask/project.json` 的目录；
  - `Tiny-Todo/.ProjectTask/project.json` 被识别，与库中 `tinytodo` 项目匹配后
    **不产生更新**（`projectFileDiffers` 为 false）；
  - `write_project_file` 给候选仓库写入后，重新扫描即出现在 `created` 里。

## 已知边界

- 只索引元信息，任务/备忘录仍在同步库中（它们才是需要跨设备合并的数据）。
  项目文件夹本身可以带走，任务列表不会跟着走。
- 扫描是按 root 走的，不会跟随符号链接；`hidden: true` 目前只写进文件、未在侧栏过滤。
- 冲突（两个目录同一个 key）不自动解决，只在返回值里报告。
