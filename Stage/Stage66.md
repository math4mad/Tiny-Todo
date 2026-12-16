# Stage 66 — 项目 Stages 列表：按时间排序 + 默认最新 10 项折叠

对应待办：`task_dfdc3854e559`「项目主页 stage 项增加 排序选项」。
需求：Stages 项增加按时间升序 / 降序；默认只展开最新 10 项，其余折叠。

## 实现

- 新增 [`src/lib/stageList.ts`](../src/lib/stageList.ts) 纯函数：
  - `stageOrdinal(name)`：从 `Stage65.md` / `Stage10-add-*.md` 解析阶段序号。
  - `sortStagesByTime(docs, 'newest' | 'oldest')`：按 `ProjectDoc.mtime` 排序，mtime 相同用阶段序号兜底。
  - `visibleStages(docs, { sort, expanded })`：折叠态取最新 10 项（`STAGE_VISIBLE_LIMIT`）再按当前方向排序，`hidden` 为其余数量；展开态显示全部并按当前方向排序。
- 从 [`ProjectDocPanels.tsx`](../src/components/ProjectDocPanels.tsx) 拆出 [`src/components/StagesPanel.tsx`](../src/components/StagesPanel.tsx)（保持单文件 ≤400 行）：
  - Stages 面板头部显示 `Stages · N` 和「时间降序 / 时间升序」分段按钮（默认降序），`aria-pressed` 反映状态。
  - 默认渲染最新 10 行；底部「展开其余 N 项 / 只看最新 10 项」切换。排序变化只改变顺序，不改变折叠时展示的“最新 10 项”集合。
  - `StageRow` 左侧序号改为从文件名解析的阶段序号（不再使用列表行号），排序后编号仍稳定。
- [`ProjectView.tsx`](../src/components/ProjectView.tsx) 改为从 `StagesPanel` 引入 `ProjectStagesPanel`。
- [`translations.ts`](../src/i18n/translations.ts) 增加 en/zh 文案：排序标题、时间降序 / 升序、展开其余 / 只看最新 10 项。

## 验证

- 新增 `tests/stageList.test.ts`（4 个用例）：序号解析、时间升/降序、同 mtime 稳定兜底、默认最新 10 项折叠 / 展开 / 排序窗口。
- `npm test`：75 文件、773 测试通过。
- `npx tsc -b`、`npm run build`、`npm run check:size`（155 文件均 ≤400 行；`ProjectDocPanels` 340、`StagesPanel` 122）通过。
- `npm run lint`：仅既有 MentionMenu / MemoEditor 两条 warning。
- Edge headless CDP（真实 `Stage/` 目录）：4/4 通过——默认最新 10 项 + 折叠 47 项 + 时间降序选中；切时间升序后同一窗口重排；展开全部并保持升序；收起回 10 项；无页面异常。
