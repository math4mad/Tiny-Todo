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
