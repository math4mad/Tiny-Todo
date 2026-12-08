/**
 * Stage 25 — two-way bridge to the ChatRoom-4-Agent service.
 *
 * The dock panel is the primary UI, but the board still lives in ChatRoom. Any
 * write made here is forwarded to its HTTP board API and the resulting board is
 * imported back, so both sides keep the same ids, posts and status. Reads are
 * the same `/board` payload the import already understands.
 *
 * The module stays free of tiny/tjs imports: `fetch` and the A2A call are
 * injected, so tests drive it without a running service.
 */
import { importRoomBoard, type LibraryStore } from './roomImport'
import {
  ROOM_SUMMON_CONTEXT_POSTS,
  buildSummonPrompt,
  createRoomTopic,
  failedPost,
  postRoomPost,
  resolveRoomTopic,
  type CreateTopicInput,
  type PostRoomInput,
  type RoomMutationResult,
} from './rooms'
import { callSurrogate, type SurrogateCallResult } from './surrogate'
import { createId } from '../src/shared/types'
import type { ChatRoomAgentInfo, Library, RoomAgentCard, RoomPost } from '../src/shared/types'

export interface ChatRoomService {
  /** board/A2A base URL, e.g. http://127.0.0.1:8797 */
  url: string
  fetch?: typeof fetch
}

export const CHATROOM_SERVICE_TIMEOUT_MS = 10_000

type AnyRecord = Record<string, unknown>

function isRecord(value: unknown): value is AnyRecord {
  return typeof value === 'object' && value !== null
}

function str(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

const nowIso = () => new Date().toISOString()

async function serviceJson(
  service: ChatRoomService,
  path: string,
  init: { method?: string; body?: unknown } = {},
): Promise<unknown> {
  const doFetch = service.fetch ?? fetch
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), CHATROOM_SERVICE_TIMEOUT_MS)
  try {
    const response = await doFetch(`${service.url.replace(/\/+$/, '')}${path}`, {
      method: init.method ?? 'GET',
      headers: init.body === undefined ? undefined : { 'content-type': 'application/json' },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      redirect: 'error',
      signal: controller.signal,
    })
    if (!response.ok) throw new Error(`ChatRoom HTTP ${response.status}`)
    return await response.json()
  } catch (error) {
    if (controller.signal.aborted) throw new Error(`ChatRoom timed out after ${CHATROOM_SERVICE_TIMEOUT_MS}ms`)
    throw error instanceof Error ? error : new Error(String(error))
  } finally {
    clearTimeout(timer)
  }
}

/** Pull the whole board and merge it into the library (idempotent). */
export async function syncChatRoomBoard(
  store: LibraryStore,
  service: ChatRoomService,
): Promise<Library> {
  const board = await serviceJson(service, '/board')
  const result = await importRoomBoard(store, board)
  return result.library
}

function liveTopic(library: Library, topicId: string) {
  const topic = library.roomTopics.find((item) => item.id === topicId && !item.deletedAt)
  if (!topic) throw new Error(`No room topic with id ${topicId}`)
  return topic
}

/** Create the topic in ChatRoom first, then import it back with its own id. */
export async function createRoomTopicSynced(
  store: LibraryStore,
  input: CreateTopicInput,
  service: ChatRoomService | null,
): Promise<RoomMutationResult> {
  if (!service) return createRoomTopic(store, input)
  const title = String(input.title ?? '').trim()
  if (!title) throw new Error('title is required')
  const created = (await serviceJson(service, '/board/topics', {
    method: 'POST',
    body: {
      title,
      kind: input.kind === 'request' ? 'request' : 'note',
      body: String(input.body ?? '').trim() || title,
      authorName: input.authorName || 'Tiny-Todo',
    },
  })) as { topic?: { id?: string } }
  const topicId = str(created?.topic?.id)
  const library = await syncChatRoomBoard(store, service)
  const topic = library.roomTopics.find((item) => item.id === topicId)
  if (!topic) throw new Error('ChatRoom did not return the new topic')
  const post = library.roomPosts.find((item) => item.topicId === topic.id && !item.deletedAt)
  return { library, topic, post }
}

/** Post through ChatRoom so the reply exists on both sides exactly once. */
export async function postRoomPostSynced(
  store: LibraryStore,
  input: PostRoomInput,
  service: ChatRoomService | null,
): Promise<RoomMutationResult> {
  if (!service) return postRoomPost(store, input)
  const topicId = String(input.topicId ?? '').trim()
  const body = String(input.body ?? '').trim()
  if (!topicId) throw new Error('topicId is required')
  if (!body) throw new Error('body is required')
  const created = (await serviceJson(
    service,
    `/board/topics/${encodeURIComponent(topicId)}/posts`,
    { method: 'POST', body: { body, authorName: input.authorName || 'You' } },
  )) as { post?: { id?: string } }
  const postId = str(created?.post?.id)
  const library = await syncChatRoomBoard(store, service)
  const post = library.roomPosts.find((item) => item.id === postId)
  if (!post) throw new Error('ChatRoom did not return the new post')
  return { library, topic: library.roomTopics.find((item) => item.id === post.topicId), post }
}

export async function resolveRoomTopicSynced(
  store: LibraryStore,
  input: { topicId: string; resolved: boolean },
  service: ChatRoomService | null,
): Promise<RoomMutationResult> {
  if (!service) return resolveRoomTopic(store, input)
  const topicId = String(input.topicId ?? '').trim()
  if (!topicId) throw new Error('topicId is required')
  await serviceJson(service, `/board/topics/${encodeURIComponent(topicId)}/resolve`, {
    method: 'POST',
    body: { resolved: Boolean(input.resolved) },
  })
  const library = await syncChatRoomBoard(store, service)
  return { library, topic: library.roomTopics.find((item) => item.id === topicId) }
}

/** The live roster: name, role, provider/model and the enabled switch. */
export async function listChatRoomAgents(service: ChatRoomService): Promise<ChatRoomAgentInfo[]> {
  const board = (await serviceJson(service, '/board')) as { agents?: unknown }
  const agents = Array.isArray(board?.agents) ? board.agents : []
  return agents.filter(isRecord).flatMap((agent) => {
    const id = str(agent.id)
    if (!id) return []
    return [
      {
        id,
        name: str(agent.name) || id,
        description: str(agent.description),
        role: str(agent.role),
        provider: str(agent.provider),
        model: str(agent.model),
        billing: str(agent.billing) || 'free',
        enabled: agent.enabled !== false,
      },
    ]
  })
}

export type ChatRoomSummonCall = (
  card: RoomAgentCard,
  prompt: string,
  contextId?: string,
) => Promise<SurrogateCallResult>

const summoning = new Set<string>()

/**
 * Ask one ChatRoom-native agent to answer a topic. The A2A call writes into
 * ChatRoom's own board, so the canonical reply comes back through the import;
 * a local post is only written when the remote board did not produce one.
 */
export async function summonChatRoomAgent(
  store: LibraryStore,
  input: { topicId: string; agentId: string; agentName?: string },
  service: ChatRoomService,
  call: ChatRoomSummonCall = callSurrogate,
): Promise<RoomMutationResult> {
  const topicId = String(input.topicId ?? '').trim()
  const agentId = String(input.agentId ?? '').trim()
  if (!topicId) throw new Error('topicId is required')
  if (!agentId) throw new Error('agentId is required')
  if (summoning.has(topicId)) throw new Error('an agent is already answering in this topic')

  summoning.add(topicId)
  try {
    const library = await store.read()
    const topic = liveTopic(library, topicId)
    const room = library.rooms.find((item) => item.id === topic.roomId && !item.deletedAt)
    const posts = library.roomPosts
      .filter((item) => item.topicId === topicId && !item.deletedAt)
      .slice(-ROOM_SUMMON_CONTEXT_POSTS)
    const prompt = buildSummonPrompt(room?.title ?? null, topic, posts)
    const before = new Set(library.roomPosts.map((item) => item.id))
    const card: RoomAgentCard = {
      id: `chatroom-${agentId}`,
      roomId: topic.roomId,
      name: input.agentName?.trim() || agentId,
      url: `${service.url.replace(/\/+$/, '')}/a2a`,
      description: '',
      agentId,
      skillId: null,
      timeoutMs: 120_000,
      provider: 'a2a',
      billing: 'free',
      enabled: true,
      createdAt: nowIso(),
      updatedAt: nowIso(),
      deletedAt: null,
    }

    let reply: SurrogateCallResult
    try {
      reply = await call(card, prompt, topicId)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      const post = failedPost(topic, card.id, card.name, 'A2A', message, nowIso())
      const next = await store.write((current) => ({
        ...current,
        roomPosts: [...current.roomPosts, post],
      }))
      return { library: next, topic, posts: [post] }
    }

    const synced = await syncChatRoomBoard(store, service)
    const added = synced.roomPosts.filter(
      (item) => item.topicId === topicId && !before.has(item.id) && !item.deletedAt,
    )
    if (added.length) return { library: synced, topic, posts: added }

    // ChatRoom opened its own topic (context id unknown to it); keep the text
    // locally so the panel never loses an answer.
    const stamp = nowIso()
    const post: RoomPost = {
      id: createId('rpost'),
      roomId: topic.roomId,
      topicId: topic.id,
      authorId: card.id,
      authorName: card.name,
      role: 'agent',
      kind: 'reply',
      body: reply.text,
      model: null,
      provider: 'a2a',
      billing: 'free',
      durationMs: reply.durationMs,
      via: 'surrogate',
      error: null,
      createdAt: stamp,
      updatedAt: stamp,
      deletedAt: null,
    }
    const next = await store.write((current) => ({
      ...current,
      roomPosts: [...current.roomPosts, post],
    }))
    return { library: next, topic, posts: [post] }
  } finally {
    summoning.delete(topicId)
  }
}
