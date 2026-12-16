/**
 * Thin, typed bridge to the tinyjs native layer.
 *
 * Running the page in a plain browser (`npm run dev`) is supported for
 * development: storage falls back to localStorage and native calls no-op.
 */
import type {
  ChatAttachment,
  ChatContextRef,
  ChatEffort,
  ChatMessage,
  ChatQuoteRef,
  ChatRoomAgentInfo,
  ChatRoomConfig,
  ChatRoomStatus,
  Library,
  RoomAgentCard,
  RoomBoard,
  RoomPost,
  RoomPresetArtifactId,
  RoomPresetFlow,
  RoomPresetId,
  RoomTopic,
} from '@/shared/types'

export interface SaveResult {
  library: Library
  path: string | null
  /** Stage 13 — the SQLite file this went through (null when unusable). */
  db?: string | null
  mode: 'local' | 'browser'
  savedAt: string
}

export interface LoadResult {
  library: Library | null
  path: string | null
  /** Stage 13 — the SQLite file behind this read (null in a plain browser). */
  db?: string | null
  mode: 'local' | 'browser'
  found: boolean
}

export const isDesktop = typeof window !== 'undefined' && Boolean(window.tiny)

const BROWSER_KEY = 'todo.library.v1'
const API_LIBRARY = '/api/library'

/** 同源后端（经 Vite 代理）：返回 null 表示当前没有后端可用。 */
async function serverLoad(): Promise<Library | null> {
  const response = await fetch(API_LIBRARY, { cache: 'no-store' })
  if (!response.ok) return null
  const data = (await response.json()) as Library
  return data && Array.isArray(data.tasks) ? data : null
}

export async function call<T>(method: string, params?: unknown): Promise<T> {
  if (isDesktop) return (await tiny.api.call(method, params)) as T

  switch (method) {
    case 'load': {
      try {
        const library = await serverLoad()
        if (library) {
          localStorage.setItem(BROWSER_KEY, JSON.stringify(library))
          return { library, path: null, mode: 'browser', found: true } as T
        }
      } catch {
        // 后端不可用（如静态部署）时退回浏览器存储
      }
      const raw = localStorage.getItem(BROWSER_KEY)
      return {
        library: raw ? (JSON.parse(raw) as Library) : null,
        path: null,
        mode: 'browser',
        found: Boolean(raw),
      } as T
    }
    case 'save': {
      const { library } = params as { library: Library }
      localStorage.setItem(BROWSER_KEY, JSON.stringify(library))
      try {
        const response = await fetch(API_LIBRARY, {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ library }),
        })
        if (response.ok) {
          const data = (await response.json()) as { library?: Library }
          if (data.library) {
            localStorage.setItem(BROWSER_KEY, JSON.stringify(data.library))
            return { library: data.library, path: null, mode: 'browser', savedAt: new Date().toISOString() } as T
          }
        }
      } catch {
        // 离线时保留本地副本
      }
      return { library, path: null, mode: 'browser', savedAt: new Date().toISOString() } as T
    }
    default:
      return undefined as T
  }
}

export interface ChatSendResult {
  replies: ChatMessage[]
  skipped: { agentId: string; errorCode: string }[]
}

/**
 * Ask the built-in agents to answer one to-do chat message.
 *
 * Desktop goes through the tiny API (works in a packaged build); the web goes
 * through the same-origin Vite proxy, exactly like `/api/library`.
 */
export async function sendChat(params: {
  taskId?: string
  projectId?: string
  text: string
  agentIds?: string[]
  /** P1-3 — 本轮覆盖；两个字段为 null 时走默认。 */
  modelId?: string | null
  effort?: ChatEffort | null
  /** P0 — structured context chips attached to this message. */
  contextRefs?: ChatContextRef[]
  quotes?: ChatQuoteRef[]
  attachments?: ChatAttachment[]
  ephemeral?: boolean
}): Promise<ChatSendResult> {
  if (isDesktop) return (await tiny.api.call('chat:send', params)) as ChatSendResult

  const response = await fetch('/api/chat/send', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(params),
  })
  const data = (await response.json().catch(() => ({}))) as ChatSendResult & {
    ok?: boolean
    error?: string
  }
  if (!response.ok || data.ok === false) {
    throw new Error(data.error ?? `HTTP ${response.status}`)
  }
  return data
}

/** P1-3 — 停掉这个线程正在跑的那一轮；没有在跑时返回 false。 */
export async function stopChat(params: {
  taskId?: string | null
  projectId?: string | null
}): Promise<boolean> {
  if (isDesktop) {
    const result = (await tiny.api.call('chat:stop', params)) as { stopped?: boolean } | undefined
    return Boolean(result?.stopped)
  }
  const response = await fetch('/api/chat/stop', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(params),
  })
  const data = (await response.json().catch(() => ({}))) as { stopped?: boolean }
  return Boolean(data.stopped)
}

export interface RoomImportResult {
  imported: { rooms: number; topics: number; posts: number }
  library: Library
  path: string | null
}

/**
 * Import the ChatRoom-4-Agent board into this library.
 *
 * Only the desktop backend can read the external board, so the web build tries
 * the same-origin endpoint once and otherwise reports the desktop-only error.
 */
export async function importChatRoom(): Promise<RoomImportResult> {
  if (isDesktop) return (await tiny.api.call('room:import')) as RoomImportResult

  try {
    const response = await fetch('/api/rooms/import', { method: 'POST' })
    if (response.ok) {
      const data = (await response.json()) as RoomImportResult & { ok?: boolean; error?: string }
      if (data.ok !== false) return data
    }
  } catch {
    // no backend in a static build: fall through to the desktop-only error
  }
  throw new Error('Import is available in the desktop app only')
}

/** Same-origin room write used by the web build; desktop goes through tiny.api. */
async function roomRequest<T>(path: string, input: unknown): Promise<T> {
  const response = await fetch(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
  })
  const data = (await response.json().catch(() => ({}))) as T & { ok?: boolean; error?: string }
  if (!response.ok || data.ok === false) {
    throw new Error(data.error ?? `HTTP ${response.status}`)
  }
  return data
}

/** P1-2 — 从协作预设（或自定义）新建房间。 */
export async function createRoom(input: {
  title: string
  presetId?: RoomPresetId | null
}): Promise<{ room: RoomBoard; library: Library }> {
  if (isDesktop) {
    return (await tiny.api.call('room:create', input)) as { room: RoomBoard; library: Library }
  }
  return roomRequest('/api/rooms', input)
}

/** P1-2 — 切换模板；`presetId: null` 表示转自定义。 */
export async function updateRoomPreset(input: {
  roomId: string
  presetId?: RoomPresetId | null
  seats?: number
  flow?: RoomPresetFlow
  review?: boolean
  artifacts?: RoomPresetArtifactId[]
}): Promise<{ room: RoomBoard; library: Library }> {
  if (isDesktop) {
    return (await tiny.api.call('room:preset', input)) as { room: RoomBoard; library: Library }
  }
  return roomRequest('/api/rooms/preset', input)
}

export async function createRoomTopic(input: {
  roomId: string
  title: string
  kind?: 'note' | 'request'
  body?: string
}): Promise<{ topic: RoomTopic; post?: RoomPost | null; library?: Library }> {
  if (isDesktop) {
    return (await tiny.api.call('room:createTopic', input)) as {
      topic: RoomTopic
      post?: RoomPost | null
      library?: Library
    }
  }
  return roomRequest('/api/rooms/topics', input)
}

export async function postRoomMessage(input: {
  topicId: string
  body: string
}): Promise<{ post: RoomPost; library?: Library }> {
  if (isDesktop) {
    return (await tiny.api.call('room:post', input)) as { post: RoomPost; library?: Library }
  }
  return roomRequest('/api/rooms/posts', input)
}

export async function resolveRoomTopic(input: {
  topicId: string
  resolved: boolean
}): Promise<{ topic: RoomTopic; library?: Library }> {
  if (isDesktop) {
    return (await tiny.api.call('room:resolve', input)) as { topic: RoomTopic; library?: Library }
  }
  return roomRequest('/api/rooms/resolve', input)
}

export async function summonRoomAgents(input: {
  topicId: string
  agentIds: string[]
  instruction?: string
}): Promise<{
  posts: RoomPost[]
  skipped: { agentId: string; errorCode: string }[]
  library?: Library
}> {
  if (isDesktop) {
    return (await tiny.api.call('room:summon', input)) as {
      posts: RoomPost[]
      skipped: { agentId: string; errorCode: string }[]
      library?: Library
    }
  }
  return roomRequest('/api/rooms/summon', input)
}

/** The live ChatRoom roster (empty when the service is down). */
export async function chatRoomAgents(): Promise<ChatRoomAgentInfo[]> {
  if (isDesktop) return (await tiny.api.call('room:chatRoomAgents')) as ChatRoomAgentInfo[]
  try {
    const response = await fetch('/api/chatroom/agents', { cache: 'no-store' })
    if (!response.ok) return []
    const data = (await response.json()) as { agents?: ChatRoomAgentInfo[] }
    return data.agents ?? []
  } catch {
    return []
  }
}

/** Ask one ChatRoom-native agent to answer; the reply lands in the same topic. */
export async function summonChatRoomAgent(input: {
  topicId: string
  agentId: string
  agentName?: string
}): Promise<{ posts: RoomPost[]; library?: Library }> {
  if (isDesktop) {
    return (await tiny.api.call('room:summonAgent', input)) as {
      posts: RoomPost[]
      library?: Library
    }
  }
  return roomRequest('/api/chatroom/summon', input)
}

export interface RoomAgentInput {
  roomId: string
  name: string
  url: string
  description?: string
  agentId?: string
  skillId?: string
  timeoutMs?: number
}

/** Attach an external A2A agent card to a room. */
export async function addRoomAgent(
  input: RoomAgentInput,
): Promise<{ card: RoomAgentCard; library?: Library }> {
  if (isDesktop) {
    return (await tiny.api.call('room:addAgent', input)) as {
      card: RoomAgentCard
      library?: Library
    }
  }

  const response = await fetch('/api/rooms/agents', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
  })
  const data = (await response.json().catch(() => ({}))) as {
    card?: RoomAgentCard
    library?: Library
    ok?: boolean
    error?: string
  }
  if (!response.ok || data.ok === false || !data.card) {
    throw new Error(data.error ?? `HTTP ${response.status}`)
  }
  return { card: data.card, library: data.library }
}

/** Detach an external A2A agent card from its room. */
export async function removeRoomAgent(input: { id: string }): Promise<{ library?: Library }> {
  if (isDesktop) {
    return (await tiny.api.call('room:removeAgent', input)) as { library?: Library }
  }

  const response = await fetch(`/api/rooms/agents/${encodeURIComponent(input.id)}`, {
    method: 'DELETE',
  })
  const data = (await response.json().catch(() => ({}))) as {
    library?: Library
    ok?: boolean
    error?: string
  }
  if (!response.ok || data.ok === false) {
    throw new Error(data.error ?? `HTTP ${response.status}`)
  }
  return { library: data.library }
}

/* ── ChatRoom-4-Agent service (Stage 23, desktop only) ───────────────────── */

export async function chatRoomStatus(): Promise<ChatRoomStatus | null> {
  if (!isDesktop) return null
  return (await tiny.api.call('chatroom:status')) as ChatRoomStatus | null
}

export async function refreshChatRoom(): Promise<ChatRoomStatus | null> {
  if (!isDesktop) return null
  return (await tiny.api.call('chatroom:refresh')) as ChatRoomStatus | null
}

export async function startChatRoom(): Promise<ChatRoomStatus | null> {
  if (!isDesktop) throw new Error('ChatRoom can only be started from the desktop app')
  return (await tiny.api.call('chatroom:start')) as ChatRoomStatus | null
}

export async function stopChatRoom(): Promise<ChatRoomStatus | null> {
  if (!isDesktop) throw new Error('ChatRoom can only be stopped from the desktop app')
  return (await tiny.api.call('chatroom:stop')) as ChatRoomStatus | null
}

export async function configureChatRoom(
  patch: Partial<ChatRoomConfig>,
): Promise<ChatRoomStatus | null> {
  if (!isDesktop) throw new Error('ChatRoom can only be configured from the desktop app')
  return (await tiny.api.call('chatroom:configure', patch)) as ChatRoomStatus | null
}

export function on(event: string, handler: (data: unknown) => void): () => void {
  if (!isDesktop) return () => {}
  return tiny.api.on(event, handler)
}

export function openExternal(url: string) {
  if (isDesktop) void tiny.app.shell.open(url)
  else window.open(url, '_blank', 'noopener')
}

/**
 * Open a URL inside the app: a real tinyjs window on the desktop, a tab in a
 * plain browser. Re-opening the same id focuses the window that is already
 * there instead of stacking duplicates.
 */
export function openInWindow(id: string, url: string, title?: string) {
  if (isDesktop) {
    void tiny.win.open(id, { page: url, title, size: '1120x820' }).catch(() => openExternal(url))
    return
  }
  window.open(url, '_blank', 'noopener')
}
