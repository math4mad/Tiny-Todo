# Stage 5 — Integrate the skill browser

Branch: `Stage5-skill-browser`

## 目标

把 `/Users/mac/Programming/SKILL-ROUTE`（扫描 → 分类 → 展示）整个接进 Todo：

1. Dock 里直接多一个入口；
2. SKILL-ROUTE 的全部内容可浏览；
3. 样式跟 App 现有 token / 间距 / 深色模式一致；
4. 每个 skill 有稳定 id，可以加入某个项目。

## 数据流

```
SKILL-ROUTE/data/skills.json ──(skills:load, 运行时读盘)──▶ 页面 catalog
        │                                                        │
        └─(npm run skills:sync)─▶ src/data/skill-catalog.json ──┘  （打包快照兜底）

todo.json ── skillLinks[] ──▶ 哪个 skill 属于哪个项目（iCloud 同步）
```

- **catalog 不进 library**：skill 是磁盘上的文件，只有「隶属关系」被持久化。
  `src/shared/skills.ts` 定义 `SkillEntry` / `SkillCatalog`，同时接受 SKILL-ROUTE
  原始 `data/skills.json` 和打包快照，页面与 backend 共用一份解析。
- **稳定 id**：`sk_<root>-<relDir slug>`（如 `sk_repo-frontend-tinyjs`），
  重新扫描、改内容都不会变；内容变化体现在 `hash` 上。
- **打包快照**：`scripts/sync-skills.mjs` 把 264 个 skill 裁成 24 万字节的 JSON
  （id/名称/描述/分类/路径/大小/哈希/标题），浏览器 dev 或没装 SKILL-ROUTE 时用。
- **`SkillLink`（`LIBRARY_VERSION = 3`）**：

  ```ts
  interface SkillLink {
    id: Id
    skillId: string
    projectId: Id
    note: string
    order: number
    createdAt: string
    updatedAt: string
    deletedAt: string | null   // 删除留 60 天墓碑，按 updatedAt LWW 合并
  }
  ```

  老 `todo.json`（version 2）normalize 后自动补 `skillLinks: []`；project 删除时
  连带 tombstone 它的链接；同 (skill, project) 重复添加是幂等的。

## 页面

- **入口**：Dock 新增 ✨（`Sparkles`）→ `view.kind = 'skills'`；菜单「视图 → 技能 ⌘8」；
  ⌘K 面板里也能搜技能并直接打开。
- **`SkillBrowser`**：左侧分类导航（全部 / 10 个分类带计数 / 已加入项目），
  中间卡片网格（名称、AI/规则标记、×N 副本、两行描述、目录、所属项目徽章），
  右侧 `SkillDetail`。搜索走 Header 的全局搜索框（`searchQuery`），
  卡片用 `motion` 做 stagger + layout 动画，风格沿用 `bg-panel` / `border-line` /
  `text-muted` / `rounded-xl`。
- **`SkillDetail`**：描述、`添加到项目` 下拉（已加入的项目打勾，点一下切换）、
  复制链接、在访达中显示、所属项目列表（可点进项目、可移除）、
  SKILL.md 预览 / 大纲切换、元信息（id、目录、大小、日期、hash、副本）。
  预览按需读取磁盘上的 SKILL.md（去掉 YAML frontmatter，`markdown-it` 渲染，
  上限 400 KB），加载失败时退回大纲。
- **刷新**：右上「刷新」按钮重新调用 `skills:load`；桌面读 SKILL-ROUTE 实时文件，
  浏览器回退到快照并提示。
- **项目页**：`ProjectSkills` 把 `skillLinks` 里属于这个项目的技能放在任务上方——
  标题带计数、chip 点开技能页、× 移除、「添加技能」气泡里直接搜索 catalog 挂载；
  增删与技能页共用同一组 action 与 toast。
- **深链接**：`tiny-todo://skills/<id>` 打开浏览器并选中该 skill。

## 后端

| API | 说明 |
| --- | --- |
| `skills:load` | 读 `<SKILL-ROUTE>/data/skills.json`（路径可被 `skills:setRoot` 覆盖），失败时返回上次成功的结果 + 错误 |
| `skills:doc` | 读一个 SKILL.md（限制在 SKILL-ROUTE 或 home 下、仅 `.md`、400 KB 截断） |
| `skills:reveal` | 在 Finder / Explorer 里显示该 skill 目录 |
| `skills:setRoot` | 指向另一个 SKILL-ROUTE checkout（写进 app store） |

存储侧还加了一层保底：`resolveStorage` 对 iCloud 目录做写探针，遇到
iCloud 未下载 / 缺「文件与文件夹」权限（EPERM）时退回 app data，避免每次保存
都报错。

## MCP

新增工具（`backend/mcp.ts`），catalog 由 `options.catalog()` 从磁盘读取：

| 工具 | 说明 |
| --- | --- |
| `list_skills` | `query` / `category` / `project` / `limit`；返回分类计数与 `scannedAt` |
| `get_skill` | id 或名称 → 完整元信息 + 所属项目 + `tiny-todo://skills/<id>` |
| `add_skill_to_project` | 幂等附加（`skill` 接受 id / 名称，`project` 接受标题 / key / 链接） |
| `remove_skill_from_project` | 软删除链接 |

`initialize` 的 instructions 已提及技能工具。

## 验证记录

- `npm run build`、`npx tsc -p backend`、`oxlint` 通过（新文件无告警）。
- `tinyjs dev` 中：Dock ✨ 与 ⌘8 都能打开技能页；分类计数正确（264 = 78 + 3 + 64 + …）；
  搜索、卡片、右侧 SKILL.md 预览（含表格、代码、链接）与大纲都正常。
- MCP：`list_skills` 返回 264 个技能与 11 个分类；`add_skill_to_project`
  把 `tinyjs` 挂到 `tiny-todo`（`created: true`），页面在 1 秒内自动出现
  「已加入项目 1」和卡片上的 `✓ TinyTodo` 徽章；`list_skills {project:"tiny-todo"}`
  只返回它；`remove_skill_from_project` 后徽章消失。
- 老数据（version 2）打开后自动升级为 version 3，任务/备忘录/项目/标签不变。
- 项目页技能小节：`TinyTodo` 显示「技能 1」与 `tinyjs` chip；「添加技能」里点
  `ask-matt` → 计数变 2、chip 出现、toast「已把 ask-matt 加入“TinyTodo”」；
  chip 上的 × → 计数回到 1、toast 提示移除；点 chip 跳到技能页并选中该技能。

## 已知边界 / 下一步

- 技能正文只读；后续可以让 Agent 通过 MCP 直接读取 SKILL.md 全文（现在返回路径 + 标题）。
- 刷新只会重读 `data/skills.json`，不会代跑 SKILL-ROUTE 的扫描/分类（那需要
  模型或 Ollama），需要时在那边 `node src/cli.mjs refresh`。
- 快照需要手动 `npm run skills:sync`；接入 CI 时可加在构建前。
