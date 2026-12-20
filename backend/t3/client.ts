/**
 * P1-1 — minimal read-only T3 Code MCP client.
 *
 * T3 Code exposes a Streamable HTTP MCP endpoint at `T3_MCP_URL` (or
 * `server-runtime.json`'s origin + `/mcp`). The handshake mirrors T3's own Pi
 * extension: `initialize` (captures `mcp-session-id`), `notifications/initialized`,
 * then `tools/call`. This client deliberately has no generic `callTool`: only
 * `t3_project_list` and `t3_thread_list` are reachable from it.
 */
import { redactSecrets } from '../../src/shared/handoff'
import type {
  T3ErrorCode,
  T3ErrorResult,
  T3ListThreadsInput,
  T3ListThreadsResult,
  T3ProjectSummary,
  T3SendMode,
  T3ThreadDelivery,
  T3ThreadReadInput,
  T3ThreadReadItem,
  T3ThreadReadReceipt,
  T3ThreadReadResult,
  T3ThreadSendInput,
  T3ThreadSendReceipt,
  T3ThreadSendResult,
  T3ThreadSummary,
  T3ThreadView,
  T3ThreadWaitInput,
  T3ThreadWaitReceipt,
  T3ThreadWaitResult,
} from './types'

export const T3_MCP_PROTOCOL_VERSION = '2025-06-18'

const READ_ONLY_TOOLS = new Set(['t3_project_list', 't3_thread_list'])
/** P1-5 — narrow handoff allowlist; still no generic callTool. */
const HANDOFF_TOOLS = new Set(['t3_thread_send', 't3_thread_read', 't3_thread_wait'])
const SEND_MODES = new Set<T3SendMode>(['auto', 'queue', 'steer', 'restart'])
const DELIVERIES = new Set<T3ThreadDelivery>(['started', 'queued', 'steered', 'restarted'])
export const T3_WAIT_DEFAULT_MS = 30_000
export const T3_WAIT_MAX_MS = 45_000
const MAX_PAGES = 20
const PAGE_LIMIT = 100

export class T3McpFailure extends Error {
  readonly code: Extract<T3ErrorCode, 'unreachable' | 'auth'>
  constructor(code: Extract<T3ErrorCode, 'unreachable' | 'auth'>, message: string) {
    super(message)
    this.name = 'T3McpFailure'
    this.code = code
  }
}

export interface T3McpClientOptions {
  endpoint: string
  token: string
  fetchImpl?: typeof fetch
  timeoutMs?: number
  protocolVersion?: string
  clientName?: string
  clientVersion?: string
}

export interface T3ProjectsResult {
  ok: true
  projects: T3ProjectSummary[]
  nextCursor: number | null
}

export type T3ProjectsResponse = T3ProjectsResult | { ok: false; code: T3ErrorCode; message: string }

export interface T3McpClient {
  listProjects(): Promise<T3ProjectsResponse>
  listThreads(input?: T3ListThreadsInput): Promise<T3ListThreadsResult>
  /** P1-5 — handoff write/read/wait (confirmation is enforced by the caller). */
  sendThread(input: T3ThreadSendInput): Promise<T3ThreadSendResult>
  readThread(input: T3ThreadReadInput): Promise<T3ThreadReadResult>
  waitThread(input: T3ThreadWaitInput): Promise<T3ThreadWaitResult>
}

type RpcResponse = {
  id?: number | string
  result?: unknown
  error?: { message?: string; code?: number | string }
}

type ToolEnvelope = {
  content?: Array<{ type?: string; text?: string }>
  structuredContent?: unknown
  isError?: boolean
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function stringField(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback
}

function optionalString(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

function optionalNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function redactValue<T>(value: T, clean: (text: string) => string): T {
  if (typeof value === 'string') return clean(value) as T
  if (Array.isArray(value)) return value.map((item) => redactValue(item, clean)) as T
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      out[key] = /token|authorization|secret/i.test(key) ? '[redacted]' : redactValue(item, clean)
    }
    return out as T
  }
  return value
}

function parseSseOrJson(body: string, contentType: string, status: number): RpcResponse | undefined {
  if (!body.trim()) return undefined
  if (contentType.includes('text/event-stream')) {
    for (const rawLine of body.split('\n')) {
      const line = rawLine.trim()
      if (!line.startsWith('data:')) continue
      const payload = line.slice(5).trim()
      if (!payload || payload === '[DONE]') continue
      try {
        const parsed = JSON.parse(payload) as RpcResponse
        if (parsed.id !== undefined || parsed.result !== undefined || parsed.error !== undefined) {
          return parsed
        }
      } catch {
        // Ignore keep-alives / partial events.
      }
    }
    throw new T3McpFailure('unreachable', `T3 MCP returned an empty SSE response (${status})`)
  }
  try {
    return JSON.parse(body) as RpcResponse
  } catch {
    throw new T3McpFailure('unreachable', `T3 MCP returned invalid JSON (${status})`)
  }
}

function classifyToolText(text: string): Extract<T3ErrorCode, 'unreachable' | 'auth'> {
  return /invalid_mcp_credential|unauthori[sz]ed|forbidden|invalid[_\s-]?(token|credential)|not authorized|\b401\b|\b403\b/i.test(
    text,
  )
    ? 'auth'
    : 'unreachable'
}

function decodeToolResult(result: unknown): unknown {
  const envelope = asRecord(result) as ToolEnvelope | null
  if (!envelope) throw new T3McpFailure('unreachable', 'T3 MCP returned an invalid tool result')
  if (envelope.isError === true) {
    const message =
      Array.isArray(envelope.content)
        ? envelope.content
            .map((part) => (typeof part?.text === 'string' ? part.text : ''))
            .filter(Boolean)
            .join('\n')
        : ''
    const detail = message || 'T3 MCP tool call failed'
    throw new T3McpFailure(classifyToolText(detail), detail)
  }
  if (envelope.structuredContent !== undefined) return envelope.structuredContent
  const text = Array.isArray(envelope.content)
    ? envelope.content.find((part) => part?.type === 'text' && typeof part.text === 'string')?.text
    : undefined
  if (typeof text === 'string') {
    try {
      return JSON.parse(text)
    } catch {
      throw new T3McpFailure('unreachable', 'T3 MCP tool result was not JSON')
    }
  }
  throw new T3McpFailure('unreachable', 'T3 MCP tool result was empty')
}

function mapThread(raw: unknown, fallbackProjectId?: string): T3ThreadSummary | null {
  const record = asRecord(raw)
  if (!record) return null
  const threadId = stringField(record.threadId)
  const projectId = stringField(record.projectId, fallbackProjectId ?? '')
  const title = stringField(record.title)
  const status = stringField(record.status)
  if (!threadId || !projectId || !title) return null
  const summary: T3ThreadSummary = {
    projectId,
    threadId,
    title,
    status,
  }
  const link = optionalString(record.link)
  if (link) summary.link = link
  const updatedAt = optionalString(record.updatedAt)
  if (updatedAt) summary.updatedAt = updatedAt
  if (typeof record.settled === 'boolean') summary.settled = record.settled
  if (record.parentThreadId === null || typeof record.parentThreadId === 'string') {
    summary.parentThreadId = record.parentThreadId
  }
  if (record.relationshipToParent === null || typeof record.relationshipToParent === 'string') {
    summary.relationshipToParent = record.relationshipToParent
  }
  const itemCount = optionalNumber(record.itemCount)
  if (itemCount !== undefined) summary.itemCount = itemCount
  return summary
}

function mapProject(raw: unknown): T3ProjectSummary | null {
  const record = asRecord(raw)
  if (!record) return null
  const id = stringField(record.id)
  const title = stringField(record.title)
  if (!id || !title) return null
  const repositoryIdentity = asRecord(record.repositoryIdentity)
  return {
    id,
    title,
    workspaceRoot: stringField(record.workspaceRoot),
    repositoryIdentity:
      record.repositoryIdentity === null
        ? null
        : optionalString(repositoryIdentity?.canonicalKey) ??
          optionalString(record.repositoryIdentity) ??
          null,
  }
}

export function createT3McpClient(options: T3McpClientOptions): T3McpClient {
  const fetchImpl = options.fetchImpl ?? fetch
  const timeoutMs = options.timeoutMs ?? 8_000
  const protocolVersion = options.protocolVersion ?? T3_MCP_PROTOCOL_VERSION
  const endpoint = options.endpoint
  const rawToken = options.token.replace(/^Bearer\s+/i, '')
  const token = options.token.startsWith('Bearer ') ? options.token : `Bearer ${options.token}`
  const safeMessage = (message: string): string => redactSecrets(message, [options.token, rawToken])
  let nextId = 1
  let sessionId: string | undefined
  let initialized = false

  const headers = (): Record<string, string> => {
    const next: Record<string, string> = {
      accept: 'application/json, text/event-stream',
      authorization: token,
      'content-type': 'application/json',
      'mcp-protocol-version': protocolVersion,
    }
    if (sessionId) next['mcp-session-id'] = sessionId
    return next
  }

  const post = async (
    payload: Record<string, unknown>,
  ): Promise<{ response: Response; text: string }> => {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
      let response: Response
      try {
        response = await fetchImpl(endpoint, {
          method: 'POST',
          headers: headers(),
          body: JSON.stringify(payload),
          signal: controller.signal,
        })
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        throw new T3McpFailure(
          'unreachable',
          safeMessage(
            controller.signal.aborted
              ? `T3 MCP request timed out after ${timeoutMs}ms`
              : `T3 MCP unreachable: ${message}`,
          ),
        )
      }
      const nextSession = response.headers.get('mcp-session-id')
      if (nextSession) sessionId = nextSession
      let text: string
      try {
        text = await response.text()
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        throw new T3McpFailure('unreachable', safeMessage(`T3 MCP response failed: ${message}`))
      }
      return { response, text }
    } finally {
      clearTimeout(timer)
    }
  }

  const request = async (method: string, params?: unknown): Promise<unknown> => {
    const id = nextId++
    const { response, text } = await post({ jsonrpc: '2.0', id, method, params })
    if (response.status === 401 || response.status === 403) {
      const detail = safeMessage(text.trim().slice(0, 200))
      throw new T3McpFailure(
        'auth',
        `T3 MCP authentication failed (${response.status})${detail ? `: ${detail}` : ''}`,
      )
    }
    if (!response.ok) {
      const detail = safeMessage(text.trim().slice(0, 200))
      throw new T3McpFailure(
        'unreachable',
        `T3 MCP ${method} failed (${response.status})${detail ? `: ${detail}` : ''}`,
      )
    }
    const parsed = parseSseOrJson(text, response.headers.get('content-type') ?? '', response.status)
    if (!parsed) return undefined
    if (parsed.error) {
      const message = safeMessage(
        stringField(parsed.error.message, `T3 MCP ${method} returned an error`),
      )
      throw new T3McpFailure(classifyToolText(message), message)
    }
    return parsed.result
  }

  const connect = async (): Promise<void> => {
    if (initialized) return
    await request('initialize', {
      protocolVersion,
      capabilities: {},
      clientInfo: {
        name: options.clientName ?? 'tiny-todo',
        version: options.clientVersion ?? '1.0.0',
      },
    })
    await post({ jsonrpc: '2.0', method: 'notifications/initialized', params: {} }).catch(
      () => undefined,
    )
    initialized = true
  }

  const callAllowed = async (tool: string, args: Record<string, unknown>): Promise<unknown> => {
    await connect()
    const result = await request('tools/call', { name: tool, arguments: args })
    return decodeToolResult(result)
  }

  const callReadOnly = async (tool: string, args: Record<string, unknown>): Promise<unknown> => {
    if (!READ_ONLY_TOOLS.has(tool)) {
      throw new T3McpFailure('unreachable', `T3 tool ${tool} is not read-only`)
    }
    return callAllowed(tool, args)
  }

  const callHandoff = async (tool: string, args: Record<string, unknown>): Promise<unknown> => {
    if (!HANDOFF_TOOLS.has(tool)) {
      throw new T3McpFailure('unreachable', `T3 tool ${tool} is not a handoff tool`)
    }
    return callAllowed(tool, args)
  }

  const failure = (error: unknown): T3ErrorResult => {
    if (error instanceof T3McpFailure) {
      return { ok: false, code: error.code, message: safeMessage(error.message) }
    }
    const message = error instanceof Error ? error.message : String(error)
    return { ok: false, code: 'unreachable', message: safeMessage(`T3 MCP failed: ${message}`) }
  }

  const listProjects = async (): Promise<T3ProjectsResponse> => {
    try {
      const projects: T3ProjectSummary[] = []
      let cursor: number | null = null
      for (let page = 0; page < MAX_PAGES; page += 1) {
        const result = asRecord(
          await callReadOnly(
            't3_project_list',
            cursor === null ? { limit: PAGE_LIMIT } : { limit: PAGE_LIMIT, cursor },
          ),
        )
        if (!result || !Array.isArray(result.projects)) {
          throw new T3McpFailure('unreachable', 'T3 project list response was malformed')
        }
        for (const raw of result.projects) {
          const project = mapProject(raw)
          if (project) projects.push(project)
        }
        const next = optionalNumber(result.nextCursor)
        if (next === undefined || next === cursor) {
          return { ok: true, projects, nextCursor: null }
        }
        cursor = next
      }
      return { ok: true, projects, nextCursor: cursor }
    } catch (error) {
      return failure(error) as T3ProjectsResponse
    }
  }

  const listThreads = async (input: T3ListThreadsInput = {}): Promise<T3ListThreadsResult> => {
    try {
      const projectId = input.projectId?.trim() || undefined
      const threads: T3ThreadSummary[] = []
      let cursor: number | null = null
      let resultProjectId: string | null = projectId ?? null
      let total = 0
      for (let page = 0; page < MAX_PAGES; page += 1) {
        const args: Record<string, unknown> = { limit: PAGE_LIMIT }
        if (projectId) args.projectId = projectId
        else args.allProjects = true
        if (cursor !== null) args.cursor = cursor
        const result = asRecord(await callReadOnly('t3_thread_list', args))
        if (!result || !Array.isArray(result.threads)) {
          throw new T3McpFailure('unreachable', 'T3 thread list response was malformed')
        }
        if (!resultProjectId && typeof result.projectId === 'string') {
          resultProjectId = result.projectId
        }
        if (typeof result.total === 'number' && Number.isFinite(result.total)) total = result.total
        for (const raw of result.threads) {
          const thread = mapThread(raw, projectId)
          if (thread) threads.push(thread)
        }
        const next = optionalNumber(result.nextCursor)
        if (next === undefined || next === cursor) {
          return {
            ok: true,
            projectId: resultProjectId,
            threads,
            total: total || threads.length,
            nextCursor: null,
          }
        }
        cursor = next
      }
      return {
        ok: true,
        projectId: resultProjectId,
        threads,
        total: total || threads.length,
        nextCursor: cursor,
      }
    } catch (error) {
      return failure(error)
    }
  }

  const mapDelivery = (result: Record<string, unknown>, mode: T3SendMode): T3ThreadDelivery => {
    const raw = stringField(result.delivery)
    if (DELIVERIES.has(raw as T3ThreadDelivery)) return raw as T3ThreadDelivery
    if (typeof result.queued === 'boolean' && result.queued) return 'queued'
    if (typeof result.steered === 'boolean' && result.steered) return 'steered'
    if (typeof result.started === 'boolean' && result.started) return 'started'
    if (mode === 'queue') return 'queued'
    if (mode === 'steer') return 'steered'
    if (mode === 'restart') return 'restarted'
    return 'started'
  }

  const sendThread = async (input: T3ThreadSendInput): Promise<T3ThreadSendResult> => {
    try {
      const threadId = typeof input?.threadId === 'string' ? input.threadId.trim() : ''
      const message = typeof input?.message === 'string' ? input.message.trim() : ''
      if (!threadId) {
        return { ok: false, code: 'invalid', message: 'threadId is required' }
      }
      if (!message) {
        return { ok: false, code: 'invalid', message: 'message is required' }
      }
      const mode = input.mode ?? 'auto'
      if (!SEND_MODES.has(mode)) {
        return { ok: false, code: 'invalid', message: `Unknown send mode: ${String(mode)}` }
      }
      const args: Record<string, unknown> = { threadId, message, mode }
      if (input.environmentId?.trim()) args.environmentId = input.environmentId.trim()
      if (typeof input.freshContext === 'boolean') args.freshContext = input.freshContext
      if (input.outputSchema !== undefined) args.outputSchema = input.outputSchema
      if (input.clientRequestId?.trim()) args.clientRequestId = input.clientRequestId.trim()
      const raw = asRecord(await callHandoff('t3_thread_send', args))
      if (!raw) {
        throw new T3McpFailure('unreachable', 'T3 thread send response was malformed')
      }
      const receipt: T3ThreadSendReceipt = {
        threadId: optionalString(raw.threadId) ?? threadId,
        delivery: mapDelivery(raw, mode),
      }
      const link = optionalString(raw.link)
      if (link) receipt.link = link
      const messageId = optionalString(raw.messageId)
      if (messageId) receipt.messageId = messageId
      const runId = optionalString(raw.runId)
      if (runId) receipt.runId = runId
      const taskId = optionalString(raw.taskId)
      if (taskId) receipt.taskId = taskId
      const status = optionalString(raw.status)
      if (status) receipt.status = status
      return { ok: true, ...receipt }
    } catch (error) {
      return failure(error)
    }
  }

  const mapReadItem = (raw: unknown): T3ThreadReadItem | null => {
    const record = asRecord(raw)
    if (!record) return null
    const textValue =
      typeof record.text === 'string'
        ? record.text
        : typeof record.content === 'string'
          ? record.content
          : undefined
    const item: T3ThreadReadItem = {}
    const id = optionalString(record.id) ?? optionalString(record.itemId) ?? optionalString(record.messageId)
    if (id) item.id = id
    const kind = optionalString(record.kind) ?? optionalString(record.type)
    if (kind) item.kind = kind
    const role = optionalString(record.role)
    if (role) item.role = role
    if (textValue !== undefined) item.text = safeMessage(textValue.slice(0, 4000))
    const position = optionalNumber(record.position) ?? optionalNumber(record.index) ?? optionalNumber(record.seq)
    if (position !== undefined) item.position = position
    const at = optionalString(record.at) ?? optionalString(record.createdAt) ?? optionalString(record.timestamp)
    if (at) item.at = at
    return Object.keys(item).length > 0 ? item : null
  }

  const readThread = async (input: T3ThreadReadInput): Promise<T3ThreadReadResult> => {
    try {
      const threadId = typeof input?.threadId === 'string' ? input.threadId.trim() : ''
      if (!threadId) {
        return { ok: false, code: 'invalid', message: 'threadId is required' }
      }
      const view: T3ThreadView = input.view === 'activity' ? 'activity' : 'messages'
      const args: Record<string, unknown> = { threadId, view }
      if (input.environmentId?.trim()) args.environmentId = input.environmentId.trim()
      if (typeof input.beforePosition === 'number' && Number.isFinite(input.beforePosition)) {
        args.beforePosition = input.beforePosition
      }
      if (typeof input.afterPosition === 'number' && Number.isFinite(input.afterPosition)) {
        args.afterPosition = input.afterPosition
      }
      if (input.itemId?.trim()) args.itemId = input.itemId.trim()
      if (typeof input.textOffset === 'number' && Number.isFinite(input.textOffset)) {
        args.textOffset = input.textOffset
      }
      if (typeof input.limit === 'number' && Number.isFinite(input.limit)) {
        args.limit = Math.max(1, Math.min(PAGE_LIMIT, Math.round(input.limit)))
      }
      const raw = asRecord(await callHandoff('t3_thread_read', args))
      if (!raw) {
        throw new T3McpFailure('unreachable', 'T3 thread read response was malformed')
      }
      const rawItems = Array.isArray(raw.items)
        ? raw.items
        : Array.isArray(raw.messages)
          ? raw.messages
          : Array.isArray(raw.activity)
            ? raw.activity
            : []
      const items = rawItems.map(mapReadItem).filter((item): item is T3ThreadReadItem => Boolean(item))
      const receipt: T3ThreadReadReceipt = {
        threadId: optionalString(raw.threadId) ?? threadId,
        view,
        items,
      }
      const link = optionalString(raw.link)
      if (link) receipt.link = link
      const nextPosition = optionalNumber(raw.nextPosition)
      if (nextPosition !== undefined) receipt.nextPosition = nextPosition
      const earlierPosition = optionalNumber(raw.earlierPosition) ?? optionalNumber(raw.beforePosition)
      if (earlierPosition !== undefined) receipt.earlierPosition = earlierPosition
      const nextTextOffset = optionalNumber(raw.nextTextOffset)
      if (nextTextOffset !== undefined) receipt.nextTextOffset = nextTextOffset
      const total = optionalNumber(raw.total)
      if (total !== undefined) receipt.total = total
      return { ok: true, ...receipt }
    } catch (error) {
      return failure(error)
    }
  }

  const waitThread = async (input: T3ThreadWaitInput): Promise<T3ThreadWaitResult> => {
    try {
      const threadId = typeof input?.threadId === 'string' ? input.threadId.trim() : ''
      if (!threadId) {
        return { ok: false, code: 'invalid', message: 'threadId is required' }
      }
      const requested =
        typeof input.timeoutMs === 'number' && Number.isFinite(input.timeoutMs) && input.timeoutMs > 0
          ? Math.round(input.timeoutMs)
          : T3_WAIT_DEFAULT_MS
      const timeoutMs = Math.max(1, Math.min(T3_WAIT_MAX_MS, requested))
      const args: Record<string, unknown> = { threadId, timeoutMs }
      if (input.environmentId?.trim()) args.environmentId = input.environmentId.trim()
      if (input.runId?.trim()) args.runId = input.runId.trim()
      if (typeof input.untilDelegatedWorkSettled === 'boolean') {
        args.untilDelegatedWorkSettled = input.untilDelegatedWorkSettled
      }
      if (typeof input.untilOutput === 'boolean') args.untilOutput = input.untilOutput
      const raw = asRecord(await callHandoff('t3_thread_wait', args))
      if (!raw) {
        throw new T3McpFailure('unreachable', 'T3 thread wait response was malformed')
      }
      const timedOut =
        typeof raw.timedOut === 'boolean'
          ? raw.timedOut
          : raw.status === 'timed_out' || raw.status === 'timeout'
      const receipt: T3ThreadWaitReceipt = {
        threadId: optionalString(raw.threadId) ?? threadId,
        timedOut,
      }
      const runId = optionalString(raw.runId) ?? optionalString(input.runId)
      if (runId) receipt.runId = runId
      const status = optionalString(raw.status)
      if (status) receipt.status = status
      const link = optionalString(raw.link)
      if (link) receipt.link = link
      if (raw.next !== undefined) receipt.next = redactValue(raw.next, (value) => safeMessage(value))
      if (raw.resultRun !== undefined) {
        receipt.resultRun = redactValue(raw.resultRun, (value) => safeMessage(value))
      }
      if (raw.output !== undefined) receipt.output = redactValue(raw.output, (value) => safeMessage(value))
      return { ok: true, ...receipt }
    } catch (error) {
      return failure(error)
    }
  }

  return { listProjects, listThreads, sendThread, readThread, waitThread }
}
