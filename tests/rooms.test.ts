import { describe, expect, it } from 'vitest'
import { normalizeLibrary } from '../src/shared/library'
import {
  createRoom,
  createRoomTopic,
  postRoomPost,
  resolveRoomTopic,
  setRoomPreset,
  summonRoom,
  type RoomDispatch,
} from '../backend/rooms'
import type { Library } from '../src/shared/types'

const now = Date.now()
const iso = (offsetMs = 0) => new Date(now + offsetMs).toISOString()

function makeStore(seed: unknown = {}) {
  let library: Library = normalizeLibrary(seed)
  return {
    current: () => library,
    read: async () => library,
    write: async (mutate: (value: Library) => Library) => {
      library = normalizeLibrary(mutate(library))
      return library
    },
  }
}

const room = (overrides: Record<string, unknown> = {}) => ({
  id: 'room_1',
  title: 'Test room',
  source: 'test',
  createdAt: iso(-5000),
  updatedAt: iso(-5000),
  deletedAt: null,
  ...overrides,
})

const topic = (overrides: Record<string, unknown> = {}) => ({
  id: 'topic_1',
  roomId: 'room_1',
  title: '要不要合并',
  kind: 'request',
  status: 'open',
  tags: ['merge'],
  createdBy: 'human',
  createdAt: iso(-4000),
  updatedAt: iso(-4000),
  deletedAt: null,
  ...overrides,
})

const reply = (overrides: Record<string, unknown> = {}) => ({
  id: 'post_1',
  roomId: 'room_1',
  topicId: 'topic_1',
  authorId: 'agent_a',
  authorName: 'Agent A',
  role: 'agent',
  kind: 'reply',
  body: '可以合并。',
  model: 'm',
  provider: 'p',
  billing: 'free',
  durationMs: 10,
  via: 'direct',
  error: null,
  createdAt: iso(-3000),
  updatedAt: iso(-3000),
  deletedAt: null,
  ...overrides,
})

const seedAgents = {
  agents: [
    { id: 'agent_a', name: 'Agent A', role: 'worker', taskType: 'coding', modelId: 'p/m' },
    { id: 'agent_b', name: 'Agent B', role: 'worker', taskType: 'coding', modelId: 'p/m' },
    { id: 'agent_c', name: 'Agent C', role: 'worker', taskType: 'coding', modelId: 'p/m' },
  ],
  agentModels: [{ id: 'p/m', providerId: 'p', providerModelId: 'm', billing: 'free' }],
  agentProviders: [{ id: 'p', name: 'Provider', baseURL: 'https://api.example.com/v1' }],
}

describe('room writes', () => {
  it('creates a topic with a human first post when body is given', async () => {
    const store = makeStore({ rooms: [room()] })
    const result = await createRoomTopic(store, {
      title: '  新话题  ',
      kind: 'request',
      body: '  大家好  ',
      createdBy: 'mac-mini',
    })

    expect(result.topic).toMatchObject({
      roomId: 'room_1',
      title: '新话题',
      kind: 'request',
      status: 'open',
      createdBy: 'mac-mini',
    })
    expect(result.topic?.id).toMatch(/^rtopic_/)
    expect(result.post).toMatchObject({
      topicId: result.topic?.id,
      authorId: 'human',
      authorName: 'You',
      role: 'human',
      kind: 'request',
      body: '大家好',
    })
    expect(store.current().roomTopics).toHaveLength(1)
    expect(store.current().roomPosts).toHaveLength(1)
  })

  it('creates no post when body is empty and defaults kind to note', async () => {
    const store = makeStore({ rooms: [room()] })
    const result = await createRoomTopic(store, { title: '只有标题', createdBy: 'human' })
    expect(result.topic?.kind).toBe('note')
    expect(result.post).toBeUndefined()
    expect(store.current().roomPosts).toHaveLength(0)
  })

  it('rejects an empty title, an unknown room and an ambiguous room', async () => {
    const store = makeStore({ rooms: [room()] })
    await expect(createRoomTopic(store, { title: '   ' })).rejects.toThrow(/title/)
    await expect(createRoomTopic(store, { title: 'x', roomId: 'nope' })).rejects.toThrow(/room/)

    const many = makeStore({ rooms: [room(), room({ id: 'room_2' })] })
    await expect(createRoomTopic(many, { title: 'x' })).rejects.toThrow(/roomId/)
  })

  it('appends a human reply and rejects an unknown topic', async () => {
    const store = makeStore({ rooms: [room()], roomTopics: [topic()] })
    const result = await postRoomPost(store, { topicId: 'topic_1', body: ' 我同意 ' })
    expect(result.post).toMatchObject({
      role: 'human',
      kind: 'reply',
      authorId: 'human',
      authorName: 'You',
      body: '我同意',
    })
    expect(store.current().roomPosts).toHaveLength(1)

    await expect(postRoomPost(store, { topicId: 'missing', body: 'x' })).rejects.toThrow(/topic/)
    await expect(postRoomPost(store, { topicId: 'topic_1', body: '  ' })).rejects.toThrow(/body/)
  })

  it('toggles the resolved status and bumps updatedAt', async () => {
    const store = makeStore({ rooms: [room()], roomTopics: [topic()] })
    const resolved = await resolveRoomTopic(store, { topicId: 'topic_1', resolved: true })
    expect(resolved.topic?.status).toBe('resolved')
    expect(Date.parse(resolved.topic!.updatedAt)).toBeGreaterThan(Date.parse(iso(-4000)))

    const reopened = await resolveRoomTopic(store, { topicId: 'topic_1', resolved: false })
    expect(reopened.topic?.status).toBe('open')
  })
})

describe('room summon', () => {
  const baseSeed = {
    rooms: [room()],
    roomTopics: [topic()],
    roomPosts: [reply({ role: 'human', authorName: 'You', body: '先看这条' })],
    ...seedAgents,
  }

  it('maps successful, failed and skipped runs into posts', async () => {
    const store = makeStore(baseSeed)
    let seenPrompt = ''
    let seenAgentIds: string[] = []

    const dispatch: RoomDispatch = async ({ agentIds, prompt }) => {
      seenPrompt = prompt
      seenAgentIds = agentIds
      return {
        runs: [
          {
            id: 'run_1',
            agentId: 'agent_a',
            agentName: 'Agent A',
            modelId: 'p/m',
            billing: 'free',
            status: 'ok',
            output: ' 我建议合并。 ',
            durationMs: 1234,
            finishedAt: iso(-1000),
          },
          {
            id: 'run_2',
            agentId: 'agent_b',
            agentName: 'Agent B',
            status: 'error',
            errorCode: 'MISSING_API_KEY',
            error: 'no key',
            output: '',
            finishedAt: iso(-900),
          },
        ],
        skipped: [
          // 同一个 Agent 已经由上面的 error run 生成了错误帖，不应重复
          { agentId: 'agent_b', errorCode: 'MISSING_API_KEY' },
          { agentId: 'agent_c', errorCode: 'NO_MODEL_BOUND' },
        ],
      }
    }

    const result = await summonRoom(
      store,
      { topicId: 'topic_1', agentIds: ['agent_a', 'agent_a', 'agent_b', 'agent_c'] },
      dispatch,
    )

    expect(seenAgentIds).toEqual(['agent_a', 'agent_b', 'agent_c'])
    expect(seenPrompt).toContain('要不要合并')
    expect(seenPrompt).toContain('先看这条')

    const posts = result.posts ?? []
    expect(posts).toHaveLength(3)

    expect(posts[0]).toMatchObject({
      roomId: 'room_1',
      topicId: 'topic_1',
      role: 'agent',
      kind: 'reply',
      authorId: 'agent_a',
      authorName: 'Agent A',
      body: ' 我建议合并。 ',
      model: 'm',
      provider: 'p',
      billing: 'free',
      durationMs: 1234,
      via: 'direct',
      error: null,
      createdAt: iso(-1000),
    })

    expect(posts[1]).toMatchObject({
      role: 'system',
      kind: 'reply',
      authorId: 'agent_b',
      body: 'Agent Agent B failed: no key',
      error: 'no key',
      via: null,
      model: null,
      provider: null,
    })

    expect(posts[2]).toMatchObject({
      role: 'system',
      authorId: 'agent_c',
      authorName: 'Agent C',
      body: 'Agent Agent C failed: NO_MODEL_BOUND',
      error: 'NO_MODEL_BOUND',
    })

    expect(result.skipped).toEqual([
      { agentId: 'agent_b', errorCode: 'MISSING_API_KEY' },
      { agentId: 'agent_c', errorCode: 'NO_MODEL_BOUND' },
    ])
    expect(store.current().roomPosts).toHaveLength(4)
  })

  it('uses the agent id when no display name is known', async () => {
    const store = makeStore({ rooms: [room()], roomTopics: [topic()] })
    const result = await summonRoom(
      store,
      { topicId: 'topic_1', agentIds: ['ghost'] },
      async () => ({
        runs: [
          { id: 'run_x', agentId: 'ghost', status: 'error', errorCode: 'PROVIDER_MISSING' },
        ],
        skipped: [],
      }),
    )
    expect(result.posts?.[0]).toMatchObject({
      role: 'system',
      authorName: 'ghost',
      body: 'Agent ghost failed: PROVIDER_MISSING',
      error: 'PROVIDER_MISSING',
    })
  })

  it('validates the topic and the agent count', async () => {
    const store = makeStore(baseSeed)
    const dispatch: RoomDispatch = async () => ({ runs: [], skipped: [] })

    await expect(
      summonRoom(store, { topicId: 'missing', agentIds: ['agent_a'] }, dispatch),
    ).rejects.toThrow(/topic/)
    await expect(
      summonRoom(store, { topicId: 'topic_1', agentIds: [] }, dispatch),
    ).rejects.toThrow(/at least one/)
    await expect(
      summonRoom(
        store,
        { topicId: 'topic_1', agentIds: ['agent_a', 'agent_b', 'agent_c', 'agent_d', 'agent_e'] },
        dispatch,
      ),
    ).rejects.toThrow(/at most 4/i)
  })

  it('blocks a second concurrent summon for the same topic', async () => {
    const store = makeStore(baseSeed)
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const dispatch: RoomDispatch = async () => {
      await gate
      return { runs: [], skipped: [] }
    }

    const first = summonRoom(store, { topicId: 'topic_1', agentIds: ['agent_a'] }, dispatch)
    await expect(
      summonRoom(store, { topicId: 'topic_1', agentIds: ['agent_b'] }, dispatch),
    ).rejects.toThrow(/already running/)

    release()
    await expect(first).resolves.toMatchObject({ posts: [] })
  })
})

describe('room presets', () => {
  it('creates a room from a preset and keeps the catalog values', async () => {
    const store = makeStore()
    const result = await createRoom(store, { title: ' 发布评审 ', presetId: 'review' })

    expect(result.room).toMatchObject({ title: '发布评审', source: 'local' })
    expect(result.room.id).toMatch(/^room_/)
    expect(result.room.preset).toEqual({
      presetId: 'review',
      seats: 3,
      flow: 'serial',
      review: true,
      artifacts: ['review', 'decision'],
    })
    expect(store.current().rooms).toHaveLength(1)
  })

  it('creates a custom room and rejects an empty title', async () => {
    await expect(createRoom(makeStore(), { title: '   ' })).rejects.toThrow(/title/)

    const result = await createRoom(makeStore(), { title: '自由房间' })
    expect(result.room.preset).toEqual({
      presetId: null,
      seats: 1,
      flow: 'single',
      review: false,
      artifacts: [],
    })
  })

  it('switches between catalog presets', async () => {
    const store = makeStore({ rooms: [room()] })
    const result = await setRoomPreset(store, { roomId: 'room_1', presetId: 'research' })
    expect(result.room.preset).toMatchObject({ presetId: 'research', seats: 4, review: true })
    expect(store.current().rooms[0].preset.presetId).toBe('research')
  })

  it('freezes the current ability when switching to custom', async () => {
    const store = makeStore({ rooms: [room({ preset: { presetId: 'pipeline' } })] })
    const result = await setRoomPreset(store, { roomId: 'room_1', presetId: null })
    expect(result.room.preset).toEqual({
      presetId: null,
      seats: 3,
      flow: 'serial',
      review: false,
      artifacts: ['steps', 'deliverable'],
    })
  })

  it('treats single-field overrides as a custom template and clamps seats', async () => {
    const store = makeStore({ rooms: [room({ preset: { presetId: 'delegate' } })] })
    const result = await setRoomPreset(store, { roomId: 'room_1', seats: 9, review: true })
    expect(result.room.preset).toMatchObject({
      presetId: null,
      seats: 4,
      review: true,
      flow: 'single',
    })
  })

  it('rejects an unknown or deleted room', async () => {
    const store = makeStore({ rooms: [room({ deletedAt: iso(-1) })] })
    await expect(setRoomPreset(store, { roomId: 'room_1', presetId: 'research' })).rejects.toThrow(
      /No room/,
    )
    await expect(setRoomPreset(store, { roomId: 'nope', presetId: 'research' })).rejects.toThrow(
      /No room/,
    )
  })

  it('appends the step instruction to the summon prompt', async () => {
    const store = makeStore({
      rooms: [room()],
      roomTopics: [topic()],
      ...seedAgents,
    })
    let seenPrompt = ''
    const dispatch: RoomDispatch = async ({ prompt }) => {
      seenPrompt = prompt
      return { runs: [], skipped: [] }
    }

    await summonRoom(
      store,
      { topicId: 'topic_1', agentIds: ['agent_a'], instruction: '第二步：补齐实现细节。' },
      dispatch,
    )

    expect(seenPrompt).toContain('本次步骤的额外要求：第二步：补齐实现细节。')
  })
})
