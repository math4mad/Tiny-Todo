# Add theme

Now I think should add  theme

## 要求

1. <https://ui.shadcn.com/docs，将文档提到的skill添加到skil-route> 里，使用skill 完成任务
2. 明暗各两套主题
3. work at stage-8-add-theme

## 调研报告

针对 <https://ui.shadcn.com> 的 AI elements部分的组件进行调研,所以tailwindcss为基础的UI 模板有无类似的工作可做对比，留作备用。 写出调研报告

---

## 实现（已完成）

| 层 | 文件 | 做什么 |
| --- | --- | --- |
| 令牌 | `src/index.css` | 4 套色板全改 OKLCH：`:root[data-palette='violet' | 'sand']`（浅）+`:root.dark[data-palette=…]`（深）；新增`--accent-fg` 并在 `@theme inline` 注册 `--color-accent-fg` |
| 状态 | `src/store/uiSlice.ts` | `PaletteId = 'violet' | 'sand'`、`palette`字段、`setPalette`；与`theme`（system/light/dark）正交 |
| 挂载 | `src/App.tsx` | `document.documentElement.dataset.palette`；恢复/持久化带 ready 闸门（否则首帧会用默认值覆盖存档）；顺手修掉 `tiny.theme.get()` 的明暗竞态 |
| 界面 | `src/components/SettingsDialog.tsx` | 外观下面新增「配色」两卡选择器（双色小样 + 勾选） |
| 元数据 | `src/lib/palettes.ts` | 选择器用的色板预览（与 CSS 同值） |
| 组件 | button / bits / TaskDetail / Dock / GitTree / Sidebar | `text-white` → `text-accent-fg`；品牌渐变改用 `from-accent to-accent-strong` |
| 技能 | `~/Programming/SKILL-ROUTE/FrontEnd/shadcn/` | shadcn 官方 skill（21 个文件）已入 SKILL-ROUTE，扫描后 265 个 skill，`npm run skills:sync` 刷入本项目快照 |

调研报告见 [`Stage8-research.md`](Stage8-research.md)。
