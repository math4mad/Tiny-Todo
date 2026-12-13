/**
 * Stage 20 — ChatRoom-4-Agent 黑板（Board / Topic / Post）导入。
 *
 * 来源是独立应用写的 `board.json`（结构见 ChatRoom-4-Agent 的
 * `src/shared/types.ts`）。这里只做一次单向、幂等的镜像：
 *
 *   - room 固定一行（id `room_chatroom4agent`），由 board 的时间戳生成；
 *   - topic 保留原 id，状态按来源的 `updatedAt` 覆盖（新者胜）；
 *   - post 只追加，已存在的 id 永不覆盖。
 *
 * 映射是纯函数，方便测试；`importRoomBoard` 只依赖 store 的 read/write，
 * 因此桌面 tiny API 与 MCP 的 HTTP 路由可以共用同一段逻辑。
 */
import { byRoomCreated, byRoomPostCreated, mergeLibraries, normalizeLibrary } from '../src/shared/library'
import { emptyRoomPreset } from '../src/lib/roomPresets'
import type { Library, RoomBoard, RoomPost, RoomTopic } from '../src/shared/types'

export const CHATROOM_ROOM_ID = 'room_chatroom4agent'
export const CHATROOM_ROOM_TITLE = 'ChatRoom-4-Agent'
export const CHATROOM_SOURCE = 'chatroom-4-agent'

/** ChatRoom 的 board.json 通常在这个目录（macOS）。 */
export const CHATROOM_BOARD_RELATIVE_PATH = 'Library/Application Support/com.chatroom.agent/board.json'

type AnyRecord = Record<string, unknown>

function isRecord(value: unknown): value is AnyRecord {
  return typeof value === 'object' && value !== null
}

function str(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback
}

function nullableStr(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null
}

function isoOrNow(value: unknown): string {
  if (typeof value === 'string' && !Number.isNaN(Date.parse(value))) return value
  return new Date().toISOString()
}

/** ChatRoom 的 `local` 也是免费；未知计费方式留空，不猜。 */
function billingOf(value: unknown): RoomPost['billing'] {
  if (value === 'free' || value === 'paid') return value
  if (value === 'local') return 'free'
  return null
}

function durationOf(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

export interface MappedRoomBoard {
  room: RoomBoard
  topics: RoomTopic[]
  posts: RoomPost[]
}

/**
 * 把 ChatRoom 的 Board 映射成本项目的三个扁平实体。缺 id 的 topic / post
 * 直接跳过；不认识的枚举取安全默认值，避免一条坏记录拖垮整次导入。
 */
export function mapChatRoomBoard(raw: unknown): MappedRoomBoard {
  if (!isRecord(raw) || !Array.isArray(raw.topics)) {
    throw new Error('Not a ChatRoom board: missing topics array')
  }

  const room: RoomBoard = {
    id: CHATROOM_ROOM_ID,
    title: CHATROOM_ROOM_TITLE,
    source: CHATROOM_SOURCE,
    preset: emptyRoomPreset(),
    createdAt: isoOrNow(raw.createdAt),
    updatedAt: isoOrNow(raw.updatedAt ?? raw.createdAt),
    deletedAt: null,
  }

  const topics: RoomTopic[] = []
  const posts: RoomPost[] = []

  for (const rawTopic of raw.topics) {
    if (!isRecord(rawTopic)) continue
    const topicId = str(rawTopic.id)
    if (!topicId) continue

    topics.push({
      id: topicId,
      roomId: CHATROOM_ROOM_ID,
      title: str(rawTopic.title),
      kind: rawTopic.kind === 'request' ? 'request' : 'note',
      status: rawTopic.status === 'resolved' ? 'resolved' : 'open',
      tags: Array.isArray(rawTopic.tags)
        ? rawTopic.tags.filter((tag): tag is string => typeof tag === 'string')
        : [],
      createdBy: str(rawTopic.createdBy, 'system'),
      createdAt: isoOrNow(rawTopic.createdAt),
      updatedAt: isoOrNow(rawTopic.updatedAt ?? rawTopic.createdAt),
      deletedAt: null,
    })

    const rawPosts = Array.isArray(rawTopic.posts) ? rawTopic.posts : []
    for (const rawPost of rawPosts) {
      if (!isRecord(rawPost)) continue
      const postId = str(rawPost.id)
      if (!postId) continue
      const createdAt = isoOrNow(rawPost.createdAt)
      const role: RoomPost['role'] =
        rawPost.role === 'human' || rawPost.role === 'agent' ? rawPost.role : 'system'
      const kind: RoomPost['kind'] =
        rawPost.kind === 'request' || rawPost.kind === 'reply' || rawPost.kind === 'decision'
          ? rawPost.kind
          : 'note'
      posts.push({
        id: postId,
        roomId: CHATROOM_ROOM_ID,
        topicId,
        authorId: str(rawPost.authorId),
        authorName: str(rawPost.authorName),
        role,
        kind,
        body: str(rawPost.body),
        model: nullableStr(rawPost.model),
        provider: nullableStr(rawPost.provider),
        billing: billingOf(rawPost.billing),
        durationMs: durationOf(rawPost.durationMs),
        via:
          rawPost.via === 'strands' || rawPost.via === 'direct' || rawPost.via === 'surrogate'
            ? rawPost.via
            : null,
        error: nullableStr(rawPost.error),
        createdAt,
        updatedAt: createdAt,
        deletedAt: null,
      })
    }
  }

  return {
    room,
    topics: topics.sort(byRoomCreated),
    posts: posts.sort(byRoomPostCreated),
  }
}

export interface RoomImportCounts {
  rooms: number
  topics: number
  posts: number
}

export interface RoomImportResult {
  imported: RoomImportCounts
  library: Library
}

/** 与 McpStore 结构兼容，避免 import 循环。 */
export interface LibraryStore {
  read(): Promise<Library>
  write(mutate: (library: Library) => Library): Promise<Library>
}

/**
 * 幂等导入：重复导入同一份 board.json 不会产生重复行。
 *
 * 计数含义：`rooms` = 新增的 room 数（0 或 1）；`topics` = 新增或被来源
 * 更新的 topic 数；`posts` = 新追加的 post 数。
 */
export async function importRoomBoard(
  store: LibraryStore,
  raw: unknown,
): Promise<RoomImportResult> {
  const mapped = mapChatRoomBoard(raw)
  let counts: RoomImportCounts = { rooms: 0, topics: 0, posts: 0 }

  const library = await store.write((current) => {
    const topicsById = new Map(current.roomTopics.map((topic) => [topic.id, topic]))
    const postIds = new Set(current.roomPosts.map((post) => post.id))
    const roomExists = current.rooms.some((room) => room.id === mapped.room.id)

    counts = {
      rooms: roomExists ? 0 : 1,
      topics: mapped.topics.filter((topic) => {
        const existing = topicsById.get(topic.id)
        return !existing || Date.parse(topic.updatedAt) > Date.parse(existing.updatedAt)
      }).length,
      posts: mapped.posts.filter((post) => !postIds.has(post.id)).length,
    }

    const incoming = normalizeLibrary({
      // 重复导入不覆盖本机已经选好的协作模板。
      rooms: [
        {
          ...mapped.room,
          preset: current.rooms.find((room) => room.id === mapped.room.id)?.preset ?? mapped.room.preset,
        },
      ],
      roomTopics: mapped.topics,
      roomPosts: mapped.posts,
    })
    return mergeLibraries(current, incoming)
  })

  return { imported: counts, library }
}
