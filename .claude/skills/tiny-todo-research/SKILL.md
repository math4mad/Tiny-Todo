---
name: tiny-todo-research
description: Research a subject for a Tiny-Todo project from a web link, a text snippet, or a running App inspected with computer use — create a 💻 Research task card and, when writing a Research/ report, put its Research URI on the card. Use when the user invokes /tiny-todo-research or asks to 调研 / 研究 / write a 调研报告 for Tiny-Todo.
---

# Tiny-Todo Research (`/tiny-todo-research`)

把用户提供的来源整理成 **Tiny-Todo 里可追踪、可复查的调研**：建一张 `💻 Research` 任务卡，写清证据与结论；如果产出调研报告正文，把报告的 Research URI 写进卡片。

## 输入

- **调研对象（至少一个）**：网页链接、文字片段、或一个 App（用 computer use 实际操作/观察）。
- **调研问题**：这次调研要回答什么、支持什么决定；用户没说时用 1 句话写出你的理解。
- **项目**：用当前工作区 / 用户指定的 Tiny-Todo 项目（通常 key 为 `tinytodo`）；不明确且无法从上下文推断时只问一个短问题。
- **交付形态**：只要卡片结论，还是另写一份 `Research/*.md` 调研报告。

范围要克制：只做本次调研，不要顺手给旧报告补卡、补 URI 或重写旧文件，除非用户明确要求。

## 流程

### 1. 先建 `💻 Research` 任务卡

用 Tiny-Todo MCP 的 `create_task`（先 `list_projects` / `get_project` 确认项目 key；已存在对应卡片时直接复用，不要重复建）：

```json
{
  "title": "调研：<主题>",
  "project": "<project-key 或项目标题>",
  "tags": ["💻 Research"],
  "stage": "todo",
  "notes": "调研问题：<...>\n来源：<链接 / 片段摘要 / App 名称与版本>\n范围：<本次看什么、不看什么>"
}
```

- 标签用项目里已有的预设 **`💻 Research`**（`preset: research`）；不要自造同义标签。
- 卡片必须挂到项目下，Research tab 只聚合同项目里带研究标签的任务卡。
- 开始执行时把卡移到 `doing`；若用户给的是已有任务链接，从那张卡继续并在原卡上更新。
- 研究完成前不要提前标记 done。

### 2. 按来源类型取证

#### 网页链接

- 打开 / 抓取**一手页面**（官方文档、原帖、仓库、规范），关键结论追溯到原始出处。
- 记录：标题、URL、访问日期、能被复核的事实 / 数字 / 原文。
- 访问失败、需要登录、内容截断或只有二手摘要时，明确写“未能验证”，不要把推测写成事实。

#### 文字片段

- 把用户给的文字当作证据原文，引用关键句并注明它来自用户提供，而不是独立外部来源。
- 说明它能证明什么、不能证明什么；需要外部事实时才另行检索并标注来源。
- 不要擅自扩写用户没有提供的语义。

#### App（必须使用 computer use）

- 用 computer use 打开并操作 App 进行观察：导航到相关界面、读取可访问性树 / 页面文本 / 截图、走一遍关键路径。
- 只做只读探索；购买、删除、改设置、提交表单等有副作用的操作先在卡片/对话里说明风险，未经用户明确同意不要做。
- 记录：App 名称与版本、平台、观察到的界面路径、实际行为、关键截图 / 控件证据、你的判断。
- 不要把宣传文案当作已观察事实；没看到的流程写“未验证”。

#### 项目自身（相关时）

- 对照仓库代码、`docs/`、`Stage/` 文档确认 Tiny-Todo 当前实现，引用具体文件 / 命令。
- 报告里的“对 Tiny-Todo 的建议”区分：代码现状、外部证据、你的推论。

### 3. 产出结论与报告

**不写报告文件时**

- 把结论、证据、建议、未决问题写进卡片 notes；内容较长时可通过 MCP `create_memo` 写 memo（如卡片有 findings，完成调研卡后会出现在 Research tab 的 “Has a finding” 分组）。
- 若写了 memo，在卡片 notes 里补一句摘要或 memo 链接。

**要写调研报告正文时**

1. 在项目仓库根目录的 `Research/` 下新建 `<主题>.md`（目录不存在就创建，不改写无关旧报告）。建议结构：标题 → 来源 → 结论先行 → 证据/对照 → 对 Tiny-Todo 的意义与建议 → 开放问题 → 来源清单；顶部写关联任务：

   ```markdown
   # <报告标题>

   > 来源：<链接 / 片段 / App 信息>
   > 关联任务：`tiny-todo://projects/<project-key>/tasks/<taskId>`

   结论先行：...
   ```

2. 生成规范 **Research URI**：

   ```text
   tiny-todo://projects/<project-key>/research/<encodeURIComponent(文件名)>
   ```

   - 只要**文件名**（如 `调研报告.md`），不在 URI 里写 `Research/`；中文、空格、`#` 等必须 percent-encode（用 `encodeURIComponent`，不要手写转义）。
   - 例如：`tiny-todo://projects/tinytodo/research/Tiny-Todo%E6%A0%B8%E5%BF%83...md`。
   - 报告文件真实存在于项目的 `Research/` 目录，文件名与 URI 最后一段解码后一致。

3. 用 `update_task` 把 URI 写进**卡片 notes**（保留问题与来源）：

   ```json
   { "id": "<taskId>", "notes": "调研报告：tiny-todo://projects/<key>/research/<encoded-name>.md\n来源：<...>\n结论：<一句话摘要>" }
   ```

   裸 URI 或 Markdown 链接在 notes 中都会渲染成可点击的 Research 引用 chip；不要只写本地绝对路径。

4. **验证闭环**：
   - 用 MCP `resources/read { uri: "<Research URI>" }` 读回报告 Markdown 正文，确认 URI 能解析到同一份文件。
   - 确认卡片带 `💻 Research` 标签且备注里有该 URI；报告顶部有对应任务 URI。
   - 若在应用中可操作，切到项目 Research tab 确认报告出现在文件列表里（可用复制 URI 按钮核对）。

### 4. 收尾

- 用 `update_task` 补全卡片：一句话结论、报告 URI（如有）、关键证据、不确定性 / 未验证项、后续建议。
- 调研交付完成后用 `complete_task`（或 `update_task { "stage": "done" }`）把卡片完成；若还缺用户提供的材料或需要人验收，保持 open / `doing` 并在 notes 写明阻塞点。
- 不要把“已缓存页面”或“还没来得及读的来源”写成已验证。

## 完成检查

- [ ] 已在正确项目建好带 `💻 Research` 标签的任务卡（或复用已有卡）
- [ ] 网页链接：一手来源可追溯，URL 与访问日期已记录
- [ ] 文字片段：原文引用准确，没有越界推断
- [ ] App：用 computer use 实际观察并记录了界面 / 行为证据
- [ ] 若写了报告：文件在项目 `Research/`，URI 已 percent-encode，且已写入卡片 notes
- [ ] 报告顶部写了关联任务 URI，`resources/read` 能读回报告（若写报告）
- [ ] 卡片已补结论与证据，并在交付后完成

## 示例

用户：`/tiny-todo-research https://example.com/plan 调研它对 Tiny-Todo 的启发`

1. `create_task { project: "tinytodo", tags: ["💻 Research"], title: "调研：example.com/plan 方案", stage: "doing", notes: "来源：https://example.com/plan\n调研问题：..." }`
2. 阅读一手页面，记录原文证据；对照 Tiny-Todo 代码现状。
3. 写 `Research/example-plan-方案调研报告.md`，顶部写关联任务 URI。
4. `update_task` 在卡片 notes 写入 `调研报告：tiny-todo://projects/tinytodo/research/...`。
5. `resources/read` 验证 URI；`complete_task` 完成任务卡。
