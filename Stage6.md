# Dock  第三项  网页链接聚合
参照 https://go.itab.link
个人开发定制网页聚合
## 要求

1. 放置与开发有关的网页链接， app内直接打开和跳转到外部浏览器
2. 分类可扩展， 目前为:TS/JS,React Prompt Engineering,Agent, LLM
3. 可添加网页链接
3. 样式可参照https://go.itab.link


##  git brach: stage6-link-shortcut

## 数据流

```
todo.json ── linkCategories[] / links[] / linksSeededAt ──▶ iCloud 同步
                     ▲
                     │ 首启动 linksSeeded()（一次性，linksSeededAt 落盘后不再触发）
             src/lib/linkDefaults.ts（5 分类 + 30 条开发链接）
```

- **都进 library**：分类和链接都是普通实体（`updatedAt` LWW、`deletedAt` 墓碑、
  60 天清理），所以换机、多端、MCP 写入走的是同一条合并路径。
  `LIBRARY_VERSION = 4`，v1–v3 的库 normalize 后自动补两个空数组 +
  `linksSeededAt: null`。
- **只种一次**：`linksSeeded` reducer 在 `linksSeededAt` 已存在时直接 no-op，
  `mergeLibraries` 里也是「任一侧写过就算写过」（`a ?? b`），所以第二台设备
  不会把种子再铺一遍。
- **规范化顺序**：和其它列表一样，`normalizeLibrary` 用 canonical 比较器排序
  （links: `pinned` → `order` → `title`），保证页面与磁盘的序列化一致——
  否则又会踩 Stage 5 那个 save/merge 死循环。

## 页面

- **入口**：Dock 第三项 🔗（⌘9 / 菜单「视图 → 链接」）。
- **左栏**：全部 / 各分类（带计数）/ 未分类，底部「新建分类」和「添加链接」。
  分类行悬停出现 ⋯ → 「重命名分类 / 删除分类」；删除时其链接回到「未分类」
  （reducer 里顺手改 `categoryId`，不删链接）。
- **卡片**：字母占位 + 站点 favicon（DuckDuckGo 图标接口，失败/离线就保留字母）、
  标题（两行截断）、host、分类色签、备注；置顶的卡片带 ⭐ 并排在分类最前。
  悬停显示 ↗（外部浏览器）和 ⋯（编辑 / 置顶 / 删除）。
- **打开**：卡片点击 = `tiny.win.open('link-<id>', { page: url, size: '1120x820' })`，
  同一个链接再点会聚焦已有窗口而不是再开一个；↗ 或鼠标中键 = `tiny.app.shell.open`。
- **添加 / 编辑**：`LinkDialog` 一个表单搞定（网址、名称、分类、备注、Agent 读取方式）。
  `example.com/docs` 自动补 `https://`，名称留空则从路径推导
  （`/docs` → `Docs · example.com`）。非法协议（`javascript:` 等）拒绝保存。
- **搜索**：沿用 Header 的全局搜索框，匹配标题 / URL / host / 备注 / 分类名。

## 后端 / MCP

| 工具 | 说明 |
| --- | --- |
| `list_links` | `category` / `query` / `limit`；返回分类计数、`domain`、`favicon`、`accessMode` |
| `add_link` | `url`（缺协议自动补）、`title`、`category`（不存在则创建）、`notes`、`pinned`、`accessMode`；同 URL 幂等 |
| `delete_link` | 按 id / URL / 标题软删除 |
| `fetch_link_content` | 按 id / URL / 标题代抓正文，HTML→markdown（标题、列表、代码、链接），上限 40k 字符 / 10s；`human-only` 直接拒绕 |

### Agent 读取方式（`accessMode`）

反馈里提到的「链接即外部脑库」落成了三个档位：

- `human-only` — `fetch_link_content` 直接报错退回，适合要登录的页或不该被抓的页。
- `mcp-proxy`（默认）— 由 `backend/linkContent.ts` 在本地抓取并清洗：
  剔 `script/style/nav/footer/aside`，标题→`#`，列表→`-`，代码块→围栏，
  正文→段落，链接→`[text](url)`，实体最后再解码（所以代码里的 `<` 不会被
  当成标签吃掉）。模型拿到的是 5k 级别的干净文本，而不是几百 KB 的 HTML。
- `api-endpoint` — 原样返回（GitHub API 这类本来就给 JSON 的 URL）。

抓取在 tinyjs 后端进程里跑（`fetch` + 10s 超时 + 512KB 读盘上限），
页面侧从不为了渲染卡片去请求外网。

后端没有新增 IPC：打开窗口用的是 tinyjs 自带的 `tiny.win.open`，外部浏览器用
`tiny.app.shell.open`，两者都在页面侧调用（`src/lib/bridge.ts`）。

## 验证记录

- `npm run build`、`npx tsc -p backend --noEmit`、`oxlint` 通过
  （新增文件无 error；warning 只多一条 LinkDialog 的 set-state-in-effect）。
- 数据层用一次性 node 脚本跑过：v3 库 → v4（任务不丢、两个数组补空）；
  `linksSeeded` 两次只种一次（30 条）；`normalize(merge(page))` 序列化与页面
  完全一致（round-trip 稳定）；`makeLink('example.com/docs')` → HTTPS +
  `Docs · example.com`；删掉一个分类后其链接全部回到未分类。
- dev app 里：⌘9 打开链接页，左栏 5 个分类计数 6/7/5/6/6 = 30，卡片渲染正常
  （字母占位 + 分类色签），Header 标题显示「链接」；`todo.json` 落盘为
  version 4 + 30 条链接 + `linksSeededAt`，18 条任务原样保留。
- MCP（端口 52711，`list_links` / `add_link` / `delete_link` / `fetch_link_content`）：
  26 个工具；`list_links {category:"LLM", limit:3}` 返回 3 条 + 5 个分类计数；
  `add_link` 带新分类「Design」→ `created: true` 并自动建分类；同 URL 再发 →
  `created: false`（幂等）；`javascript:alert(1)` → 拒绝，报
  "`url` must be an http(s) URL"。
- 内容代读实测：`fetch_link_content {link:"TypeScript Handbook", maxChars:700}`
  → `status 200`、`pageTitle: TypeScript: Handbook - The TypeScript Handbook`、
  700 字符 markdown（以 `# The TypeScript Handbook` 开头）；
  `api-endpoint` 链接（GitHub repo API）→ `contentType: application/json`，
  正文原样 `{"id":20929025,…}`；`human-only` 链接（GitHub tokens 页）→
  「marked human-only — open it yourself」拒绝。测试用的两条链接已删除。
- `htmlToText` 单测式验证：`<pre><code>const x = 1 &lt; 2</code></pre>` 输出
  围栏代码块且保留 `<`，`<nav>/<footer>/<script>/<style>` 被剔除，
  `&amp;` 正确解码。

## 已知边界 / 下一步

- 没有 `tiny-todo://links/<id>` 深链；要的话照 `skills/<id>` 加一行即可。
- 没有拖拽排序 / 拖到别的分类；顺序目前是「置顶 → order → 标题」。
- 分类只能改名/删除，不能改颜色（种子色按创建顺序从调色板取）。
- favicon 走 DuckDuckGo 的公共接口，离线或内网时会一直是字母占位（不报错）。
- 链接页还没接进 ⌘K 面板；技能页也未接，两处可以一起加。
- 反馈里的 `KnowledgeLink.linkedKnowledge`（把链接挂到 AcademyAgent 上）和
  `get_agent_knowledge` 还未做：Agent/Academy 实体本身还没落地，等那边有了
  再加一层「链接 ↔ Agent」关联与 `contextHint`。当前 Agent 侧的能力是：
  `list_links` 自己挑分类 + `fetch_link_content` 按需代读。
- 代读没有缓存：同一页反复读会重复下载（后续可按 `hash(url + day)` 存一份）。
- `fetch` 只跟 GET，不处理登录态/Cookie；需要登录的页就该是 `human-only`。
