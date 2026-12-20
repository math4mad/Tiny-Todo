/**
 * P1-1 — contracts for the read-only T3 Code MCP bridge.
 *
 * TinyTodo never writes to T3 Code from this module: the client only exposes
 * `t3_project_list` and `t3_thread_list`. Every failure is returned as a
 * structured error so callers can render a useful message instead of catching
 * a raw exception.
 */

export type T3ErrorCode = 'unreachable' | 'auth' | 'no_match' | 'invalid'

export interface T3ErrorResult {
  ok: false
  code: T3ErrorCode
  message: string
}

export interface T3ThreadSummary {
  projectId: string
  threadId: string
  title: string
  status: string
  link?: string
  updatedAt?: string
  settled?: boolean
  parentThreadId?: string | null
  relationshipToParent?: string | null
  itemCount?: number
}

export interface T3ProjectSummary {
  id: string
  title: string
  workspaceRoot: string
  repositoryIdentity?: string | null
}

export interface T3ListThreadsInput {
  /** One T3 project. Omitted + `allProjects` omitted means every project. */
  projectId?: string
  allProjects?: boolean
}

export type T3ListThreadsResult =
  | {
      ok: true
      projectId: string | null
      threads: T3ThreadSummary[]
      total: number
      nextCursor: number | null
    }
  | T3ErrorResult

export interface T3ResolveTargetThreadInput {
  /** TinyTodo project name / key / title, matched against T3 projects. */
  todoProject: string
  /** TinyTodo task ids whose titles/snippets are part of the context. */
  taskIds?: string[]
  /** Free-text hint from the user, e.g. the task title or request. */
  hint?: string
}

export type T3ResolveTargetThreadResult =
  | {
      ok: true
      match: 'single'
      thread: T3ThreadSummary
      candidates: T3ThreadSummary[]
      projectIds: string[]
    }
  | {
      ok: true
      match: 'multiple'
      candidates: T3ThreadSummary[]
      projectIds: string[]
    }
  | T3ErrorResult

/* ── P1-5 / global assistant handoff: whitelisted send/read/wait ─────────── */

export type T3SendMode = 'auto' | 'queue' | 'steer' | 'restart'
export type T3ThreadDelivery = 'started' | 'queued' | 'steered' | 'restarted'
export type T3ThreadView = 'messages' | 'activity'

export interface T3ThreadSendInput {
  /** Omit to target the current environment. */
  environmentId?: string
  threadId: string
  message: string
  mode?: T3SendMode
  freshContext?: boolean
  outputSchema?: Record<string, unknown>
  clientRequestId?: string
}

export interface T3ThreadSendReceipt {
  threadId: string
  link?: string
  messageId?: string
  runId?: string
  taskId?: string
  status?: string
  delivery: T3ThreadDelivery
}

export type T3ThreadSendResult = ({ ok: true } & T3ThreadSendReceipt) | T3ErrorResult

export interface T3ThreadReadInput {
  environmentId?: string
  threadId: string
  /** `messages` (default) or `activity` (all items). */
  view?: T3ThreadView
  beforePosition?: number
  afterPosition?: number
  itemId?: string
  textOffset?: number
  limit?: number
}

export interface T3ThreadReadItem {
  id?: string
  kind?: string
  role?: string
  text?: string
  position?: number
  at?: string
}

export interface T3ThreadReadReceipt {
  threadId: string
  view: T3ThreadView
  link?: string
  items: T3ThreadReadItem[]
  nextPosition?: number
  earlierPosition?: number
  nextTextOffset?: number
  total?: number
}

export type T3ThreadReadResult = ({ ok: true } & T3ThreadReadReceipt) | T3ErrorResult

export interface T3ThreadWaitInput {
  environmentId?: string
  threadId: string
  /** Omit to wait on the latest run. */
  runId?: string
  /** Defaults to 30s; capped at 45s by the client. */
  timeoutMs?: number
  untilDelegatedWorkSettled?: boolean
  untilOutput?: boolean
}

export interface T3ThreadWaitReceipt {
  threadId: string
  runId?: string
  status?: string
  timedOut: boolean
  link?: string
  next?: unknown
  resultRun?: unknown
  output?: unknown
}

export type T3ThreadWaitResult = ({ ok: true } & T3ThreadWaitReceipt) | T3ErrorResult
