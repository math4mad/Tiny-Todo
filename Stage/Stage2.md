# Todo App Stage 2

## ASk&Answer  human-agent

ask :  dsh4.1 flash 开发的  tinyjs  app tiny-todo 感觉很好。 我觉得可以扩展为 todo+Kanban +Shortcuts(urllink,project dir)   集成为一个小的os 。对此具体的typescirpt类型应该怎么扩展

---
answer: 你设想的“todo + Kanban + Shortcuts”小 OS，核心在于**统一的数据模型**与**可扩展的快捷方式类型**。在 TypeScript 中，建议围绕一个中心 `Task` 实体，用**判别联合（Discriminated Union）** 来区分普通任务与快捷方式，并用**泛型**让 Kanban 列配置保持类型安全。

以下是具体的类型扩展方案。

### 1. 核心任务与看板状态

Todo 和 Kanban 共享同一个实体，只是视图不同。用 `status` 作为看板列的依据，用 `kind` 区分任务是普通待办还是可执行的快捷方式。

```typescript
// 基础标识
type TaskId = string & { __brand: 'TaskId' };

// 看板列的状态键（可根据你的看板列自定义）
type TaskStatus = 'inbox' | 'todo' | 'doing' | 'done';

// 所有卡片的公共元数据
interface TaskBase {
  id: TaskId;
  title: string;
  status: TaskStatus;
  createdAt: number;
  updatedAt: number;
  tags?: string[];
  // 排序权重，供拖拽时使用
  order: number;
}

// 普通待办：只有文本和完成状态
interface PlainTodo extends TaskBase {
  kind: 'todo';
  completed: boolean;
  notes?: string;
}

// 快捷方式类型：区分 URL 链接与项目目录
interface UrlShortcut extends TaskBase {
  kind: 'shortcut-url';
  url: string;           // 可以配合模板字面量类型进一步约束协议
  favicon?: string;
}

interface ProjectDirShortcut extends TaskBase {
  kind: 'shortcut-dir';
  dirPath: string;       // tinyjs 后端可直接用 tjs 的 fs 打开
  openWith?: string;     // 可选：指定用哪个应用打开
}

// 判别联合：Todo 小 OS 中的“卡片”可以是待办，也可以是快捷方式
type TaskCard = PlainTodo | UrlShortcut | ProjectDirShortcut;
```

这样定义后，渲染卡片时只需 `switch (task.kind)`，TS 会自动收窄类型，访问 `task.url` 或 `task.dirPath` 时不会报错。

### 2. 看板列配置（泛型复用）

Kanban 的列不应该是硬编码的。利用泛型让列定义适配 `TaskCard`，同时保留 `status` 的字面量约束。

```typescript
interface KanbanColumn<T extends TaskCard> {
  id: TaskStatus;
  label: string;
  // 可选：过滤哪些 kind 的卡片能放进这一列（例如“快捷方式”列只放 shortcut）
  accepts?: (task: T) => boolean;
}

// 你的看板配置示例
const columns: KanbanColumn<TaskCard>[] = [
  { id: 'inbox', label: '收件箱' },
  { id: 'todo', label: '待办' },
  { id: 'doing', label: '进行中' },
  { id: 'done', label: '已完成', accepts: (t) => t.kind === 'todo' }, // 只有普通待办能进 done 列
];
```

如果后续想增加一种 `shortcut-command`（执行 shell 命令），只需扩展 `TaskCard` 联合类型，`columns` 的 `accepts` 逻辑可以根据需要调整，TS 会在未处理新 kind 的地方给出提示。

### 3. Shortcuts 的专用类型（执行层）

快捷方式不仅是数据，还涉及“触发”行为。建议把“数据定义”和“执行结果”分开。

```typescript
// 快捷方式执行时的统一返回
interface ShortcutResult {
  ok: boolean;
  message?: string;
  // 如果执行失败，附带可读的错误信息
  error?: string;
}

// 针对不同 shortcut 类型的执行函数签名（通过 kind 映射）
type ShortcutHandlerMap = {
  'shortcut-url': (task: UrlShortcut) => Promise<ShortcutResult>;
  'shortcut-dir': (task: ProjectDirShortcut) => Promise<ShortcutResult>;
};

// 前端或后端派发时使用
async function executeShortcut(
  card: UrlShortcut | ProjectDirShortcut,
  handlers: ShortcutHandlerMap
): Promise<ShortcutResult> {
  const handler = handlers[card.kind];
  return handler(card);
}
```

在 tinyjs 环境中，`shortcut-url` 的 handler 可以调用 `tiny.fetch` 或直接 `window.open`（取决于你在 webview 中的权限），`shortcut-dir` 的 handler 可以在后端用 `tjs.makeDir` / `tjs.open` 等系统调用打开文件夹。把 `ShortcutHandlerMap` 放在后端 `api` 层暴露给前端，类型上就能保证每种快捷方式都有对应的执行逻辑。

### 4. 应用状态与持久化

整个小 OS 的状态建议保持扁平，用 `Record` 索引任务，方便看板拖拽时快速更新。

```typescript
interface AppState {
  tasks: Record<TaskId, TaskCard>;
  // 当前视图模式：todo 列表视图或 kanban 视图
  view: 'todo' | 'kanban';
  // 当前激活的快捷方式（可选）
  activeShortcutId?: TaskId;
}
```

持久化时，`tiny.store` 或 `tjs:sqlite` 都可以存这个 `AppState` 的 JSON 序列化结果。注意 `TaskCard` 是纯数据，不含函数，因此可以直接 `JSON.stringify`。执行函数（handlers）留在代码里，不要放进 state。

### 5. 与 tinyjs 类型定义的衔接

tinyjs 项目自带 `types/tiny.d.ts` 和 `types/tjs.d.ts`。你的扩展类型应该放在独立的 `src/types/os.ts` 中，不要修改 tinyjs 生成的声明文件。前端调用后端时，用 `tiny.api.xxx()` 的返回类型来约束 `ShortcutResult`，这样前后端契约通过 TS 类型自动对齐。

如果你用的是 `tinyjs new --template react-ts` 或 `vanilla-ts` 脚手架，直接把上述 `types` 目录纳入 `tsconfig` 的 `include` 即可。后端 TypeScript 入口（`backend/main.ts`）通过 esbuild 打包，同样能引用这些类型做编译期检查。

**总结**：用 `TaskCard` 判别联合统一 Todo 与 Shortcut，用 `KanbanColumn<T>` 泛型保持看板配置的类型安全，用 `ShortcutHandlerMap` 按 `kind` 映射执行逻辑。这样你的 tiny-todo 就能在不牺牲类型安全的前提下，自然长成一个小 OS。

## Task

1. 根据对话提炼第二阶段的编程任务目标
2. 你在第二极端实现看板的功能
3. 预留ShortCut(浏览器连接， 文件夹路径， 书籍路径) 槽位， 将三个功能扩展为一个有dock栏的集成APP, 充分里利用TinyJS 包轻巧的优势， 集成功能， 又不会显得太臃肿，
4. 预留其他功能接入入口
5. 数据存储升级可调研
--  3,4,5 可以提建议和计划， 第二阶段不动

## Branch

工作在Stage2-Kaban分支上

---

# Stage 2 实施记录（Board + Dock 骨架）

分支：`Stage2-Kaban`

## 已完成（对应 Task 1、2、3 的槽位）

1. **任务目标提炼**：在保持"一个 `Task` 实体、多种视图"的前提下，把 todo 升级为
   "todo + 看板 + 集成 App（Dock）"，第二阶段只落地看板与 Dock 槽位，不做快捷方式执行。
2. **看板**
   - 数据层：`Task` 新增 `stage: 'inbox' | 'todo' | 'doing' | 'done'`（`src/shared/types.ts`）。
     它是纯数据字段，随 `todo.json` 一起同步；旧库读取时由 `normalizeTask` 推断
     （`status !== 'open'` → `done`，无项目且无日期 → `inbox`，否则 `todo`）。
   - 状态层：`libraryActions.taskStageChanged`、`taskCompletionToggled` 自动维护
     `stage ↔ status`（勾选完成 → `done`，取消完成 → `todo`）；
     `taskUpdated` 中给收件箱卡片排期/归档项目会自动离开 Inbox 列。
   - 选择器：`selectKanbanColumns`（受搜索过滤影响）产出四列卡片。
   - 组件：`src/components/KanbanBoard.tsx` —— 四列、原生 HTML5 拖放、
     Motion 进出场与 layout 动画、列内 "+" 快速建卡、复用 `TaskRow` 卡片。
   - 入口：侧栏"看板"、`⌘7`、Header 列表/看板切换按钮、原生菜单 View → Board。
   - 视图语义统一：`Inbox` 列表改为按 `stage === 'inbox'` 过滤，与看板一致。
3. **Dock 槽位**：`src/components/Dock.tsx` —— 悬浮程序坞，
   第一项"看板"已接通，其余四个槽位（链接 / 文件夹 / 书籍 / 更多）以 reserve 状态
   存在，点击给出"第三阶段接入"提示。数据模型侧已预留
   `ShortcutKind = 'url' | 'folder' | 'book'` 与 `ShortcutSlot`。

## Stage 3+ 计划（Task 3/4/5，本阶段不动）

### 3. Shortcut 实体（链接 / 文件夹 / 书籍）

```ts
// src/shared/types.ts —— 不塞进 Task，避免同步体积和视图噪声
export type ShortcutKind = 'url' | 'folder' | 'book'

export interface Shortcut {
  id: Id
  kind: ShortcutKind
  title: string
  /** 按 kind 收窄：url 用 https、folder 用绝对路径、book 用 epub/pdf 路径 */
  target: string
  /** 打开方式：默认/指定 app（backend 用 tjs.spawn('open', ...)） */
  openWith?: string
  icon?: string            // sf:xxx 或 emoji，与 tray 图标同源
  order: number
  createdAt: string
  updatedAt: string
  deletedAt: string | null
}
```

- `Library` 增加 `shortcuts: Shortcut[]`，`mergeLibraries` 走同一套 LWW 合并，版本号升到 2。
- 后端新增 `api.openShortcut({ kind, target, openWith })`：
  `url` → `tjs.spawn('open', [url])`；`folder` → `open -a Finder <path>`；
  `book` → 交给默认阅读器。全部返回 `{ ok, error? }`（对应 Stage2.md 里的 `ShortcutHandler` 思路）。
- Dock 槽位点击即"打开最近/收藏的快捷方式"，长按出列表；`+` 打开新建对话框，
  文件夹可选（后端已有 `app.dialogs.*`，需确认 tinyjs 版本的 openDialog 能力）。
- 安全：路径与 URL 只在后端使用，前端传字符串；`file://` 一律经 `tiny.fileURL()`。

### 4. 其他功能接入入口

- **视图注册表**：把 `ViewKind` 从联合类型改为 `{ id, labelKey, icon, render }` 的
  `VIEW_REGISTRY`，侧栏 / ⌘数字 / 原生菜单由注册表生成；新视图（日历、番茄钟、
  统计）只加一条记录。
- **Dock 项注册表**：`DockItem[]` 由同一个 registry 派生，`reserved: true` 表示
  未接线，避免现在这种硬编码。
- **后端 API 命名空间**：`api` 按域拆分（`storage.*`、`shell.*`、`shortcut.*`），
  tinyjs.json 的 `"api"` 白名单可按域收窄，未来第三方面板只能拿到显式开放的域。
- **插件槽（可选）**：`resources/plugins/*.json` 声明视图 manifest，
  页面按 manifest 渲染，保持零运行时依赖、仍是一个 ~6 MB 的包。

### 5. 存储升级调研

| 方案 | 优点 | 代价 |
| --- | --- | --- |
| 现状：单 JSON + iCloud 目录 | 天然跨设备、可读可备份、合并简单 | 全量重写、10k 条目后序列化开销明显 |
| 单 JSON + 分片（tasks/projects/shortcuts 各自文件） | 减少写放大，合并粒度更细 | iCloud 冲突文件变多，需处理 `todo 2.json` |
| `tjs:sqlite`（本机） + iCloud 导出快照 | 增删改查快、支持查询/FTS 搜索 | 失去"iCloud 即真相"，需自己做导出/导入与冲突合并；同步端要么保留 JSON 快照要么用 CloudKit |
| SQLite 作为缓存 + JSON 为权威 | 启动快、增量写只更新 JSON 中变动实体 | 两套代码路径，需一致性校验 |

建议：Stage 3 先做"分片 JSON + 单文件兼容读取"，同时把 `Library` 的读写抽象成
`StorageAdapter`（`load/save/watch`），为将来切到 SQLite 缓存留接口；真到 10k+
条目再做 sqlite 缓存层。所有变更保持 `normalizeLibrary` 作为唯一入口，
向后兼容旧文件。
