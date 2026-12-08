import { afterEach, describe, expect, it, vi } from 'vitest'
import { createServer } from 'node:http'
import { once } from 'node:events'
import {
  mergeLibraries,
  normalizeLibrary,
  normalizeRoomAgentCard,
  normalizeRoomPost,
} from '../src/shared/library'
import {
  buildSurrogateRequest,
  callSurrogate,
  extractSurrogateText,
  makeSurrogateId,
  normalizeSurrogateInput,
} from '../backend/surrogate'
import { summonRoom } from '../backend/rooms'
import type { Library, RoomAgentCard } from '../src/shared/types'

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

const room = {
  id: 'room_1',
  title: 'Test room',
  source: 'test',
  createdAt: iso(-5000),
  updatedAt: iso(-5000),
  deletedAt: null,
}

const topic = {
  id: 'topic_1',
  roomId: 'room_1',
  title: '外部代理',
  kind: 'request',
  status: 'open',
  tags: [],
  createdBy: 'human',
  createdAt: iso(-4000),
  updatedAt: iso(-4000),
  deletedAt: null,
}

const card = (overrides: Record<string, unknown> = {}) => ({
  id: 'surrogate-alpha',
  roomId: 'room_1',
  name: 'Alpha',
  url: 'https://alpha.example/a2a',
  description: '',
  agentId: null,
  skillId: 'skill_x',
  timeoutMs: 10_000,
  provider: 'a2a',
  billing: 'free',
  enabled: true,
  createdAt: iso(-3500),
  updatedAt: iso(-3500),
  deletedAt: null,
  ...overrides,
})

describe('surrogate input', () => {
  it('trims fields, defaults the timeout and rejects bad names', () => {
    expect(
      normalizeSurrogateInput({
        roomId: ' room_1 ',
        name: '  Alpha  ',
        url: ' https://alpha.example/a2a ',
        description: ' 外部代理 ',
        skillId: '  ',
      }),
    ).toEqual({
      roomId: 'room_1',
      name: 'Alpha',
      url: 'https://alpha.example/a2a',
      description: '外部代理',
      agentId: null,
      skillId: null,
      timeoutMs: 30_000,
    })
    expect(
      normalizeSurrogateInput({
        roomId: 'room_1',
        name: 'Atlas',
        url: 'https://alpha.example/a2a',
        agentId: '  atlas  ',
      }),
    ).toMatchObject({ agentId: 'atlas', skillId: null })

    expect(() =>
      normalizeSurrogateInput({ roomId: 'r', name: '   ', url: 'https://a.example' }),
    ).toThrow(/name/)
    expect(() =>
      normalizeSurrogateInput({ roomId: 'r', name: 'x'.repeat(41), url: 'https://a.example' }),
    ).toThrow(/40/)
    expect(() => normalizeSurrogateInput({ name: 'A', url: 'https://a.example' })).toThrow(/roomId/)
  })

  it('accepts only absolute http(s) URLs without credentials', () => {
    expect(() => normalizeSurrogateInput({ roomId: 'r', name: 'A', url: 'not-a-url' })).toThrow(
      /http/,
    )
    expect(() =>
      normalizeSurrogateInput({ roomId: 'r', name: 'A', url: 'ftp://a.example' }),
    ).toThrow(/http/)
    expect(() =>
      normalizeSurrogateInput({ roomId: 'r', name: 'A', url: 'https://user:pass@a.example' }),
    ).toThrow(/credentials/)
  })

  it('refuses link-local and cloud metadata hosts', () => {
    expect(() =>
      normalizeSurrogateInput({ roomId: 'r', name: 'A', url: 'http://169.254.169.254/latest' }),
    ).toThrow(/link-local|metadata/)
    expect(() =>
      normalizeSurrogateInput({ roomId: 'r', name: 'A', url: 'http://metadata.google.internal/x' }),
    ).toThrow(/link-local|metadata/)
  })

  it('clamps the timeout into 1000–120000 ms', () => {
    expect(
      normalizeSurrogateInput({ roomId: 'r', name: 'A', url: 'https://a.example', timeoutMs: 5 })
        .timeoutMs,
    ).toBe(1000)
    expect(
      normalizeSurrogateInput({
        roomId: 'r',
        name: 'A',
        url: 'https://a.example',
        timeoutMs: 2_000_000,
      }).timeoutMs,
    ).toBe(120_000)
    expect(
      normalizeSurrogateInput({ roomId: 'r', name: 'A', url: 'https://a.example', timeoutMs: 2500 })
        .timeoutMs,
    ).toBe(2500)
  })

  it('builds unique ids from the name slug', () => {
    expect(makeSurrogateId('Code Reviewer', [])).toBe('surrogate-code-reviewer')
    expect(makeSurrogateId('Code Reviewer', ['surrogate-code-reviewer'])).toBe(
      'surrogate-code-reviewer-2',
    )
    expect(
      makeSurrogateId('Code Reviewer', ['surrogate-code-reviewer', 'surrogate-code-reviewer-2']),
    ).toBe('surrogate-code-reviewer-3')
    expect(makeSurrogateId('中文', [])).toBe('surrogate-agent')
  })
})

describe('room agent card entities', () => {
  it('normalizes defaults and drops rows without an id', () => {
    expect(normalizeRoomAgentCard({})).toMatchObject({
      id: '',
      roomId: '',
      name: 'Agent 1',
      provider: 'a2a',
      billing: 'free',
      enabled: true,
      agentId: null,
      skillId: null,
      timeoutMs: 30_000,
    })
    expect(
      normalizeRoomAgentCard({ id: 'c1', billing: 'paid', enabled: false, timeoutMs: 999_999 }),
    ).toMatchObject({ billing: 'paid', enabled: false, timeoutMs: 120_000 })

    const library = normalizeLibrary({
      roomAgentCards: [card({ id: 'c1' }), { name: 'no id' }],
    })
    expect(library.roomAgentCards.map((item) => item.id)).toEqual(['c1'])
  })

  it('accepts surrogate posts and sorts cards by createdAt', () => {
    expect(normalizeRoomPost({ via: 'surrogate' }).via).toBe('surrogate')
    expect(normalizeRoomPost({ via: 'bogus' }).via).toBeNull()

    const library = normalizeLibrary({
      roomAgentCards: [
        card({ id: 'c_late', createdAt: iso(-1000), updatedAt: iso(-1000) }),
        card({ id: 'c_early', createdAt: iso(-3000), updatedAt: iso(-3000) }),
      ],
    })
    expect(library.roomAgentCards.map((item) => item.id)).toEqual(['c_early', 'c_late'])
  })

  it('prunes old tombstones but keeps recent ones', () => {
    const library = normalizeLibrary({
      roomAgentCards: [
        card({ id: 'c_old', deletedAt: iso(-90 * 86_400_000) }),
        card({ id: 'c_new', deletedAt: iso(-1000) }),
      ],
    })
    expect(library.roomAgentCards.map((item) => item.id)).toEqual(['c_new'])
  })

  it('merges cards by id with last-write-wins, tombstones included', () => {
    const base = normalizeLibrary({
      roomAgentCards: [card({ id: 'c1', name: 'Old', updatedAt: iso(-2000) })],
    })
    const incoming = normalizeLibrary({
      roomAgentCards: [
        card({ id: 'c1', name: 'New', updatedAt: iso(-1000) }),
        card({ id: 'c2', createdAt: iso(-500), updatedAt: iso(-500) }),
      ],
    })

    const merged = mergeLibraries(base, incoming)
    expect(merged.roomAgentCards.map((item) => item.id)).toEqual(['c1', 'c2'])
    expect(merged.roomAgentCards[0].name).toBe('New')

    const removed = normalizeLibrary({
      roomAgentCards: [card({ id: 'c1', deletedAt: iso(), updatedAt: iso() })],
    })
    const afterDelete = mergeLibraries(merged, removed)
    expect(afterDelete.roomAgentCards.find((item) => item.id === 'c1')?.deletedAt).toBeTruthy()
  })
})

describe('A2A request and response', () => {
  const cardValue = normalizeLibrary({ roomAgentCards: [card()] }).roomAgentCards[0]

  it('builds a message/send envelope with the skill in metadata', () => {
    const request = buildSurrogateRequest(cardValue, '你好')
    expect(request).toMatchObject({
      jsonrpc: '2.0',
      method: 'message/send',
      params: {
        message: {
          kind: 'message',
          role: 'user',
          parts: [{ kind: 'text', text: '你好' }],
          metadata: { skillId: 'skill_x' },
        },
        metadata: { agentId: 'surrogate-alpha', surrogate: true },
      },
    })
    expect(request.id).toMatch(/^msg_/)
    expect(request.params.message.messageId).toBe(request.id)
  })

  it('omits message metadata when the card has no skill', () => {
    const noSkill: RoomAgentCard = { ...cardValue, skillId: null }
    const request = buildSurrogateRequest(noSkill, 'hi')
    expect(request.params.message).not.toHaveProperty('metadata')
    expect(request.params.metadata).toEqual({ agentId: 'surrogate-alpha', surrogate: true })
  })

  it('addresses the remote roster id and carries the room topic as context', () => {
    const roomCard: RoomAgentCard = { ...cardValue, agentId: 'atlas' }
    const request = buildSurrogateRequest(roomCard, 'hi', 'tpc_protocol')
    expect(request.params.metadata).toEqual({ agentId: 'atlas', surrogate: true })
    expect(request.params.contextId).toBe('tpc_protocol')
    expect(request.params.message.contextId).toBe('tpc_protocol')

    const noContext = buildSurrogateRequest(roomCard, 'hi')
    expect(noContext.params).not.toHaveProperty('contextId')
    expect(noContext.params.message).not.toHaveProperty('contextId')
  })

  it('extracts text from all four reply shapes', () => {
    expect(extractSurrogateText({ result: { parts: [{ kind: 'text', text: ' direct ' }] } })).toBe(
      'direct',
    )
    expect(
      extractSurrogateText({
        result: { artifacts: [{ parts: [{ kind: 'data' }, { kind: 'text', text: 'artifact' }] }] },
      }),
    ).toBe('artifact')
    expect(
      extractSurrogateText({
        result: { status: { message: { parts: [{ kind: 'text', text: 'status' }] } } },
      }),
    ).toBe('status')
    expect(extractSurrogateText({ text: 'top-level' })).toBe('top-level')
  })

  it('surfaces a JSON-RPC error message instead of "no text"', () => {
    expect(() =>
      extractSurrogateText({ jsonrpc: '2.0', error: { code: -32000, message: 'unknown agent: atlas' } }),
    ).toThrow(/unknown agent: atlas/)
    expect(() => extractSurrogateText({ error: {} })).toThrow(/JSON-RPC error/)
  })

  it('takes the first non-empty text and throws when there is none', () => {
    expect(
      extractSurrogateText({
        result: { parts: [{ text: '   ' }, { text: '第二个' }, { text: '第三个' }] },
      }),
    ).toBe('第二个')
    expect(() => extractSurrogateText({ result: { parts: [] } })).toThrow(/no text/)
    expect(() => extractSurrogateText({ result: { parts: [{ text: '  ' }] } })).toThrow(/no text/)
    expect(() => extractSurrogateText(null)).toThrow(/no text/)
  })

  it('refuses to call a metadata host before any network access', async () => {
    const unsafe: RoomAgentCard = { ...cardValue, url: 'http://169.254.169.254/a2a' }
    await expect(callSurrogate(unsafe, 'hi')).rejects.toThrow(/link-local|metadata/)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('returns the text and duration, and reports non-2xx statuses', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ result: { parts: [{ text: 'ok' }] } }))),
    )
    await expect(callSurrogate(cardValue, 'hi')).resolves.toMatchObject({ text: 'ok' })

    vi.stubGlobal('fetch', vi.fn(async () => new Response('nope', { status: 502 })))
    await expect(callSurrogate(cardValue, 'hi')).rejects.toThrow(/Surrogate HTTP 502/)
  })
})

describe('summon with external cards', () => {
  const seed = {
    rooms: [room],
    roomTopics: [topic],
    roomAgentCards: [
      card({ id: 'surrogate-alpha', name: 'Alpha' }),
      card({ id: 'surrogate-beta', name: 'Beta', skillId: null }),
      card({ id: 'surrogate-gamma', name: 'Gamma', enabled: false }),
      card({ id: 'surrogate-delta', name: 'Delta', deletedAt: iso(-1000) }),
    ],
  }

  it('routes registered cards to A2A and the rest to the dispatcher', async () => {
    const store = makeStore(seed)
    const dispatchCalls: string[][] = []
    const dispatch = vi.fn(async ({ agentIds }: { agentIds: string[] }) => {
      dispatchCalls.push(agentIds)
      return {
        runs: [],
        skipped: [{ agentId: 'surrogate-gamma', errorCode: 'NO_MODEL_BOUND' }],
      }
    })

    const call = vi.fn(async (value: RoomAgentCard) => {
      if (value.id === 'surrogate-beta') throw new Error('connection refused')
      return { text: '  外部回答  ', durationMs: 42 }
    })

    const result = await summonRoom(
      store,
      {
        topicId: 'topic_1',
        agentIds: ['surrogate-alpha', 'surrogate-beta', 'surrogate-gamma', 'surrogate-delta'],
      },
      dispatch,
      call,
    )

    // Disabled and tombstoned cards are not surrogates — they fall back to the
    // internal dispatcher, exactly like an agent id.
    expect(dispatchCalls).toEqual([['surrogate-gamma', 'surrogate-delta']])
    expect(call).toHaveBeenCalledTimes(2)

    const posts = result.posts ?? []
    expect(posts).toHaveLength(3)

    expect(posts[0]).toMatchObject({
      role: 'system',
      authorId: 'surrogate-gamma',
      body: 'Agent surrogate-gamma failed: NO_MODEL_BOUND',
      error: 'NO_MODEL_BOUND',
    })

    expect(posts[1]).toMatchObject({
      roomId: 'room_1',
      topicId: 'topic_1',
      role: 'agent',
      kind: 'reply',
      authorId: 'surrogate-alpha',
      authorName: 'Alpha',
      body: '  外部回答  ',
      model: 'skill_x',
      provider: 'a2a',
      billing: 'free',
      durationMs: 42,
      via: 'surrogate',
      error: null,
    })

    expect(posts[2]).toMatchObject({
      role: 'system',
      kind: 'reply',
      authorId: 'surrogate-beta',
      authorName: 'Beta',
      provider: 'a2a',
      via: 'surrogate',
      error: 'connection refused',
      body: 'Agent Beta failed: connection refused',
    })

    expect(store.current().roomPosts).toHaveLength(3)
  })

  it('does not call the dispatcher when only cards are summoned', async () => {
    const store = makeStore(seed)
    const dispatch = vi.fn(async () => ({ runs: [], skipped: [] }))
    const call = vi.fn(async () => ({ text: 'only card', durationMs: 5 }))

    const result = await summonRoom(
      store,
      { topicId: 'topic_1', agentIds: ['surrogate-alpha'] },
      dispatch,
      call,
    )

    expect(dispatch).not.toHaveBeenCalled()
    expect(call).toHaveBeenCalledWith(expect.objectContaining({ id: 'surrogate-alpha' }), expect.any(String), 'topic_1')
    expect(result.posts).toHaveLength(1)
    expect(result.posts?.[0]).toMatchObject({
      authorId: 'surrogate-alpha',
      body: 'only card',
      via: 'surrogate',
      model: 'skill_x',
      durationMs: 5,
    })
  })

  it('maps a thrown transport error to a system post', async () => {
    const store = makeStore(seed)
    const result = await summonRoom(
      store,
      { topicId: 'topic_1', agentIds: ['surrogate-alpha'] },
      async () => ({ runs: [], skipped: [] }),
      async () => {
        throw new Error('Surrogate HTTP 503')
      },
    )

    expect(result.posts?.[0]).toMatchObject({
      role: 'system',
      authorId: 'surrogate-alpha',
      error: 'Surrogate HTTP 503',
      body: 'Agent Alpha failed: Surrogate HTTP 503',
      via: 'surrogate',
    })
  })
})

describe('ChatRoom-4-Agent interop', () => {
  it('answers a roster agent over message/send and keeps the shared topic id', async () => {
    const received: Record<string, unknown>[] = []
    const server = createServer((request, response) => {
      let raw = ''
      request.setEncoding('utf8')
      request.on('data', (chunk) => {
        raw += chunk
      })
      request.on('end', () => {
        const payload = JSON.parse(raw) as Record<string, unknown>
        received.push(payload)
        const params = payload.params as { contextId?: string }
        response.writeHead(200, { 'content-type': 'application/json' })
        response.end(
          JSON.stringify({
            jsonrpc: '2.0',
            id: payload.id,
            result: {
              kind: 'message',
              role: 'agent',
              messageId: 'msg_reply',
              contextId: params.contextId,
              parts: [{ kind: 'text', text: '来自 ChatRoom 的正式回答' }],
            },
          }),
        )
      })
    })
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const address = server.address()
    const port = typeof address === 'object' && address ? address.port : 0

    try {
      const cardValue = normalizeLibrary({
        roomAgentCards: [
          card({
            url: `http://127.0.0.1:${port}/a2a`,
            agentId: 'atlas',
            skillId: 'review',
          }),
        ],
      }).roomAgentCards[0]

      await expect(callSurrogate(cardValue, '审查这个方案', 'tpc_protocol')).resolves.toMatchObject({
        text: '来自 ChatRoom 的正式回答',
      })

      expect(received).toHaveLength(1)
      expect(received[0]).toMatchObject({
        jsonrpc: '2.0',
        method: 'message/send',
        params: {
          contextId: 'tpc_protocol',
          metadata: { agentId: 'atlas', surrogate: true },
          message: {
            role: 'user',
            contextId: 'tpc_protocol',
            parts: [{ kind: 'text', text: '审查这个方案' }],
            metadata: { skillId: 'review' },
          },
        },
      })
    } finally {
      server.close()
      await once(server, 'close')
    }
  })
})
