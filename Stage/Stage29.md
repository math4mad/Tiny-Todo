# Stage 29 — 置顶 / 侧栏折叠 / 文档弹窗 / 预制标签

关联任务：`tiny-todo://projects/tinytodo/tasks/task_1b4f86e3faa3`

## 需求（5 项）

1. board 内 task 项置顶；
2. sidebar 标签折叠；
3. 项目区与 Todo 区交换位置，Todo 区默认折叠；
4. 项目主页的「概览」与「阶段」md 文档改为弹窗显示；
5. 预制几组标签（Research / FixBug …），可用 emoji 美化，切换语言时一起切换。

## 实现

### 1. 置顶 —— `Task.pinned`

- `Task.pinned: boolean`（`normalizeTask` 默认 `false`，`makeTask` 默认 `false`）。
- `sortByOrder()`（`store/selectors/views.ts`）改为 **先 pinned、再 order、再 createdAt**。
  这是所有列表和 board 列共用的唯一排序函数，所以「置顶」在列表、项目板、
  跨项目板里表现一致，不会出现「列表置顶了、看板没置顶」。
- UI：任务行右键菜单新增「置顶 / 取消置顶」；行标题后出现小图钉；
  `TaskDetail` 里也能看到（同一 `pinned` 字段）。
- 置顶是普通字段更新，同步/合并/撤销都走既有通道。

### 2. / 3. 侧栏顺序与折叠

- `SectionHeader` 支持 `collapsed` + `onToggle`（点击标题折叠，带旋转箭头）。
- 顺序：**Areas → 项目 → Todo（视图）→ 标签 → 已挂起**，即 Todo 区移到项目区下面。
- **Todo 区默认折叠**（`todoCollapsed = true`）；收起态只显示「待办」标题。
- 标签区可折叠，默认展开（`tagsCollapsed = false`），长标签列表不再把 footer 挤下去。
- 折叠态是组件内状态，不写进库（每个窗口各自的界面偏好，换设备没有意义）。
- 侧栏切成 rail（64px）时，视图图标仍固定在顶部，方便窄条操作。

### 4. 文档弹窗

- 新增 `DocDialog`（`ProjectDocPanels.tsx`）：`max-h-[min(86vh,820px)]`，
  正文独立滚动，标题 = 文档标题（`README` / `AGENTS.md` / `Stage7 — …`），
  副标题 = 文件名。
- 概览：`README` / `AGENTS.md` 从「内嵌全文 + 折叠」改为**卡片**（标题、文件名、
  大小、打开），点开是弹窗。页面不再被一整屏文档把下面的内容顶走。
- 阶段：`StageRow` 点击直接开弹窗（原来是行内展开），列表本身保持紧凑。
- 上限：概览 200 KB、阶段 200 KB（原内嵌是 20 KB / 40 KB），因为弹窗有独立滚动。

### 5. 预制标签 —— `src/lib/tagPresets.ts`

| preset | emoji | 英文 | 中文 |
|---|---|---|---|
| research | 💻 | Research | 调研 |
| fixbug | 🔥 | Fix-Bug | 修复 Bug |
| feature | ✨ | Feature | 新功能 |
| refactor | ♻️ | Refactor | 重构 |
| docs | 📄 | Docs | 文档 |
| perf | ⚡ | Performance | 性能 |
| test | ✅ | Test | 测试 |
| design | 🎨 | Design | 设计 |

- `Tag.preset`: 预设标签带一个稳定的 preset key，用户自建标签为 `null`。
- 首次加载 `library.tagsSeededAt == null` 时由 `tagsSeeded` reducer 落下一组；
  固定 id（`tag_preset_<preset>`），两台设备生成同一批 id，合并不会翻倍。
- **语言切换**：`presetTagRelabels(tags, t)` 只对自己带 `preset` 的标签重写
  `title`（`🔬 调研` ↔ `🔬 Research`），App 里一个 effect 监听语言并派发
  `tagUpdated`；用户自建标签永远不动。
- **不重复 + 收养**：落种子时用 `tagKey()` 比较已有标题（去掉 emoji、忽略大小写），
  库里已经有 `Research` 就不再生成 `💻 Research`；同时 `presetTagAdoptions()`
  把**手建的同名标签**（`Research`、`♨️Fix-Bug`、`调研`）识别出来，直接给它加上
  `preset` 键 —— 于是它会被本地化（`💻 Research` ↔ `💻 调研`），而 tag id 和
  引用它的任务都不变。已经有一个真正的预设标签占着这个 preset 时不再收养，
  避免两个标签抢同一个 preset。

## 验证

- `npx tsc -b`、backend tsc、`npm run build`、`npm run test` 全绿。
- `npx vitest run`：**184 passed**，新增 `tests/pinAndTags.test.ts`（14 个）：
  置顶排序（含 pinned 内部相对顺序、不修改入参）、预置标签生成与本地化、
  已有同名标签跳过、收养手建标签（含中文标签、不抢已被占用的 preset）、
  只重标 preset 标签、`normalizeLibrary` 保留 `pinned`/`preset`。
- `vitest.config.ts` 增加 `@ → src` 别名，测试可以直接导入用别名写的前端模块。
- 实机：重启后库中出现 8 个 `tag_preset_*` 标签（💻 Research … 🎨 Design）且
  `tagsSeededAt` 已写入；原有 17 个自建标签保持不变。
- 追加（用户要求把 `💻Research` / `🔥Fix-Bug` 作为预制标签）：预置改为 💻 / 🔥，
  英文标签 `Fix-Bug`；本机把两个重复的种子标签墓碑掉，`Research` 与 `♨️Fix-Bug`
  被收养 → 变成 `💻 Research` / `🔥 Fix-Bug`（`preset` 已写入，任务引用不变）。

## 已知边界

- 置顶只在「同一次排序」内生效：已完成的列、Logbook 同样适用。
- 折叠状态不持久化（重启回到默认：Todo 收起、标签展开）。
- 语言切换只重标预置标签；自建标签（包括历史上手动建的 `Research`）保持原样。
