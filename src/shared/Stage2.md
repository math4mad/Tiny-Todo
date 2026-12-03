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
