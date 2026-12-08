import { describe, expect, it } from 'vitest'
import {
  mergeLibraries,
  normalizeLibrary,
  normalizeRoomPost,
  normalizeRoomTopic,
} from '../src/shared/library'
import { importRoomBoard, mapChatRoomBoard } from '../backend/roomImport'
import type { Library } from '../src/shared/types'

const now = Date.now()
const iso = (offsetMs = 0) => new Date(now + offsetMs).toISOString()

const topic = (overrides: Record<string, unknown> = {}) => ({
  id: 'topic_1',
  roomId: 'room_chatroom4agent',
  title: '聊聊黑板',
  kind: 'request',
  status: 'open',
  tags: ['llm'],
  createdBy: 'human',
  createdAt: iso(-3000),
  updatedAt: iso(-3000),
  deletedAt: null,
  ...overrides,
})

const post = (overrides: Record<string, unknown> = {}) => ({
  id: 'post_1',
  roomId: 'room_chatroom4agent',
  topicId: 'topic_1',
  authorId: 'agent_a',
  authorName: 'Agent A',
  role: 'agent',
  kind: 'reply',
  body: '收到',
  model: 'deepseek/v4',
  provider: 'deepseek',
  billing: 'free',
  durationMs: 1200,
  via: 'direct',
  error: null,
  createdAt: iso(-2000),
  updatedAt: iso(-2000),
  deletedAt: null,
  ...overrides,
})

describe('room entities', () => {
  it('normalizes defaults and drops rows without an id', () => {
    expect(normalizeRoomTopic({})).toMatchObject({
      roomId: '',
      kind: 'note',
      status: 'open',
      tags: [],
      createdBy: 'system',
    })
    expect(normalizeRoomTopic({ kind: 'bogus', status: 'bogus' })).toMatchObject({
      kind: 'note',
      status: 'open',
    })

    expect(normalizeRoomPost({})).toMatchObject({
      role: 'system',
      kind: 'note',
      model: null,
      provider: null,
      billing: null,
      durationMs: null,
      via: null,
      error: null,
    })
    expect(normalizeRoomPost({ role: 'human', kind: 'decision', billing: 'paid' })).toMatchObject({
      role: 'human',
      kind: 'decision',
      billing: 'paid',
    })

    const library = normalizeLibrary({
      rooms: [{ id: 'room_1' }, {}],
      roomTopics: [topic(), { roomId: 'room_1' }],
      roomPosts: [post(), { topicId: 'topic_1' }],
    })
    expect(library.rooms.map((room) => room.id)).toEqual(['room_1'])
    expect(library.roomTopics.map((item) => item.id)).toEqual(['topic_1'])
    expect(library.roomPosts.map((item) => item.id)).toEqual(['post_1'])
  })

  it('prunes old tombstones but keeps recent ones', () => {
    const library = normalizeLibrary({
      rooms: [
        { id: 'room_old', deletedAt: iso(-90 * 86_400_000) },
        { id: 'room_new', deletedAt: iso(-1000) },
      ],
      roomTopics: [topic({ deletedAt: iso(-90 * 86_400_000) })],
      roomPosts: [post({ deletedAt: iso() })],
    })
    expect(library.rooms.map((room) => room.id)).toEqual(['room_new'])
    expect(library.roomTopics).toHaveLength(0)
    expect(library.roomPosts).toHaveLength(1)
  })

  it('merges a topic status update and appends posts', () => {
    const base = normalizeLibrary({
      rooms: [{ id: 'room_chatroom4agent', title: 'ChatRoom-4-Agent' }],
      roomTopics: [topic()],
      roomPosts: [post()],
    })
    const incoming = normalizeLibrary({
      rooms: [{ id: 'room_chatroom4agent', title: 'ChatRoom-4-Agent' }],
      roomTopics: [
        topic({ status: 'resolved', updatedAt: iso(-1000) }),
        topic({ id: 'topic_2', title: '新话题', createdAt: iso(-500), updatedAt: iso(-500) }),
      ],
      roomPosts: [post({ id: 'post_2', body: '补充', createdAt: iso(), updatedAt: iso() })],
    })

    const merged = mergeLibraries(base, incoming)
    expect(merged.roomTopics).toHaveLength(2)
    expect(merged.roomTopics.find((item) => item.id === 'topic_1')?.status).toBe('resolved')
    expect(merged.roomPosts.map((item) => item.id)).toEqual(['post_1', 'post_2'])
  })

  it('lets a tombstone win over a stale row', () => {
    const base = normalizeLibrary({ roomTopics: [topic({ status: 'resolved' })] })
    const incoming = normalizeLibrary({
      roomTopics: [topic({ status: 'open', updatedAt: iso(), deletedAt: iso() })],
    })

    const merged = mergeLibraries(base, incoming)
    expect(merged.roomTopics).toHaveLength(1)
    expect(merged.roomTopics[0].deletedAt).toBeTruthy()
  })
})

describe('ChatRoom board import', () => {
  const board = {
    schemaVersion: 1,
    createdAt: iso(-10_000),
    updatedAt: iso(-5000),
    agents: [],
    topics: [
      {
        id: 'topic_a',
        title: '把黑板镜像进 Todo',
        kind: 'request',
        status: 'resolved',
        tags: ['todo', 'mirror'],
        createdBy: 'human',
        createdAt: iso(-9000),
        updatedAt: iso(-4000),
        posts: [
          {
            id: 'post_a',
            authorId: 'agent_a',
            authorName: 'Agent A',
            role: 'agent',
            kind: 'reply',
            body: '可以。',
            model: 'llama3',
            provider: 'ollama',
            billing: 'local',
            durationMs: 800,
            via: 'strands',
            createdAt: iso(-8000),
          },
          {
            id: 'post_b',
            authorId: 'human_1',
            authorName: 'Me',
            role: 'human',
            kind: 'note',
            body: '赞成',
            billing: 'weird',
            createdAt: iso(-7000),
          },
          {
            id: 'post_surrogate',
            authorId: 'surrogate-x',
            authorName: 'Stub',
            role: 'agent',
            kind: 'reply',
            body: '代理回答',
            via: 'surrogate',
            createdAt: iso(-6000),
          },
        ],
      },
    ],
  }

  it('maps a board onto rooms, topics and posts', () => {
    const mapped = mapChatRoomBoard(board)
    expect(mapped.room).toMatchObject({
      id: 'room_chatroom4agent',
      title: 'ChatRoom-4-Agent',
      source: 'chatroom-4-agent',
      createdAt: board.createdAt,
      updatedAt: board.updatedAt,
    })
    expect(mapped.topics[0]).toMatchObject({
      id: 'topic_a',
      roomId: 'room_chatroom4agent',
      status: 'resolved',
      kind: 'request',
      tags: ['todo', 'mirror'],
      updatedAt: iso(-4000),
    })
    expect(mapped.posts[0]).toMatchObject({
      id: 'post_a',
      topicId: 'topic_a',
      billing: 'free',
      via: 'strands',
      durationMs: 800,
      createdAt: iso(-8000),
      updatedAt: iso(-8000),
    })
    // 未知计费方式留空，不猜
    expect(mapped.posts[1]).toMatchObject({ id: 'post_b', role: 'human', billing: null, via: null })
    expect(mapped.posts[2]).toMatchObject({ id: 'post_surrogate', via: 'surrogate' })
  })

  it('rejects a value that is not a board', () => {
    expect(() => mapChatRoomBoard({ nope: true })).toThrow(/topics/)
  })

  it('imports idempotently and only appends new posts', async () => {
    let library: Library = normalizeLibrary({})
    const store = {
      read: async () => library,
      write: async (mutate: (value: Library) => Library) => {
        library = normalizeLibrary(mutate(library))
        return library
      },
    }

    const first = await importRoomBoard(store, board)
    expect(first.imported).toEqual({ rooms: 1, topics: 1, posts: 3 })
    expect(first.library.rooms).toHaveLength(1)
    expect(first.library.roomPosts).toHaveLength(3)

    const again = await importRoomBoard(store, board)
    expect(again.imported).toEqual({ rooms: 0, topics: 0, posts: 0 })
    expect(again.library.roomPosts).toHaveLength(3)

    // 来源新增一条回复 → 只追加，不重复
    const grown = {
      ...board,
      updatedAt: iso(),
      topics: [
        {
          ...board.topics[0],
          posts: [
            ...board.topics[0].posts,
            {
              id: 'post_c',
              authorId: 'agent_b',
              authorName: 'Agent B',
              role: 'agent' as const,
              kind: 'reply' as const,
              body: '我也来',
              createdAt: iso(),
            },
          ],
        },
      ],
    }
    const third = await importRoomBoard(store, grown)
    expect(third.imported.posts).toBe(1)
    expect(third.library.roomPosts.map((item) => item.id)).toEqual(['post_a', 'post_b', 'post_surrogate', 'post_c'])
  })
})
