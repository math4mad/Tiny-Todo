/**
 * Stage 20 — ChatRoom-4-Agent 黑板镜像的写入与 Agent 召唤。
 *
 * 与 `roomImport.ts` 的只读导入互补：这里允许人/Agent 发帖、建立话题、把
 * 话题标记为已解决，以及调用现有的 Agent 调度器在同一话题下发帖。
 *
 * 模块保持无 tjs 依赖：只依赖 `LibraryStore` 的 read/write 与 `createId`，
 * 所以桌面 tiny API 和 MCP 的 HTTP 路由可以共用同一段逻辑；召唤所需的
 * dispatch 由调用方注入。
 */
import { byRoomPostCreated } from '../src/shared/library'
import { createId } from '../src/shared/types'
import type {
  Library,
  RoomAgentCard,
  RoomBoard,
  RoomPost,
  RoomPresetArtifactId,
  RoomPresetFlow,
  RoomPresetId,
  RoomTopic,
} from '../src/shared/types'
import {
  customizeRoomPreset,
  emptyRoomPreset,
  normalizeRoomPresetState,
  presetRoomState,
} from '../src/lib/roomPresets'
import type { LibraryStore } from './roomImport'
import {
  callSurrogate,
  makeSurrogateId,
  normalizeSurrogateInput,
  type SurrogateCallResult,
  type SurrogateInput,
} from './surrogate'

/** 一次召唤最多几个 Agent（与黑板 UI 的讨论规模一致）。 */
export const ROOM_SUMMON_MAX_AGENTS = 4
/** 构造召唤 prompt 时带上的最近帖子条数。 */
export const ROOM_SUMMON_CONTEXT_POSTS = 20

const nowIso = () => new Date().toISOString()

export interface RoomMutationResult {
  library: Library
  topic?: RoomTopic
  post?: RoomPost
  posts?: RoomPost[]
  skipped?: { agentId: string; errorCode: string }[]
}

export interface CreateTopicInput {
  roomId?: string
  title: string
  kind?: 'note' | 'request'
  body?: string
  /** 谁建立的；桌面端传机器名，回退到 `human`。 */
  createdBy?: string
  /** 第一条帖子的署名，默认 `You`。 */
  authorName?: string
}

function liveTopic(library: Library, topicId: string): RoomTopic {
  const topic = library.roomTopics.find((item) => item.id === topicId && !item.deletedAt)
  if (!topic) throw new Error(`No room topic with id ${topicId}`)
  return topic
}

function resolveRoom(library: Library, roomId?: string) {
  const rooms = library.rooms.filter((room) => !room.deletedAt)
  if (roomId) {
    const room = rooms.find((item) => item.id === roomId)
    if (!room) throw new Error(`No room with id ${roomId}`)
    return room
  }
  if (rooms.length === 1) return rooms[0]
  if (rooms.length === 0) throw new Error('No room has been imported yet')
  throw new Error('roomId is required when more than one room exists')
}

export interface CreateRoomInput {
  title: string
  /** 目录预设；省略或 null 时从自定义模板开始。 */
  presetId?: RoomPresetId | null
  source?: string
}

/** 新建房间；模板决定它的席位、顺序、复核与产物要求。 */
export async function createRoom(
  store: LibraryStore,
  input: CreateRoomInput,
): Promise<{ library: Library; room: RoomBoard }> {
  const title = String(input.title ?? '').trim()
  if (!title) throw new Error('title is required')
  const preset = input.presetId ? presetRoomState(input.presetId) : emptyRoomPreset()
  let created: RoomBoard | null = null
  const library = await store.write((current) => {
    const stamp = new Date().toISOString()
    const room: RoomBoard = {
      id: createId('room'),
      title,
      source: String(input.source ?? '').trim() || 'local',
      preset,
      createdAt: stamp,
      updatedAt: stamp,
      deletedAt: null,
    }
    created = room
    return { ...current, rooms: [...current.rooms, room] }
  })
  if (!created) throw new Error('Failed to create room')
  return { library, room: created }
}

export interface SetRoomPresetInput {
  roomId: string
  presetId?: RoomPresetId | null
  seats?: number
  flow?: RoomPresetFlow
  review?: boolean
  artifacts?: RoomPresetArtifactId[]
}

/**
 * 切换模板。给了 `presetId` 就整体套用目录定义；`null` 表示转自定义并沿用
 * 当前能力；任何单项覆盖都会把房间固定成自定义，避免目录演化悄悄改动它。
 */
export async function setRoomPreset(
  store: LibraryStore,
  input: SetRoomPresetInput,
): Promise<{ library: Library; room: RoomBoard }> {
  const roomId = String(input.roomId ?? '').trim()
  if (!roomId) throw new Error('roomId is required')
  const overrides: Record<string, unknown> = {}
  if (input.seats !== undefined) overrides.seats = input.seats
  if (input.flow !== undefined) overrides.flow = input.flow
  if (input.review !== undefined) overrides.review = input.review
  if (input.artifacts !== undefined) overrides.artifacts = input.artifacts
  const hasOverrides = Object.keys(overrides).length > 0

  let updated: RoomBoard | null = null
  const library = await store.write((current) => {
    const room = current.rooms.find((item) => item.id === roomId && !item.deletedAt)
    if (!room) throw new Error(`No room with id ${roomId}`)
    const base =
      input.presetId === undefined
        ? room.preset
        : input.presetId === null
          ? customizeRoomPreset(room.preset)
          : presetRoomState(input.presetId)
    const preset = normalizeRoomPresetState({
      ...base,
      ...overrides,
      ...(hasOverrides ? { presetId: null } : {}),
    })
    const next: RoomBoard = { ...room, preset, updatedAt: new Date().toISOString() }
    updated = next
    return { ...current, rooms: current.rooms.map((item) => (item.id === roomId ? next : item)) }
  })
  if (!updated) throw new Error(`No room with id ${roomId}`)
  return { library, room: updated }
}

/** 新建一个话题；`body` 非空时同时落一条 human 的首帖。 */
export async function createRoomTopic(
  store: LibraryStore,
  input: CreateTopicInput,
): Promise<RoomMutationResult> {
  const title = String(input.title ?? '').trim()
  if (!title) throw new Error('title is required')
  const body = String(input.body ?? '').trim()
  const kind: RoomTopic['kind'] = input.kind === 'request' ? 'request' : 'note'

  let createdTopic: RoomTopic | null = null
  let createdPost: RoomPost | null = null

  const library = await store.write((current) => {
    const room = resolveRoom(current, input.roomId)
    const stamp = nowIso()
    const topic: RoomTopic = {
      id: createId('rtopic'),
      roomId: room.id,
      title,
      kind,
      status: 'open',
      tags: [],
      createdBy: input.createdBy || 'human',
      createdAt: stamp,
      updatedAt: stamp,
      deletedAt: null,
    }
    createdTopic = topic

    const posts = [...current.roomPosts]
    if (body) {
      const post: RoomPost = {
        id: createId('rpost'),
        roomId: room.id,
        topicId: topic.id,
        authorId: 'human',
        authorName: input.authorName || 'You',
        role: 'human',
        kind,
        body,
        model: null,
        provider: null,
        billing: null,
        durationMs: null,
        via: null,
        error: null,
        createdAt: stamp,
        updatedAt: stamp,
        deletedAt: null,
      }
      createdPost = post
      posts.push(post)
    }

    return { ...current, roomTopics: [...current.roomTopics, topic], roomPosts: posts }
  })

  return createdPost
    ? { library, topic: createdTopic ?? undefined, post: createdPost }
    : { library, topic: createdTopic ?? undefined }
}

export interface PostRoomInput {
  topicId: string
  body: string
  /** 默认 human；MCP 工具允许 agent 发帖。 */
  sender?: 'human' | 'agent'
  agentId?: string
  agentName?: string
  /** 覆盖默认署名（默认 human → You，agent → agentName）。 */
  authorName?: string
}

/** 在话题下追加一条回复。 */
export async function postRoomPost(
  store: LibraryStore,
  input: PostRoomInput,
): Promise<RoomMutationResult> {
  const topicId = String(input.topicId ?? '').trim()
  const body = String(input.body ?? '').trim()
  if (!topicId) throw new Error('topicId is required')
  if (!body) throw new Error('body is required')
  const sender = input.sender === 'agent' ? 'agent' : 'human'

  let createdPost: RoomPost | null = null
  const library = await store.write((current) => {
    const topic = liveTopic(current, topicId)
    const stamp = nowIso()
    const post: RoomPost = {
      id: createId('rpost'),
      roomId: topic.roomId,
      topicId: topic.id,
      authorId: sender === 'agent' ? input.agentId || 'agent' : 'human',
      authorName:
        input.authorName || (sender === 'agent' ? input.agentName || 'Agent' : 'You'),
      role: sender,
      kind: 'reply',
      body,
      model: null,
      provider: null,
      billing: null,
      durationMs: null,
      via: null,
      error: null,
      createdAt: stamp,
      updatedAt: stamp,
      deletedAt: null,
    }
    createdPost = post
    return { ...current, roomPosts: [...current.roomPosts, post] }
  })

  return { library, post: createdPost ?? undefined }
}

/** `resolved` 为 true 时标记已解决，否则重新打开。 */
export async function resolveRoomTopic(
  store: LibraryStore,
  input: { topicId: string; resolved: boolean },
): Promise<RoomMutationResult> {
  const topicId = String(input.topicId ?? '').trim()
  if (!topicId) throw new Error('topicId is required')
  const status: RoomTopic['status'] = input.resolved ? 'resolved' : 'open'

  let updatedTopic: RoomTopic | null = null
  const library = await store.write((current) => {
    const topic = liveTopic(current, topicId)
    const next: RoomTopic = { ...topic, status, updatedAt: nowIso() }
    updatedTopic = next
    return {
      ...current,
      roomTopics: current.roomTopics.map((item) => (item.id === topic.id ? next : item)),
    }
  })

  return { library, topic: updatedTopic ?? undefined }
}

/* ── External A2A cards ──────────────────────────────────────────────────── */

/** Register (or re-register) an external agent card for one room. */
export async function addRoomAgent(
  store: LibraryStore,
  input: SurrogateInput,
): Promise<{ library: Library; card: RoomAgentCard }> {
  const normalized = normalizeSurrogateInput(input)
  let created: RoomAgentCard | null = null

  const library = await store.write((current) => {
    resolveRoom(current, normalized.roomId)
    const stamp = nowIso()
    const card: RoomAgentCard = {
      id: makeSurrogateId(
        normalized.name,
        current.roomAgentCards.map((item) => item.id),
      ),
      roomId: normalized.roomId,
      name: normalized.name,
      url: normalized.url,
      description: normalized.description,
      agentId: normalized.agentId,
      skillId: normalized.skillId,
      timeoutMs: normalized.timeoutMs,
      provider: 'a2a',
      billing: 'free',
      enabled: true,
      createdAt: stamp,
      updatedAt: stamp,
      deletedAt: null,
    }
    created = card
    return { ...current, roomAgentCards: [...current.roomAgentCards, card] }
  })

  if (!created) throw new Error('Room agent card was not created')
  return { library, card: created }
}

/** Tombstone a card; the row stays so the deletion syncs across devices. */
export async function removeRoomAgent(
  store: LibraryStore,
  id: string,
): Promise<{ library: Library }> {
  const cardId = String(id ?? '').trim()
  if (!cardId) throw new Error('id is required')

  const library = await store.write((current) => {
    const card = current.roomAgentCards.find((item) => item.id === cardId && !item.deletedAt)
    if (!card) throw new Error(`No room agent card with id ${cardId}`)
    const stamp = nowIso()
    return {
      ...current,
      roomAgentCards: current.roomAgentCards.map((item) =>
        item.id === card.id ? { ...item, deletedAt: stamp, updatedAt: stamp } : item,
      ),
    }
  })

  return { library }
}

/** 调度器返回的 run 形状；main 的 `dispatchAgents` 与 MCP 的 dispatch 都满足。 */
export interface RoomDispatchRun {
  id?: string
  agentId?: string
  agentName?: string
  modelId?: string
  billing?: string
  status?: string
  errorCode?: string | null
  error?: string
  output?: string
  durationMs?: number
  finishedAt?: string | null
}

export type RoomDispatch = (params: {
  agentIds: string[]
  prompt: string
  taskId: null
  projectId: null
}) => Promise<{ runs?: unknown[]; skipped?: { agentId: string; errorCode: string }[] }>

/** Injectable so tests can answer a card without touching the network. */
export type SurrogateCall = (
  card: RoomAgentCard,
  prompt: string,
  contextId?: string,
) => Promise<SurrogateCallResult>

/** 进程内防重：同一个 topic 同时只允许一次召唤。 */
const summoning = new Set<string>()

export function buildSummonPrompt(
  roomTitle: string | null,
  topic: RoomTopic,
  posts: RoomPost[],
  instruction?: string,
): string {
  const lines = [
    `这是 ChatRoom-4-Agent 的黑板话题「${topic.title}」${roomTitle ? `（房间：${roomTitle}）` : ''}。`,
    `话题类型：${topic.kind === 'request' ? '请求' : '笔记'}；状态：${topic.status === 'resolved' ? '已解决' : '进行中'}。`,
    '你正在以 Agent 身份参与讨论。只回答最新的讨论内容，不要重复已有结论，也不要把整个话题复述一遍。',
  ]
  if (topic.tags.length) lines.push(`标签：${topic.tags.join(', ')}`)
  if (posts.length) {
    lines.push('', '最近的帖子（按时间从旧到新）：')
    for (const post of posts) {
      lines.push(`${post.authorName || post.role}: ${post.body}`)
    }
  }
  const extra = instruction?.trim()
  if (extra) lines.push('', `本次步骤的额外要求：${extra}`)
  lines.push('', '请直接给出你的回复正文。')
  return lines.join('\n')
}

function agentNameOf(library: Library, agentId: string): string {
  return library.agents.find((agent) => agent.id === agentId && !agent.deletedAt)?.name ?? ''
}

export function failedPost(
  topic: RoomTopic,
  agentId: string,
  agentName: string,
  errorCode: string,
  error: string,
  stamp: string,
): RoomPost {
  return {
    id: createId('rpost'),
    roomId: topic.roomId,
    topicId: topic.id,
    authorId: agentId,
    authorName: agentName || agentId || 'Agent',
    role: 'system',
    kind: 'reply',
    body: `Agent ${agentName || agentId || 'Agent'} failed: ${error || errorCode}`,
    model: null,
    provider: null,
    billing: null,
    durationMs: null,
    via: null,
    error,
    createdAt: stamp,
    updatedAt: stamp,
    deletedAt: null,
  }
}

/**
 * 召唤 1–4 个 Agent 回答话题，并把每条结果（含失败与 skipped）写回帖子。
 *
 * 一次 run 一条帖子；成功走 agent/reply，失败走 system/reply 让错误可见。
 * 所有帖子在同一次 write 中追加，调用方的写队列负责串行化。
 */
export async function summonRoom(
  store: LibraryStore,
  input: { topicId: string; agentIds?: string[]; instruction?: string },
  dispatch: RoomDispatch,
  call: SurrogateCall = callSurrogate,
): Promise<RoomMutationResult> {
  const topicId = String(input.topicId ?? '').trim()
  if (!topicId) throw new Error('topicId is required')
  const agentIds = [
    ...new Set(
      (input.agentIds ?? [])
        .filter((id): id is string => typeof id === 'string')
        .map((id) => id.trim())
        .filter(Boolean),
    ),
  ]
  if (agentIds.length === 0) throw new Error('agentIds requires at least one agent')
  if (agentIds.length > ROOM_SUMMON_MAX_AGENTS) {
    throw new Error(`At most ${ROOM_SUMMON_MAX_AGENTS} agents can be summoned at once`)
  }
  if (summoning.has(topicId)) {
    throw new Error(`A summon is already running for topic ${topicId}`)
  }

  summoning.add(topicId)
  try {
    const library = await store.read()
    const topic = liveTopic(library, topicId)
    const room = library.rooms.find((item) => item.id === topic.roomId && !item.deletedAt)
    const recent = library.roomPosts
      .filter((post) => post.topicId === topic.id && !post.deletedAt)
      .sort(byRoomPostCreated)
      .slice(-ROOM_SUMMON_CONTEXT_POSTS)
    const prompt = buildSummonPrompt(room?.title ?? null, topic, recent, input.instruction)

    // Cards registered for this room answer over A2A; everything else goes to
    // the local dispatcher. An empty local set must not call dispatch at all.
    const cards = new Map(
      library.roomAgentCards
        .filter((card) => !card.deletedAt && card.enabled && card.roomId === topic.roomId)
        .map((card) => [card.id, card]),
    )
    const surrogateCards: RoomAgentCard[] = []
    const internalAgentIds: string[] = []
    for (const id of agentIds) {
      const card = cards.get(id)
      if (card) surrogateCards.push(card)
      else internalAgentIds.push(id)
    }

    const result = internalAgentIds.length
      ? await dispatch({ agentIds: internalAgentIds, prompt, taskId: null, projectId: null })
      : { runs: [], skipped: [] }
    const runs = (result.runs ?? []) as RoomDispatchRun[]
    const skipped = result.skipped ?? []
    const stamp = nowIso()

    const models = new Map(
      library.agentModels.filter((model) => !model.deletedAt).map((model) => [model.id, model]),
    )
    const providers = new Map(
      library.agentProviders.filter((provider) => !provider.deletedAt).map((provider) => [provider.id, provider]),
    )

    const newPosts: RoomPost[] = []
    const answered = new Set<string>()

    for (const run of runs) {
      const agentId = run.agentId ?? ''
      const agentName = run.agentName || agentNameOf(library, agentId)
      if (agentId) answered.add(agentId)
      const createdAt = run.finishedAt || stamp

      if (run.status === 'ok') {
        const model = run.modelId ? models.get(run.modelId) : undefined
        const provider = model ? providers.get(model.providerId) : undefined
        newPosts.push({
          id: createId('rpost'),
          roomId: topic.roomId,
          topicId: topic.id,
          authorId: agentId,
          authorName: agentName || agentId || 'Agent',
          role: 'agent',
          kind: 'reply',
          body: run.output?.trim() ? run.output : '（Agent 没有返回文字）',
          model: model?.providerModelId ?? null,
          provider: provider?.id ?? null,
          billing: run.billing === 'free' || run.billing === 'paid' ? run.billing : null,
          durationMs: typeof run.durationMs === 'number' ? run.durationMs : null,
          via: 'direct',
          error: null,
          createdAt,
          updatedAt: createdAt,
          deletedAt: null,
        })
      } else {
        const errorCode = run.errorCode || 'INTERNAL'
        newPosts.push(
          failedPost(topic, agentId, agentName, errorCode, run.error || errorCode, createdAt),
        )
      }
    }

    // dispatchAgents 会把被拦截的 Agent 同时放进 runs 和 skipped；已由 run
    // 生成错误帖的就不再重复写。MCP 的其他 dispatch 实现可能只给 skipped。
    for (const item of skipped) {
      if (!item?.agentId || answered.has(item.agentId) || cards.has(item.agentId)) continue
      const agentName = agentNameOf(library, item.agentId)
      newPosts.push(
        failedPost(topic, item.agentId, agentName, item.errorCode || 'INTERNAL', item.errorCode || 'INTERNAL', stamp),
      )
    }

    // Surrogates are independent HTTP calls, so run them in parallel and keep
    // one post per card whether the call succeeded or not.
    const outcomes = await Promise.all(
      surrogateCards.map(async (card) => {
        try {
          const outcome = await call(card, prompt, topic.id)
          return { card, ok: true as const, ...outcome }
        } catch (error) {
          return {
            card,
            ok: false as const,
            error: error instanceof Error ? error.message : String(error),
          }
        }
      }),
    )

    for (const outcome of outcomes) {
      const card = outcome.card
      const createdAt = nowIso()
      if (outcome.ok) {
        newPosts.push({
          id: createId('rpost'),
          roomId: topic.roomId,
          topicId: topic.id,
          authorId: card.id,
          authorName: card.name,
          role: 'agent',
          kind: 'reply',
          body: outcome.text,
          model: card.skillId,
          provider: 'a2a',
          billing: 'free',
          durationMs: outcome.durationMs,
          via: 'surrogate',
          error: null,
          createdAt,
          updatedAt: createdAt,
          deletedAt: null,
        })
      } else {
        const reason = outcome.error || 'Surrogate call failed'
        newPosts.push({
          id: createId('rpost'),
          roomId: topic.roomId,
          topicId: topic.id,
          authorId: card.id,
          authorName: card.name || card.id,
          role: 'system',
          kind: 'reply',
          body: `Agent ${card.name || card.id} failed: ${reason}`,
          model: null,
          provider: 'a2a',
          billing: null,
          durationMs: null,
          via: 'surrogate',
          error: reason,
          createdAt,
          updatedAt: createdAt,
          deletedAt: null,
        })
      }
    }

    if (!newPosts.length) {
      return { library, posts: [], skipped }
    }

    const next = await store.write((current) => ({
      ...current,
      roomPosts: [...current.roomPosts, ...newPosts],
    }))
    return { library: next, posts: newPosts, skipped }
  } finally {
    summoning.delete(topicId)
  }
}
