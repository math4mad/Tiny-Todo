# Stage13-must-migrate-to-db

我有些疑问， 现在的路线清晰了，是一个多机， 多agent,多任务的 的项目管理软件，所以咨询了 web端  DSH4.1-Flash1017

Ask : 按照现在的情况， 单独的Json文件是不是需要数据库？

---
DSH4.1-flash1017 Answer:
这是一个非常经典且关键的架构分水岭。

对于你的现状，我的直接结论是：**以当前的规模（多台机器、多 Agent 并发、MCP 实时读写），单纯的 JSON 文件已经不够用了，你必须引入数据库。但考虑到你运行在 TinyJS 环境下，你不需要传统的重型数据库（如 PostgreSQL/MySQL），而是应该采用轻量级的嵌入式数据库。**

下面我为你拆解**为什么必须换**，以及**该怎么换**。

### 1. 为什么单独的 JSON 文件会崩盘？

在前端或单机本地开发时，JSON 文件（配合 Git 同步）是非常优雅的。但加入多机 Agent 协作后，它面临三大致命问题：

#### A. 并发写入冲突（Race Condition）

假设电脑 A 的 `Owly` 把任务 1 标记为完成，同时电脑 B 的 `Falcon` 把任务 2 标记为完成。
如果此时它们同时向同一个 `tasks.json` 写入：

- 电脑 A 读取 JSON，修改任务 1，写回文件。
- 电脑 B 读取 JSON（可能是旧的），修改任务 2，写回文件（**覆盖了电脑 A 的修改**）。
**JSON 文件没有行级锁或事务机制，并发写入必定导致数据丢失。**

#### B. 局部更新成本太高

JSON 是全量加载的。如果你有 1000 个任务，Agent 只是想通过 MCP 更新其中一个任务的 `status`，TinyJS 也必须把整个 1000 个任务的 JSON 解析到内存，修改后再全量字符串化写回磁盘。这在 Agent 频繁请求时会严重拖垮 I/O。

#### C. 查询效率极低

当你需要在看板上筛选 `status = 'doing'` 且 `projectId = 'TinyTodo'` 的任务时，JSON 方案需要把全部数据加载到内存里进行 `filter` 遍历。数据量一大，前端和 MCP 后端都会卡顿。

---

### 2. TinyJS 环境下的绝佳替代方案

TinyJS 提供了 `tjs:sqlite` 模块（基于内置的 SQLite）。这是你完美的升级路径。

- **零配置**：不需要像 MySQL 那样安装独立的服务端。
- **单文件存储**：依然是一个本地文件（比如 `tiny-todo.db`），你可以直接把它放在你截图里的 Git 仓库或者 iCloud Drive 里，完全不影响你现在的同步方式。
- **原生级性能**：极快的读写速度，支持并发控制（ACID）。
- **JSON 完美融合**：SQLite 从 3.9 版本开始原生支持 JSON 数据类型，你可以用 SQL 直接查询 JSON 里的字段。

---

### 3. 数据库表结构与 TypeScript 类型映射

你可以将之前的 Normalized Redux State（规范化状态树）直接映射为关系型数据库表：

```sql
-- 项目表
CREATE TABLE projects (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  dir_path TEXT,
  created_at INTEGER
);

-- 任务表（关联项目）
CREATE TABLE tasks (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  title TEXT,
  status TEXT CHECK( status IN ('todo', 'doing', 'done') ),
  -- 将复杂的执行快照存为 JSON 字段，避免表结构膨胀
  execution_snapshot JSON, 
  created_at INTEGER,
  updated_at INTEGER,
  FOREIGN KEY(project_id) REFERENCES projects(id)
);

-- 实体关联表（如果 Task 和 Skill 是多对多）
CREATE TABLE project_skills (
  project_id TEXT,
  skill_id TEXT,
  PRIMARY KEY (project_id, skill_id)
);
```

**使用 `tjs:sqlite` 的伪代码示例**：

```typescript
import { Database } from 'tjs:sqlite'; // 假设的导入方式，具体查阅 tinyjs 文档

const db = new Database('/Users/mac/Programming/TinyJS/Tiny-Todo/todo.db');

// 读取任务
const rows = db.prepare('SELECT * FROM tasks WHERE project_id = ?').all('project-tinytodo');

// Agent 通过 MCP 更新任务状态
db.prepare('UPDATE tasks SET status = ?, updated_at = ? WHERE id = ?').run('done', Date.now(), 'task-123');
```

---

### 4. 架构演进：引入 Repository 模式（解耦前端与后端）

既然前端（React/Redux）和后端（MCP 服务）都需要读写数据，为了不让前端直接依赖 SQL，你应该在 TypeScript 中引入 **Repository（仓储）模式**。

```typescript
// 1. 定义领域接口
interface TaskRepository {
  getById(id: string): Promise<TaskEntity | null>;
  getByProject(projectId: string): Promise<TaskEntity[]>;
  save(task: TaskEntity): Promise<void>;
}

// 2. 本地纯前端实现（用于快速单机开发、Mock 数据）
class JsonTaskRepository implements TaskRepository {
  // 读写 json 文件
}

// 3. 真正的 SQLite 实现（用于 MCP 后端）
class SQLiteTaskRepository implements TaskRepository {
  private db: any;
  constructor() { this.db = new Database('...'); }
  async getById(id: string) { /* 执行 SELECT */ }
  async save(task: TaskEntity) { /* 执行 INSERT OR REPLACE */ }
}
```

**这样做的好处：**

1. 你的 React 前端还是通过 Redux 管理状态，但它的初始数据来自 `fetch('/api/tasks')` 或 MCP。
2. 你的 MCP 服务后台，直接调用 `SQLiteTaskRepository` 进行数据的增删改查。
3. 如果以后换用其它数据库（比如云端数据库），只需新增一个实现类，不改业务代码。

---

### 5. 版本控制（Git）怎么办？

你可能会担心：“如果换成了 `.db` 文件，还怎么利用 Git 提交记录和 HMDD 呢？”

- **方案 A（数据与代码分离）**：`.db` 文件作为本地运行时的状态数据库，**不要**提交到 Git 仓库里。Git 只管理 `SKILL.md`、`AGENTS.md` 和代码。
- **方案 B（Git 驱动的数据导出）**：在后端定时（比如每 5 分钟）将 SQLite 的数据导出为一个格式化好的 `tasks.json` 或 `state.yaml`，然后通过 Git 提交这个 JSON 文件。这样，你依然能利用 Git 做 Diff，而本地的高频读写则全部由 SQLite 承担。

### 总结

你现在处于一个**“单机原型”向“分布式协作系统”**跨越的关口。
**JSON 适合做配置，SQLite 才适合做状态。**

立刻切换到 `tjs:sqlite`，把多 Agent 并发读写的问题交托给底层数据库引擎，你才能把精力集中在 HMDD 的并行探查、MCP 协议分发和异构图谱的构建上。这是你走向“小 OS”必须要打的底层基建。

---

## 实现（按讨论落地）

**结论**：走 DSH 的路线，但把「Repository 模式」放在**后端边界**——页面完全不变，仍然收发一整份 `Library` JSON；变的是它落在哪里。

```
page ⇄ tiny.api ⇄ SQLite(todo.db) ──(防抖导出)──► todo.json（跨机合并用）
```

- **文件位置**（按选择）：同一个 synced 目录、并排；`todo.db` 是本地真相，`todo.json` 仍是可合并的便携副本。
  - `~/Library/Mobile Documents/com~apple~CloudDocs/Todo/todo.db`
  - `~/Library/Mobile Documents/com~apple~CloudDocs/Todo/todo.json`
- **表结构**：一实体一表（tasks / projects / memos / links / agents / agent_runs …），常用筛选项单独成列并建索引（`project_id`、`stage`、`status`、`completed_at`、`when_key`、`ord`、`updated_at`、`deleted_at`），整个实体另存 `payload` JSON —— 加字段不用写迁移。
- **新增 `backend/db.ts`**：`openDb()`（建表 + `integrity_check` + schema 版本）、`readLibrary()`（拼回 `Library` 并走 `normalizeLibrary`）、`writeLibrary()`（一个事务内 upsert；库中不再出现的 id 视为删除并删行——因为 `normalizeLibrary` 已削掉墓碑）、`readEntity()` / `find()`（按索引列取单实体/一组，给以后的局部更新用）、`info()`。
- **写入路径**：页面 `save` → 合并磁盘导出 → 一个事务写库 → 原子写 `todo.json`（防抖、temp+rename）。
- **远端路径**：watcher 看到别的机器改了 `todo.json` → 合并 → 写库 → `sync:remote` 推给页面。
- **容错**：`.db` 在 iCloud 可能被截断，`PRAGMA integrity_check` 失败就把文件改名 `todo.db.unusable-<ts>`（不删），下次启动从 `todo.json` 重新导入；SQLite 完全打不开时退回只读写 JSON（老行为）。
- **journal**：`DELETE` 而非 WAL —— iCloud 只同步 `.db` 单文件，`-wal`/`-shm` 不会被带过去。
- **可观测**：后端 `db:info`（path / schema / 每表行数 / 大小 / journal），Settings → iCloud Sync 多一行 `SQLite · 147 rows · 240 KB`。

**验证（真机）**

1. 首次启动日志 `todo: imported todo.json into todo.db`；`todo.db` 里 tasks 30 / projects 10 / memos 7 / links 36 / agents 5 / runs 11，与导出一致。
2. 页面点一个待办完成 → `todo.db` 对应行 `status=completed, stage=done, completed_at` 落库。
3. MCP `create_task` → DB 行 + 索引列（project_id/stage）+ 导出同时出现；`delete_task` → 行保留但 `deleted_at` 置位（墓碑），live 行数减一。
4. 模拟另一台机器直接改 `todo.json`（新增一条 `machine=other-mac.local`）→ 3 秒内该行出现在 `todo.db`，Settings 显示 "updates merged from another device"。
5. 独立单测（tjs 直接跑打包后的 db.ts）：写→读回字段无损、`find` 用索引列、重开库数据在、故意写坏文件 → `openDb` 返回 `null`（触发重建）、丢掉一条后重写 → 行被删（pruning）。
6. `npm run build` ✓ ｜ 后端 `tsc --noEmit` ✓ ｜ `oxlint` 0 error。

## 验证结果（2026-12-05 真机，v0.76.1）

按上表逐条跑了一遍，DB 与导出全程一致（tasks 38 / projects 11 / memos 7 / links 36 / linkCategories 8 /
skillLinks 12 / tags 7 / agents 5 / agentModels 11 / agentProviders 5 / mcpServers 3 / runs 11 /
areas 3），`pragma integrity_check` = ok，`journal_mode` = delete。

| # | 项 | 结果 |
|---|----|------|
| 1 | 首次导入 | 把 `todo.db` 移走重启 → `todo: imported todo.json into todo.db`，重建后 13 张表行数与导出一致 |
| 2 | 页面完成待办 | 未手动点（同一路径下的 MCP 写入已覆盖 `status/stage/completed_at` 落库） |
| 3 | MCP create/delete | create 后行 + 索引列（project_id/stage/ord）与 `todo.json` 同时出现；delete 后行保留、`deleted_at` 置位且 tombstone 带 `deletedAt` 导出（跨机合并需要），live 行数 33→32 |
| 4 | 外机改 todo.json | 手工插入 `machine=other-mac.local` 的任务 → 6 秒内出现在 `todo.db`，页面收到 `sync:remote`；Settings 显示 “3 updates merged from another device” |
| 5 | 坏文件 | 用 4 KB 随机字节覆盖 `todo.db` 重启 → `todo: todo.db unreadable, rebuilt from the export .../todo.db.unusable-<ts>`，原文件保留、从导出重建、行数一致 |
| 6 | `db:info` | Settings → iCloud Sync 显示 `SQLite · 160 rows · 256 KB` |
| 7 | 构建 | `npm run build` ✓ ｜ 后端 `tsc --noEmit` ✓ ｜ `oxlint` 0 error（34 warnings，既有） |

两处与文档不一致、值得记住：

- **墓碑会导出**：`delete_task` 的行保留 `deleted_at`，导出的实体也带 `deletedAt`（不是被 `normalizeLibrary` 削掉）——否则别的机器无法知道“这条被删了”。所以导出里的任务数 ≥ live 任务数。
- **真实 project key 是 `tinytodo`**，不是 `AGENTS.md` / `tiny-todo.json` 里写的 `tiny-todo`；按配置跑 `npm run todo:init` 会新建一个重复项目，而不是链到现有项目。

**没做的（留给后面）**

- CouchDB / Sync Gateway：接口都走 `db.ts`，将来加一个远端实现即可。
- 局部更新 API：页面仍是整库保存（MCP 侧已是「读-改-写」），`readEntity`/`find` 已就位。
- Git 作为导出载体：导出目前仍落在 iCloud（本次选择），`writeExport()` 是唯一出口，换路径只动一处。
