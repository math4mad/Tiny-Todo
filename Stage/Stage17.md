## Stage 17 — 多设备兼容：侧栏可折叠 + 详情弹窗 + 切页自动关闭

任务详情原来是右侧常驻 `360px` 面板，叠加 `248px` 侧栏：在 13"（1280/1440）、
14" 这类窄逻辑宽度下，主列表被挤到很窄；一旦窗口再小，内容和面板互相争横向空间，
M 系列 MacBook 上表现为显示不全。此外 `setView` 只清了 `selectedTaskId`，没重置
`detailOpen`——"打开详情后切到别的侧边栏页，详情不消失"是一个真实的状态缺陷。

这一阶段做三件事：**把侧栏改成可折叠的图标栏**、**把详情从常驻列改成模态弹窗**、
**修掉切页不关详情的逻辑**，并在真实 Safari 里按多档窗口尺寸回归。

## 要求

1. 兼容性测试：覆盖 13.3" / 13.6" / 14" / 15" MacBook 逻辑分辨率，验证任务详情完整显示；
2. 定位显示异常与截断，并复现"切侧边栏后详情未自动消失"；
3. 侧栏可折叠/收回释放横向空间；详情改为弹窗；切页自动关闭详情；
4. 回归验证各尺寸下详情完整、交互符合预期。

## 实现

### 切页关闭详情（`store/uiSlice.ts`）

`setView` 现在在清空 `selectedTaskId / selectedSkillId / selectedCommit / memoId`
之外，同步 `state.detailOpen = false`。所有侧栏导航、菜单"视图"、`tiny-todo://`
链接切页都走这个 reducer，因此"离开当前页"与"关闭详情"是同一个动作。链接打开
任务时是 `setView → selectTask → setDetailOpen(true)`，顺序上不会被误关。

### 详情改为模态弹窗（`components/TaskDetail.tsx`）

`motion.aside`（宽度 0→360 动画）替换为项目已有的 `Dialog + DialogContent`：

- `open={detailOpen && Boolean(task)}`，`onOpenChange(false)` 时 `setDetailOpen(false)`；
- 面板 `w-[min(94vw,560px)] max-h-[86vh]`，内部 `overflow-y-auto`：窄屏限宽、矮屏
  滚动，内容不再被视口截断；
- 头部（待办 / 复制 / 删除 / 关闭）与正文各区块保持不变；Esc、点遮罩、点空白均关闭。

### 布局解耦（`src/App.tsx`）

右侧列只保留 `CommitDetail`（选中提交时）；`TaskDetail` 提升为根级浮层，
与列布局无关。主列表在任何窗口宽度下都独占剩余宽度。

### 侧栏折叠（`components/Sidebar.tsx`）

- 新增本地 `rail` 状态：展开 `248px` ↔ 收起 `64px`，`transition-[width] duration-200`；
- 收起态渲染 `RailButton`（图标 + `title`/`aria-label`），只保留主视图导航；
  领域/项目/标签等文字区隐藏，底部保留"新建/设置"图标；
- 顶部 `ChevronLeft/Right` 收放，新增 i18n `sidebar.collapseSidebar / expandSidebar`
  （中英，`src/i18n/translations.ts`）。

## 验证

### 构建与静态检查

- `npm run lint`：0 errors（37 条既有 warning）。
- `npm run build`：成功（`tsc -b` + `vite build`）。

### 真机 Safari 多分辨率回归

本机未安装 `safari-mcp`，改用内置 computer-use 驱动真实 Safari（`127.0.0.1:5173`），
用 AppleScript 精确设置窗口 bounds，逐档截图 + 可访问性树核对：

| 目标尺寸 | 实际窗口 bounds | 任务详情弹窗 | 基准页 |
|---|---|---|---|
| 应用默认 1180×760（比 13" 更窄，下限） | 0,34,1180,794 | 居中、内容完整、内部滚动 | 侧栏+列表+Dock 完整，无横向溢出 |
| 13.3" 1280×800 | 0,34,1280,834 | 限宽居中、滚动正常 | 正常 |
| 13.6" 1470×956 | 0,34,1470,990 | 工作区+备忘录全部可见 | 正常 |
| 14" 1512×982 | 0,34,1512,1016 | 完整 | 正常 |
| 15" 1712×1112 | 宽度 1712 达成（高度受屏幕内容区限制 ≈985） | 仍居中、`max-h-86vh` 内部滚动 | 正常 |

- **侧栏折叠**：1180/1280 下"收起"变 64px 图标 rail，主区占满；"展开"恢复 248px。
- **切页自动关闭**：模态下点侧栏区域（遮罩）详情即关闭；随后点"收件箱"正常切页，
  无详情残留。
- **转场**：Esc 关闭、点遮罩关闭均生效。

### 限制

- Safari 未开启 "Allow JavaScript from Apple Events"，无法读取 `scrollWidth/innerWidth`
  精确数值，结论以真实截图 + 可访问性树为准；
- 15" 的 1112 逻辑高度无法在本机（内容区 ~985）完全还原，宽度 1712 已覆盖，弹窗
  高度自适应并内部滚动，等效成立；
- 物理 13.3/13.6/14/15 真机矩阵仍需在对应设备上各跑一次。

## 没做的

- 非模态（背景可点，单击侧栏"切页 + 关闭"一步完成）：会破坏模态的焦点/遮罩语义，
  本次保持模态，按需再评估；
- 右侧抽屉（side sheet）形态：与当前居中弹窗二选一，暂不做；
- Playwright 视口回归脚本：当前用 computer-use 手动矩阵，脚本化可作为后续 CI 补充。
