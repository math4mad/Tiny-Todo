/**
 * Data model shared by the page and the backend.
 *
 * Everything is plain JSON so the whole library can live in a single file in
 * iCloud Drive and merge item-by-item across devices (last write wins, per
 * entity, by `updatedAt`).
 */

/** 当前库文件格式版本；迁移逻辑按它判断是否需要升级。 */
export const LIBRARY_VERSION = 15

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


/* ─────────────────────────── Agent configuration (Stage 10) ───────────────
 *
 * Migrated from Agent-Academy (only the configuration half; the BrainStorm
 * meeting room is a later stage). Everything here syncs through iCloud except
 * the API keys themselves: a provider stores the *name* of the environment
 * variable (`apiKeyEnv`) while the key value lives in the local app store
 * (`secret.<providerId>`) and never enters the library file.
 */

/** v1: every provider is an OpenAI-compatible endpoint. */
export type ProviderKind = 'openai-compatible'

/** Free (incl. local) vs paid — paid models may only run plan/decision/review. */
export type Billing = 'free' | 'paid'
/** 全部计费档位，按从免费到付费排序。 */
export const BILLING_TIERS: Billing[] = ['free', 'paid']

/** 一个模型提供方（v1 均为 OpenAI 兼容端点）；API key 本身只存本地。 */
export interface AgentProvider {
  id: Id
  name: string
  kind: ProviderKind
  /** OpenAI-compatible base URL, including /v1 */
  baseURL: string
  /** environment variable that may hold the key; the key itself is local-only */
  apiKeyEnv: string
  apiKeyRequired: boolean
  /** optional instance label when one vendor has several accounts / endpoints */
  displayName?: string
  /** optional #rrggbb accent overriding the hash-derived avatar colour */
  accentColor?: string
  /** shipped with the app (still editable / removable) */
  builtin: boolean
  order: number
  createdAt: string
  updatedAt: string
  deletedAt: string | null
}

/** 提供方下的一个可选模型，含计费档位与上下文窗口。 */
export interface AgentModel {
  /** `${providerId}/${providerModelId}`, so a call log can be reconciled */
  id: Id
  providerId: Id
  providerModelId: string
  label: string
  billing: Billing
  contextWindow?: number
  /** Stage 61 — efforts this model accepts; absent = no declared limit */
  efforts?: ChatEffort[]
  /** Stage 61 — false disables the effort selector for this model */
  supportsReasoning?: boolean
  enabled: boolean
  builtin: boolean
  order: number
  createdAt: string
  updatedAt: string
  deletedAt: string | null
}

/** HMDD roles (ref1) plus the BrainStorm roles kept for the meeting room. */
export const AGENT_ROLES = [
  'worker',
  'coding-reviewer',
  'brainstorm-reviewer',
  'fusion',
  'orchestrator',
  'discussant',
  'summarizer',
] as const
/** 智能体角色，取自 `AGENT_ROLES`。 */
export type AgentRole = (typeof AGENT_ROLES)[number]

/** 智能体可承担的任务类型（编码 / 测试 / 规划 / 决策 / 审核 / 融合）。 */
export const AGENT_TASK_TYPES = ['coding', 'test', 'plan', 'decision', 'review', 'fusion'] as const
/** 单个任务类型，取自 `AGENT_TASK_TYPES`。 */
export type AgentTaskType = (typeof AGENT_TASK_TYPES)[number]

/** Paid models are only allowed for these task types — under the strict policy. */
export const PAID_TASK_TYPES: AgentTaskType[] = ['plan', 'decision', 'review']

/**
 * How strictly money is guarded. Agent-Academy's rule ("付费只做规划/决策/审核")
 * is a *policy*, not a law of physics: someone paying for DeepSeek wants to code
 * with it. `any` (the default here) lets any enabled binding run; `strict`
 * enforces the Academy matrix and is what a shared/free-first setup should use.
 */
export type BillingPolicy = 'any' | 'strict'
/** 可选的计费策略列表（`any` = 不限制，`strict` = 仅允许免费模型做规划/决策/审核）。 */
export const BILLING_POLICIES: BillingPolicy[] = ['any', 'strict']

/** 每种角色允许承担的任务类型；派单前由 `isTaskAllowedForRole` 校验。 */
export const ROLE_TASK_CONSTRAINTS: Record<AgentRole, AgentTaskType[]> = {
  worker: ['coding', 'test'],
  'coding-reviewer': ['review'],
  'brainstorm-reviewer': ['review'],
  fusion: ['fusion'],
  orchestrator: ['plan', 'decision'],
  discussant: ['plan', 'decision'],
  summarizer: ['decision', 'fusion'],
}

/** One agent instance: a role + a task type + the model it runs on. */
export interface AgentProfile {
  id: Id
  /** Owly / Falcon … — same convention as Agent-Academy */
  name: string
  role: AgentRole
  taskType: AgentTaskType
  /** null = not bound yet (accounted for in the UI, refused by dispatch) */
  modelId: Id | null
  systemPrompt: string
  /** MCP servers this agent may call */
  mcpServerIds: Id[]
  enabled: boolean
  order: number
  createdAt: string
  updatedAt: string
  deletedAt: string | null
}

/** MCP 服务器的传输方式：HTTP 端点或 stdio 子进程。 */
export type McpTransport = 'http' | 'stdio'

/** A global MCP endpoint. The app's own server is the builtin one. */
export interface McpServer {
  id: Id
  name: string
  transport: McpTransport
  /** http: the endpoint URL; stdio: the command to run */
  endpoint: string
  /** stdio only */
  args: string[]
  /** env var / local secret holding the bearer token, if the server needs one */
  tokenEnv: string
  /** the Todo MCP server itself (its URL and token come from the app) */
  builtin: boolean
  enabled: boolean
  order: number
  createdAt: string
  updatedAt: string
  deletedAt: string | null
}

/* ─────────────────────────── Agent dispatch (Stage 11) ──────────────────── */

/** Where a dispatch can fail — same codes the configuration panel shows. */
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

/** 一次运行的验证证据集合：命令、测试与 diff 三部分。 */
export interface RunVerification {
  commands: RunCommandEvidence[]
  tests: RunTestEvidence | null
  diff: RunDiffEvidence | null
  /** 证据从哪里来：agent 经 MCP 回报，或人/后端补录 */
  source: 'agent' | 'manual' | 'git'
  recordedAt: string
}

/** 这次运行是否留下了至少一条非空的验证证据。 */
export function hasRunEvidence(run: AgentRun | null | undefined): boolean {
  const verification = run?.verification
  if (!verification) return false
  return (
    verification.commands.length > 0 ||
    verification.tests !== null ||
    (verification.diff !== null &&
      (verification.diff.files > 0 || verification.diff.insertions > 0 || verification.diff.deletions > 0))
  )
}

/**
 * One dispatch of one agent. Written twice — `running` when it starts, then
 * finalised — so the history keeps the timing of a parallel run and stays
 * readable after the agent or its model is edited / deleted (hence the name,
 * model and billing snapshots).
 */
export interface AgentRun {
  id: Id
  agentId: Id
  agentName: string
  modelId: Id
  billing: Billing
  role: AgentRole
  taskType: AgentTaskType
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
  startedAt: string
  finishedAt: string | null
  deletedAt: string | null
  updatedAt: string
}

/** 运行是否已经结束（不再是 `running`）。 */
export function isRunFinished(run: AgentRun): boolean {
  return run.status !== 'running'
}

/** 该角色是否允许承担这种任务类型（按 `ROLE_TASK_CONSTRAINTS`）。 */
export function isTaskAllowedForRole(role: AgentRole, taskType: AgentTaskType): boolean {
  return ROLE_TASK_CONSTRAINTS[role].includes(taskType)
}

/** 在当前计费策略下，该计费档位是否允许执行这种任务类型。 */
export function isTaskAllowedForBilling(
  billing: Billing,
  taskType: AgentTaskType,
  policy: BillingPolicy = 'any',
): boolean {
  if (policy === 'any') return true
  return billing === 'free' || PAID_TASK_TYPES.includes(taskType)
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
 * One message in a to-do's agent conversation.
 *
 * Messages hang off a single to-do (`taskId` is required) so they merge
 * independently across devices. `sender` is the only routing the MVP needs:
 * the user types, an agent answers (through MCP today, a built-in model later).
 */
export type ChatSender = 'user' | 'agent'

/** What an agent asked the app to do, rendered as an actionable card. */
export type ChatActionType = 'complete_task' | 'update_status' | 'add_memo' | 'create_subtask'

/** 对话动作卡支持的全部动作类型。 */
export const CHAT_ACTION_TYPES: ChatActionType[] = [
  'complete_task',
  'update_status',
  'add_memo',
  'create_subtask',
]

/** 智能体请求应用执行的一个动作（类型 + 参数）。 */
export interface ChatAction {
  type: ChatActionType
  payload: Record<string, unknown>
}

/** P1-3 — how hard a provider should reason before answering. */
export type ChatEffort = 'low' | 'medium' | 'high'

/**
 * P1-3 — a per-conversation override of the model and the effort.
 *
 * `null` on either field means "follow the bot / provider default", so clearing
 * the override is the same operation as restoring the default: nothing is ever
 * written back to the agent, and other rooms keep their own settings.
 */
export interface ChatModelOverride {
  modelId: string | null
  effort: ChatEffort | null
}

/** P0 — entities a chat message can reference as context chips. */
export type ChatContextKind = 'task' | 'proposal' | 'memo' | 'project'

/** P0 — one structured reference; label/uri are snapshots for display and click-through. */
export interface ChatContextRef {
  kind: ChatContextKind
  id: string
  label?: string
  uri?: string
}

/** P1 — a quoted passage from an agent reply that the user cited. */
export interface ChatQuoteRef {
  /** source message id, for jump-back and provenance */
  messageId: string
  /** selected plain text snapshot */
  text: string
  comment?: string
}

/** P1 — a text/file attachment attached to a message. */
export interface ChatAttachment {
  id: string
  name: string
  kind: 'text' | 'file'
  size: number
  /** text snapshot for kind=text (capped by normalize); binaries stay metadata-only */
  content?: string
}

/** P1 — persisted tool / approval timeline entry for a seat reply. */
export type ChatTimelineItem =
  | { kind: 'tool'; name: string; status: 'start' | 'end' | 'error'; summary: string }
  | { kind: 'permission'; requestId?: string; title: string; message: string; decision?: 'allow' | 'deny' }

/** Wire-level facts about the run that produced an agent message. */
export interface ChatMessageMeta {
  runId?: string
  modelId?: string
  errorCode?: string
  /** Stage 31 — the CLI seat that answered (`pi` / `opencode`) */
  seat?: string
  /** Stage 41 — the executor that answered: `seat:pi` / `agent:agent_x` */
  executor?: string
  /** that seat's own session id, so a reader can resume the real thread */
  sessionId?: string
  /** P0 — task / proposal / memo / project references attached to the message */
  contextRefs?: ChatContextRef[]
  /** P1 — quoted snippets from earlier assistant messages */
  quotes?: ChatQuoteRef[]
  /** P1 — text/file attachments sent with the message */
  attachments?: ChatAttachment[]
  /** P1 — tool calls and permission requests persisted on a seat reply */
  timeline?: ChatTimelineItem[]
}

/** 一条任务级或项目级的对话消息（用户或智能体发出）。 */
export interface ChatMessage {
  id: Id
  /** set for a to-do conversation (null on a project-level thread) */
  taskId: Id | null
  /** set for a project conversation; also filled on task messages */
  projectId: Id | null
  sender: ChatSender
  content: string
  /** the agent that wrote an `agent` message; null for the user */
  agentId: Id | null
  /** display name snapshot, so a renamed/deleted agent still reads correctly */
  agentName: string
  /** an optional hand-off the user can apply with one click */
  action: ChatAction | null
  meta: ChatMessageMeta | null
  createdAt: string
  updatedAt: string
  deletedAt: string | null
}

/* ─────────────────────────── ChatRoom blackboard mirror ───────────────────
 *
 * Stage 20 — ChatRoom-4-Agent 的黑板（Board / Topic / Post）只读镜像。
 * 黑板由独立应用维护，这里只按原 id 保存一份扁平副本，便于桌面端、网页端
 * 与 MCP 读取；导入永远不改写来源项目。
 */

/** P1-2 — 五种协作模板 + 自定义。 */
export type RoomPresetId = 'delegate' | 'parallel' | 'pipeline' | 'review' | 'research'
/** 单线、并行、串行。`single` 是单人委托，`serial` 让后一步读到前一步的帖子。 */
export type RoomPresetFlow = 'single' | 'parallel' | 'serial'
/** 模板要求留下的产物；只作为提示与验收清单，不做强制校验。 */
export type RoomPresetArtifactId =
  | 'decision'
  | 'comparison'
  | 'steps'
  | 'deliverable'
  | 'review'
  | 'sources'
  | 'summary'

/**
 * 房间当前生效的协作模板。
 *
 * `presetId` 指向目录里的定义；一旦用户改动就转成 `null`（自定义），
 * 此时 seats / flow / review / artifacts 就是唯一事实来源，目录再演化也
 * 不会悄悄改变这个房间的行为。
 */
export interface RoomPresetState {
  presetId: RoomPresetId | null
  seats: number
  flow: RoomPresetFlow
  review: boolean
  artifacts: RoomPresetArtifactId[]
}

/** ChatRoom-4-Agent 黑板在本地的只读镜像（房间元信息）。 */
export interface RoomBoard {
  id: Id
  title: string
  source: string
  preset: RoomPresetState
  createdAt: string
  updatedAt: string
  deletedAt: string | null
}

/** 话题类型：普通笔记或请求。 */
export type RoomTopicKind = 'note' | 'request'
/** 话题状态：待处理或已解决。 */
export type RoomTopicStatus = 'open' | 'resolved'
/** 发帖者角色：人 / 智能体 / 系统。 */
export type RoomPostRole = 'human' | 'agent' | 'system'
/** 帖子类型：笔记 / 请求 / 回复 / 决定。 */
export type RoomPostKind = 'note' | 'request' | 'reply' | 'decision'

/** 黑板上的一个话题，归属于某个房间。 */
export interface RoomTopic {
  id: Id
  roomId: Id
  title: string
  kind: RoomTopicKind
  status: RoomTopicStatus
  tags: string[]
  createdBy: string
  createdAt: string
  updatedAt: string
  deletedAt: string | null
}

/** 黑板话题下的一条帖子，可带模型与耗时信息。 */
export interface RoomPost {
  id: Id
  roomId: Id
  topicId: Id
  authorId: string
  authorName: string
  role: RoomPostRole
  kind: RoomPostKind
  body: string
  model: string | null
  provider: string | null
  billing: Billing | null
  durationMs: number | null
  via: 'strands' | 'direct' | 'surrogate' | null
  error: string | null
  createdAt: string
  updatedAt: string
  deletedAt: string | null
}

/**
 * An external A2A agent registered against one room. Summoning it posts a
 * `message/send` JSON-RPC request to `url` instead of running a local model;
 * the card itself stays in the library so it syncs like every other row.
 */
export interface RoomAgentCard {
  id: Id
  roomId: Id
  name: string
  url: string
  description: string
  /**
   * The id the remote roster knows this agent by; sent as `metadata.agentId`.
   * Falls back to the card id when empty, which is fine for endpoints that do
   * not keep a roster of their own.
   */
  agentId: string | null
  /** optional A2A skill id passed through message metadata */
  skillId: string | null
  timeoutMs: number
  provider: 'a2a'
  billing: Billing
  enabled: boolean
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

/** 提案状态：草稿、进行中、已完成、已归档。 */
export type ProposalStatus = 'drafting' | 'active' | 'done' | 'archived'

/** 全部提案状态，按生命周期顺序排列。 */
export const PROPOSAL_STATUSES: ProposalStatus[] = ['drafting', 'active', 'done', 'archived']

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

/** 整个本地库的可序列化快照；单文件同步与合并都以它为单位。 */
export interface Library {
  version: number
  tasks: Task[]
  memos: Memo[]
  chatMessages: ChatMessage[]
  projects: Project[]
  areas: Area[]
  tags: Tag[]
  /** P0-6 — 同源任务聚合节点 */
  proposals: Proposal[]
  skillLinks: SkillLink[]
  linkCategories: LinkCategory[]
  links: WebLink[]
  agentProviders: AgentProvider[]
  agentModels: AgentModel[]
  agents: AgentProfile[]
  mcpServers: McpServer[]
  agentRuns: AgentRun[]
  /** ChatRoom-4-Agent blackboard mirror (Stage 20) */
  rooms: RoomBoard[]
  roomTopics: RoomTopic[]
  roomPosts: RoomPost[]
  /** external A2A agents registered per room */
  roomAgentCards: RoomAgentCard[]
  /** whether the paid-model restriction is enforced (Stage 11) */
  billingPolicy: BillingPolicy
  /** set once the starter catalog has been laid down; null = never seeded */
  linksSeededAt: string | null
  /** set once the default providers / models / agents have been laid down */
  agentsSeededAt: string | null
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

/* ── ChatRoom-4-Agent service (Stage 23) ─────────────────────────────────── */

/** ChatRoom-4-Agent 服务的运行状态。 */
export type ChatRoomState = 'running' | 'starting' | 'stopped' | 'error'
/** 服务启动命令的来源：配置命令 / 环境变量 / 应用默认 / 开发脚本。 */
export type ChatRoomLaunchSource = 'command' | 'env' | 'app' | 'dev'

/** ChatRoom-4-Agent 服务的启动配置。 */
export interface ChatRoomConfig {
  /** start the service when Tiny-Todo boots */
  autoStart: boolean
  /** A2A/health base URL, normally 127.0.0.1:8797 */
  url: string
  /** optional argv override, space separated; empty = resolve automatically */
  command: string
}

/** 服务健康检查返回的摘要。 */
export interface ChatRoomHealth {
  name: string
  version: string
  agents: number
}

/** 服务当前运行状态、健康信息与启动来源。 */
export interface ChatRoomStatus {
  state: ChatRoomState
  url: string
  /** true when this process owns the child it started */
  managed: boolean
  pid: number | null
  health: ChatRoomHealth | null
  error: string | null
  /** how the launch target was found, null when nothing runs / was found */
  source: ChatRoomLaunchSource | null
  command: string[] | null
  autoStart: boolean
}

/** One entry of the live ChatRoom roster (Stage 25 dock panel). */
export interface ChatRoomAgentInfo {
  id: string
  name: string
  description: string
  role: string
  provider: string
  model: string
  billing: string
  enabled: boolean
}

/** 创建一个空库（带上当前 `LIBRARY_VERSION` 与时间戳）。 */
export function emptyLibrary(): Library {
  return {
    version: LIBRARY_VERSION,
    tasks: [],
    memos: [],
    chatMessages: [],
    projects: [],
    areas: [],
    tags: [],
    skillLinks: [],
    linkCategories: [],
    links: [],
    agentProviders: [],
    agentModels: [],
    agents: [],
    mcpServers: [],
    agentRuns: [],
    proposals: [],
    rooms: [],
    roomTopics: [],
    roomPosts: [],
    roomAgentCards: [],
    billingPolicy: 'any',
    linksSeededAt: null,
    agentsSeededAt: null,
    tagsSeededAt: null,
    updatedAt: new Date().toISOString(),
  }
}
