import { describe, expect, it, vi } from 'vitest'
import { normalizeLibrary } from '../src/shared/library'
import {
  createRoomTopicSynced,
  listChatRoomAgents,
  postRoomPostSynced,
  resolveRoomTopicSynced,
  summonChatRoomAgent,
  syncChatRoomBoard,
  type ChatRoomService,
} from '../backend/chatRoomBridge'
import { CHATROOM_ROOM_ID } from '../backend/roomImport'
import type { Library } from '../src/shared/types'

const iso = (offsetMs = 0) => new Date(Date.now() + offsetMs).toISOString()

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

const room = {
  id: CHATROOM_ROOM_ID,
  title: 'ChatRoom-4-Agent',
  source: 'chatroom-4-agent',
  createdAt: iso(-9000),
  updatedAt: iso(-9000),
  deletedAt: null,
}

const topic = {
  id: 'tpc_1',
  roomId: CHATROOM_ROOM_ID,
  title: '现有话题',
  kind: 'request',
  status: 'open',
  tags: [],
  createdBy: 'human',
  createdAt: iso(-5000),
  updatedAt: iso(-5000),
  deletedAt: null,
}

function firstPost(body = '现状') {
  return {
    id: 'post_1',
    body,
    authorId: 'human',
    authorName: 'You',
    role: 'human',
    kind: 'request',
    createdAt: iso(-5000),
  }
}

function board(overrides: Record<string, unknown> = {}) {
  return {
    schemaVersion: 1,
    topics: [{ ...topic, posts: [firstPost()] }],
    agents: [
      {
        id: 'atlas',
        name: 'Atlas',
        role: 'orchestrator',
        provider: 'openrouter',
        model: 'free/atlas',
        billing: 'free',
        enabled: true,
      },
      {
        id: 'owly',
        name: 'Owly',
        role: 'coder',
        provider: 'openrouter',
        model: 'free/owly',
        billing: 'free',
        enabled: false,
      },
    ],
    createdAt: iso(-9000),
    updatedAt: iso(-1000),
    ...overrides,
  }
}

function serviceWith(routes: Record<string, unknown>) {
  const calls: string[] = []
  const service: ChatRoomService = {
    url: 'http://127.0.0.1:8797',
    fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = new URL(String(input)).pathname
      calls.push(`${init?.method ?? 'GET'} ${path}`)
      if (!(path in routes)) return new Response('not found', { status: 404 })
      return new Response(JSON.stringify(routes[path]))
    }) as typeof fetch,
  }
  return { service, calls }
}

const seed = {
  rooms: [room],
  roomTopics: [topic],
  roomPosts: [
    {
      ...firstPost(),
      roomId: CHATROOM_ROOM_ID,
      topicId: 'tpc_1',
      model: null,
      provider: null,
      billing: null,
      durationMs: null,
      via: null,
      error: null,
      updatedAt: iso(-5000),
      deletedAt: null,
    },
  ],
}

describe('chatroom board bridge', () => {
  it('imports the remote board idempotently', async () => {
    const store = makeStore(seed)
    const { service, calls } = serviceWith({ '/board': board() })
    const library = await syncChatRoomBoard(store, service)
    expect(calls).toEqual(['GET /board'])
    expect(library.roomTopics.map((item) => item.id)).toEqual(['tpc_1'])
    expect(library.roomPosts.map((item) => item.id)).toEqual(['post_1'])
  })

  it('creates a topic in ChatRoom first and adopts its id', async () => {
    const store = makeStore(seed)
    const created = {
      ...topic,
      id: 'tpc_new',
      title: '新话题',
      posts: [{ ...firstPost('新话题'), id: 'post_new' }],
    }
    const { service, calls } = serviceWith({
      '/board/topics': { ok: true, topic: { id: 'tpc_new' } },
      '/board': board({ topics: [{ ...topic, posts: [firstPost()] }, created] }),
    })

    const result = await createRoomTopicSynced(
      store,
      { roomId: CHATROOM_ROOM_ID, title: '新话题', kind: 'request', body: '新话题' },
      service,
    )
    expect(calls).toEqual(['POST /board/topics', 'GET /board'])
    expect(result.topic?.id).toBe('tpc_new')
    expect(result.post?.id).toBe('post_new')
    expect(store.current().roomTopics.some((item) => item.id === 'tpc_new')).toBe(true)
  })

  it('posts through ChatRoom and imports the canonical post', async () => {
    const store = makeStore(seed)
    const reply = {
      ...firstPost('远端回复'),
      id: 'post_2',
      role: 'agent',
      authorName: 'Atlas',
    }
    const { service, calls } = serviceWith({
      '/board/topics/tpc_1/posts': { ok: true, post: { id: 'post_2' } },
      '/board': board({ topics: [{ ...topic, posts: [firstPost(), reply] }] }),
    })

    const result = await postRoomPostSynced(
      store,
      { topicId: 'tpc_1', body: '远端回复', sender: 'human' },
      service,
    )
    expect(calls).toEqual(['POST /board/topics/tpc_1/posts', 'GET /board'])
    expect(result.post?.id).toBe('post_2')
    expect(store.current().roomPosts.some((item) => item.id === 'post_2')).toBe(true)
  })

  it('resolves through ChatRoom and imports the status', async () => {
    const store = makeStore(seed)
    const { service, calls } = serviceWith({
      '/board/topics/tpc_1/resolve': { ok: true },
      '/board': board({
        topics: [{ ...topic, status: 'resolved', updatedAt: iso(-1000), posts: [firstPost()] }],
      }),
    })
    const result = await resolveRoomTopicSynced(store, { topicId: 'tpc_1', resolved: true }, service)
    expect(calls).toEqual(['POST /board/topics/tpc_1/resolve', 'GET /board'])
    expect(result.topic?.status).toBe('resolved')
  })

  it('falls back to local writes when no service is running', async () => {
    const store = makeStore(seed)
    const result = await createRoomTopicSynced(
      store,
      { roomId: CHATROOM_ROOM_ID, title: '离线话题', body: 'x' },
      null,
    )
    expect(result.topic?.id).toMatch(/^rtopic_/)
  })

  it('maps the live roster with enabled and billing', async () => {
    const { service } = serviceWith({ '/board': board() })
    await expect(listChatRoomAgents(service)).resolves.toEqual([
      {
        id: 'atlas',
        name: 'Atlas',
        description: '',
        role: 'orchestrator',
        provider: 'openrouter',
        model: 'free/atlas',
        billing: 'free',
        enabled: true,
      },
      {
        id: 'owly',
        name: 'Owly',
        description: '',
        role: 'coder',
        provider: 'openrouter',
        model: 'free/owly',
        billing: 'free',
        enabled: false,
      },
    ])
  })

  it('summons a native agent and returns the post ChatRoom created', async () => {
    const store = makeStore(seed)
    const agentPost = {
      ...firstPost('Atlas 的回答'),
      id: 'post_atlas',
      role: 'agent',
      authorId: 'atlas',
      authorName: 'Atlas',
    }
    const { service } = serviceWith({
      '/board': board({ topics: [{ ...topic, posts: [firstPost(), agentPost] }] }),
    })
    const call = vi.fn(async () => ({ text: 'Atlas 的回答', durationMs: 12 }))

    const result = await summonChatRoomAgent(
      store,
      { topicId: 'tpc_1', agentId: 'atlas', agentName: 'Atlas' },
      service,
      call,
    )
    expect(call).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'chatroom-atlas', agentId: 'atlas', url: 'http://127.0.0.1:8797/a2a' }),
      expect.any(String),
      'tpc_1',
    )
    expect(result.posts?.map((post) => post.id)).toEqual(['post_atlas'])
    expect(store.current().roomPosts.some((item) => item.id === 'post_atlas')).toBe(true)
  })

  it('keeps the answer locally when ChatRoom opened its own topic', async () => {
    const store = makeStore(seed)
    const { service } = serviceWith({ '/board': board() })
    const result = await summonChatRoomAgent(
      store,
      { topicId: 'tpc_1', agentId: 'atlas', agentName: 'Atlas' },
      service,
      async () => ({ text: '  本地保留  ', durationMs: 9 }),
    )
    expect(result.posts?.[0]).toMatchObject({
      body: '  本地保留  ',
      via: 'surrogate',
      provider: 'a2a',
      authorId: 'chatroom-atlas',
      durationMs: 9,
    })
  })

  it('turns a transport failure into a system post', async () => {
    const store = makeStore(seed)
    const { service } = serviceWith({ '/board': board() })
    const result = await summonChatRoomAgent(
      store,
      { topicId: 'tpc_1', agentId: 'atlas' },
      service,
      async () => {
        throw new Error('connection refused')
      },
    )
    expect(result.posts?.[0]).toMatchObject({ role: 'system', error: 'connection refused' })
  })
})
