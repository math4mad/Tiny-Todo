# Stage 75 — Modern UI Refresh：可读字号、高对比度与现代视觉

关联设计：[`docs/superpowers/specs/2026-12-17-modern-ui-refresh-design.md`](../docs/superpowers/specs/2026-12-17-modern-ui-refresh-design.md)
关联提案：`tiny-todo://projects/tinytodo/proposals/proposal_7c706770ee15`
分支：`feat/modern-ui-refresh`（完成后经确认再合入 `main`）

## 需求

- 字号是第一优先级：当前 13px 基准与大量 10–11px 标签偏小，需要整体放大并可按需调整。
- 外观设置新增「高对比度」选项，在所有配色与明暗模式下强化文字、边框、悬停与焦点。
- 「新建」按钮与顶部后退 / 前进箭头需要一眼可见。
- 在此基础上做一轮更现代的视觉刷新，同时保留应用原本安静、列表优先的气质、快捷键、路由与数据行为。

## 实现

### 1. 语义字号阶梯 + 字号设置

- `src/index.css` 新增 `--font-scale` 与语义字号 token（`caption/label/meta/ui/body/title/heading/display`），全部通过 `calc(base * var(--font-scale))` 随字号设置缩放；`body` 默认基准从 13px 提升到 15px。
- 新增 `data-text-size='large' | 'xlarge'`（1.1× / 1.2×）；不缩放布局间距。
- 全仓机械迁移约 585 处 `text-[Npx]` 到语义 token；最小正文标签 12px，任务标题 16px，页标题 24px，元信息 13px。
- `uiSlice` 新增 `TextSize` / `TEXT_SIZES` / `setTextSize`；`App.tsx` 按设备级偏好恢复、持久化（`tiny.store` key `textSize`，浏览器 `localStorage` `todo.textSize`）并写入根节点 `data-text-size`。
- 外观设置新增「字号 / Text size」分段控件（默认 / 大 / 特大），补齐 en / zh 文案与搜索关键词。

### 2. 高对比度设置

- `uiSlice` 新增 `ContrastMode` / `CONTRAST_MODES` / `setContrast`；`App.tsx` 持久化（`contrast` / `todo.contrast`）并写根节点 `data-contrast`。
- `src/index.css` 新增 `:root[data-contrast='high']` 与 `:root.dark[data-contrast='high']` token 覆盖：近黑 / 近白主文字、更深的次级文字、更清晰的 `line` / `line-strong`、`hover` / `active`，以及 2px 实心焦点轮廓；High 覆盖位于所有调色板块之后、强调色强度之前，四套配色与明暗模式均生效。
- 清理 199 处根文字透明度工具类（`text-muted/xx`、`text-fg/xx` 等）以及 15 处强调/危险文字的透明度，改为完整语义 token，避免高对比度下文字被透明度削弱。
- 外观设置新增「对比度 / Contrast」分段控件（标准 / 高），补齐 en / zh 文案与搜索关键词。

### 3. 醒目的新建与前进 / 后退

- `Header`：「新建」从幽灵图标改为 accent 实心主按钮（Plus 图标 + 「新建 / New」标签，仍触发 `focusQuickAdd`）。
- 后退 / 前进：从低对比幽灵图标改为带边框、带轻微抬升阴影的分段组合控件；按钮 32px，启用态使用 `text-fg` 与 2.2 描边，禁用态仍有清晰可见的图标与边框，保留原有历史行为与 aria / title。
- `Sidebar`：底部「新建」改为全宽 accent 主按钮；收起态 rail 的 Plus 也改为主色方形按钮。
- 其他头部图标按钮保留为次级控件，并统一到 32px 点击热区。

### 4. 现代视觉刷新

- `@theme` 圆角整体上调（xs 8 / sm 10 / md 12 / lg 14 / xl 18 / 2xl 24），新增 `elev-card` / `elev-control` / `elev-float` 抬升工具类并调整 `panel-shadow`。
- 外壳：Header 62 → 72px，半透明背景 + 细分割；Sidebar 248 → 264px（收起 68px），导航行 36px、圆角胶囊选中态、18px 图标；Dock 改为更宽松的胶囊（40px 按钮、19px 图标、`elev-float`），DockAgent 入口同步放大。
- 列表与快速添加：QuickAdd 改为始终带边框 / 阴影的 48px 抬升输入框；TaskRow 改为 46px 最小高度的圆角卡片行（悬停描边、选中 accent 柔和底色、16px 标题、13px 元信息）；复选框 22px、标签与 Kbd 同步放大；列表容器 820px 宽。
- 看板：列宽 268 → 296px、圆角 2xl、柔和列底与 48px 列头；卡片圆角 xl + `elev-card`。
- 项目页签：高度 40 → 48px，图标 16px、更粗的滑动下划线（保留原有 `layoutId` 动效）。
- 通用组件：Button / Input / Textarea / Select / Dialog / Sheet / DropdownMenu / Popover（`lib/styles.ts`）/ EmptyState / Sidebar parts / Settings shared / 外观分段控件统一到新尺寸、圆角、边框、焦点环与文案层级。
- 尊重 `prefers-reduced-motion` 与应用内「减弱动效」设置，未新增夸张动效。

## 验证

- `npm test`：`check:size` 100 个文件全部 ≤ 400 行；64 个测试文件 / 622 个用例全部通过（新增 3 个 appearance 用例覆盖字号 token、高对比 token / 焦点钩子、状态与双语标签）。
- `npx tsc -b --pretty false`：通过。
- `npm run lint`：通过，仅保留两条既有 warning（`MemoEditor.tsx`、`MentionMenu.tsx`）。
- `npm run build`：通过；产物 CSS 中确认 `.text-caption … .text-display` 全部按 `var(--font-scale)` 生成。
- Edge headless（1440×900）+ CDP 实测：
  - 默认浅色 + 清透蓝：body 15px，标题 24px，New 按钮 36px 高、accent 底色；页面无横向溢出。
  - 海洋深色 + 高对比 + 特大：body 18px，标题 28.8px，New 按钮文字不溢出；`html.scrollWidth === clientWidth`。
  - 暖砂浅色 + 高对比：高对比边框、文字与控件清晰可辨。
  - 设置 → 外观：默认字号与特大字号下「字号 / 对比度」控件可见，对话框无横向溢出、内部可滚动；截图覆盖默认、深色高对比特大、暖砂高对比、外观设置默认 / 特大。
- 未做真机桌面窗口走查；合并前等待用户确认，确认后再将 `feat/modern-ui-refresh` 合入 `main`。
