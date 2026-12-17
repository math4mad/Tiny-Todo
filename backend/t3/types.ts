/**
 * P1-1 — contracts for the read-only T3 Code MCP bridge.
 *
 * TinyTodo never writes to T3 Code from this module: the client only exposes
 * `t3_project_list` and `t3_thread_list`. Every failure is returned as a
 * structured error so callers can render a useful message instead of catching
 * a raw exception.
 */

export type T3ErrorCode = 'unreachable' | 'auth' | 'no_match'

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
