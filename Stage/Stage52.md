# Stage 52 — Learn from Nib：自研渲染器、可编辑预览与双栏定位

别名：Nib 借鉴。提案 `Learn from Nib`（`proposal_d48801b59fb9`），卡片 Nib-1…Nib-6。
来源：computer use 实测 Nib 0.8.1（`art.tarwin.nib`）的示例文档与内置帮助文档。

## 讨论

MemoEditor 的预览一直是「只读终点」：渲染靠 markdown-it，编辑只能回源码窗格，
双栏滚动按百分比同步，遇到高代码块就漂移。Nib 的做法值得抄：

- 渲染器自研，token 化与渲染分开，块模型带源码 offset —— 反向序列化、双向定位都靠它；
- 预览可编辑（contenteditable），停顿后把 DOM 写回 Markdown；
- 两栏按 block 锚定滚动，超一屏的块退化为块内比例。

约束（提案里写死）：不引入 markdown 渲染依赖；不动 debounced save / 同步路径；
组件文件 ≤400 行，`MemoEditor.tsx` 只能变小。

## 实现（每步一个 commit + tag）

| 步骤 | 内容 | commit | tag |
| --- | --- | --- | --- |
| Nib-1 | `src/lib/markdown/` 收口：parse → block 树（带 span）→ render；预览与导出共用；`MemoEditor.tsx` 507→344 行并移出 LEGACY | `64a1159` | `nib-1-markdown-model` |
| Nib-2 | 表格对齐、`:::` 容器块与 `::: toc`、GitHub alert、围栏着色、front matter 原样 | `fbaa461` | `nib-2-read-only-depth` |
| Nib-3 | 可编辑预览：`unmd` 反向序列化 + 500ms 防抖 + 光标按 (block, offset) 还原 | `88f12c7` | `nib-3-editable-preview` |
| Nib-4 | 双向定位：源码选区 → 块内精确高亮（CSS Custom Highlight），渲染选区 → 源码 offset | `84da451` | `nib-4-bidirectional-selection` |
| Nib-5 | 双栏按 block 锚定滚动，回声锁 140ms，超高块退化为块内比例 | `d14c35a` | `nib-5-scroll-anchor` |
| Nib-6 | Markdown Flavor：GitHub / CommonMark 预设 + 9 个开关；数学 / 图表 / emoji 的优雅降级；`docs/markdown.md` | `884c5d5` | `nib-6-flavor-and-docs` |

结构：

```
src/lib/markdown/   types parse inline render highlight unmd dom domRange locate scrollAnchor features
src/components/memo/ MemoToolbar MemoPreview useMemoTools useMemoSelection useScrollAnchor
src/components/settings/MarkdownSettings.tsx   设置 ▸ Markdown
docs/markdown.md                               支持的语法、往返规则、不支持清单
```

## 关键决定

- **offset 就是模型**。每个 block / inline token 带 `start`/`end`，Nib-4 的映射不重新解析；
  `useMemoSelection` 在 body 变化时重建整棵树，所以「编辑后 offset 失效」不是状态问题而是设计上不存在。
- **回写只走一个通道**。预览序列化后调用同一个 `edit()`，没有第二条保存路径。
- **高亮不改 DOM**。用 `CSS.highlights`，否则 contenteditable 的光标会被 mark 节点挤走。
- **生成文本不参与映射**。容器标题、alert 标题、`::: toc` 生成物都带 `data-md-skip`，
  否则源码 offset 与 DOM 文本位置会错位。
- **降级不丢内容**：关数学 / 图表后是 `language-math` / `language-chart` 代码块，关容器就是去壳。

## 验证

```
npm run check:size   # 117 files, none over 400
npx vitest run       # 55 files / 560 tests
npm run lint         # 仅剩既有 warning
npm run build        # ✓
```

新增测试：`tests/markdownModel.test.ts`（块模型与 offset、表格/容器/toc/alert/着色/front matter、
导出与预览逐字节一致）、`tests/unmd.test.ts`（DOM 模型 ↔ Markdown 往返）、
`tests/locate.test.ts`（跨标记选区映射）、`tests/scrollAnchor.test.ts`、`tests/features.test.ts`。

## 已知取舍

- 预览编辑会归一化源码（列表 `-`、加粗 `**`、表格重新对齐），手对齐表格与需要逐字节保留的 HTML
  只能在源码模式编辑；清单写在 `docs/markdown.md`。
- 行内 HTML、引用式链接、定义列表、Setext 标题不支持，按文本显示。
- Markdown Flavor 是设备级设置（`localStorage`），不随库同步。
