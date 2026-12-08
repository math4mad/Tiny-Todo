/**
 * External A2A agent cards ("surrogates").
 *
 * A card is a URL plus a name; summoning it sends one `message/send` JSON-RPC
 * request and turns the first text part of the reply into a room post. The
 * module stays free of tiny/tjs imports so the desktop API, MCP routes and the
 * tests can share it.
 */
import { createId, type RoomAgentCard } from '../src/shared/types'
import { slugify } from '../src/shared/uri'

export const SURROGATE_DEFAULT_TIMEOUT_MS = 30_000
export const SURROGATE_MIN_TIMEOUT_MS = 1000
export const SURROGATE_MAX_TIMEOUT_MS = 120_000
export const SURROGATE_MAX_NAME_LENGTH = 40
/** Upper bound for one response body, so a hostile agent cannot exhaust memory. */
export const SURROGATE_MAX_RESPONSE_BYTES = 256 * 1024

export interface SurrogateInput {
  roomId?: string
  name?: string
  url?: string
  description?: string
  agentId?: string | null
  skillId?: string | null
  timeoutMs?: number | null
}

export interface NormalizedSurrogateInput {
  roomId: string
  name: string
  url: string
  description: string
  agentId: string | null
  skillId: string | null
  timeoutMs: number
}

type AnyRecord = Record<string, unknown>

function isRecord(value: unknown): value is AnyRecord {
  return typeof value === 'object' && value !== null
}

function clampTimeout(value: unknown): number {
  if (value === undefined || value === null || value === '') return SURROGATE_DEFAULT_TIMEOUT_MS
  const timeout = Number(value)
  if (!Number.isFinite(timeout)) return SURROGATE_DEFAULT_TIMEOUT_MS
  return Math.min(Math.max(Math.round(timeout), SURROGATE_MIN_TIMEOUT_MS), SURROGATE_MAX_TIMEOUT_MS)
}

/**
 * Cloud metadata endpoints and the IPv4 link-local range. No DNS resolution is
 * performed: the literal host is checked, which is exactly what `fetch` will
 * dial for the addresses an attacker can spell without owning DNS.
 */
function isMetadataHost(hostname: string): boolean {
  const host = hostname
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .replace(/\.$/, '')
  if (host === 'metadata.google.internal' || host === 'metadata.goog' || host === 'metadata') {
    return true
  }
  const ipv4 = host.startsWith('::ffff:') ? host.slice('::ffff:'.length) : host
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ipv4)
  if (match && Number(match[1]) === 169 && Number(match[2]) === 254) return true
  // IPv6-mapped 169.254.0.0/16 arrives as ::ffff:a9fe:xxxx
  if (/^::ffff:a9fe:[0-9a-f]{1,4}$/.test(host)) return true
  return /^fe80:/i.test(host)
}

function assertSurrogateUrl(value: string): URL {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw new Error('url must be an absolute http(s) URL')
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('url must be an absolute http(s) URL')
  }
  if (url.username || url.password) {
    throw new Error('url must not contain credentials')
  }
  if (isMetadataHost(url.hostname)) {
    throw new Error('url points at a link-local or metadata host')
  }
  return url
}

/** Validate a card registration and fill in its defaults. */
export function normalizeSurrogateInput(input: SurrogateInput): NormalizedSurrogateInput {
  const roomId = String(input.roomId ?? '').trim()
  if (!roomId) throw new Error('roomId is required')

  const name = String(input.name ?? '').trim()
  if (!name) throw new Error('name is required')
  if (name.length > SURROGATE_MAX_NAME_LENGTH) {
    throw new Error(`name must be ${SURROGATE_MAX_NAME_LENGTH} characters or fewer`)
  }

  const url = String(input.url ?? '').trim()
  if (!url) throw new Error('url is required')
  assertSurrogateUrl(url)

  const skillId = String(input.skillId ?? '').trim()
  const agentId = String(input.agentId ?? '').trim()

  return {
    roomId,
    name,
    url,
    description: String(input.description ?? '').trim(),
    agentId: agentId || null,
    skillId: skillId || null,
    timeoutMs: clampTimeout(input.timeoutMs),
  }
}

/** `surrogate-<slug>`, with `-2`, `-3` … appended when the id is taken. */
export function makeSurrogateId(name: string, existingIds: Iterable<string>): string {
  const base = `surrogate-${slugify(name, 'agent')}`
  const taken = new Set(existingIds)
  if (!taken.has(base)) return base
  for (let suffix = 2; ; suffix += 1) {
    const id = `${base}-${suffix}`
    if (!taken.has(id)) return id
  }
}

/** One A2A `message/send` envelope for this card and prompt. */
export function buildSurrogateRequest(
  card: RoomAgentCard,
  prompt: string,
  contextId?: string,
) {
  const messageId = createId('msg')
  const message: Record<string, unknown> = {
    kind: 'message',
    role: 'user',
    messageId,
    parts: [{ kind: 'text', text: prompt }],
  }
  if (contextId) message.contextId = contextId
  if (card.skillId) message.metadata = { skillId: card.skillId }

  const params: Record<string, unknown> = {
    message,
    // The remote resolves `agentId` against its own roster, so a card that
    // points at a room-mirroring endpoint must carry the remote id.
    metadata: { agentId: card.agentId || card.id, surrogate: true },
  }
  if (contextId) params.contextId = contextId

  return {
    jsonrpc: '2.0',
    id: messageId,
    method: 'message/send',
    params,
  }
}

function firstTextPart(parts: unknown): string | null {
  if (!Array.isArray(parts)) return null
  for (const part of parts) {
    if (!isRecord(part)) continue
    if (typeof part.text === 'string' && part.text.trim()) return part.text.trim()
  }
  return null
}

/**
 * Pull the first non-empty text out of an A2A reply. Covers the shapes the
 * protocol produces in practice: a direct message, artifacts, or the status
 * message, plus any gateway that simply returns `{ text }`.
 */
export function extractSurrogateText(payload: unknown): string {
  if (!isRecord(payload)) throw new Error('Surrogate response contained no text')

  if (isRecord(payload.error)) {
    const message = typeof payload.error.message === 'string' ? payload.error.message : ''
    throw new Error(message ? `Surrogate error: ${message}` : 'Surrogate returned a JSON-RPC error')
  }

  if (isRecord(payload.result)) {
    const result = payload.result
    const direct = firstTextPart(result.parts)
    if (direct) return direct

    if (Array.isArray(result.artifacts)) {
      for (const artifact of result.artifacts) {
        if (!isRecord(artifact)) continue
        const text = firstTextPart(artifact.parts)
        if (text) return text
      }
    }

    if (isRecord(result.status) && isRecord(result.status.message)) {
      const text = firstTextPart(result.status.message.parts)
      if (text) return text
    }
  }

  if (typeof payload.text === 'string' && payload.text.trim()) return payload.text.trim()
  throw new Error('Surrogate response contained no text')
}

async function readBoundedText(response: Response): Promise<string> {
  if (!response.body || typeof response.body.getReader !== 'function') {
    const text = await response.text()
    if (new TextEncoder().encode(text).byteLength > SURROGATE_MAX_RESPONSE_BYTES) {
      throw new Error('Surrogate response too large')
    }
    return text
  }
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value) continue
      total += value.byteLength
      if (total > SURROGATE_MAX_RESPONSE_BYTES) throw new Error('Surrogate response too large')
      chunks.push(value)
    }
  } finally {
    try {
      await reader.cancel()
    } catch {
      // the stream is already closed
    }
  }

  const merged = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    merged.set(chunk, offset)
    offset += chunk.byteLength
  }
  return new TextDecoder().decode(merged)
}

export interface SurrogateCallResult {
  text: string
  durationMs: number
}

/** Send one prompt to a card and return its text plus the wall-clock time. */
export async function callSurrogate(
  card: RoomAgentCard,
  prompt: string,
  contextId?: string,
): Promise<SurrogateCallResult> {
  assertSurrogateUrl(card.url)
  const timeoutMs = clampTimeout(card.timeoutMs)
  const started = Date.now()
  const controller = new AbortController()
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, timeoutMs)

  try {
    const response = await fetch(card.url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(buildSurrogateRequest(card, prompt, contextId)),
      redirect: 'error',
      signal: controller.signal,
    })
    if (!response.ok) throw new Error(`Surrogate HTTP ${response.status}`)

    const raw = await readBoundedText(response)
    let payload: unknown
    try {
      payload = JSON.parse(raw)
    } catch {
      throw new Error('Surrogate returned invalid JSON')
    }

    return { text: extractSurrogateText(payload), durationMs: Date.now() - started }
  } catch (error) {
    if (timedOut) throw new Error(`Surrogate timed out after ${timeoutMs}ms`)
    throw error instanceof Error ? error : new Error(String(error))
  } finally {
    clearTimeout(timer)
  }
}
