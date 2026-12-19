/**
 * Data model shared by the page and the backend.
 *
 * Everything is plain JSON so the whole library can live in a single file in
 * iCloud Drive and merge item-by-item across devices (last write wins, per
 * entity, by `updatedAt`).
 */

/** 当前库文件格式版本；迁移逻辑按它判断是否需要升级。 */
export const LIBRARY_VERSION = 19

/** 实体主键：带前缀的短随机串（如 `task_…`）。 */
export type Id = string

/** 任务生命周期状态；看板的 `done` 列对应 `completed`。 */
export type TaskStatus = 'open' | 'completed' | 'canceled'

/** Kanban column a task lives in. `done` mirrors `status === 'completed'`. */
export type KanbanStage = 'inbox' | 'todo' | 'doing' | 'done'

/** 看板四列按从左到右的固定顺序排列。 */
export const KANBAN_STAGES: KanbanStage[] = ['inbox', 'todo', 'doing', 'done']

/** Reserved shortcut kinds for the Stage 2 dock (not persisted yet). */
export type ShortcutKind = 'url' | 'folder' | 'book'

/** Stage 2 dock 里的一个预留快捷入口（尚未持久化）。 */
export interface ShortcutSlot {
  kind: ShortcutKind
  /** Where the shortcut points: a URL, a folder path, or a book path. */
  target: string
}

/** `'someday'`, a local `YYYY-MM-DD` day, or null (= anytime / inbox). */
export type When = 'someday' | string | null

/** 优先级：0 = 无，1 = 低，2 = 中，3 = 高；对应 `PRIORITY_COLORS`。 */
export type Priority = 0 | 1 | 2 | 3

/** 重复频率：日 / 周 / 月 / 年。 */
export type RepeatFreq = 'daily' | 'weekly' | 'monthly' | 'yearly'

/** 任务的重复规则：按 `interval` 个 `freq` 周期重置。 */
export interface RepeatRule {
  freq: RepeatFreq
  interval: number
}

/** 任务清单里的一项步骤或验收标准。 */
export interface ChecklistItem {
  id: Id
  title: string
  done: boolean
  /**
   * Stage 53 — 验收标准 vs 普通步骤。`true` 是「必须满足」：验收时未勾选就必须
   * 说明原因。旧库没有这个字段，一律按「建议满足」读。
   */
  required?: boolean
}

/**
 * 一条待办：任务卡的全部持久化字段。
 *
 * `notes` 存 markdown 文本；实体之间的关联都走 id（`projectId` / `tagIds` /
 * `proposalId` 等），跨设备合并按 `updatedAt` 逐项取新。
 */
export interface Task {
  id: Id
  title: string
  notes: string
  status: TaskStatus
  /** kanban column; derived from status/project/date for older libraries */
  stage: KanbanStage
  /** null = Inbox */
  projectId: Id | null
  tagIds: Id[]
  /** scheduled bucket: a day key, 'someday', or null */
  when: When
  /** hard due date, a day key */
  deadline: string | null
  priority: Priority
  checklist: ChecklistItem[]
  repeat: RepeatRule | null
  /** Stage 29 — pinned tasks sort above the rest of their list / column */
  pinned: boolean
  /**
   * Stage 38 — an agent finished this and handed it in: it stays in `doing`
   * but sits in the board's 待验收 half until a human accepts (→ done) or sends
   * it back (→ null). Null = not waiting for review.
   */
  reviewAt: string | null
  /**
   * Stage 53 — 最近一次退回的原因。退回必须写原因（写在这里），下一次派单会把它
   * 作为上下文交给 agent；验收通过后清空。
   */
  reviewNote: string
  /**
   * Stage 30 — the research to-do this one was spun out of. A completed
   * research task leaves a memo that is really “now go build this”; the follow-
   * up task points back so both ends can show the link.
   */
  sourceTaskId: Id | null
  /**
   * Stage 30 — the memo the follow-up was drafted from. One memo yields one
   * follow-up; the link is what the Research page checks before offering the
   * button again.
   */
  sourceMemoId: Id | null
  /**
   * P0-6 — the proposal (same-origin aggregation node) this task belongs to.
   * One task belongs to at most one proposal; cross-cutting filters stay tags.
   */
  proposalId: Id | null
  /** manual ordering inside a list */
  order: number
  /**
   * Stage 12 — where the work landed. `commit` is a git rev (usually the short
   * sha shown in the tree) and is matched by prefix, so a 7-char hash still
   * finds its todo; old libraries get `''` and simply never match a commit.
   */
  commit: string
  /** Stage 83 — git branch the work happened on, e.g. `Agent-Self-Evolve` */
  branch: string
  /** Stage 83 — linked worktree folder or name hint; empty = main tree / unknown */
  worktree: string
  /** Stage 85 — URI of the Stage/ audit note for this work, e.g. tiny-todo://projects/<key>/stages/Stage84.md */
  stageUri: string
  /** the machine that did the work, e.g. `mac-mini.local` */
  machine: string
  /** the model that did the work — a model id from the Academy, or any label */
  model: string
  createdAt: string
  updatedAt: string
  completedAt: string | null
  /** tombstones keep deletions in sync across devices */
  deletedAt: string | null
}


/* ─────────────────────────── Task runs (Stage 11) ──────────────────────── */

/** Where a run can fail — the codes the UI and assistant report. */
export const AGENT_ERROR_CODES = [
  'INVALID_PARAMS',
  'NO_MODEL_BOUND',
  'MODEL_DISABLED',
  'PROVIDER_MISSING',
  'PAID_MODEL_NOT_ALLOWED_FOR_TASK',
  'ROLE_TASK_NOT_ALLOWED',
  'MISSING_API_KEY',
  'PROVIDER_UNAVAILABLE',
  'MODEL_CALL_FAILED',
  'TIMEOUT',
  'CANCELED',
  'INTERNAL',
] as const
/** 派单失败的错误码，取自 `AGENT_ERROR_CODES`。 */
export type AgentErrorCode = (typeof AGENT_ERROR_CODES)[number]

/** 一次 agent 运行的状态：进行中 / 成功 / 出错 / 已取消。 */
export type RunStatus = 'running' | 'ok' | 'error' | 'canceled'

/**
 * Stage 53 — 一次运行留下的验证证据。只存元数据（命令、退出码、测试计数、改动
 * 统计），不存命令输出正文：证据用来判断「做没做」，不是第二份内容存储。
 */
export interface RunCommandEvidence {
  /** 实际跑的命令行，已压成一行 */
  command: string
  /** 退出码；agent 没拿到时为 null（例如超时被杀） */
  exitCode: number | null
  /** 一行结果摘要，可空 */
  summary: string
}

/** 测试结果摘要：总数 / 通过数 / 失败数与一行说明。 */
export interface RunTestEvidence {
  total: number | null
  passed: number | null
  failed: number | null
  summary: string
}

/** 改动统计：涉及文件数、新增行数、删除行数。 */
export interface RunDiffEvidence {
  files: number
  insertions: number
  deletions: number
}

/** 失败测试的定位元数据（Stage 79）：仅 name + 可选 file/line + 单行摘要，不含 stack/日志正文。 */
export interface RunFailureEvidence {
  name: string
  file: string
  line: number | null
  message: string
}

/** failures[] 最大条数（normalize 与 UI 模板共用）。 */
export const RUN_FAILURE_LIMIT = 10
/** 失败测试 name 最大字符数。 */
export const RUN_FAILURE_NAME_LIMIT = 200
/** 失败测试 file 路径最大字符数。 */
export const RUN_FAILURE_FILE_LIMIT = 300
/** 失败测试单行 message 最大字符数。 */
export const RUN_FAILURE_MESSAGE_LIMIT = 200

/** 一次运行的验证证据集合：命令、测试、失败定位与 diff。 */
export interface RunVerification {
  commands: RunCommandEvidence[]
  tests: RunTestEvidence | null
  diff: RunDiffEvidence | null
  failures: RunFailureEvidence[]
  /** 证据从哪里来：agent 经 MCP 回报、人/后端补录、git，或后端自动运行清单 */
  source: 'agent' | 'manual' | 'git' | 'run'
  recordedAt: string
  /** Stage 80 — 后端自动采集的运行清单（git / 环境 / 依赖 / 工具统计），旧记录没有 */
  manifest?: RunManifest
}

/** 一次工具调用的计数摘要（只存名称与次数，不存参数 / 输出正文）。 */
export interface RunToolCallCount {
  name: string
  total: number
  ok: number
  error: number
}

/** 运行清单里的环境版本（短字符串）。 */
export interface RunEnvVersions {
  node: string
  pi: string
  app: string
}

/** Stage 84 — where a run worked: an isolated git worktree or the shared repo folder. */
export type RunWorkspaceMode = 'worktree' | 'shared'

/** Stage 84 — lifecycle of a run workspace after the run ends. */
export type RunWorkspaceCleanup = 'active' | 'kept' | 'cleaned' | 'rolled_back' | 'shared'

/** Stage 84 — metadata-only description of the workspace bound to one run. */
export interface RunWorkspace {
  mode: RunWorkspaceMode
  /** folder the agent actually ran in (the linked worktree path when isolated) */
  path: string
  /** branch checked out in the run worktree (null for shared / detached) */
  branch: string | null
  /** the project's main working tree */
  mainCwd: string
  /** commit the run started from */
  baseSha: string | null
  /** branch the main tree was on when the run started */
  baseBranch: string | null
  /** whether the main tree had uncommitted changes at run start */
  mainDirtyBefore: boolean | null
  cleanup: RunWorkspaceCleanup
  /** true when a successful run auto-committed leftover changes on the run branch */
  autoCommitted: boolean
  rolledBackAt: string | null
}

/** Stage 80 — 自动采集的运行清单（元数据，不含日志 / 依赖清单正文）。 */
export interface RunManifest {
  startSha: string | null
  endSha: string | null
  branch: string | null
  dirtyBefore: boolean | null
  dirtyAfter: boolean | null
  cwd: string
  env: RunEnvVersions
  /** lockfile 的 sha256 前缀（或等价摘要），不存包列表正文 */
  dependencyDigest: string | null
  toolCalls: RunToolCallCount[]
  /** 相对 startSha 的 diff 统计（含提交与工作区改动） */
  diff: RunDiffEvidence | null
  /** Stage 84 — per-run worktree / snapshot workspace metadata */
  workspace?: RunWorkspace | null
  capturedAt: string
}

/** Stage 80 — 运行自述状态：Stage / Intent / Next Risks。 */
export type RunProgressState = 'exploring' | 'editing' | 'testing' | 'blocked' | 'finishing'

/** Stage 80 — 一次运行的当前自述（状态 / 正在做 / 意图 / 下一步风险）。 */
export interface RunProgress {
  state: RunProgressState
  doing: string
  intent: string
  nextRisks: string[]
  updatedAt: string
}

/** 这次运行是否留下了至少一条非空的验证证据。 */
export function hasRunEvidence(run: AgentRun | null | undefined): boolean {
  const verification = run?.verification
  if (!verification) return false
  return (
    verification.commands.length > 0 ||
    verification.tests !== null ||
    (verification.failures?.length ?? 0) > 0 ||
    (verification.diff !== null &&
      (verification.diff.files > 0 || verification.diff.insertions > 0 || verification.diff.deletions > 0)) ||
    Boolean(verification.manifest)
  )
}

/**
 * One run of the pi agent on a to-do. Written twice — `running` when it starts,
 * then finalised — so the history keeps the timing and stays readable after
 * the card is edited or deleted.
 */
export interface AgentRun {
  id: Id
  agentId: Id
  agentName: string
  modelId: Id
  /** the to-do this was dispatched for, when there was one */
  taskId: Id | null
  projectId: Id | null
  prompt: string
  status: RunStatus
  errorCode: AgentErrorCode | null
  error: string
  output: string
  durationMs: number
  /**
   * Stage 53 — 这次运行自己留下的证据。空 = 没有证据，验收面板会直说，而不是
   * 让人去读 agent 的自述。
   */
  verification: RunVerification | null
  /** Stage 80 — 运行自述：状态 / 正在做 / 意图 / 下一步风险（可选） */
  progress?: RunProgress | null
  startedAt: string
  finishedAt: string | null
  deletedAt: string | null
  updatedAt: string
}

/** 运行是否已经结束（不再是 `running`）。 */
export function isRunFinished(run: AgentRun): boolean {
  return run.status !== 'running'
}

/**
 * A markdown memo attached to a to-do. One to-do can own any number of memos;
 * `taskId` is nullable so a memo survives (as a loose note) if its to-do is
 * deleted, and can be re-attached later.
 */
export interface Memo {
  id: Id
  taskId: Id | null
  title: string
  /** markdown source; empty while `bodyLoaded` is false (a summary row) */
  body: string
  /**
   * Stage 49 — whether `body` is the real markdown.
   *
   * The database keeps every memo whole, but what crosses the tiny API to the
   * page is a *summary*: title, excerpt, and `bodyLoaded: false`. Opening the
   * memo fetches the body (`memo:get`); saving sends it back only when the page
   * has it, which is why a summary row is never treated as “the body is now
   * empty” (see `mergeMemos` / `backend/storage.ts`).
   */
  bodyLoaded: boolean
  /** first lines of the body as plain text, so a summary can still be previewed */
  excerpt: string
  pinned: boolean
  order: number
  createdAt: string
  updatedAt: string
  deletedAt: string | null
}

/**
 * Where a project's source lives (Stage 7). `local` is an absolute folder path
 * on this machine; `remote` is a git URL the backend clones into the app cache
 * the first time the graph is opened.
 */
export type RepoKind = 'local' | 'remote'

/** 支持的仓库类型列表。 */
export const REPO_KINDS: RepoKind[] = ['local', 'remote']

/** 项目源码位置：本地文件夹路径或远程 git 仓库地址。 */
export interface RepoRef {
  kind: RepoKind
  /** absolute folder path (`local`) or a git URL such as https://…/repo.git (`remote`) */
  target: string
}

/** 一个项目：任务、备忘录、git 仓库与文档的归属容器。 */
export interface Project {
  id: Id
  /** stable, human-typable handle used by `tiny-todo://projects/<key>` */
  key: string
  title: string
  notes: string
  areaId: Id | null
  color: string
  icon: string
  /** null = this project has no git repo, so no git tree is shown */
  repo: RepoRef | null
  /**
   * Stage 28 — put the project to sleep after this many days without a commit.
   * `null` disables the automatic check; a manual suspension still works.
   */
  suspendAfterDays: number | null
  /** set = asleep: no document/Snapshot scan, listed under “Suspended” */
  suspendedAt: string | null
  /** who put it to sleep — the inactivity check, or the person in the app */
  suspendedBy: 'auto' | 'manual' | null
  order: number
  createdAt: string
  updatedAt: string
  completedAt: string | null
  deletedAt: string | null
}

/** 项目分组（侧栏「领域」），用于给项目归类。 */
export interface Area {
  id: Id
  title: string
  color: string
  order: number
  createdAt: string
  updatedAt: string
  deletedAt: string | null
}

/** 任务标签；`preset` 非空时标题随界面语言同步。 */
export interface Tag {
  id: Id
  title: string
  color: string
  /**
   * Stage 29 — a starter tag the app owns. Its `title` is kept in sync with the
   * UI language (`preset` names the pair in i18n), so a language switch
   * relabels it instead of leaving “Research” in a Chinese sidebar.
   */
  preset: string | null
  /** Pinned tags sort at the top of the sidebar and every tag picker. */
  pinned: boolean
  order: number
  createdAt: string
  updatedAt: string
  deletedAt: string | null
}

/**
 * A skill from the SKILL-ROUTE catalog attached to a project.
 *
 * The skill itself lives outside the library (it is a file on disk, see
 * `shared/skills.ts`); only the link is persisted, so attaching a skill costs
 * a few bytes and syncs through iCloud like everything else.
 */
export interface SkillLink {
  id: Id
  /** catalog id, e.g. `sk_repo-frontend-tinyjs` */
  skillId: string
  projectId: Id
  /** what this project uses the skill for */
  note: string
  order: number
  createdAt: string
  updatedAt: string
  deletedAt: string | null
}

/**
 * How a shelf link may be consumed. `human-only` keeps it out of agent reach
 * (a login wall, a site that forbids scraping); `mcp-proxy` lets the backend
 * fetch and clean the page; `api-endpoint` says the URL already returns data an
 * agent can read verbatim (JSON, plain text).
 */
export type LinkAccessMode = 'human-only' | 'mcp-proxy' | 'api-endpoint'

/** 链接可被消费的全部访问模式。 */
export const LINK_ACCESS_MODES: LinkAccessMode[] = ['human-only', 'mcp-proxy', 'api-endpoint']

/**
 * A dev web link kept in the dock's link shelf (Stage 6).
 *
 * Both the link and its category live in the library so they sync through
 * iCloud like everything else; nothing about a link is fetched at runtime, so
 * the page works offline and the catalog is yours to edit.
 */
export interface WebLink {
  id: Id
  /** null = 未分类 / no category */
  categoryId: Id | null
  title: string
  url: string
  notes: string
  /** how an agent may read it — see `LinkAccessMode` */
  accessMode: LinkAccessMode
  /** stuck to the top of its category */
  pinned: boolean
  order: number
  createdAt: string
  updatedAt: string
  deletedAt: string | null
}

/** A user-edit group of links, e.g. “TS/JS”, “LLM”. */
export interface LinkCategory {
  id: Id
  title: string
  color: string
  order: number
  createdAt: string
  updatedAt: string
  deletedAt: string | null
}

/* ─────────────────────────── Same-origin aggregation (P0-6) ────────────────
 *
 * 一次调研或大讨论会拆出多张任务卡，它们共享同一个中心目标。标签是多对多的
 * 横切分类，回答不了“这次整体完成度多少 / 这张卡从哪来 / 能不能归档”。Proposal
 * 就是那个中心节点：任务通过 `proposalId` 一对一归属，状态与完成度由聚合推导。
 */

/** 提案状态：中长期计划、草稿、进行中、已完成、已归档。 */
export type ProposalStatus = 'backlog' | 'drafting' | 'active' | 'done' | 'archived'

/** 全部提案状态，按生命周期顺序排列。 */
export const PROPOSAL_STATUSES: ProposalStatus[] = [
  'backlog',
  'drafting',
  'active',
  'done',
  'archived',
]

/** 同源任务聚合节点：一个中心目标 + 归属它的任务卡。 */
export interface Proposal {
  id: Id
  /** 归属项目；提案始终挂在一个项目下 */
  projectId: Id
  title: string
  /** 一句话中心目标 */
  goal: string
  /** `done` 由名下任务推导提示，`archived` 才手工设置 */
  status: ProposalStatus
  /** 溯源：调研文档、memo、tiny-todo:// 链接 */
  sourceLinks: string[]
  /**
   * 提案层级 — 父提案。六步流程里 ③ /to-tickets 拆出来的执行子提案挂在这里；
   * null = 顶层。只做一层嵌套，子提案仍是独立节点，不并进父提案。
   */
  parentProposalId: Id | null
  order: number
  createdAt: string
  updatedAt: string
  deletedAt: string | null
}

/* ─────────────────────────── Resolution records (Stage 77) ────────────────
 *
 * 人类信箱 P1 — 每次验收通过/退回、提案收尾留下的可同步决议记录。
 * 只保存决定、原因与当时证据的元数据快照（不复制命令输出正文 / memo 正文）。
 */

/** 决议来源类型：验收通过 / 验收退回 / 提案收尾 / 偏差接受 / 人工介入 / 咨询回答。 */
export type ResolutionKind =
  | 'review-accept'
  | 'review-return'
  | 'proposal-close'
  | 'divergence-accepted'
  | 'human-intervention'
  | 'consult-answered'

/** 决议结果。 */
export type ResolutionDecision = 'accepted' | 'returned' | 'closed' | 'answered'

/** 与 rubric.DoneGrade 同形，避免 types ↔ rubric 的运行时循环依赖。 */
export type ResolutionGrade = 'complete' | 'mostly-complete' | 'needs-rework' | 'needs-human'

/** 决议那一刻的轻量基线快照（只存计数 / 元数据，不存正文），用于 delta-first 评审。 */
export interface ResolutionSnapshot {
  /** 当时已勾选的清单项 id */
  checklistDone: Id[]
  checklistTotal: number
  requiredTotal: number
  requiredMet: number
  commit: string
  runId: Id | null
  evidenceRecordedAt: string | null
  testsPassed: number | null
  testsTotal: number | null
  testsFailed: number | null
  diffFiles: number | null
  diffInsertions: number | null
  diffDeletions: number | null
}

/** 一次人工直接介入：改了什么、为什么改、是否已更新执行计划（只存 hash 与短文本）。 */
export interface InterventionRecord {
  target: string
  beforeHash: string
  afterHash: string
  intent: string
  linkedCommentId: string | null
  updatesExecutedPlan: boolean
}

/** 一条可同步的决议记录：决定、理由与当时证据的元数据快照。 */
export interface ResolutionRecord {
  id: Id
  kind: ResolutionKind
  projectId: Id | null
  taskId: Id | null
  proposalId: Id | null
  runId: Id | null
  grade: ResolutionGrade | null
  /** 决定当时的运行证据摘要（元数据），没有证据为 null */
  evidence: RunVerification | null
  decision: ResolutionDecision
  /** 退回原因 / 提案收尾状态 / 偏差 id / 介入原因等简短说明；不是正文 */
  note: string
  decidedBy: 'human'
  decidedAt: string
  createdAt: string
  updatedAt: string
  deletedAt: string | null
  /** Stage 78 — delta-first 基线快照；旧记录没有这个字段 */
  snapshot?: ResolutionSnapshot
  /** Stage 81 — 可追踪的直接介入元数据；仅 human-intervention 使用 */
  intervention?: InterventionRecord
}

/** Stage 81 — 可寻址评审评论的锚点类型。 */
export type ReviewCommentAnchorKind =
  | 'checklist-item'
  | 'task-notes'
  | 'run-evidence'
  | 'evidence-command'
  | 'diff-file'
  | 'proposal-goal'
  | 'plan-step'

/** Stage 81 — 评论锚点：指向具体验收项 / 证据 / diff 文件 / 提案目标 / 计划步骤。 */
export interface ReviewCommentAnchor {
  kind: ReviewCommentAnchorKind
  id: string
  label: string
}

/** Stage 81 — Agent 解决评论时附带的实际变化链接（delta）。 */
export interface ReviewCommentDelta {
  runId: Id | null
  commit: string | null
  evidenceAdded: boolean
  checklistChanged: boolean
  planStep: string | null
}

/** Stage 81 — 评论解决记录：谁解决、说明、关联 delta 与时间。 */
export interface ReviewCommentResolution {
  resolvedBy: 'human' | 'agent'
  note: string
  delta: ReviewCommentDelta
  resolvedAt: string
}

/** Stage 81 — 评论状态。 */
export type ReviewCommentStatus = 'open' | 'resolved' | 'wontfix'

/** Stage 82 — 咨询请求状态：待回答 / 已回答 / 已取消。 */
export type ConsultationStatus = 'open' | 'answered' | 'canceled'

/** Stage 82 — 咨询请求的一个选项。 */
export interface ConsultationOption {
  id: Id
  label: string
  tradeoff: string
  recommended: boolean
}

/** Stage 82 — 人对咨询请求的回答（选项 + 备注 + 时间）。 */
export interface ConsultationAnswer {
  optionId: Id
  note: string
  decidedAt: string
}

/** Stage 82 — Agent 异步向人提问的结构化咨询请求（Inbox not interrupt）。 */
export interface Consultation {
  id: Id
  projectId: Id | null
  taskId: Id | null
  proposalId: Id | null
  question: string
  options: ConsultationOption[]
  recommendation: string
  riskNote: string
  blocking: boolean
  /** tiny-todo:// or http(s) links the human can inspect before answering */
  evidenceLinks: string[]
  status: ConsultationStatus
  answer: ConsultationAnswer | null
  resolutionId: Id | null
  createdAt: string
  updatedAt: string
  deletedAt: string | null
}

/** Stage 81 — 可寻址评审评论：有状态、有解决记录，Agent 回复必须回链 delta。 */
export interface ReviewComment {
  id: Id
  projectId: Id | null
  taskId: Id | null
  proposalId: Id | null
  parentId: Id | null
  anchor: ReviewCommentAnchor
  body: string
  status: ReviewCommentStatus
  author: 'human' | 'agent'
  resolution: ReviewCommentResolution | null
  createdAt: string
  updatedAt: string
  deletedAt: string | null
}

/** 整个本地库的可序列化快照；单文件同步与合并都以它为单位。 */
export interface Library {
  version: number
  tasks: Task[]
  memos: Memo[]
  projects: Project[]
  areas: Area[]
  tags: Tag[]
  /** P0-6 — 同源任务聚合节点 */
  proposals: Proposal[]
  skillLinks: SkillLink[]
  linkCategories: LinkCategory[]
  links: WebLink[]
  agentRuns: AgentRun[]
  /** Stage 77 — 人类信箱 P1 决议记录 */
  resolutions: ResolutionRecord[]
  /** Stage 81 — 可寻址评审评论 */
  reviewComments: ReviewComment[]
  /** Stage 82 — 结构化咨询请求（Agent 异步向人提问） */
  consultations: Consultation[]
  /** set once the starter catalog has been laid down; null = never seeded */
  linksSeededAt: string | null
  /** Stage 29 — set once the starter tags have been laid down */
  tagsSeededAt: string | null
  updatedAt: string
}

/** 项目可选的强调色色板（十六进制）。 */
export const PROJECT_COLORS = [
  '#6d5efc',
  '#0a84ff',
  '#30b0c7',
  '#30d158',
  '#ff9f0a',
  '#ff453a',
  '#ff375f',
  '#bf5af2',
] as const

/** 各优先级对应的颜色；0 为透明（不高亮）。 */
export const PRIORITY_COLORS: Record<Priority, string> = {
  0: 'transparent',
  1: '#0a84ff',
  2: '#ff9f0a',
  3: '#ff453a',
}

/** 生成带前缀的短随机 id（如 `task_ab12cd34ef56`）。 */
export function createId(prefix = 'id'): Id {
  const random =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID().replaceAll('-', '').slice(0, 12)
      : Math.random().toString(36).slice(2, 14)
  return `${prefix}_${random}`
}

/** 创建一个空库（带上当前 `LIBRARY_VERSION` 与时间戳）。 */
export function emptyLibrary(): Library {
  return {
    version: LIBRARY_VERSION,
    tasks: [],
    memos: [],
    projects: [],
    areas: [],
    tags: [],
    skillLinks: [],
    linkCategories: [],
    links: [],
    agentRuns: [],
    proposals: [],
    resolutions: [],
    reviewComments: [],
    consultations: [],
    linksSeededAt: null,
    tagsSeededAt: null,
    updatedAt: new Date().toISOString(),
  }
}
