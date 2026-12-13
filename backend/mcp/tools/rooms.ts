/** MCP tool domain: rooms. */
import { type ChatRoomConfig } from '../../../src/shared/types'
import {
  text,
  presentRoom,
  presentRoomTopic,
  presentRoomAgentCard,
  presentRoomPost,
} from '../present'
import { RpcToolError, type Json, type ToolCallContext } from '../types'
import { addRoomAgent, createRoom, removeRoomAgent, setRoomPreset, summonRoom } from '../../rooms'
import {
  isRoomPresetArtifactId,
  isRoomPresetFlow,
  isRoomPresetId,
  roomPresetPlan,
} from '../../../src/lib/roomPresets'
import {
  createRoomTopicSynced,
  postRoomPostSynced,
  resolveRoomTopicSynced,
} from '../../chatRoomBridge'
import { byRoomPostCreated } from '../../../src/shared/library'

export const roomsTools = [
  {
    name: 'room_list',
    title: 'List chat rooms',
    description:
      'List the mirrored ChatRoom-4-Agent boards with each room’s topic and post counts. `room` optionally filters by id or title.',
    inputSchema: {
      type: 'object',
      properties: { room: { type: 'string', description: 'Room id or title' } },
    },
  },
  {
    name: 'room_get',
    title: 'Read a room topic',
    description:
      'Read one topic in full with its posts (oldest first). Pass `topic` (id) for one topic, or `room` + `limit` to list a room’s topics.',
    inputSchema: {
      type: 'object',
      properties: {
        topic: { type: 'string', description: 'Topic id' },
        room: { type: 'string', description: 'Room id or title' },
        limit: { type: 'number', description: 'Max topics, default 50, max 200' },
      },
    },
  },
  {
    name: 'room_create',
    title: 'Create a room',
    description:
      'Create a room from one of the five collaboration presets (delegate / parallel / pipeline / review / research). Omit `presetId` for a custom template.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        presetId: {
          type: 'string',
          enum: ['delegate', 'parallel', 'pipeline', 'review', 'research'],
          description: 'Omit for a custom template',
        },
      },
      required: ['title'],
    },
  },
  {
    name: 'room_preset',
    title: 'Change a room preset',
    description:
      'Apply a collaboration preset to a room, or switch it to custom with presetId=null. Single-field overrides (seats/flow/review/artifacts) also switch it to custom.',
    inputSchema: {
      type: 'object',
      properties: {
        room: { type: 'string', description: 'Room id or title' },
        presetId: {
          type: ['string', 'null'],
          enum: ['delegate', 'parallel', 'pipeline', 'review', 'research', null],
          description: 'null switches to custom while keeping the current ability',
        },
        seats: { type: 'number', description: '1–4 agent seats (custom only)' },
        flow: { type: 'string', enum: ['single', 'parallel', 'serial'] },
        review: { type: 'boolean', description: 'Add a review step (needs 2+ seats)' },
        artifacts: {
          type: 'array',
          items: {
            type: 'string',
            enum: ['decision', 'comparison', 'steps', 'deliverable', 'review', 'sources', 'summary'],
          },
        },
      },
      required: ['room'],
    },
  },
  {
    name: 'room_create_topic',
    title: 'Create a room topic',
    description:
      'Create a topic in the mirrored ChatRoom blackboard. A non-empty `body` also creates the first human post.',
    inputSchema: {
      type: 'object',
      properties: {
        room: { type: 'string', description: 'Room id (optional when only one room exists)' },
        title: { type: 'string' },
        kind: { type: 'string', enum: ['note', 'request'] },
        body: { type: 'string' },
      },
      required: ['title'],
    },
  },
  {
    name: 'room_post',
    title: 'Post to a room topic',
    description:
      'Append a reply to a room topic. `sender` defaults to `agent`; pass `human` to speak as the user.',
    inputSchema: {
      type: 'object',
      properties: {
        topic: { type: 'string', description: 'Topic id' },
        body: { type: 'string' },
        sender: { type: 'string', enum: ['human', 'agent'] },
        agentId: { type: 'string' },
        agentName: { type: 'string' },
      },
      required: ['topic', 'body'],
    },
  },
  {
    name: 'room_resolve',
    title: 'Resolve a room topic',
    description: 'Mark a room topic resolved (or reopen it with resolved=false).',
    inputSchema: {
      type: 'object',
      properties: {
        topic: { type: 'string', description: 'Topic id' },
        resolved: { type: 'boolean', description: 'Default true' },
      },
      required: ['topic'],
    },
  },
  {
    name: 'room_summon',
    title: 'Summon agents on a topic',
    description:
      'Ask 1–4 agents to reply to a room topic. Each run becomes a post; failures are recorded as system posts.',
    inputSchema: {
      type: 'object',
      properties: {
        topic: { type: 'string', description: 'Topic id' },
        agentIds: { type: 'array', items: { type: 'string' } },
        instruction: {
          type: 'string',
          description: 'Extra instruction appended to the prompt (used by room presets)',
        },
      },
      required: ['topic', 'agentIds'],
    },
  },
  {
    name: 'room_agent_add',
    title: 'Register an external agent',
    description:
      'Register an external A2A agent card for a room. Summon it later with room_summon; the URL must be an absolute http(s) endpoint.',
    inputSchema: {
      type: 'object',
      properties: {
        room: { type: 'string', description: 'Room id or title' },
        name: { type: 'string', description: 'Display name (max 40 characters)' },
        url: { type: 'string', description: 'A2A endpoint URL' },
        description: { type: 'string' },
        agentId: {
          type: 'string',
          description: 'Remote agent id the endpoint roster answers to (defaults to the card id)',
        },
        skillId: { type: 'string', description: 'Optional A2A skill id' },
        timeoutMs: { type: 'number', description: 'Default 30000, clamped to 1000–120000' },
      },
      required: ['room', 'name', 'url'],
    },
  },
  {
    name: 'room_agent_remove',
    title: 'Remove an external agent',
    description: 'Remove (tombstone) an external A2A agent card by id.',
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string', description: 'Card id' } },
      required: ['id'],
    },
  },
  {
    name: 'room_agent_list',
    title: 'List external agents',
    description:
      'List the external A2A agent cards of a room (all rooms when `room` is omitted).',
    inputSchema: {
      type: 'object',
      properties: { room: { type: 'string', description: 'Room id or title' } },
    },
  },
  {
    name: 'chatroom_status',
    title: 'ChatRoom service status',
    description:
      'Report the local ChatRoom-4-Agent A2A service: state (running/starting/stopped/error), pid, health, how the launch target was resolved and whether it auto-starts with the app.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'chatroom_start',
    title: 'Start ChatRoom',
    description:
      'Start the local ChatRoom-4-Agent service. Probes first: an already running service is reported as external and left alone. Waits for /health before answering.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'chatroom_stop',
    title: 'Stop ChatRoom',
    description:
      'Stop the ChatRoom service, but only if Tiny-Todo started it. An external instance is reported, never killed.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'chatroom_configure',
    title: 'Configure ChatRoom',
    description:
      'Change the ChatRoom service settings: autoStart, the A2A base url (loopback only) and an optional launch command override (space separated argv).',
    inputSchema: {
      type: 'object',
      properties: {
        autoStart: { type: 'boolean', description: 'Start the service when Tiny-Todo boots' },
        url: { type: 'string', description: 'http://127.0.0.1:8797 by default' },
        command: { type: 'string', description: 'Launch argv override, e.g. /Applications/ChatRoom.app/Contents/MacOS/ChatRoom-4-Agent' },
      },
    },
  },
]

/** Dispatch the rooms tools; returns null when `name` belongs to another domain. */
export async function handleRooms(ctx: ToolCallContext): Promise<Json | null> {
  const { name, args, store, options, library } = ctx
  switch (name) {
    case 'room_list': {
      const filter = typeof args.room === 'string' ? args.room.trim().toLowerCase() : ''
      const rooms = library.rooms.filter(
        (room) =>
          !room.deletedAt &&
          (!filter ||
            room.id.toLowerCase() === filter ||
            room.title.toLowerCase().includes(filter)),
      )
      return text({ count: rooms.length, rooms: rooms.map((room) => presentRoom(library, room)) })
    }

    case 'room_get': {
      const limit = Math.min(Math.max(Number(args.limit) || 50, 1), 200)
      const topicId = typeof args.topic === 'string' ? args.topic.trim() : ''
      const filter = typeof args.room === 'string' ? args.room.trim().toLowerCase() : ''
      const liveRooms = library.rooms.filter((room) => !room.deletedAt)
      const room = filter
        ? liveRooms.find(
            (item) => item.id.toLowerCase() === filter || item.title.toLowerCase().includes(filter),
          )
        : liveRooms[0]

      if (topicId) {
        const topic = library.roomTopics.find((item) => item.id === topicId && !item.deletedAt)
        if (!topic) throw new RpcToolError(`No room topic with id ${topicId}`)
        const posts = library.roomPosts
          .filter((post) => post.topicId === topic.id && !post.deletedAt)
          .sort(byRoomPostCreated)
          .slice(0, limit)
        return text({
          room: room ? presentRoom(library, room) : null,
          topic: presentRoomTopic(library, topic),
          count: posts.length,
          posts: posts.map(presentRoomPost),
        })
      }

      if (!room) throw new RpcToolError('No room has been imported yet')
      const topics = library.roomTopics
        .filter((topic) => topic.roomId === room.id && !topic.deletedAt)
        .slice(0, limit)
      return text({
        room: presentRoom(library, room),
        count: topics.length,
        topics: topics.map((topic) => presentRoomTopic(library, topic)),
      })
    }

    case 'room_create': {
      const title = String(args.title ?? '').trim()
      if (!title) throw new RpcToolError('title is required')
      const result = await createRoom(store, {
        title,
        presetId: isRoomPresetId(args.presetId) ? args.presetId : null,
      })
      return text({
        ok: true,
        room: presentRoom(result.library, result.room),
        preset: roomPresetPlan(result.room.preset),
      })
    }

    case 'room_preset': {
      const roomRef = String(args.room ?? '').trim()
      if (!roomRef) throw new RpcToolError('room is required')
      const needle = roomRef.toLowerCase()
      const room = library.rooms.find(
        (item) =>
          !item.deletedAt &&
          (item.id.toLowerCase() === needle || item.title.toLowerCase().includes(needle)),
      )
      if (!room) throw new RpcToolError(`No room matching “${roomRef}”`)
      const result = await setRoomPreset(store, {
        roomId: room.id,
        presetId:
          args.presetId === null
            ? null
            : isRoomPresetId(args.presetId)
              ? args.presetId
              : undefined,
        seats: typeof args.seats === 'number' ? args.seats : undefined,
        flow: isRoomPresetFlow(args.flow) ? args.flow : undefined,
        review: typeof args.review === 'boolean' ? args.review : undefined,
        artifacts: Array.isArray(args.artifacts)
          ? args.artifacts.filter(isRoomPresetArtifactId)
          : undefined,
      })
      return text({
        ok: true,
        room: presentRoom(result.library, result.room),
        preset: roomPresetPlan(result.room.preset),
      })
    }

    case 'room_create_topic': {
      const title = String(args.title ?? '').trim()
      if (!title) throw new RpcToolError('title is required')
      const result = await createRoomTopicSynced(store, {
        roomId: typeof args.room === 'string' ? args.room : undefined,
        title,
        kind: args.kind === 'request' ? 'request' : 'note',
        body: typeof args.body === 'string' ? args.body : '',
        createdBy: 'human',
      }, options.roomService?.() ?? null)
      return text({
        ok: true,
        topic: result.topic ? presentRoomTopic(result.library, result.topic) : null,
        post: result.post ? presentRoomPost(result.post) : null,
      })
    }

    case 'room_post': {
      const topicId = String(args.topic ?? '').trim()
      if (!topicId) throw new RpcToolError('topic is required')
      const result = await postRoomPostSynced(store, {
        topicId,
        body: String(args.body ?? ''),
        sender: args.sender === 'human' ? 'human' : 'agent',
        agentId: typeof args.agentId === 'string' ? args.agentId : undefined,
        agentName: typeof args.agentName === 'string' ? args.agentName : undefined,
      }, options.roomService?.() ?? null)
      return text({ ok: true, post: result.post ? presentRoomPost(result.post) : null })
    }

    case 'room_resolve': {
      const topicId = String(args.topic ?? '').trim()
      if (!topicId) throw new RpcToolError('topic is required')
      const result = await resolveRoomTopicSynced(store, {
        topicId,
        resolved: args.resolved !== false,
      }, options.roomService?.() ?? null)
      return text({
        ok: true,
        topic: result.topic ? presentRoomTopic(result.library, result.topic) : null,
      })
    }

    case 'room_summon': {
      const dispatch = options.dispatch
      if (!dispatch) throw new RpcToolError('Agent dispatch is not available')
      const topicId = String(args.topic ?? '').trim()
      if (!topicId) throw new RpcToolError('topic is required')
      const agentIds = Array.isArray(args.agentIds)
        ? args.agentIds.filter((id): id is string => typeof id === 'string')
        : []
      const result = await summonRoom(
        store,
        {
          topicId,
          agentIds,
          instruction: typeof args.instruction === 'string' ? args.instruction : undefined,
        },
        (params) => dispatch(params),
      )
      const topic = result.library.roomTopics.find((item) => item.id === topicId)
      return text({
        ok: true,
        topic: topic ? presentRoomTopic(result.library, topic) : null,
        count: result.posts?.length ?? 0,
        posts: (result.posts ?? []).map(presentRoomPost),
        skipped: result.skipped ?? [],
      })
    }

    case 'room_agent_add': {
      const roomRef = typeof args.room === 'string' ? args.room.trim() : ''
      const liveRooms = library.rooms.filter((room) => !room.deletedAt)
      const room = roomRef
        ? liveRooms.find(
            (item) =>
              item.id.toLowerCase() === roomRef.toLowerCase() ||
              item.title.toLowerCase().includes(roomRef.toLowerCase()),
          )
        : liveRooms.length === 1
          ? liveRooms[0]
          : undefined
      if (!room) {
        throw new RpcToolError(
          roomRef
            ? `No room matching “${roomRef}”`
            : 'room is required when more than one room exists',
        )
      }

      const result = await addRoomAgent(store, {
        roomId: room.id,
        name: typeof args.name === 'string' ? args.name : '',
        url: typeof args.url === 'string' ? args.url : '',
        description: typeof args.description === 'string' ? args.description : '',
        agentId: typeof args.agentId === 'string' ? args.agentId : null,
        skillId: typeof args.skillId === 'string' ? args.skillId : null,
        timeoutMs: typeof args.timeoutMs === 'number' ? args.timeoutMs : undefined,
      })
      return text({
        ok: true,
        card: presentRoomAgentCard(result.card),
        library: result.library,
      })
    }

    case 'room_agent_remove': {
      const id = String(args.id ?? '').trim()
      if (!id) throw new RpcToolError('id is required')
      const result = await removeRoomAgent(store, id)
      return text({ ok: true, library: result.library })
    }

    case 'room_agent_list': {
      const filter = typeof args.room === 'string' ? args.room.trim().toLowerCase() : ''
      const room = filter
        ? library.rooms.find(
            (item) =>
              !item.deletedAt &&
              (item.id.toLowerCase() === filter || item.title.toLowerCase().includes(filter)),
          )
        : undefined
      if (filter && !room) throw new RpcToolError(`No room matching “${args.room}”`)
      const cards = library.roomAgentCards.filter(
        (card) => !card.deletedAt && (!room || card.roomId === room.id),
      )
      return text({ count: cards.length, cards: cards.map(presentRoomAgentCard) })
    }

    case 'chatroom_status': {
      if (!options.chatroom) throw new RpcToolError('ChatRoom lifecycle is only available in the desktop app')
      // Probe, so an agent never reads a stale "stopped" while the service runs.
      return text(await options.chatroom.refresh())
    }

    case 'chatroom_start': {
      if (!options.chatroom) throw new RpcToolError('ChatRoom lifecycle is only available in the desktop app')
      return text(await options.chatroom.start())
    }

    case 'chatroom_stop': {
      if (!options.chatroom) throw new RpcToolError('ChatRoom lifecycle is only available in the desktop app')
      return text(await options.chatroom.stop())
    }

    case 'chatroom_configure': {
      if (!options.chatroom) throw new RpcToolError('ChatRoom lifecycle is only available in the desktop app')
      const patch: Partial<ChatRoomConfig> = {}
      if (typeof args.autoStart === 'boolean') patch.autoStart = args.autoStart
      if (typeof args.url === 'string') patch.url = args.url
      if (typeof args.command === 'string') patch.command = args.command
      return text(await options.chatroom.configure(patch))
    }

    default:
      return null
  }
}
