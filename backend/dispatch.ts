/**
 * Stage 11 — the execution layer.
 *
 * Stage 10 configured providers, models and agents; this file actually runs
 * them. The rules that must not be relaxed are checked *before* a socket is
 * opened, so a misconfigured agent costs nothing:
 *
 *   ROLE_TASK_NOT_ALLOWED / PAID_MODEL_NOT_ALLOWED_FOR_TASK / NO_MODEL_BOUND /
 *   MODEL_DISABLED / PROVIDER_MISSING / MISSING_API_KEY
 *
 * A dispatch is one round trip per agent (no ReAct loop): the system prompt,
 * the project/board context and the user's prompt go out, the completion comes
 * back, and both ends are recorded as an `AgentRun`.
 */
import type {
  AgentErrorCode,
  AgentProfile,
  AgentProvider,
  AgentModel,
  AgentRun,
  BillingPolicy,
  ChatEffort,
  Library,
} from '../src/shared/types'
import { agentBlocker, decideExecution, guardrailsFor } from '../src/shared/execution'

const TIMEOUT_MS = 90_000
const OUTPUT_MAX_CHARS = 8_000

export interface CompletionResult {
  ok: boolean
  status: number
  ms: number
  text: string
  error: string
  errorCode: AgentErrorCode | null
  toolCalls?: ToolCall[]
}

export interface ToolCall {
  id: string
  type: 'function'
  function: { name: string; arguments: string }
}

export type Message =
  | { role: 'system' | 'user'; content: string }
  | { role: 'assistant'; content: string | null; tool_calls?: ToolCall[] }
  | { role: 'tool'; tool_call_id: string; content: string }

export interface ChatCompletionOptions {
  effort?: ChatEffort
  signal?: AbortSignal
  /** OpenAI-compatible function/tool definitions. */
  tools?: unknown[]
  /** Stream text deltas through `onDelta` (SSE). */
  stream?: boolean
  onDelta?: (delta: string) => void
}

function mapStatus(status: number): AgentErrorCode {
  return status === 401 || status === 403
    ? 'MISSING_API_KEY'
    : status === 429 || status >= 500
      ? 'PROVIDER_UNAVAILABLE'
      : 'MODEL_CALL_FAILED'
}

function parseCompletionBody(raw: string): { text: string; toolCalls: ToolCall[] } {
  try {
    const parsed = JSON.parse(raw) as {
      choices?: {
        message?: { content?: string | null; tool_calls?: ToolCall[] }
      }[]
    }
    const message = parsed.choices?.[0]?.message
    return {
      text: typeof message?.content === 'string' ? message.content : raw,
      toolCalls: Array.isArray(message?.tool_calls) ? message.tool_calls : [],
    }
  } catch {
    return { text: raw, toolCalls: [] }
  }
}

/** Parse an OpenAI-compatible SSE stream; returns accumulated text and tool calls. */
async function readCompletionStream(
  response: Response,
  onDelta?: (delta: string) => void,
): Promise<{ text: string; toolCalls: ToolCall[] }> {
  const body = response.body
  if (!body || typeof body.getReader !== 'function') {
    const raw = await response.text()
    const parsed = parseCompletionBody(raw)
    if (parsed.text && onDelta) onDelta(parsed.text)
    return parsed
  }
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let rawAll = ''
  let rawBuffer = ''
  let text = ''
  const calls = new Map<number, { id: string; name: string; arguments: string }>()
  const consume = (line: string) => {
    const trimmed = line.trim()
    if (!trimmed.startsWith('data:')) return
    const data = trimmed.slice(5).trim()
    if (!data || data === '[DONE]') return
    rawAll += data
    try {
      const chunk = JSON.parse(data) as {
        choices?: {
          delta?: {
            content?: string | null
            tool_calls?: {
              index?: number
              id?: string
              function?: { name?: string; arguments?: string }
            }[]
          }
        }[]
      }
      const delta = chunk.choices?.[0]?.delta
      if (!delta) return
      if (typeof delta.content === 'string' && delta.content) {
        text += delta.content
        onDelta?.(delta.content)
      }
      for (const call of delta.tool_calls ?? []) {
        const index = call.index ?? 0
        const current = calls.get(index) ?? {
          id: call.id ?? `call_${index}`,
          name: '',
          arguments: '',
        }
        if (call.id) current.id = call.id
        if (typeof call.function?.name === 'string') current.name += call.function.name
        if (typeof call.function?.arguments === 'string') current.arguments += call.function.arguments
        calls.set(index, current)
      }
    } catch {
      // ignore a torn/non-JSON SSE line
    }
  }
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      const chunkText = decoder.decode(value, { stream: true })
      rawBuffer += chunkText
      buffer += chunkText
      let newline = buffer.indexOf('\n')
      while (newline >= 0) {
        const line = buffer.slice(0, newline)
        buffer = buffer.slice(newline + 1)
        consume(line)
        newline = buffer.indexOf('\n')
      }
    }
    if (buffer.trim()) consume(buffer)
  } finally {
    try {
      await reader.cancel()
    } catch {
      // stream already closed
    }
  }
  const toolCalls: ToolCall[] = [...calls.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([, call]) => ({
      id: call.id,
      type: 'function' as const,
      function: { name: call.name, arguments: call.arguments },
    }))
    .filter((call) => call.function.name.length > 0)
  if (!text && !toolCalls.length) {
    const fallback = parseCompletionBody(rawBuffer.trim() || rawAll)
    if (fallback.text && onDelta) onDelta(fallback.text)
    return fallback
  }
  return { text, toolCalls }
}

/** One chat completion against an OpenAI-compatible endpoint (optional tools/stream). */
export async function chatCompletion(
  provider: AgentProvider,
  model: AgentModel,
  key: string | null,
  messages: Message[],
  timeoutMs = TIMEOUT_MS,
  options: ChatCompletionOptions = {},
): Promise<CompletionResult> {
  const started = Date.now()
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    accept: options.stream ? 'text/event-stream, application/json' : 'application/json',
  }
  if (key) headers.authorization = `Bearer ${key}`
  if (provider.id === 'openrouter') {
    headers['HTTP-Referer'] = 'https://tinyjs.app'
    headers['X-Title'] = 'Todo'
  }

  // 超时与用户取消合成一个信号：调用方只面对一个 abort，但能分辨原因。
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  const relay = () => controller.abort()
  if (options.signal) {
    if (options.signal.aborted) controller.abort()
    else options.signal.addEventListener('abort', relay, { once: true })
  }

  const wantsStream = Boolean(options.stream && options.onDelta)
  try {
    const response = await fetch(`${provider.baseURL.replace(/\/+$/, '')}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: model.providerModelId,
        messages,
        stream: wantsStream,
        ...(options.tools && options.tools.length > 0
          ? { tools: options.tools, tool_choice: 'auto' }
          : {}),
        // 只有显式覆盖时才带；默认请求体保持原样。
        ...(options.effort ? { reasoning_effort: options.effort } : {}),
      }),
      signal: controller.signal,
    })
    const ms = Date.now() - started
    if (!response.ok) {
      const body = await response.text().catch(() => '')
      return {
        ok: false,
        status: response.status,
        ms,
        text: '',
        error: body.slice(0, 400),
        errorCode: mapStatus(response.status),
      }
    }
    let text = ''
    let toolCalls: ToolCall[] = []
    if (wantsStream) {
      const streamed = await readCompletionStream(response, options.onDelta)
      text = streamed.text
      toolCalls = streamed.toolCalls
    } else {
      const body = await response.text()
      const parsed = parseCompletionBody(body)
      text = parsed.text
      toolCalls = parsed.toolCalls
    }
    return {
      ok: true,
      status: response.status,
      ms,
      text: text.slice(0, OUTPUT_MAX_CHARS),
      toolCalls,
      error: '',
      errorCode: null,
    }
  } catch (error) {
    const ms = Date.now() - started
    const message = error instanceof Error ? error.message : String(error)
    // 用户取消优先于超时：两者都表现为 abort，但原因不同。
    const canceled = Boolean(options.signal?.aborted)
    const timedOut = !canceled && /timeout|abort/i.test(message)
    return {
      ok: false,
      status: 0,
      ms,
      text: '',
      error: canceled ? 'Canceled by user' : message,
      errorCode: canceled ? 'CANCELED' : timedOut ? 'TIMEOUT' : 'MODEL_CALL_FAILED',
    }
  } finally {
    clearTimeout(timer)
    options.signal?.removeEventListener('abort', relay)
  }
}

/* ── context ──────────────────────────────────────────────────────────────── */

export interface DispatchContext {
  prompt: string
  taskId?: string | null
  projectId?: string | null
}

/** What the agent is told about where it is: to-do, project, repo, skills. */
function contextBlock(library: Library, context: DispatchContext): string {
  const lines: string[] = []
  const task = context.taskId ? library.tasks.find((item) => item.id === context.taskId && !item.deletedAt) : null
  if (task) {
    lines.push(`Task: ${task.title}`)
    if (task.notes.trim()) lines.push(`Notes:\n${task.notes.trim()}`)
    if (task.checklist.length) {
      lines.push(`Checklist:\n${task.checklist.map((item) => `- [${item.done ? 'x' : ' '}] ${item.title}`).join('\n')}`)
    }
    if (task.deadline) lines.push(`Deadline: ${task.deadline}`)
  }

  const projectId = context.projectId ?? task?.projectId ?? null
  const project = projectId
    ? library.projects.find((item) => item.id === projectId && !item.deletedAt)
    : null
  if (project) {
    lines.push(`Project: ${project.title} (${project.key})`)
    if (project.notes.trim()) lines.push(`Project notes:\n${project.notes.trim()}`)
    if (project.repo) lines.push(`Repository: ${project.repo.kind} ${project.repo.target}`)
    const skills = library.skillLinks.filter((link) => link.projectId === project.id && !link.deletedAt)
    if (skills.length) lines.push(`Project skills: ${skills.map((link) => link.skillId).join(', ')}`)
  }

  return lines.join('\n')
}

function messagesFor(library: Library, agent: AgentProfile, context: DispatchContext): Message[] {
  const environment = contextBlock(library, context)
  const system = [
    agent.systemPrompt.trim() || 'You are a careful software engineering agent.',
    environment ? `Working context:\n${environment}` : '',
    'Answer for a human reviewer: state what you did (or would do), then the code/decisions.',
  ]
    .filter(Boolean)
    .join('\n\n')
  return [
    { role: 'system', content: system },
    { role: 'user', content: context.prompt },
  ]
}

/* ── dispatch ─────────────────────────────────────────────────────────────── */

export type AgentError = AgentErrorCode

/**
 * Same precedence as the configuration panel: report the first blocking reason.
 * The rules themselves live in the shared execution guardrails (Stage 40), so
 * the MCP `list_agents` readiness check and the dispatcher cannot drift.
 */
export function runBlocker(
  agent: AgentProfile,
  model: AgentModel | null,
  provider: AgentProvider | null,
  policy: BillingPolicy = 'any',
): AgentError | null {
  return agentBlocker(agent, model, provider, policy)
}

/**
 * The same decision the autopilot makes, for the agent backend: a blocked agent
 * is not started at all (no socket is opened), it only gets a run row.
 */
export function agentDecision(
  blocker: AgentError | null,
  runningForTask: boolean,
  policy: BillingPolicy,
): ReturnType<typeof decideExecution> {
  return decideExecution(
    {
      blocker,
      taskRunning: runningForTask,
      taskQueued: false,
      projectRunning: 0,
      projectQueued: 0,
    },
    guardrailsFor({ backend: 'agent', billingPolicy: policy }),
  )
}

export interface DispatchAgentInput {
  agent: AgentProfile
  model: AgentModel
  provider: AgentProvider
}

export interface DispatchOptions {
  keyFor: (provider: AgentProvider) => string | null
  now: () => string
  idFor: () => string
  /** P1-3 — 对话级 effort 覆盖；未设置时请求体不带 `reasoning_effort`。 */
  effort?: ChatEffort
  /** P1-3 — 用户「停止当前轮次」时触发。 */
  signal?: AbortSignal
}

/** Build the `running` row for one agent, without touching the network. */
export function startRun(
  input: DispatchAgentInput,
  context: DispatchContext,
  options: DispatchOptions,
): AgentRun {
  const { agent, model } = input
  const stamp = options.now()
  return {
    id: options.idFor(),
    agentId: agent.id,
    agentName: agent.name,
    modelId: model.id,
    billing: model.billing,
    role: agent.role,
    taskType: agent.taskType,
    taskId: context.taskId ?? null,
    projectId: context.projectId ?? null,
    prompt: context.prompt,
    status: 'running',
    errorCode: null,
    error: '',
    output: '',
    durationMs: 0,
    verification: null,
    startedAt: stamp,
    finishedAt: null,
    deletedAt: null,
    updatedAt: stamp,
  }
}

/** A run that never reached the network, recorded with the reason. */
export function blockedRun(
  agent: AgentProfile,
  model: AgentModel | null,
  context: DispatchContext,
  errorCode: AgentErrorCode,
  options: DispatchOptions,
): AgentRun {
  const stamp = options.now()
  return {
    id: options.idFor(),
    agentId: agent.id,
    agentName: agent.name,
    modelId: model?.id ?? '',
    billing: model?.billing ?? 'free',
    role: agent.role,
    taskType: agent.taskType,
    taskId: context.taskId ?? null,
    projectId: context.projectId ?? null,
    prompt: context.prompt,
    status: 'error',
    errorCode,
    // the UI renders the code with its own label; no need to repeat it here
    error: '',
    output: '',
    durationMs: 0,
    verification: null,
    startedAt: stamp,
    finishedAt: stamp,
    deletedAt: null,
    updatedAt: stamp,
  }
}

/**
 * Run one agent and return the finished row. Every agent is independent: a
 * failure is recorded on its own run so the other workers still answer.
 */
export async function runAgent(
  library: Library,
  input: DispatchAgentInput,
  run: AgentRun,
  context: DispatchContext,
  options: DispatchOptions,
): Promise<AgentRun> {
  const { agent, model, provider } = input
  const key = options.keyFor(provider)
  const stamp = options.now()
  const blocker = runBlocker(agent, model, provider, library.billingPolicy ?? 'any')

  if (blocker) {
    return { ...run, status: 'error', errorCode: blocker, error: blocker, finishedAt: stamp, updatedAt: stamp }
  }
  if (provider.apiKeyRequired && !key) {
    return {
      ...run,
      status: 'error',
      errorCode: 'MISSING_API_KEY',
      error: `No key for ${provider.apiKeyEnv} — put it in .env`,
      finishedAt: stamp,
      updatedAt: stamp,
    }
  }

  const result = await chatCompletion(
    provider,
    model,
    key,
    messagesFor(library, agent, context),
    undefined,
    { effort: options.effort, signal: options.signal },
  )
  return {
    ...run,
    status: result.ok ? 'ok' : result.errorCode === 'CANCELED' ? 'canceled' : 'error',
    errorCode: result.ok ? null : (result.errorCode ?? 'MODEL_CALL_FAILED'),
    error: result.ok ? '' : result.error,
    output: result.text,
    durationMs: result.ms,
    finishedAt: options.now(),
    updatedAt: options.now(),
  }
}
