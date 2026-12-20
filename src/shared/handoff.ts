/**
 * P1-5 — confirmed handoff contract between TinyTodo's global assistant and a
 * T3 Code session agent.
 *
 * Pure data only: a concise draft carrying the task's `?view=agent` URI and a
 * small envelope pointer. No tokens, no library dump, no automatic send.
 */
import { taskUri } from './uri'
import type { Project, Task } from './types'

export const HANDOFF_PROMPT_INSTRUCTION_LIMIT = 600
export const HANDOFF_PROMPT_TITLE_LIMIT = 160
export const HANDOFF_VIEW_PARAM = 'agent'

export type HandoffMatch = 'single' | 'multiple'
export type HandoffDelivery = 'started' | 'queued' | 'steered' | 'restarted'

export interface HandoffCandidate {
  threadId: string
  projectId: string
  title: string
  status: string
  link?: string
  updatedAt?: string
  settled?: boolean
}

export interface AgentTaskEnvelope {
  /** Envelope schema version. */
  version: 1
  /** Canonical Task URI with `?view=agent` — the envelope pointer. */
  taskUri: string
  taskId: string
  projectId: string | null
  projectRef: string | null
  title: string
  instruction: string
  generatedAt: string
}

export interface HandoffDraft {
  taskUri: string
  /** Concise message to send — task URI + instruction, never the library. */
  prompt: string
  envelope: AgentTaskEnvelope
}

export interface HandoffDraftInput {
  task: Pick<Task, 'id' | 'title' | 'projectId'>
  project?: Pick<Project, 'id' | 'key' | 'title'> | null
  instruction?: string
  now?: Date
}

export interface HandoffTargetsResult {
  ok: boolean
  code?: string
  error?: string
  match?: HandoffMatch
  thread?: HandoffCandidate
  candidates?: HandoffCandidate[]
  projectIds?: string[]
  draft?: HandoffDraft
}

export interface HandoffSendResult {
  ok: boolean
  code?: string
  error?: string
  draft?: HandoffDraft
  receipt?: HandoffSendReceipt
  candidates?: HandoffCandidate[]
}

export interface HandoffSendReceipt {
  threadId: string
  link?: string
  messageId?: string
  runId?: string
  taskId?: string
  status?: string
  delivery: HandoffDelivery
}

export interface HandoffReceiptItem {
  id?: string
  kind?: string
  role?: string
  text?: string
  position?: number
  at?: string
}

export interface HandoffReceipt {
  threadId: string
  runId?: string
  status?: string
  timedOut: boolean
  link?: string
  output?: string
  items?: HandoffReceiptItem[]
}

export interface HandoffReceiptResult {
  ok: boolean
  code?: string
  error?: string
  receipt?: HandoffReceipt
}

function clip(value: string, max: number): string {
  const clean = value.replace(/\s+/g, ' ').trim()
  return clean.length > max ? `${clean.slice(0, Math.max(0, max - 1))}…` : clean
}

/** Canonical Task URI used by handoff drafts: `tiny-todo://…/tasks/<id>?view=agent`. */
export function agentTaskUri(
  project: Pick<Project, 'id' | 'key'> | string | null,
  taskId: string,
): string {
  const base =
    typeof project === 'string'
      ? `tiny-todo://projects/${encodeURIComponent(project)}/tasks/${encodeURIComponent(taskId)}`
      : taskUri(project, taskId)
  return `${base}?view=${HANDOFF_VIEW_PARAM}`
}

export function normalizeHandoffInstruction(value: unknown): string {
  return typeof value === 'string'
    ? clip(value, HANDOFF_PROMPT_INSTRUCTION_LIMIT)
    : ''
}

/**
 * Build the handoff draft shown in the confirmation dialog. The prompt is
 * intentionally short: task title, Task URI, optional instruction and the
 * write-back reminder. It never serialises tasks, memos or library state.
 */
export function buildHandoffDraft(input: HandoffDraftInput): HandoffDraft {
  const now = input.now ?? new Date()
  const title = clip(String(input.task.title ?? ''), HANDOFF_PROMPT_TITLE_LIMIT)
  const instruction = normalizeHandoffInstruction(input.instruction)
  const project = input.project ?? null
  const uri = agentTaskUri(project, input.task.id)
  const lines = [
    `TinyTodo task: ${title || input.task.id}`,
    `Task URI: ${uri}`,
  ]
  if (instruction) lines.push(`Instruction: ${instruction}`)
  lines.push(
    'Open the Task URI for the task card. Keep TinyTodo as the source of truth: write results back through TinyTodo and preserve human checkpoints.',
  )
  return {
    taskUri: uri,
    prompt: lines.join('\n'),
    envelope: {
      version: 1,
      taskUri: uri,
      taskId: input.task.id,
      projectId: project?.id ?? input.task.projectId ?? null,
      projectRef: project ? project.key || project.id : null,
      title,
      instruction,
      generatedAt: now.toISOString(),
    },
  }
}

/**
 * Remove known secrets and bearer-looking strings from any text we are about
 * to audit or surface. Tokens never belong in the library, logs or UI.
 */
export function redactSecrets(
  text: string,
  secrets: readonly (string | null | undefined)[] = [],
): string {
  let out = String(text ?? '')
  for (const raw of secrets) {
    const value = typeof raw === 'string' ? raw.trim() : ''
    if (!value) continue
    const bare = value.replace(/^Bearer\s+/i, '')
    if (bare.length >= 4) out = out.split(bare).join('[redacted]')
    if (value.length >= 4) out = out.split(value).join('[redacted]')
  }
  out = out.replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [redacted]')
  out = out.replace(
    /(T3_MCP_BEARER_TOKEN|authorization|token)\s*[:=]\s*[^\s,;]+/gi,
    '$1=[redacted]',
  )
  return out
}

/** True only when the caller explicitly confirmed the external send. */
export function isHandoffConfirmed(value: unknown): boolean {
  return value === true
}
