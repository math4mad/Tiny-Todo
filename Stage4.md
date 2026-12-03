# Todo App Stage 4 — Memo

Branch: `Stage4-memo`

## 目标

现在 todo item 有了唯一标识， 可以为每个item添加多条备忘录，可以从todo item 跳转到备忘录，备忘录也可以跳回到item条目。现在的详情比较简陋，备忘录用md编辑器 参照 <https://github.com/tarwin/tinyjs-nib>

## 数据模型

Library 里新增一个与任务平级的实体（`src/shared/types.ts`，`LIBRARY_VERSION = 2`）：

```ts
interface Memo {
  id: Id
  taskId: Id | null      // 挂在哪个 todo 上；null = 游离笔记
  title: string
  body: string           // markdown 源文
  pinned: boolean
  order: number
  createdAt: string
  updatedAt: string
  deletedAt: string | null
}
```

- `memos: Memo[]` 与 tasks/projects/areas/tags 一起写进同一个 `todo.json`，
  因此天然获得现有的 iCloud 同步：`normalizeMemo` 兜底旧字段，
  `mergeList` 按 `updatedAt` 逐 memo LWW 合并，删除留 60 天墓碑。
- 一个任务可以有任意多条 memo；`taskId` 可为空，任务被删后 memo 不会跟着消失
  （可以在 MCP 里重新挂到别的任务）。
- 删除任务不会级联删除 memo；复制任务（Duplicate）会复制它的全部 memo。
- Redux：`memosAdapter` + `memoCreated / memoUpdated / memoDeleted / memoRestored`；
  `selectLibrary` 带上 `memos`，页面保存链路无需改动。

## 详情面板

`TaskDetail` 在「备注」和「清单」之间新增 **Memos** 段：

- 标题行显示数量（`2 条备忘录`）和「新建备忘录」；
- 每条一行：标题（空则「未命名备忘录」）+ 两行纯文本摘要 + 更新时间 + 置顶标记；
- 空状态是一个虚线按钮，点击即新建并直接进入编辑器；
- 点击任意一行 → `uiActions.openMemo(id)`。

## Markdown 编辑器

`src/components/MemoEditor.tsx`，打开时占满原来的列表+详情区域（Dock 仍在）：

- **布局**：`编辑 / 分栏 / 预览` 三种模式（⌘E 循环，选择记在 localStorage），
  分栏为左源码右预览；标题是独立的单行输入。
- **工具栏**：加粗、斜体、删除线、标题、无序/有序/任务列表、行内代码、引用、
  链接、分隔线；全部作用于选区，列表按行加/去前缀（再点一次取消）。
- **快捷键**：⌘B / ⌘I / ⌘K 包裹选区，Tab 插入缩进。
- **Markdown**：`markdown-it`（`html: false`、`linkify`、`breaks`），
  `src/lib/markdown.ts` 里补了任务列表插件（`- [x]` → 复选框）并把链接改成
  `target=_blank`，预览里点链接走 `tinyjs` 的 `shell.open` 在系统浏览器打开。
- **自动保存**：400ms debounce 写入 Redux（`memoUpdated`），关编辑器时再 flush
  一次；远端（另一台 Mac / MCP）写入时，编辑器在本地没有未保存改动的情况下
  自动接受新内容。
- **顶栏**：返回待办（回到详情并选中该任务，必要时切到任务所属项目）、
  置顶、复制链接、删除（Toast 可撤销）、打开待办。
- **底栏**：Markdown 提示、更新时间、字数（中文按字符，英文按词）。

预览排版是 `src/index.css` 里的 `.memo-prose`：标题、列表、复选框、代码块、
引用、表格和图片都跟应用的字体/颜色 token 对齐，深色模式自动适配。

## 双向跳转

- 页面内：详情 → memo 行 → 编辑器；编辑器「返回待办 / 打开待办」→ 详情。
- `Esc` 在编辑器里先关编辑器，不会顺手把任务取消选中。
- 深链接（`src/shared/uri.ts`）：

  ```
  tiny-todo://memos/<memo-id>
  tiny-todo://projects/<key>/tasks/<task-id>/memos/<memo-id>
  tiny-todo://tasks/<task-id>/memos/<memo-id>
  ```

  `App` 收到 `open:uri` 后找到 memo：先按 `taskId` 切项目、选中任务，再打开
  编辑器；`tiny-todo://memos/...` 不在任何项目里也能打开。编辑器「复制链接」
  写的是最短的 `tiny-todo://memos/<id>`。

## MCP

新增工具（`backend/mcp.ts`）：

| 工具 | 说明 |
| --- | --- |
| `list_memos` | 按 task（id 或链接）/ project / query 过滤，默认 50 条 |
| `get_memo` | 单条完整内容 + 附件任务 + URI |
| `create_memo` | `task` 必填（id 或链接），`title` / `body` / `pinned` |
| `update_memo` | 改 `title` / `body` / `pinned`；`task: null` 解绑，字符串则重新挂载 |
| `delete_memo` | 软删除（墓碑同步） |

- `presentTask` 增加 `memoCount`，Agent 看任务时就知道有没有备忘录。
- 资源支持 `memoUri`：`resources/read` 接受 `tiny-todo://memos/<id>`（以及
  `todo://` 前缀），`resources/templates/list` 声明 memo 与嵌套模板。
- `initialize` 的 instructions 提到 memo 工具。
- 写入仍走 `McpStore.write`：合并磁盘 → 原子写 → `sync:remote` 推给页面，
  所以 Agent 改 memo 时窗口里的编辑器会实时更新（已实测）。

## 验证记录

- `npm run build`、`npx tsc -p backend` 均通过；`oxlint` 无新增告警。
- `tinyjs dev` 中：详情面板出现 Memos 段；「新建备忘录」创建并打开编辑器；
  分栏预览正确渲染标题、任务列表复选框、引用、代码块和表格（截图为证）。
- MCP `update_memo` 写入标题 + Markdown 正文后，窗口里的编辑器在 1 秒内
  自动更新，标题、预览和底部字数同步变化。
- MCP `delete_memo` 删除后 memo 从详情面板消失，`todo.json` 里保留墓碑。
- 数据文件实际结构：`{ version: 2, tasks, memos, projects, areas, tags }`。

## 已知边界 / 下一步

- 备忘录目前只能从任务详情进入，没有全局「所有备忘录」视图；可以在 Dock 或
  侧栏加一个入口（按项目/标签聚合）。
- 预览是只读的，点击复选框不会回写 markdown；需要的话可以把 checkbox 的
  `data-line` 映射回源文做双向勾选。
- 图片只支持外链，还没有把图片拖进 memo 存到 `resources/` 或 iCloud 的流程。
- `memoUri` 复制的是最短形式；嵌套链接可以解析但编辑器暂不复制它。
