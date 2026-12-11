# Stage 43 — 代码高亮与「本次改动」diff

关联：`tiny-todo://projects/tinytodo/tasks/task_fc2f65d9c5f3`（实现）
调研：`tiny-todo://projects/tinytodo/tasks/task_00d54a5d7fe4` 的置顶备忘录
决定：**CodeMirror 6（只读）+ `@codemirror/merge`**，懒加载；diff 数据来自 **git**，不是 jsdiff。

## 1. 为什么是 CodeMirror（实测数字）

| 方案 | raw | gzip |
|---|---|---|
| CodeMirror 只读 + MergeView（本次采用） | 559 KB | **193 KB** |
| Monaco editor + diff | 2.81 MB | 724 KB |
| Monaco `editor.worker` | 346 KB | 102 KB |
| Monaco `ts.worker` | 7.08 MB | 1.55 MB |

app 原来的 dist JS 是 1.48 MB raw / 446 KB gzip。实测产物：CodeMirror 落在
**独立的 `cm-*.js` chunk（333 KB raw / 110 KB gzip）**，初始 `index-*.js` 体积没变
（1455 KB，前后差 5 KB），语言语法各自再拆成 20–80 KB 的小 chunk。

## 2. 只读视图（`src/components/code/`）

- `cm.ts`：主题**从 CSS 变量生成**（`--fg/--bg/--muted/--accent-soft`），所以跟随
  app 的明暗切换，不需要第二套调色板；语法高亮用 CodeMirror 自带的
  `defaultHighlightStyle` + 少量 `EditorView.theme` 覆盖（关键字/字符串/注释/类型），
  不额外引主题包。语言 grammar **按扩展名动态 import**（ts/tsx/js/jsx/md/json/
  css/html/python/yaml），未知扩展即纯文本。
- `CodePane.tsx`（默认导出，供 `React.lazy`）：挂载 `EditorView`，
  `EditorState.readOnly` + `EditorView.editable(false)`，文件变化时重建。
- `CodeView` 里原来的手写行号 + `<pre>` 换成懒加载的 `CodePane`；
  二进制/空文件/超长截断仍然走原来的提示分支。

## 3. 改动 diff

后端（`backend/git.ts`）：

- `gitFileDiff(repo, rel, hash, cacheDir, home)` → `CodeDiff`：
  `git cat-file -s` 先取大小（**超过 2 MB 根本不读**），再用 `git show <hash>:<rel>`
  与 `git show <hash>^:<rel>` 取两版字节；`hash^` 解析失败（根提交）或对象不存在
  → 该侧为 `null`，于是「新增」「删除」天然区分。
- 路径复用 `normalizeRepoPath`（`..`、绝对路径、盘符一律拒绝），两版都按
  400 KB / NUL 二进制规则处理，与代码页一致。
- 接线：tiny API `project:fileDiff`；网页端 `/api/project/file/diff`、
  `/api/project/git/commit`（和 files/file 一样要求仓库已登记）；`McpOptions.project`
  增加 `fileDiff` / `commit`。

前端：

- `TaskDiffDialog`：任务卡片 →「查看改动」。左边是本次提交的文件列表
  （A/M/D 字母 + 每个文件的增删行数，按改动量排序，默认选改动最大的），
  右边是选中文件的 `CodeDiffPane`。数据来自 `git:commit`（桌面）或
  `/api/project/git/commit`（网页）。
- `CodeDiffPane`（懒加载）：`MergeView`，`collapseUnchanged: {margin:3,minSize:6}`
  折叠未变区块，`highlightChanges` 标出改动的字符。
- 入口两处：提交 sha 输入框旁的按钮（任何有 commit 的卡都能看），以及待验收横幅
  里的「查看改动」（复核时不用先去 Git 页）。

## 4. 验证

- 真 git 后端（`tjs run` 直接跑 `gitFileDiff`）：本次提交的两版文件读出、
  历史里「新增」文件 before 为 null、二进制 png 两侧都判 binary、
  不存在路径返回 `is not part of <hash>`。
- 真浏览器（静态 build + 只读 `/api` harness，harness 用真 git 应答）：
  代码页渲染 CodeMirror（行号 + 折叠 + 高亮）；任务详情 →「查看改动」→
  弹出 5 个文件的列表 → 选中 `backend/codeView.ts` → 左右两栏 diff，
  未变区块显示「11 unchanged lines / 120 unchanged lines」，改动行红/绿 +
  行内字符标记。
- `tsc -b`、`tsc -p backend`、`oxlint`（0 warning）、`vitest` 337、`build`、
  `smoke:backend` 全绿；diff 弹窗头部与关闭按钮不再重叠。

## 5. 还没做

1. **只读 diff 的 accept/reject**：`@codemirror/merge` 支持 chunk 级操作，但我们是
   只读验收，不做回写。
2. **工作区 diff**（未提交改动 / 相对 HEAD）：现在只按「某个 commit」看；
   加 `git diff --no-index` 或 `git status` 版本即可。
3. **rename 的旧路径**：重命名的文件 after 有内容、before 为空（当作新增）；
   要显示真实 rename diff，需要从 `--name-status` 里带上旧路径。
