/** tiny API handlers: the ChatRoom blackboard mirror and the ChatRoom service. */
import { addRoomAgent, createRoom, removeRoomAgent, setRoomPreset, summonRoom } from '../rooms'
import type {
  RoomPresetArtifactId,
  RoomPresetFlow,
  RoomPresetId,
} from '../../src/shared/types'
import {
  createRoomTopicSynced,
  listChatRoomAgents,
  postRoomPostSynced,
  resolveRoomTopicSynced,
  summonChatRoomAgent,
} from '../chatRoomBridge'
import { chatRoomService, chatroomLifecycle, importRoomBoardFromDisk } from '../chatroomService'
import { isLoopbackUrl } from '../chatroom'
import { readMachineName } from '../machine'
import { roomStore } from '../storage'
import { dispatchAgents } from '../agentDispatch'

export const roomsApi: Record<string, TinyApiHandler> = {
  'room:import': async (_params: unknown, app: TinyApp) => importRoomBoardFromDisk(app),

  /** P1-2 — 从五种协作预设或自定义模板新建房间。 */
  'room:create': async (
    { title, presetId }: { title?: string; presetId?: RoomPresetId | null },
    app: TinyApp,
  ) => createRoom(roomStore(app), { title: String(title ?? ''), presetId: presetId ?? null }),

  /** P1-2 — 切换房间模板，或一键转成自定义。 */
  'room:preset': async (
    {
      roomId,
      presetId,
      seats,
      flow,
      review,
      artifacts,
    }: {
      roomId?: string
      presetId?: RoomPresetId | null
      seats?: number
      flow?: RoomPresetFlow
      review?: boolean
      artifacts?: RoomPresetArtifactId[]
    },
    app: TinyApp,
  ) =>
    setRoomPreset(roomStore(app), {
      roomId: String(roomId ?? ''),
      presetId,
      seats,
      flow,
      review,
      artifacts,
    }),

  /** Stage 20 — 新建话题（可带首帖）。 */
  'room:createTopic': async (
    {
      roomId,
      title,
      kind,
      body,
    }: { roomId?: string; title?: string; kind?: 'note' | 'request'; body?: string },
    app: TinyApp,
  ) =>
    createRoomTopicSynced(
      roomStore(app),
      {
        roomId,
        title: String(title ?? ''),
        kind: kind === 'request' ? 'request' : 'note',
        body: String(body ?? ''),
        createdBy: (await readMachineName()) || 'human',
      },
      chatRoomService(),
    ),

  /** Stage 20 — 在话题下以 human 身份追加回复。 */
  'room:post': async (
    { topicId, body }: { topicId?: string; body?: string },
    app: TinyApp,
  ) =>
    postRoomPostSynced(
      roomStore(app),
      {
        topicId: String(topicId ?? ''),
        body: String(body ?? ''),
        sender: 'human',
      },
      chatRoomService(),
    ),

  /** Stage 20 — 标记话题已解决 / 重新打开。 */
  'room:resolve': async (
    { topicId, resolved }: { topicId?: string; resolved?: boolean },
    app: TinyApp,
  ) =>
    resolveRoomTopicSynced(
      roomStore(app),
      {
        topicId: String(topicId ?? ''),
        resolved: Boolean(resolved),
      },
      chatRoomService(),
    ),

  /** 注册一个外部 A2A 代理卡（同 room 内 id 唯一）。 */
  'room:addAgent': async (
    {
      roomId,
      name,
      url,
      description,
      agentId,
      skillId,
      timeoutMs,
    }: {
      roomId?: string
      name?: string
      url?: string
      description?: string
      agentId?: string | null
      skillId?: string | null
      timeoutMs?: number | null
    },
    app: TinyApp,
  ) =>
    addRoomAgent(roomStore(app), {
      roomId,
      name,
      url,
      description,
      agentId,
      skillId,
      timeoutMs,
    }),

  /** 删除（打墓碑）一个外部 A2A 代理卡。 */
  'room:removeAgent': async ({ id }: { id?: string }, app: TinyApp) =>
    removeRoomAgent(roomStore(app), String(id ?? '')),

  /** Stage 20 — 召唤 1–4 个 Agent 回答话题；`instruction` 供预设步骤追加要求。 */
  'room:summon': async (
    { topicId, agentIds, instruction }: { topicId?: string; agentIds?: string[]; instruction?: string },
    app: TinyApp,
  ) =>
    summonRoom(
      roomStore(app),
      {
        topicId: String(topicId ?? ''),
        agentIds: Array.isArray(agentIds) ? agentIds : [],
        instruction: typeof instruction === 'string' ? instruction : undefined,
      },
      (params) => dispatchAgents(app, params),
    ),

  /** Stage 25 — ChatRoom 的实时 Agent 名册（无服务时为空）。 */
  'room:chatRoomAgents': async () => {
    const service = chatRoomService()
    return service ? listChatRoomAgents(service) : []
  },

  /** Stage 25 — 召唤 ChatRoom 自己的 Agent（A2A），回答落回同一话题。 */
  'room:summonAgent': async (
    { topicId, agentId, agentName }: { topicId?: string; agentId?: string; agentName?: string },
    app: TinyApp,
  ) => {
    const service = chatRoomService()
    if (!service) throw new Error('ChatRoom 服务未运行 / ChatRoom service is not running')
    return summonChatRoomAgent(
      roomStore(app),
      {
        topicId: String(topicId ?? ''),
        agentId: String(agentId ?? ''),
        agentName,
      },
      service,
    )
  },

  chatroomStatus: async () => chatroomLifecycle().status(),

  chatroomRefresh: async () => chatroomLifecycle().refresh(),

  chatroomStart: async () => chatroomLifecycle().start(),

  chatroomStop: async () => chatroomLifecycle().stop(),

  chatroomConfigure: async ({
    autoStart,
    url,
    command,
  }: {
    autoStart?: boolean
    url?: string
    command?: string
  }) => {
    if (url !== undefined && !isLoopbackUrl(url.trim())) {
      throw new Error('url must be a local http(s) URL (127.0.0.1 / localhost / [::1])')
    }
    return chatroomLifecycle().configure({ autoStart, url, command })
  },
}
