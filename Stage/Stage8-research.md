# Stage 8 — 调研报告：shadcn/ui 的 AI 部分，以及 Tailwind UI 模板的备选

> 调研对象：https://ui.shadcn.com/docs （Theming / Skills / MCP / Typeset / CLI），
> AI 组件部分来自 shadcn 生态里的 **AI Elements**（Vercel `ai-elements`，本机
> `~/.agents/skills/react-skills/react-skills/ai-elements/references/` 有 48 个组件的文档）。
> 目的：给本项目的主题系统定一份可执行的规范，并留一份"换 UI 供应商"的备选清单。

---

## 1. 结论摘要

1. **shadcn 不是组件库，是"代码分发平台"**：组件代码 copy 进你的仓库，你拥有它；
   真正的稳定契约只有一条——**语义 CSS 变量 + Tailwind 工具类**。换主题 = 换变量，
   不换组件。这条对本项目直接可用，Stage 8 就是照它做的。
2. **shadcn 的"AI 部分"分三层**，不要把三层混成一件事：
   | 层 | 是什么 | 对本项目 |
   |---|---|---|
   | shadcn/ui 本体 | Radix/Base UI + Tailwind + 语义 token | ✅ 已在用（我们手写了自己的一套 ui/） |
   | AI Elements | shadcn registry 里的聊天界面组件（48 个：conversation / message / prompt-input / tool / reasoning / sources / artifact / canvas / task / plan / queue …） | ⚠️ 依赖 AI SDK + Next.js 生态，本 app 是 tinyjs + Vite + 自研状态，直接搬成本高 |
   | Skills + MCP | `npx skills add shadcn/ui` 装知识；`shadcn mcp` 让 agent 搜索/安装组件 | ✅ 已把 `shadcn` skill 纳入 SKILL-ROUTE（见 §5） |
3. **主题机制的标准答案**：OKLCH 色彩、`--name` / `--name-foreground` 成对、`.dark` 类切换明暗、
   `@theme inline` 把变量注册成 Tailwind 工具类、组件里**不出现裸色值**。
4. 备选方案里**唯一和本项目"零依赖、自绘 UI"气质一致的是 daisyUI 5**（Tailwind 插件、
   主题即变量、自带 30+ 主题）；要"换整套交互组件"则看 HeroUI（React Aria）或 Park UI（Ark UI）。

---

## 2. shadcn/ui 的 AI 部分拆解

### 2.1 shadcn/ui 本体（AI-Ready 的地基）

- **分发**：`npx shadcn@latest add <component>` 把源码写进 `components/ui/`，不是 `node_modules` 依赖。
- **a11y 基座**：Radix UI（新版本也支持 Base UI / React Aria 作为 base）。
- **样式**：Tailwind v3 / v4 + CSS 变量；`components.json` 记录框架、别名、图标库、base、已装组件。
- **主题模型**（`docs/theming` + `customization.md`）：
  - 变量形如 `--background` / `--foreground`、`--primary` / `--primary-foreground`、`--muted` / `--muted-foreground`、`--border`、`--ring`、`--chart-1..5`、`--sidebar-*`；
  - 值统一 OKLCH：`oklch(L C H)`，L 0–1、C 0 为灰、H 0–360；
  - 明暗用 `.dark` 类，不靠 `prefers-color-scheme` 媒体查询写死；
  - `@theme inline` 把变量映射成 `bg-primary` / `text-muted-foreground` 这类工具类；
  - 组件里**只允许语义色**，状态色（成功/失败）也不许用 `text-emerald-600`，要么用 Badge variant，要么新增 `--warning` 这类变量。
- **Typeset**（`docs/typeset`）：一个 CSS 文件让 markdown 跟随容器宽度和主题排版——本项目有 markdown 笔记，这个思路可借鉴（现在是自己写 prose 样式）。
- **Presets**：`npx shadcn@latest apply --preset <code>` 一键换整套主题（含字体、圆角、色板），
  本质仍是改 CSS 变量 + `components.json`。

### 2.2 AI Elements（真正意义上的"AI 组件"）

- 归属：Vercel 的 `ai-elements`，**构建在 shadcn/ui 之上**的 registry；装进 `components/ai-elements/`。
- 前提：Next.js + AI SDK；`npx ai-elements@latest add <component>`，组件代码同样落进仓库。
- 组件覆盖面（本机文档 48 个，节选）：
  - 对话骨架：`conversation`、`message`、`response`、`prompt-input`、`attachments`、`queue`
  - 推理与工具：`reasoning`、`chain-of-thought`、`tool`、`sources`、`inline-citation`、`plan`、`task`
  - 产物与工作区：`artifact`、`canvas`、`code-block`、`file-tree`、`terminal`、`web-preview`、`sandbox`、`jsx-preview`
  - 交互与状态：`confirmation`、`checkpoint`、`suggestion`、`shimmer`、`loader`、`connection`、`stack-trace`
  - 输入侧：`speech-input`、`transcription`、`mic-selector`、`model-selector`、`persona`、`voice-selector`
- 设计取向：**流式渲染优先**（`Response` 处理增量 markdown）、**可组合而非配置**、
  **把"状态过程"显式化**（思考中/在调工具/在等待确认）。
- 对本项目的可借鉴点（不必装依赖）：
  1. `shimmer` / `loader` 这类"进行中"的克制视觉；
  2. `tool` 卡片的形态（名称 + 参数 + 结果三段折叠）——我们的 Git 面板/技能面板可以套；
  3. `plan` / `task` 的步骤态展示——和看板/日志视图天然契合。

### 2.3 Skills + MCP（给 agent 的知识层）

- `docs/skills`：`npx skills add shadcn/ui` 安装，skill 会读 `components.json` 并注入框架/base/图标/已装组件，
  再按 shadcn 的组合规则（FieldGroup 做表单、ToggleGroup 做选项集、语义色）生成代码。
- `docs/mcp`：`shadcn mcp` 让 agent 直接从 registry 搜索/浏览/安装组件。
- 结论：**shadcn 把"给 AI 看的文档"当成一等公民**（skills / llms.txt / MCP 三件套），
  这也是本项目 SKILL-ROUTE + MCP 的思路——所以把 `shadcn` skill 收进 SKILL-ROUTE 是有价值的（§5）。

---

## 3. 以 Tailwind 为基础的 UI 模板对比（备选）

| 方案 | 形态 | a11y 基座 | Tailwind v4 | 主题机制 | 有 AI/聊天组件 | 成本 | 适合 |
|---|---|---|---|---|---|---|---|
| **shadcn/ui** + registry（Tailark / Kokonut / Origin UI / Cult UI / Aceternity / Magic UI） | copy-in 源码 | Radix / Base UI / React Aria | ✅ | CSS 变量 + OKLCH + `.dark` | AI Elements 另装 | 开源（各 registry 许可不同） | 想要"自己的组件库"，长期演进 |
| **daisyUI 5** | Tailwind 插件（`@plugin`） | 无（原生元素 + 自写 JS） | ✅ | 内置 30+ 主题，纯 CSS 变量，`data-theme` 切换 | ❌ | MIT | 想零组件代码、换主题只要切 `data-theme` |
| **HeroUI**（原 NextUI） | npm 组件库 | React Aria | ✅（v2 起） | Provider + 主题配置 | ❌ | Apache/MIT | 想要成套交互组件 + 强 a11y，不介意依赖 |
| **Park UI** | copy-in（Ark UI + Panda CSS） | Ark UI（Zag） | 走 Panda，不直接吃 Tailwind | recipe + token | ❌ | MIT | 团队已用 Panda/Ark |
| **Preline UI** | copy 或 npm（含少量 JS） | 原生 + 自写 | ✅ | CSS 变量 + 主题文件 | ❌ | MIT + 付费模板 | 偏营销页/后台模板 |
| **Flowbite** | copy + JS 插件 | 原生 | ✅ | CSS 变量 + `data-theme` | ❌ | MIT（社区）/ 付费（Pro blocks） | 快速落地后台页面 |
| **Tailwind Plus**（原 Tailwind UI / Catalyst） | 付费源码 | Headless UI | ✅ | 设计内建，不强调换肤 | ❌ | 付费 | 有预算、要成熟成品页 |
| **HyperUI / Mamba UI / Float UI** | 免费片段 | 无 | 部分 | 无 | ❌ | 免费 | 抄营销区块，不构成体系 |

**要点**

- 只有 **shadcn 生态**有真正的"AI 对话组件"，其余都是通用 UI；本项目若要 AI 面板，最省的路是
  **按 ai-elements 的形态自己写**（我们已有 shadcn 风格的 ui/ 与语义色），而不是引入 AI SDK。
- **daisyUI 是唯一能在"换主题"这件事上比我们更省力的**：`data-theme` 一行切换、内置主题多。
  代价是组件交互要自己补（没有 a11y 基座），而且 CSS 体积/层叠顺序会和 Tailwind v4 的
  `@layer` 打架（有专门的踩坑清单可用）。
- **HeroUI / Park UI** 是"整体换掉组件层"的选项：一旦换，我们手写的 `src/components/ui/*` 全废，
  迁移面太大，只在"要做复杂表单/表格/虚拟列表"时才值得讨论。

---

## 4. 备选方案建议（按性价比排序）

1. **首选（已采用）：shadcn 的主题规范 + 自绘组件。** 零新增依赖，4 套主题 40 行 CSS 就能换，
   `--accent-fg` 这类 token 缺口也顺手补上。
2. **第二选择：daisyUI 5 只借"主题系统"。** 若将来主题数量涨到 6+ 且要用户自定义色板，
   可把 `data-palette` 换成 daisyUI 的 `data-theme`，组件仍用自己的。
   ⚠️ 需先解决 `@plugin "daisyui"` 与本项目 `@theme inline` 的层叠顺序（已有第三方 skill 记录踩坑）。
3. **第三选择：按 ai-elements 的形态自写一个 `AssistantPanel`**（conversation + message + tool + reasoning），
   接本项目已有的 MCP/agent 数据，而不是引入 AI SDK + Next.js。
4. **不建议**：HeroUI / Park UI 全量迁移；也不建议为"AI 元素"引入 Next.js 运行时。

---

## 5. 本次落地（对应 Stage8.md 的要求）

- **要求 1**：shadcn 文档提到的 skill（`npx skills add shadcn/ui` 对应仓库 `shadcn-ui/ui` 的
  `skills/shadcn`）已收进 SKILL-ROUTE：
  `~/Programming/SKILL-ROUTE/FrontEnd/shadcn/`（SKILL.md + cli/customization/registry/mcp/design-system
  + rules/*.md + assets，共 21 个文件），
  `node src/cli.mjs scan` 后 SKILL-ROUTE 目录里 skill 数 264 → **265**，
  本项目 `npm run skills:sync` 把快照刷成 265，Skill 浏览器里可以直接看到 `shadcn`。
- **要求 2**：明暗各两套 = 2 个色板 × 2 个明暗：
  | 色板 | 浅色 | 深色 |
  |---|---|---|
  | 冷紫 violet（原配色） | 白底 + 紫 accent | 炭灰底 + 亮紫 accent |
  | 暖砂 sand（新） | 米纸底 + 陶土 accent | 暖炭底 + 琥珀 accent |
  实现：`data-palette` 属性在 `<html>` 上，`:root[data-palette='sand']` / `:root.dark[data-palette='sand']`
  两套 token（OKLCH，含 alpha），明暗仍由 `.dark` 类控制，两者正交。
- **要求 3**：分支 `stage-8-add-theme`。
- **要求 4**：本报告。

### 顺带修掉的两个真问题

1. **`--accent` 上的文字在深色下对比度不足**（白色 3.25:1）。新增 `--accent-fg`：
   浅色仍为白（4.51:1 / 5.82:1），深色改为近黑（5.5:1 / 7.22:1）。5 处 `text-white` 换成 `text-accent-fg`。
2. **明暗竞态**：`tiny.theme.get()` 的回调没有真正失效（`disposed` 从未置位），
   在用户手动选浅/深后仍可能用系统值覆盖，表现为"设了深色但还是浅色"。
   改成 `live` 闸门 + 在 cleanup 里置位。

### 对比度（WCAG，按 sRGB 相对亮度计算）

| 组合 | 比值 | 判定 |
|---|---|---|
| 冷紫浅色：accent 上的白字 | 4.51 | ✅ AA（大文本/粗体） |
| 冷紫深色：accent 上的近黑字 | 5.50 | ✅ AA |
| 暖砂浅色：accent 上的白字 | 5.82 | ✅ AA |
| 暖砂深色：accent 上的近黑字 | 7.22 | ✅ AAA |
| 暖砂浅色：正文 / 背景 | 15.17 | ✅ AAA |
| 暖砂浅色：muted / 背景 | 4.69 | ✅ AA（冷紫原为 3.68，未达标，本次未动） |
| 暖砂深色：正文 / 背景 | 15.98 | ✅ AAA |
| 暖砂深色：muted / 背景 | 6.53 | ✅ AAA |

---

## 6. 已知边界与后续

- `--chart-1..5` 还没建：Git 分支图的 8 色车道仍是 JS 常量（`src/lib/gitGraph.ts`），
  在暖砂浅色下最亮的黄/绿对比略低。下一步可把车道色改成 `--lane-1..8` 变量，随色板走。
- 冷紫浅色的 `muted` 对比度 3.68 不达标（既有设计），本次保持原样以免改动基线观感；
  若要统一达标，把它改成 `oklch(0.5411 0.0155 285.9)` 左右即可。
- 没有引入 shadcn CLI：本项目没有 `components.json`，`ui/` 是手写的一套。
  若以后要用 shadcn registry 的现成组件，需要先 `npx shadcn init` 并接受它改写 `src/components/ui/`。
- ai-elements 的组件清单来自本机 skill 文档（48 个），未逐个核对线上版本；以
  https://ai-sdk.dev/elements 为准。
