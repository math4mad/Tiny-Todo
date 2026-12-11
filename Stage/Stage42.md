# Stage 42 — 代码查看（只读）

关联：`tiny-todo://projects/tinytodo/tasks/task_c3cf227bbc10`（Add code Viewer）
决定：**只读**，不做编辑器；范围是「文件树 + 单文件」，两者都在后端有硬上限。
Diff 视图、内嵌预览、终端输出留作后续（见文末）。

## 1. 为什么

Stage 39/41 之后，卡片可以交给执行者（坐席或 agent）去做，做完自动进「待验收」。
但验收还得切到终端/编辑器看文件——工作流没闭环。Code 页把最后这一步搬回 app 里。

## 2. 后端（`backend/codeView.ts`）

两个入口，都只接受「仓库 + 相对路径」，从不接受绝对路径：

- `listRepoFiles(repo, home)` → `CodeTree`：广度优先遍历，**最多 4000 条**，
  目录优先排序；默认跳过 `.git` / `node_modules` / `dist` / `build` / `.next` /
  `.cache` / `coverage` / `.venv` / `__pycache__` / `.idea` / `.DS_Store`
  （`CODE_IGNORED_DIRS`）。远程仓库直接拒绝：没有工作树可读。
- `readRepoFile(repo, rel, home)` → `CodeFile`：文本，**最多 400 KB**；
  前 8 KB 里出现 NUL 判定为二进制（只报不读）；带 `language` 提示。

两条路径规则各自挡住一类越界：

1. `normalizeRel()` 归一化 `./`、`//`、反斜杠，遇到 `..`、绝对路径、`C:\` 直接拒绝；
2. `safeJoin()` 再用 `tjs.realPath` 把文件和根目录都解析成真实路径，确认前缀——
   这是唯一能挡住「指向目录外的符号链接」的检查（纯字符串检查看不见它）。

## 3. 接线

- tiny API：`project:files`、`project:file`（`backend/api/projects.ts`）
- 网页端：`/api/project/files`、`/api/project/file` 走同一份实现，
  和 docs/git/image 一样要求仓库已在库里登记（`isKnownRepo`）
- `McpOptions.project` 增加 `files` / `file`，由 `mcpService` 注入（那里才有 `paths.home`）
- 前端取数：`src/lib/projectApi.ts`（网页）/ `call()`（桌面），统一在
  `src/hooks/useProjectCode.ts`：树按仓库缓存，文件按点击取；两个 effect 各自
  async + 取消守卫，loading 由「该 key 无缓存」派生（和 Stage 40 的 lint 约定一致）

## 4. 界面

- 新的项目页签 **代码**（`ProjectTab` 增加 `'code'`，`PROJECT_TABS` 同步）
- `CodeView`：左侧文件树（目录可折叠，缩进按深度，选中高亮），右侧单文件
  ——行号栏 + `<pre>`，头部显示路径、语言、大小、行数、复制路径
- 空态/错误态：未连本地目录、读取中、二进制文件、超长截断、路径越界各有文案
- 只读：没有保存、没有编辑，改代码仍然是执行者的事

## 5. 验证

- `tests/codeView.test.ts`（11）：用 node fs 顶替 `tjs` 真读真遍历——
  `normalizeRel` 的越界拒绝、语言映射、目录优先与忽略目录、远程仓库拒绝、
  文件缺失、400 KB 截断、二进制识别、`..`/绝对路径/**指向目录外的符号链接**、
  目录当文件读
- 真浏览器验收（静态托管 build + 一个只读 `/api` harness）：代码页渲染 363 个
  文件、点开 `backend/codeView.ts` 显示行号与内容、折叠 `backend` 后子项消失
- 期间发现并修掉一个真 bug：`fetchProjectFile` 把 repo 参数重复拼进 url
  （`…?rel=x?kind=…`），网页端读文件必然失败——桌面端走 `call()` 所以没暴露

## 6. 修正：树看起来"文件不在文件夹里"

反馈：`Stage` 文件夹展开后 `Stage*.md` 看着不在文件夹里。两个原因叠在一起：

1. **顺序是广度优先**：`listRepoFiles` 把根目录的条目全部排完才轮到子目录，于是
   `Stage` 的 41 个 md 出现在别的目录的子项之后、离父节点好几屏 —— 自然"不在文件夹里"。
   现在改成**深度优先**：目录后面紧跟它自己的条目；另外加了 `CODE_MAX_DEPTH`（12）
   和"已访问真实路径"集合，符号链接绕回自己时不会无限递归。
2. **缩进不足以表达层级**：每级只有 12px，而目录行光是"箭头 + 图标 + 间距"就占 36px，
   所以子项图标落在父项标签的**左边**，看起来是同级。现在每级 22px（子项图标比父项
   标签再右 4px，实测 rect：父标签 294、子图标 298、子标签 318），并改为**默认折叠**
   —— 打开 `Stage` 时它的 md 就在紧下方。

## 7. 还没做

1. **Diff 优先**：验收真正需要的是「这次改了哪里」。需要 git 侧提供
   `git diff <task.commit>` 的补丁，再加一个 unified-diff 视图。
2. **任务详情内嵌**：现在只能从项目页进入；从待验收卡片直接打开「本次改动的文件」
   才是闭环。
3. 语法高亮：目前是等宽纯文本（不引第三方编辑器，不 eval），高亮需要自写安全
   tokenizer。
