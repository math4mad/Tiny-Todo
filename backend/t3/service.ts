/**
 * P1-1 — T3 Code read-only discovery service.
 *
 * `listThreads` wraps T3's thread list; `resolveTargetThread` narrows it by
 * TinyTodo project, task context and hint. It never picks a thread when more
 * than one candidate matches: callers get `match: 'multiple'` plus the ranked
 * `candidates` so a confirmation card can let the user choose.
 */
import type { McpStore } from '../mcp/types'
import { createT3McpClient, type T3McpClient } from './client'
import type { T3McpConfig, T3McpConfigResult } from './config'
import type {
  T3ListThreadsInput,
  T3ListThreadsResult,
  T3ProjectSummary,
  T3ResolveTargetThreadInput,
  T3ResolveTargetThreadResult,
  T3ThreadReadInput,
  T3ThreadReadResult,
  T3ThreadSendInput,
  T3ThreadSendResult,
  T3ThreadSummary,
  T3ThreadWaitInput,
  T3ThreadWaitResult,
} from './types'

export interface T3TaskContext {
  id: string
  title?: string
  notes?: string
}

export type T3TaskContextProvider = (taskIds: string[]) => Promise<T3TaskContext[]>

export interface T3ReadService {
  listThreads(input?: T3ListThreadsInput): Promise<T3ListThreadsResult>
  resolveTargetThread(input: T3ResolveTargetThreadInput): Promise<T3ResolveTargetThreadResult>
  /** P1-5 — confirmed handoff wrappers (whitelisted tools only). */
  sendThread(input: T3ThreadSendInput): Promise<T3ThreadSendResult>
  readThread(input: T3ThreadReadInput): Promise<T3ThreadReadResult>
  waitThread(input: T3ThreadWaitInput): Promise<T3ThreadWaitResult>
}

type ConfigSource =
  | T3McpConfig
  | T3McpConfigResult
  | (() => T3McpConfigResult | Promise<T3McpConfigResult>)

export interface T3ReadServiceOptions {
  /** Reuse an existing client (tests / callers that already hold one). */
  client?: T3McpClient
  /** Resolved config or a provider such as `loadT3McpConfigForApp`. */
  config?: ConfigSource
  fetchImpl?: typeof fetch
  timeoutMs?: number
  /** Task titles/notes; defaults to reading `store` when provided. */
  taskContext?: T3TaskContextProvider
  store?: McpStore
}

const STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'have', 'has', 'are', 'was', 'were',
  'will', 'would', 'can', 'could', 'should', 'not', 'but', 'you', 'your', 'into', 'onto',
  'about', 'all', 'any', 'its', 'it', 'to', 'of', 'in', 'on', 'at', 'by', 'as', 'is', 'be',
  'or', 'an', 'a', 'i', 'we', 'me', 'my', 'task', 'todo', 'add', 'new', 'one', 'two',
])

/** Lowercase letters/numbers/CJK only — punctuation and spacing stop mattering. */
export function compact(value: string): string {
  return value.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
}

function normalizeText(value: string): string {
  return value.normalize('NFKC').toLowerCase()
}

function tokensOf(value: string): Set<string> {
  const tokens = new Set<string>()
  const normalized = normalizeText(value)
  const runs = normalized.match(/[\p{Script=Han}]+|[a-z0-9]+/gu) ?? []
  for (const run of runs) {
    if (/^[a-z0-9]+$/.test(run)) {
      if (run.length >= 3 && !STOPWORDS.has(run)) tokens.add(run)
      continue
    }
    if (run.length >= 2) {
      if (!STOPWORDS.has(run)) tokens.add(run)
      for (let i = 0; i + 1 < run.length; i += 1) tokens.add(run.slice(i, i + 2))
    }
  }
  return tokens
}

function basename(path: string): string {
  const parts = path.split(/[\\/]+/).filter(Boolean)
  return parts[parts.length - 1] ?? path
}

function scorePhrase(title: string, phrase: string): number {
  const pc = compact(phrase)
  const tc = compact(title)
  if (pc.length < 2 || tc.length < 2) return 0
  if (pc === tc) return 100
  if (tc.includes(pc) || pc.includes(tc)) {
    const shorter = Math.min(pc.length, tc.length)
    const longer = Math.max(pc.length, tc.length)
    return 50 + Math.round((shorter / longer) * 30)
  }
  const phraseTokens = tokensOf(phrase)
  const titleTokens = tokensOf(title)
  if (phraseTokens.size === 0 || titleTokens.size === 0) return 0
  let overlap = 0
  for (const token of phraseTokens) {
    if (titleTokens.has(token)) overlap += 1
  }
  if (overlap === 0) return 0
  const ratio = overlap / Math.min(phraseTokens.size, titleTokens.size)
  if (ratio < 0.5 && overlap < 2) return 0
  return 10 + Math.round(ratio * 20)
}

/**
 * Match TinyTodo's project name/key/title against T3 projects by id, title or
 * workspace folder. `TinyTodo` and `Tiny-Todo` both compact to `tinytodo`.
 */
export function matchProjects(projects: T3ProjectSummary[], todoProject: string): T3ProjectSummary[] {
  const query = compact(todoProject)
  if (!query) return []
  const exact: T3ProjectSummary[] = []
  const partial: T3ProjectSummary[] = []
  for (const project of projects) {
    const names = [project.id, project.title, basename(project.workspaceRoot)].map(compact)
    if (names.some((name) => name.length > 0 && name === query)) {
      exact.push(project)
      continue
    }
    if (
      query.length >= 3 &&
      names.some((name) => name.length >= 3 && (name.includes(query) || query.includes(name)))
    ) {
      partial.push(project)
    }
  }
  const list = exact.length > 0 ? exact : partial
  const seen = new Set<string>()
  return list.filter((project) => {
    if (seen.has(project.id)) return false
    seen.add(project.id)
    return true
  })
}

export function buildContextTerms(
  hint: string | undefined,
  tasks: T3TaskContext[],
  taskIds: string[] = [],
): string[] {
  const terms: string[] = []
  const seen = new Set<string>()
  const add = (value: string | undefined) => {
    const trimmed = value?.trim()
    if (!trimmed) return
    const key = compact(trimmed)
    if (!key || seen.has(key)) return
    seen.add(key)
    terms.push(trimmed)
  }
  add(hint)
  for (const task of tasks) add(task.title)
  if (terms.length === 0) {
    for (const id of taskIds) add(id)
  }
  return terms
}

export function rankThreadCandidates(
  threads: T3ThreadSummary[],
  terms: string[],
): T3ThreadSummary[] {
  const scoped = threads.filter((thread) => thread.relationshipToParent !== 'subagent')
  if (terms.length === 0) {
    return [...scoped].sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''))
  }
  const scored = scoped
    .map((thread, index) => {
      let score = 0
      for (const term of terms) {
        score += scorePhrase(thread.title, term)
        if (thread.updatedAt && compact(thread.updatedAt).includes(compact(term))) score += 1
      }
      return { thread, score, index }
    })
    .filter((item) => item.score > 0)
  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score
    const byTime = (b.thread.updatedAt ?? '').localeCompare(a.thread.updatedAt ?? '')
    if (byTime !== 0) return byTime
    return a.index - b.index
  })
  return scored.map((item) => item.thread)
}

function storeTaskContext(store: McpStore): T3TaskContextProvider {
  return async (taskIds) => {
    if (taskIds.length === 0) return []
    const wanted = new Set(taskIds)
    const library = await store.read()
    return library.tasks
      .filter((task) => !task.deletedAt && wanted.has(task.id))
      .map((task) => ({ id: task.id, title: task.title }))
  }
}

function normalizeConfigResult(value: T3McpConfig | T3McpConfigResult): T3McpConfigResult {
  if ('ok' in value) return value
  return { ok: true, config: value }
}

export function createT3ReadService(options: T3ReadServiceOptions = {}): T3ReadService {
  let client = options.client
  let configError: { ok: false; code: 'unreachable' | 'auth'; message: string } | null = null
  const taskContext =
    options.taskContext ?? (options.store ? storeTaskContext(options.store) : undefined)

  const getClient = async (): Promise<
    { ok: true; client: T3McpClient } | { ok: false; code: 'unreachable' | 'auth'; message: string }
  > => {
    if (client) return { ok: true, client }
    if (configError) return configError
    if (!options.config) {
      configError = {
        ok: false,
        code: 'unreachable',
        message: 'T3 MCP client is not configured',
      }
      return configError
    }
    try {
      const source = options.config
      const raw = typeof source === 'function' ? await source() : source
      const resolved = normalizeConfigResult(raw)
      if (!resolved.ok) {
        configError = resolved
        return resolved
      }
      client = createT3McpClient({
        endpoint: resolved.config.endpoint,
        token: resolved.config.token,
        fetchImpl: options.fetchImpl,
        timeoutMs: options.timeoutMs,
      })
      return { ok: true, client }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      const failure: { ok: false; code: 'unreachable' | 'auth'; message: string } = {
        ok: false,
        code: 'unreachable',
        message: `T3 MCP configuration failed: ${message}`,
      }
      configError = failure
      return failure
    }
  }

  const listThreads = async (input: T3ListThreadsInput = {}): Promise<T3ListThreadsResult> => {
    const ready = await getClient()
    if (!ready.ok) return ready
    return ready.client.listThreads(input)
  }

  const resolveTargetThread = async (
    input: T3ResolveTargetThreadInput,
  ): Promise<T3ResolveTargetThreadResult> => {
    const todoProject = typeof input?.todoProject === 'string' ? input.todoProject.trim() : ''
    if (!todoProject) {
      return { ok: false, code: 'no_match', message: 'todoProject is required' }
    }
    const ready = await getClient()
    if (!ready.ok) return ready
    const projectsResult = await ready.client.listProjects()
    if (!projectsResult.ok) return projectsResult
    const projects = matchProjects(projectsResult.projects, todoProject)
    if (projects.length === 0) {
      const available = projectsResult.projects.map((project) => project.title).join(', ')
      return {
        ok: false,
        code: 'no_match',
        message: `No T3 project matches "${todoProject}"${available ? ` (available: ${available})` : ''}.`,
      }
    }

    const threads: T3ThreadSummary[] = []
    const seen = new Set<string>()
    for (const project of projects) {
      const listed = await ready.client.listThreads({ projectId: project.id })
      if (!listed.ok) return listed
      for (const thread of listed.threads) {
        const key = `${thread.projectId}:${thread.threadId}`
        if (seen.has(key)) continue
        seen.add(key)
        threads.push(thread)
      }
    }
    if (threads.length === 0) {
      const names = projects.map((project) => project.title).join(', ')
      return {
        ok: false,
        code: 'no_match',
        message: `No T3 threads found in project ${names}.`,
      }
    }

    const taskIds = (input.taskIds ?? [])
      .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
      .map((id) => id.trim())
    let tasks: T3TaskContext[] = []
    if (taskIds.length > 0) {
      if (taskContext) {
        try {
          tasks = await taskContext(taskIds)
        } catch {
          tasks = []
        }
      } else {
        tasks = taskIds.map((id) => ({ id }))
      }
    }
    const terms = buildContextTerms(input.hint, tasks, taskIds)
    const candidates = rankThreadCandidates(threads, terms)
    if (candidates.length === 0) {
      return {
        ok: false,
        code: 'no_match',
        message: `No T3 thread matches the given context in ${projects.map((p) => p.title).join(', ')}.`,
      }
    }
    const projectIds = [...new Set(candidates.map((thread) => thread.projectId))]
    if (candidates.length === 1) {
      return {
        ok: true,
        match: 'single',
        thread: candidates[0],
        candidates,
        projectIds,
      }
    }
    return { ok: true, match: 'multiple', candidates, projectIds }
  }

  const sendThread = async (input: T3ThreadSendInput): Promise<T3ThreadSendResult> => {
    const ready = await getClient()
    if (!ready.ok) return ready
    return ready.client.sendThread(input)
  }

  const readThread = async (input: T3ThreadReadInput): Promise<T3ThreadReadResult> => {
    const ready = await getClient()
    if (!ready.ok) return ready
    return ready.client.readThread(input)
  }

  const waitThread = async (input: T3ThreadWaitInput): Promise<T3ThreadWaitResult> => {
    const ready = await getClient()
    if (!ready.ok) return ready
    return ready.client.waitThread(input)
  }

  return { listThreads, resolveTargetThread, sendThread, readThread, waitThread }
}
