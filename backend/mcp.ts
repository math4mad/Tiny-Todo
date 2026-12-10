/**
 * MCP (Model Context Protocol) server for Todo.
 *
 * Runs inside the tinyjs backend on 127.0.0.1 so agents (Claude Desktop,
 * Codex, pi, …) can read and write the same library the UI sees. Two
 * transports are exposed:
 *
 *   POST /mcp                      streamable HTTP (JSON-RPC in, JSON out)
 *   GET  /sse + POST /messages     legacy HTTP+SSE transport
 *
 * Every mutation goes through the same write queue as the page's saves, is
 * merged item-by-item with what is on disk, and is pushed back to the page
 * as `sync:remote` so the window updates live.
 */
import {
  createId,
  isTaskAllowedForBilling,
  isTaskAllowedForRole,
  type ChatAction,
  type ChatMessage,
  type ChatRoomConfig,
  type ChatRoomStatus,
  type Library,
  type LinkCategory,
  type Memo,
  type Priority,
  type Project,
  type RepoRef,
  type RoomAgentCard,
  type RoomBoard,
  type RoomPost,
  type RoomTopic,
  type SkillLink,
  type Task,
  type WebLink,
} from '../src/shared/types'
import { byRoomPostCreated } from '../src/shared/library'
import type { ProjectFile } from '../src/shared/projectFile'
import { PROJECT_FILE } from '../src/shared/projectFile'
import { planScan, type ScanResult } from '../src/shared/projectScan'
import { normalizeSuspendDays } from '../src/shared/suspend'
import { tagKey } from '../src/shared/tags'
import {
  addRoomAgent,
  createRoomTopic,
  postRoomPost,
  removeRoomAgent,
  resolveRoomTopic,
  summonRoom,
} from './rooms'
import {
  createRoomTopicSynced,
  listChatRoomAgents,
  postRoomPostSynced,
  resolveRoomTopicSynced,
  summonChatRoomAgent,
  type ChatRoomService,
} from './chatRoomBridge'
import { fetchLinkContent } from './linkContent'
import { memoUri, parseTodoUri, projectRef, projectUri, slugify, taskUri } from '../src/shared/uri'
import { skillUri, type SkillCatalog, type SkillEntry } from '../src/shared/skills'
import type { ProjectDocs } from '../src/shared/docs'
import type { GitGraph } from '../src/shared/git'
import { isKnownRepo } from './projectAccess'
import { blackboardTools } from './blackboardApi'
import { apiTokenMatches, isLoopbackHost } from './apiAuth'

export interface McpStore {
  /** Freshest library: merge of what the page last saved and what is on disk. */
  read(): Promise<Library>
  /** Apply a pure mutation and persist it; resolves with the merged library. */
  write(mutate: (library: Library) => Library): Promise<Library>
}

export interface McpOptions {
  store: McpStore
  /** MCP 客户端使用的 Bearer token。 */
  token: string
  /** 页面 /api 与将来 A2A 共用的本机 API token（由 Vite 代理注入）。 */
  apiToken: string
  port: number
  version: string
  /** Where the token can be found, shown to clients that forget it. */
  tokenHint?: string
  /** Called after every successful tool call / resource read. */
  onActivity?: (info: { tool: string; at: string }) => void
  onLog?: (message: string) => void
  /** Live SKILL-ROUTE catalog; absent = skill tools report an empty catalog. */
  catalog?: () => Promise<SkillCatalog | null>
  /** Stage 10: which provider keys exist on this machine (never the values). */
  providerKeys?: () => Promise<
    { id: string; apiKeyEnv: string; present: boolean; matchedEnv: string | null }[]
  >
  /** Stage 11: run agents on a prompt; implemented in main.ts (needs paths + env). */
  dispatch?: (params: {
    agentIds?: string[]
    role?: string
    taskType?: string
    prompt?: string
    taskId?: string | null
    projectId?: string | null
  }) => Promise<{ runs: unknown[]; skipped: { agentId: string; errorCode: string }[] }>
  /** Stage 10: run one tiny completion for an agent id, proving its binding. */
  testAgent?: (id: string) => Promise<{
    ok: boolean
    status: number
    ms: number
    text: string
    error: string
  }>
  /** Stage 18: blackboard / model tools, backed by the shared handler. */
  blackboard?: (tool: string, args: Json) => Promise<unknown>
  /** Stage 20: import the local ChatRoom-4-Agent board (implemented in main.ts). */
  importRooms?: () => Promise<{
    imported: { rooms: number; topics: number; posts: number }
    library: Library
    path: string
  }>
  /** Stage 23: ChatRoom-4-Agent service lifecycle (implemented in main.ts). */
  chatroom?: {
    status: () => ChatRoomStatus | null
    refresh: () => Promise<ChatRoomStatus | null>
    start: () => Promise<ChatRoomStatus | null>
    stop: () => Promise<ChatRoomStatus | null>
    configure: (patch: Partial<ChatRoomConfig>) => Promise<ChatRoomStatus | null>
  }
  /** Stage 25: the running ChatRoom service (null when it is down). */
  roomService?: () => ChatRoomService | null
  /** Stage 24: project docs / git graph / snapshot bytes for the web build. */
  project?: {
    docs: (repo: RepoRef) => Promise<ProjectDocs>
    graph: (repo: RepoRef) => Promise<GitGraph>
    image: (repo: RepoRef, rel: string) => Promise<{ ok: boolean; dataUrl?: string; error?: string }>
  }
  /** Stage 31: hand a prompt to a CLI seat and wait for its answer. */
  seatSend?: (input: {
    seat: 'pi' | 'opencode'
    cwd: string
    threadKey: string
    text: string
    /** explicit consent for gated tools when no human is in the loop */
    approve?: boolean
  }) => Promise<{ ok: boolean; text?: string; sessionId?: string | null; error?: string }>
  /** Stage 26: folders carrying `.ProjectTask/project.json`. */
  projectScan?: (roots?: string[]) => Promise<ScanResult>
  /** the roots configured in Settings, for tools that scan without arguments */
  scanRoots?: () => string[]
  writeProjectFile?: (dir: string, file: ProjectFile) => Promise<string | null>
  projectFileFor?: (project: Project) => ProjectFile
}

const PROTOCOL_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05']

type Json = Record<string, unknown>

interface RpcRequest {
  jsonrpc: '2.0'
  id?: string | number | null
  method: string
  params?: Json
}

const nowIso = () => new Date().toISOString()

function dayKey(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

function resolveWhen(value: unknown): Task['when'] {
  if (value === null || value === undefined || value === '') return null
  if (typeof value !== 'string') return null
  const text = value.trim().toLowerCase()
  if (text === 'someday') return 'someday'
  if (text === 'today') return dayKey()
  if (text === 'tomorrow') return dayKey(new Date(Date.now() + 86_400_000))
  if (text === 'yesterday') return dayKey(new Date(Date.now() - 86_400_000))
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text
  const parsed = Date.parse(text)
  return Number.isNaN(parsed) ? null : dayKey(new Date(parsed))
}

function resolveDate(value: unknown): string | null {
  const key = resolveWhen(value)
  return key === 'someday' ? null : key
}

function resolveStage(value: unknown): Task['stage'] | null {
  return value === 'inbox' || value === 'todo' || value === 'doing' || value === 'done'
    ? value
    : null
}

function resolvePriority(value: unknown): Priority | null {
  const n = typeof value === 'string' ? Number(value) : value
  return n === 0 || n === 1 || n === 2 || n === 3 ? (n as Priority) : null
}

const TASK_VIEWS = new Set(['inbox', 'today', 'upcoming', 'anytime', 'someday', 'logbook'])

function isOpen(task: Task): boolean {
  return task.status === 'open' && !task.deletedAt
}

function taskIsToday(task: Task): boolean {
  const today = dayKey()
  if (!isOpen(task)) return false
  if (task.when === 'someday') return false
  if (typeof task.when === 'string' && task.when <= today) return true
  return Boolean(task.deadline && task.deadline <= today)
}

/** Shape a task for the wire: readable, but with everything an agent needs. */
function presentTask(library: Library, task: Task) {
  const project = task.projectId
    ? library.projects.find((item) => item.id === task.projectId && !item.deletedAt)
    : undefined
  const tags = task.tagIds
    .map((id) => library.tags.find((tag) => tag.id === id && !tag.deletedAt))
    .filter((tag): tag is NonNullable<typeof tag> => Boolean(tag))
    .map((tag) => tag.title)

  return {
    id: task.id,
    title: task.title,
    notes: task.notes,
    status: task.status,
    stage: task.stage,
    pinned: task.pinned,
    reviewAt: task.reviewAt,
    sourceTaskId: task.sourceTaskId,
    sourceMemoId: task.sourceMemoId,
    project: project ? project.title : null,
    projectId: task.projectId,
    projectKey: project ? projectRef(project) : null,
    uri: taskUri(project ?? null, task.id),
    area: project?.areaId
      ? (library.areas.find((area) => area.id === project.areaId && !area.deletedAt)?.title ?? null)
      : null,
    tags,
    when: task.when,
    deadline: task.deadline,
    priority: task.priority,
    checklist: task.checklist,
    repeat: task.repeat,
    commit: task.commit,
    machine: task.machine,
    model: task.model,
    memoCount: library.memos.filter((memo) => memo.taskId === task.id && !memo.deletedAt).length,
    createdAt: task.createdAt,
    updatedAt: task.updatedAt,
    completedAt: task.completedAt,
  }
}

function text(value: unknown) {
  return { content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }] }
}

/* ── Stage 20 — ChatRoom blackboard mirror ───────────────────────────────── */

function presentRoom(library: Library, room: RoomBoard) {
  return {
    id: room.id,
    title: room.title,
    source: room.source,
    topicCount: library.roomTopics.filter((topic) => topic.roomId === room.id && !topic.deletedAt).length,
    postCount: library.roomPosts.filter((post) => post.roomId === room.id && !post.deletedAt).length,
    createdAt: room.createdAt,
    updatedAt: room.updatedAt,
  }
}

function presentRoomTopic(library: Library, topic: RoomTopic) {
  return {
    id: topic.id,
    roomId: topic.roomId,
    title: topic.title,
    kind: topic.kind,
    status: topic.status,
    tags: topic.tags,
    createdBy: topic.createdBy,
    postCount: library.roomPosts.filter((post) => post.topicId === topic.id && !post.deletedAt).length,
    createdAt: topic.createdAt,
    updatedAt: topic.updatedAt,
  }
}

function presentRoomAgentCard(card: RoomAgentCard) {
  return {
    id: card.id,
    roomId: card.roomId,
    name: card.name,
    url: card.url,
    description: card.description,
    agentId: card.agentId,
    skillId: card.skillId,
    timeoutMs: card.timeoutMs,
    provider: card.provider,
    billing: card.billing,
    enabled: card.enabled,
    createdAt: card.createdAt,
    updatedAt: card.updatedAt,
  }
}

function presentRoomPost(post: RoomPost) {
  return {
    id: post.id,
    topicId: post.topicId,
    authorId: post.authorId,
    authorName: post.authorName,
    role: post.role,
    kind: post.kind,
    body: post.body,
    model: post.model,
    provider: post.provider,
    billing: post.billing,
    durationMs: post.durationMs,
    via: post.via,
    error: post.error,
    createdAt: post.createdAt,
  }
}

const TOOLS = [
  ...blackboardTools(),
  {
    name: 'list_tasks',
    title: 'List to-dos',
    description:
      'List to-dos. Filter by view (inbox/today/upcoming/anytime/someday/logbook), kanban stage, project, tag or a text query.',
    inputSchema: {
      type: 'object',
      properties: {
        view: { type: 'string', enum: [...TASK_VIEWS] },
        stage: { type: 'string', enum: ['inbox', 'todo', 'doing', 'done'] },
        status: { type: 'string', enum: ['open', 'completed', 'canceled', 'all'] },
        project: { type: 'string', description: 'Project title or id' },
        tag: { type: 'string', description: 'Tag title (with or without #)' },
        query: { type: 'string', description: 'Substring of the title, notes or checklist' },
        limit: { type: 'number', description: 'Default 50, max 200' },
      },
    },
  },
  {
    name: 'get_task',
    title: 'Get a to-do',
    description: 'Read one to-do in full, including notes, checklist and repeat rule.',
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
  },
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
  {
    name: 'create_task',
    title: 'Create a to-do',
    description:
      'Create a to-do. `when` accepts today/tomorrow/someday/YYYY-MM-DD. `project` and `tags` accept titles (new tags are created). `commit`, `machine` and `model` record what the work landed in — the Git tab matches a to-do to a commit by prefix.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        notes: { type: 'string' },
        when: { type: 'string' },
        deadline: { type: 'string' },
        priority: { type: 'number', enum: [0, 1, 2, 3] },
        project: { type: 'string', description: 'Project title, key or tiny-todo:// link' },
        projectId: { type: 'string' },
        tags: { type: 'array', items: { type: 'string' } },
        stage: { type: 'string', enum: ['inbox', 'todo', 'doing', 'done'] },
        pinned: { type: 'boolean', description: 'sort above the rest of its list / board column' },
        review: {
          type: 'boolean',
          description: 'hand the work in for review (keeps it in Doing, lower half of the board)',
        },
        sourceTaskId: {
          type: 'string',
          description: 'the research to-do this one came out of (Stage 30 follow-up)',
        },
        sourceMemoId: {
          type: 'string',
          description: 'the memo the follow-up was drafted from (one memo → one follow-up)',
        },
        commit: { type: 'string', description: 'git sha the work landed in (short is fine)' },
        machine: { type: 'string', description: 'machine that did the work' },
        model: { type: 'string', description: 'model that did the work' },
      },
      required: ['title'],
    },
  },
  {
    name: 'update_task',
    title: 'Update a to-do',
    description:
      'Update fields of a to-do. Pass `project: null` to move it to Inbox, `when: null` to clear the schedule. Setting stage=done completes it. `commit`/`machine`/`model` record where the work landed (empty string clears one).',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        title: { type: 'string' },
        notes: { type: 'string' },
        when: { type: ['string', 'null'] },
        deadline: { type: ['string', 'null'] },
        priority: { type: 'number', enum: [0, 1, 2, 3] },
        project: { type: ['string', 'null'] },
        projectId: { type: ['string', 'null'] },
        tags: { type: 'array', items: { type: 'string' } },
        stage: { type: 'string', enum: ['inbox', 'todo', 'doing', 'done'] },
        commit: { type: ['string', 'null'] },
        machine: { type: ['string', 'null'] },
        model: { type: ['string', 'null'] },
      },
      required: ['id'],
    },
  },
  {
    name: 'complete_task',
    title: 'Complete or reopen a to-do',
    description: 'Mark a to-do complete (moves it to the Done column) or reopen it.',
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string' }, completed: { type: 'boolean' } },
      required: ['id'],
    },
  },
  {
    name: 'move_task',
    title: 'Move a card',
    description: 'Move a to-do to another kanban column: inbox, todo, doing or done.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        stage: { type: 'string', enum: ['inbox', 'todo', 'doing', 'done'] },
      },
      required: ['id', 'stage'],
    },
  },
  {
    name: 'delete_task',
    title: 'Delete a to-do',
    description: 'Soft-delete a to-do (it is tombstoned, so other devices delete it too).',
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
  },
  {
    name: 'list_projects',
    title: 'List projects',
    description: 'List projects with their area and open to-do counts.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'create_project',
    title: 'Create a project',
    description:
      'Create a project, optionally inside an area. `key` is the stable handle used by tiny-todo://projects/<key>/tasks links (slugged from the title when omitted).',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        key: { type: 'string' },
        notes: { type: 'string' },
        area: { type: 'string' },
        color: { type: 'string' },
        suspendAfterDays: {
          type: 'number',
          description:
            'Stage 28 — put the project to sleep after this many days without a commit (0 or omit = never).',
        },
        repo: {
          type: 'object',
          description:
            'Git repository for this project, so its git tree can be drawn. A plain string is also accepted (a path or a git URL).',
          properties: {
            kind: { type: 'string', enum: ['local', 'remote'] },
            target: { type: 'string', description: 'absolute folder path, or a git URL' },
          },
          required: ['target'],
        },
      },
      required: ['title'],
    },
  },
  {
    name: 'ensure_project',
    title: 'Reserve a project key',
    description:
      'Idempotent project link used when initialising a code project: matches a project by key, id or title, assigns the key if it was missing, and creates the project only when nothing matches. Returns the project and its tiny-todo:// URI.',
    inputSchema: {
      type: 'object',
      properties: {
        key: { type: 'string', description: 'e.g. "tiny-todo"; slugged before use' },
        title: { type: 'string' },
        notes: { type: 'string' },
        area: { type: 'string' },
        color: { type: 'string' },
        suspendAfterDays: {
          type: 'number',
          description:
            'Stage 28 — put the project to sleep after this many days without a commit (0 or omit = leave as is).',
        },
        repo: {
          type: 'object',
          description: 'Git repository for this project (local folder or remote URL).',
          properties: {
            kind: { type: 'string', enum: ['local', 'remote'] },
            target: { type: 'string' },
          },
          required: ['target'],
        },
      },
      required: ['key'],
    },
  },
  {
    name: 'seat_send',
    title: 'Send a prompt to an agent seat',
    description:
      'Hand a prompt to the real CLI agent this app drives (pi or opencode) in the project folder, and return its answer. The agent keeps its own system prompt, tools and session, so a second call continues the same conversation.',
    inputSchema: {
      type: 'object',
      properties: {
        seat: { type: 'string', enum: ['pi', 'opencode'] },
        project: { type: 'string', description: 'project key / id / tiny-todo:// link (its folder is the cwd)' },
        path: { type: 'string', description: 'absolute folder instead of a project' },
        text: { type: 'string', description: 'the prompt' },
        approve: {
          type: 'boolean',
          description:
            'allow gated tools (bash/edit/write) without asking a human — off by default, and the gate denies them',
        },
      },
      required: ['seat', 'text'],
    },
  },
  {
    name: 'scan_projects',
    title: 'Scan project folders',
    description:
      'Walk the folders configured in Settings → Project folders (or the `roots` you pass) for `.ProjectTask/project.json`, and adopt what is found into the board: new folders become projects, known ones refresh their title/notes/color/repo. Returns created/updated plus the folders that only have `.git` and need a `.ProjectTask/project.json`.',
    inputSchema: {
      type: 'object',
      properties: {
        roots: {
          type: 'array',
          items: { type: 'string' },
          description: 'absolute folders to walk; omit to use the configured roots',
        },
        dryRun: { type: 'boolean', description: 'report what would change, write nothing' },
      },
    },
  },
  {
    name: 'write_project_file',
    title: 'Write .ProjectTask/project.json',
    description:
      'Write the hidden project file into a folder, so the folder describes itself and another machine can adopt it. Takes a project (key or id) or a folder path plus the fields to write.',
    inputSchema: {
      type: 'object',
      properties: {
        project: { type: 'string', description: 'project key, id or tiny-todo:// link' },
        path: { type: 'string', description: 'absolute folder path; defaults to the project repo' },
        key: { type: 'string', description: 'key to write when the folder is not a project yet' },
        title: { type: 'string' },
        notes: { type: 'string' },
        color: { type: 'string' },
      },
    },
  },
  {
    name: 'list_agents',
    title: 'List configured agents',
    description:
      'The agent roster from the Agent Academy: role, task type, bound model, MCP servers it may call, and whether the binding is callable (code + hint when it is not).',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'provider_status',
    title: 'Provider key status',
    description:
      'Configured providers with their OpenAI-compatible endpoint and whether an API key for them exists on this machine. Keys themselves are never returned.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'test_agent',
    title: 'Test an agent binding',
    description:
      'Send one tiny completion through the agent\'s model, using its provider key from .env. Proves endpoint + key + model id together, without spending on a real task.',
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string', description: 'agent id from list_agents' } },
      required: ['id'],
    },
  },
  {
    name: 'dispatch_agent',
    title: 'Dispatch work to agents',
    description:
      'Run one or more configured agents on a prompt, in parallel. Select by `agentIds`, or by `role` / `taskType` (e.g. role=worker for the two heterogeneous workers). Bindings are validated first: a paid model is refused for coding/test, a missing model or key is reported on the run instead of silently failing.',
    inputSchema: {
      type: 'object',
      properties: {
        prompt: { type: 'string', description: 'What the agents should do' },
        agentIds: { type: 'array', items: { type: 'string' } },
        role: { type: 'string', description: 'worker | coding-reviewer | fusion | orchestrator …' },
        taskType: { type: 'string' },
        taskId: { type: 'string', description: 'to-do whose context is handed to the agents' },
        projectId: { type: 'string' },
      },
      required: ['prompt'],
    },
  },
  {
    name: 'list_runs',
    title: 'List agent runs',
    description: 'Dispatch history: agent, model, status, duration, error code and output.',
    inputSchema: {
      type: 'object',
      properties: {
        agentId: { type: 'string' },
        taskId: { type: 'string' },
        limit: { type: 'number' },
      },
    },
  },
  {
    name: 'get_run',
    title: 'Read one agent run',
    description: 'Full prompt, output and error of a single run.',
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string' } },
      required: ['id'],
    },
  },
  {
    name: 'list_mcp_servers',
    title: 'List MCP servers',
    description:
      'Global MCP servers agents may call (the app\'s own server plus any added by hand), with transport, endpoint and the token variable name.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'delete_project',
    title: 'Delete a project',
    description: 'Soft-delete a project; its to-dos move back to the Inbox column.',
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
  },
  {
    name: 'delete_tag',
    title: 'Delete a tag',
    description: 'Soft-delete a tag and remove it from every to-do.',
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
  },
  {
    name: 'list_tags',
    title: 'List tags',
    description: 'List tags and how many open to-dos carry each.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'board',
    title: 'Read the board',
    description: 'The four kanban columns (inbox, todo, doing, done) with their cards.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'list_memos',
    title: 'List memos',
    description:
      'List markdown memos attached to to-dos. Filter by task (id or tiny-todo:// link), project, or a text query.',
    inputSchema: {
      type: 'object',
      properties: {
        task: { type: 'string', description: 'To-do id or tiny-todo:// link' },
        project: { type: 'string', description: 'Project title, key or link' },
        query: { type: 'string' },
        limit: { type: 'number', description: 'Default 50, max 200' },
      },
    },
  },
  {
    name: 'get_memo',
    title: 'Get a memo',
    description: 'Read one memo in full: markdown body, attached to-do and URI.',
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
  },
  {
    name: 'create_memo',
    title: 'Create a memo',
    description:
      'Create a markdown memo attached to a to-do (`task` accepts an id or tiny-todo:// link). Returns the memo and its tiny-todo://memos/<id> URI.',
    inputSchema: {
      type: 'object',
      properties: {
        task: { type: 'string' },
        title: { type: 'string' },
        body: { type: 'string', description: 'Markdown source' },
        pinned: { type: 'boolean' },
      },
      required: ['task'],
    },
  },
  {
    name: 'update_memo',
    title: 'Update a memo',
    description:
      'Patch a memo. `task: null` detaches it; `pinned` toggles pinning; `title`/`body` replace content.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        task: { type: ['string', 'null'] },
        title: { type: 'string' },
        body: { type: 'string' },
        pinned: { type: 'boolean' },
      },
      required: ['id'],
    },
  },
  {
    name: 'delete_memo',
    title: 'Delete a memo',
    description: 'Soft-delete a memo (tombstoned so other devices delete it too).',
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
  },
  {
    name: 'chat_list',
    title: 'Read a conversation',
    description:
      'Read an agent conversation, oldest message first. Pass `task` (id or tiny-todo:// link) for a to-do thread, or `project` for a project-level thread.',
    inputSchema: {
      type: 'object',
      properties: {
        task: { type: 'string', description: 'To-do id or tiny-todo:// link' },
        project: { type: 'string', description: 'Project title, key or link' },
        limit: { type: 'number', description: 'Default 50, max 200' },
      },
    },
  },
  {
    name: 'chat_post',
    title: 'Post to a conversation',
    description:
      'Append a message to a to-do or project conversation. Defaults to sender "agent"; pass sender "user" to write as the user.',
    inputSchema: {
      type: 'object',
      properties: {
        task: { type: 'string', description: 'To-do id or tiny-todo:// link' },
        project: { type: 'string', description: 'Project title, key or link (when no task)' },
        content: { type: 'string' },
        sender: { type: 'string', enum: ['user', 'agent'] },
        agentId: { type: 'string', description: 'Which agent is speaking (optional)' },
      },
      required: ['content'],
    },
  },
  {
    name: 'list_skills',
    title: 'List skills',
    description:
      'Search the SKILL-ROUTE catalog (skills on this machine, grouped by category). Filter by project to see only the skills attached to it. Each skill has a stable id usable with add_skill_to_project / get_skill.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Substring of name, description, path or headings' },
        category: { type: 'string', description: 'Category id, e.g. frontend, data-science, other' },
        project: { type: 'string', description: 'Only skills attached to this project (title, key or link)' },
        limit: { type: 'number', description: 'Default 30, max 200' },
      },
    },
  },
  {
    name: 'get_skill',
    title: 'Get a skill',
    description:
      'Read one catalog skill in full metadata: description, category, headings, path, hash and the projects it is attached to.',
    inputSchema: {
      type: 'object',
      properties: { skill: { type: 'string', description: 'Skill id or name' } },
      required: ['skill'],
    },
  },
  {
    name: 'add_skill_to_project',
    title: 'Attach a skill to a project',
    description:
      'Attach a catalog skill to a project (idempotent). `skill` accepts a skill id or an exact name; `project` accepts a title, key or tiny-todo:// link.',
    inputSchema: {
      type: 'object',
      properties: {
        skill: { type: 'string' },
        project: { type: 'string' },
        note: { type: 'string', description: 'Why this project uses the skill' },
      },
      required: ['skill', 'project'],
    },
  },
  {
    name: 'remove_skill_from_project',
    title: 'Detach a skill from a project',
    description: 'Remove a skill → project attachment (soft-delete, synced as a tombstone).',
    inputSchema: {
      type: 'object',
      properties: { skill: { type: 'string' }, project: { type: 'string' } },
      required: ['skill', 'project'],
    },
  },
  {
    name: 'list_links',
    title: 'List saved web links',
    description:
      'The dock’s link shelf (Stage 6): dev web links grouped by category. Filter by category or a text query; `url` is what opens in an app window.',
    inputSchema: {
      type: 'object',
      properties: {
        category: { type: 'string', description: 'Category title or id' },
        query: { type: 'string', description: 'Substring of title, URL, notes or host' },
        limit: { type: 'number', description: 'Default 50, max 200' },
      },
    },
  },
  {
    name: 'add_link',
    title: 'Save a web link',
    description:
      'Add a link to the shelf. `url` is normalized to https:// when the scheme is missing; a missing title is derived from the URL. `category` takes a title or id (created when unknown).',
    inputSchema: {
      type: 'object',
      properties: {
        url: { type: 'string' },
        title: { type: 'string' },
        category: { type: 'string', description: 'Category title or id; omitted = uncategorized' },
        notes: { type: 'string' },
        pinned: { type: 'boolean' },
        accessMode: {
          type: 'string',
          enum: ['human-only', 'mcp-proxy', 'api-endpoint'],
          description: 'How agents may read it (default mcp-proxy)',
        },
      },
      required: ['url'],
    },
  },
  {
    name: 'delete_link',
    title: 'Delete a saved link',
    description: 'Soft-delete a shelf link by id, URL or title.',
    inputSchema: {
      type: 'object',
      properties: { link: { type: 'string', description: 'Link id, URL or title' } },
      required: ['link'],
    },
  },
  {
    name: 'fetch_link_content',
    title: 'Read a saved link',
    description:
      'Fetch a shelf link and return clean text instead of HTML: docs pages come back as markdown (headings, lists, code, links), `api-endpoint` links verbatim. Bounded to ~40k characters and 10s. Refuses `human-only` links — respect that.',
    inputSchema: {
      type: 'object',
      properties: {
        link: { type: 'string', description: 'Link id, URL or title' },
        maxChars: { type: 'number', description: 'Trim the text to this many characters (default/max 40000)' },
      },
      required: ['link'],
    },
  },
]

function findProject(library: Library, ref: string) {
  const raw = ref.trim()
  const link = parseTodoUri(raw)
  const needle = (link?.project ?? raw).toLowerCase()
  if (!needle) return undefined
  return (
    library.projects.find((project) => project.id === needle && !project.deletedAt) ??
    library.projects.find((project) => !project.deletedAt && project.key === needle) ??
    library.projects.find(
      (project) => !project.deletedAt && project.title.toLowerCase() === needle,
    ) ??
    library.projects.find(
      (project) => !project.deletedAt && project.title.toLowerCase().startsWith(needle),
    )
  )
}

function findLink(library: Library, ref: string) {
  const raw = ref.trim()
  const needle = raw.toLowerCase()
  const bare = (url: string) => url.toLowerCase().replace(/^https?:\/\//, '').replace(/\/$/, '')
  const live = library.links.filter((link) => !link.deletedAt)
  const withoutScheme = bare(needle)
  return (
    live.find((link) => link.id === raw) ??
    live.find((link) => link.url.toLowerCase() === needle) ??
    live.find((link) => bare(link.url) === withoutScheme) ??
    live.find((link) => link.title.toLowerCase() === needle) ??
    live.find((link) => link.title.toLowerCase().includes(needle))
  )
}

function findLinkCategory(library: Library, ref: string) {
  const needle = ref.trim().toLowerCase()
  if (!needle) return undefined
  return (
    library.linkCategories.find((category) => category.id === ref && !category.deletedAt) ??
    library.linkCategories.find(
      (category) => !category.deletedAt && category.title.toLowerCase() === needle,
    )
  )
}

/** `example.com/x` → `https://example.com/x`; anything not http(s) → ''. */
function normalizeLinkUrl(input: string): string {
  const text = input.trim()
  if (!text) return ''
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`
  try {
    const url = new URL(withScheme)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.toString() : ''
  } catch {
    return ''
  }
}

function presentLink(library: Library, link: WebLink) {
  const category = link.categoryId
    ? library.linkCategories.find((item) => item.id === link.categoryId && !item.deletedAt)
    : undefined
  let host = link.url
  try {
    host = new URL(link.url).host.replace(/^www\./, '')
  } catch {
    // keep the raw url
  }
  return {
    id: link.id,
    title: link.title,
    url: link.url,
    domain: host,
    host,
    favicon: `https://icons.duckduckgo.com/ip3/${encodeURIComponent(host)}.ico`,
    notes: link.notes,
    accessMode: link.accessMode,
    pinned: link.pinned,
    category: category ? { id: category.id, title: category.title } : null,
    createdAt: link.createdAt,
    updatedAt: link.updatedAt,
  }
}

/** A git URL rather than a folder — the discriminator for a repo target. */
function looksRemote(target: string): boolean {
  return /^(https?|git|ssh):\/\//i.test(target) || /^[^\s/]+@[^\s:]+:/.test(target)
}

/**
 * `repo` tool argument → `RepoRef | null`; `undefined` means “argument absent”.
 * Accepts `{ kind, target }`, a bare string, or `{ path | url }`.
 */
function parseRepoArg(value: unknown): RepoRef | null | undefined {
  if (value === undefined) return undefined
  if (value === null) return null
  if (typeof value === 'string') {
    const target = value.trim()
    return target ? { kind: looksRemote(target) ? 'remote' : 'local', target } : null
  }
  if (typeof value !== 'object') return undefined
  const record = value as Record<string, unknown>
  const target = String(record.target ?? record.path ?? record.url ?? '').trim()
  if (!target) return null
  const declared = record.kind === 'remote' || record.kind === 'local' ? record.kind : null
  return { kind: declared ?? (record.url || looksRemote(target) ? 'remote' : 'local'), target }
}

function presentProject(library: Library, project: Project) {
  return {
    id: project.id,
    key: projectRef(project),
    title: project.title,
    notes: project.notes,
    repo: project.repo ?? null,
    area: project.areaId
      ? (library.areas.find((area) => area.id === project.areaId && !area.deletedAt)?.title ?? null)
      : null,
    color: project.color,
    uri: projectUri(project),
    openTasks: library.tasks.filter((task) => task.projectId === project.id && isOpen(task))
      .length,
  }
}

function findArea(library: Library, ref: string) {
  const needle = ref.trim().toLowerCase()
  return (
    library.areas.find((area) => area.id === ref && !area.deletedAt) ??
    library.areas.find((area) => !area.deletedAt && area.title.toLowerCase() === needle) ??
    library.areas.find((area) => !area.deletedAt && area.title.toLowerCase().startsWith(needle))
  )
}

function findTask(library: Library, id: string) {
  return library.tasks.find((task) => task.id === id)
}

function findTaskRef(library: Library, ref: string): Task | undefined {
  const link = parseTodoUri(ref)
  const id = link?.taskId ?? ref.trim()
  return library.tasks.find((task) => task.id === id && !task.deletedAt)
}

function findMemo(library: Library, ref: string): Memo | undefined {
  const id = parseTodoUri(ref)?.memoId ?? ref.trim()
  return library.memos.find((memo) => memo.id === id && !memo.deletedAt)
}

function presentMemo(library: Library, memo: Memo) {
  const task = memo.taskId
    ? library.tasks.find((item) => item.id === memo.taskId && !item.deletedAt)
    : undefined
  const project = task?.projectId
    ? library.projects.find((item) => item.id === task.projectId && !item.deletedAt)
    : undefined
  return {
    id: memo.id,
    title: memo.title,
    body: memo.body,
    pinned: memo.pinned,
    taskId: memo.taskId,
    taskTitle: task ? task.title : null,
    projectKey: project ? projectRef(project) : null,
    uri: memoUri(memo.id),
    createdAt: memo.createdAt,
    updatedAt: memo.updatedAt,
  }
}

function presentChatMessage(library: Library, message: ChatMessage) {
  const task = message.taskId
    ? library.tasks.find((item) => item.id === message.taskId && !item.deletedAt)
    : undefined
  const projectId = message.projectId ?? task?.projectId ?? null
  const project = projectId
    ? library.projects.find((item) => item.id === projectId && !item.deletedAt)
    : undefined
  return {
    id: message.id,
    taskId: message.taskId,
    taskTitle: task ? task.title : null,
    projectId,
    projectKey: project ? projectRef(project) : null,
    sender: message.sender,
    content: message.content,
    agentId: message.agentId,
    agentName: message.agentName,
    action: message.action,
    meta: message.meta,
    createdAt: message.createdAt,
    updatedAt: message.updatedAt,
  }
}

/** ```action … ``` block an agent may append to ask the app to do something. */
const ACTION_BLOCK = /```action\s*([\s\S]*?)```/i

export function splitChatAction(output: string): { text: string; action: ChatAction | null } {
  const match = output.match(ACTION_BLOCK)
  if (!match) return { text: output.trim(), action: null }
  const text = output.replace(match[0], '').trim()
  try {
    const parsed = JSON.parse(match[1]) as { type?: unknown; payload?: unknown }
    if (typeof parsed.type !== 'string') return { text, action: null }
    return {
      text,
      action: {
        type: parsed.type as ChatAction['type'],
        payload: parsed.payload && typeof parsed.payload === 'object' ? (parsed.payload as Record<string, unknown>) : {},
      },
    }
  } catch {
    return { text, action: null }
  }
}

interface DispatchRunLike {
  id?: string
  agentId?: string
  agentName?: string
  modelId?: string
  status?: string
  errorCode?: string | null
  error?: string
  output?: string
  finishedAt?: string | null
}

const CHAT_CONTEXT_MESSAGES = 20
const CHAT_CONTEXT_MEMOS = 6

function buildChatPrompt(
  library: Library,
  scope: { task?: Task; project?: Project },
  text: string,
): string {
  const task = scope.task
  const project = scope.project
  const memos = task
    ? library.memos
        .filter((memo) => memo.taskId === task.id && !memo.deletedAt)
        .sort((a, b) => Number(b.pinned) - Number(a.pinned) || a.order - b.order)
        .slice(0, CHAT_CONTEXT_MEMOS)
    : []
  const recent = library.chatMessages
    .filter((message) =>
      task
        ? message.taskId === task.id
        : !message.taskId && message.projectId === project?.id,
    )
    .filter((message) => !message.deletedAt)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .slice(-CHAT_CONTEXT_MESSAGES)
  const openTasks = project
    ? library.tasks
        .filter((item) => item.projectId === project.id && !item.deletedAt && item.status === 'open')
        .sort((a, b) => a.order - b.order)
        .slice(0, 30)
    : []

  const lines = [
    task
      ? '你在 Todo 应用里，正在和用户讨论下面这条待办。只回答用户的最新消息，不要复述上下文。'
      : '你在 Todo 应用里，正在和用户讨论下面这个项目。只回答用户的最新消息，不要复述上下文。',
    '',
    task ? `待办：${task.title}` : `项目：${project?.title ?? ''}`,
    project ? `项目：${project.title}` : `项目：收件箱`,
    task ? `状态：${task.status === 'open' ? task.stage : task.status}` : '',
    task?.when ? `时间：${task.when}` : '',
    task?.deadline ? `截止：${task.deadline}` : '',
    task?.notes ? `备注：${task.notes}` : '',
    !task && project?.notes ? `项目备注：${project.notes}` : '',
    !task && openTasks.length
      ? `待办（${openTasks.length}）：\n${openTasks.map((item) => `- [${item.stage}] ${item.title}`).join('\n')}`
      : '',
    memos.length ? `相关备忘录：\n${memos.map((memo) => `- ${memo.title || '未命名'}：${memo.body.slice(0, 600)}`).join('\n')}` : '',
    recent.length
      ? `最近对话：\n${recent
          .map((message) => `${message.sender === 'user' ? '用户' : message.agentName || 'Agent'}：${message.content}`)
          .join('\n')}`
      : '',
    '',
    `用户最新消息：${text}`,
    '',
    '如果需要应用替你执行动作，在回复最后附加一个 action 代码块，例如：',
    '```action',
    '{"type":"complete_task","payload":{}}',
    '```',
    '可用 type：complete_task / update_status(payload.stage) / add_memo(payload.title, body) / create_subtask(payload.title)。',
  ]
  return lines.filter((line) => line !== '').join('\n')
}

export interface ChatSendParams {
  taskId?: string
  projectId?: string
  text: string
  agentIds?: string[]
}

export interface ChatSendResult {
  replies: ChatMessage[]
  skipped: { agentId: string; errorCode: string }[]
}

/**
 * Stage 2: turn one chat message into agent replies.
 *
 * Shared by the browser endpoint (`POST /api/chat/send`) and the desktop API
 * (`chat:send`), so both paths assemble the same context and write through the
 * same merge queue.
 */
export async function sendChatToAgents(input: {
  store: Pick<McpStore, 'read' | 'write'>
  dispatch: NonNullable<McpOptions['dispatch']>
  taskId?: string
  projectId?: string
  text: string
  agentIds?: string[]
}): Promise<ChatSendResult> {
  const library = await input.store.read()
  const task = input.taskId ? findTaskRef(library, input.taskId) : undefined
  if (input.taskId && !task) throw new Error(`No to-do matching “${input.taskId}”`)
  const project = task?.projectId
    ? library.projects.find((item) => item.id === task.projectId && !item.deletedAt)
    : input.projectId
      ? findProject(library, input.projectId)
      : undefined
  if (!task && !project) throw new Error(`No project matching “${input.projectId ?? ''}”`)
  const text = input.text.trim()
  if (!text) throw new Error('text is required')

  const agentIds = (input.agentIds ?? []).filter((id) => typeof id === 'string' && id.length > 0)
  const prompt = buildChatPrompt(library, { task, project }, text)
  const result = await input.dispatch({
    agentIds: agentIds.length ? agentIds : undefined,
    prompt,
    taskId: task?.id ?? null,
    projectId: project?.id ?? null,
  })

  const stamp = nowIso()
  const replies: ChatMessage[] = ((result.runs ?? []) as DispatchRunLike[]).map((run) => {
    const ok = run.status === 'ok'
    const parsed = ok ? splitChatAction(run.output ?? '') : { text: '', action: null }
    const content = ok ? parsed.text || '（Agent 没有返回文字）' : run.error || run.errorCode || 'Agent 执行失败'
    return {
      id: createId('chat'),
      taskId: task?.id ?? null,
      projectId: project?.id ?? null,
      sender: 'agent',
      content,
      agentId: run.agentId ?? null,
      agentName: run.agentName ?? '',
      action: parsed.action,
      meta: {
        runId: run.id,
        modelId: run.modelId,
        errorCode: ok ? undefined : run.errorCode ?? 'INTERNAL',
      },
      createdAt: run.finishedAt ?? stamp,
      updatedAt: run.finishedAt ?? stamp,
      deletedAt: null,
    }
  })

  if (!replies.length) {
    return { replies: [], skipped: result.skipped ?? [] }
  }
  const next = await input.store.write((current) => ({
    ...current,
    chatMessages: [...current.chatMessages, ...replies],
  }))
  return {
    replies: replies.map((reply) => next.chatMessages.find((item) => item.id === reply.id) ?? reply),
    skipped: result.skipped ?? [],
  }
}

function presentSkill(library: Library, skill: SkillEntry) {
  const links = library.skillLinks.filter((link) => !link.deletedAt && link.skillId === skill.id)
  const projects = links
    .map((link) => library.projects.find((project) => project.id === link.projectId && !project.deletedAt))
    .filter((project): project is Project => Boolean(project))
    .map((project) => ({ title: project.title, key: projectRef(project) }))
  return {
    id: skill.id,
    name: skill.name,
    description: skill.description,
    category: skill.categoryId,
    categoryLabel: skill.categoryLabel,
    classification: skill.source,
    headings: skill.headings,
    path: skill.path,
    relDir: skill.relDir,
    root: skill.rootId,
    bytes: skill.bytes,
    mtime: skill.mtime,
    hash: skill.hash,
    copies: skill.copyCount,
    projects,
    uri: skillUri(skill.id),
  }
}

function findSkill(catalog: SkillCatalog | null, ref: string): SkillEntry | undefined {
  const needle = ref.trim().toLowerCase()
  if (!catalog || !needle) return undefined
  return (
    catalog.skills.find((skill) => skill.id === needle) ??
    catalog.skills.find((skill) => skill.name.toLowerCase() === needle) ??
    catalog.skills.find((skill) => skill.relDir.toLowerCase() === needle)
  )
}

/** Ensure tags exist; returns the ids for the given titles. */
function ensureTags(library: Library, titles: string[], stamp: string) {
  const ids: string[] = []
  for (const raw of titles) {
    const title = raw.trim().replace(/^#/, '')
    if (!title) continue
    // Stage 30: match the way the UI does — emoji and case aside — so asking for
    // “Research” reuses the 💻 Research preset instead of inventing a twin.
    const key = tagKey(title)
    const existing =
      library.tags.find((tag) => !tag.deletedAt && tag.title.toLowerCase() === title.toLowerCase()) ??
      library.tags.find((tag) => !tag.deletedAt && tagKey(tag.title) === key)
    if (existing) {
      ids.push(existing.id)
      continue
    }
    const tag = {
      id: createId('tag'),
      title,
      color: '#30b0c7',
      preset: null,
      order: Date.now(),
      createdAt: stamp,
      updatedAt: stamp,
      deletedAt: null,
    }
    library.tags = [...library.tags, tag]
    ids.push(tag.id)
  }
  return ids
}

function applyStage(task: Task, stage: Task['stage'], stamp: string) {
  task.stage = stage
  if (stage === 'done') {
    task.status = 'completed'
    task.completedAt = task.completedAt ?? stamp
  } else {
    task.status = 'open'
    task.completedAt = null
    if (stage === 'inbox') {
      task.projectId = null
      task.when = null
    }
  }
  task.updatedAt = stamp
}

export interface McpServerHandle {
  port: number
  url: string
  sseUrl: string
  close(): Promise<void>
}

export function createMcpServer(options: McpOptions): { start(): Promise<McpServerHandle> } {
  const { store, token, apiToken, version } = options
  const log = options.onLog ?? (() => {})
  const sessions = new Map<string, ReadableStreamDefaultController<Uint8Array>>()
  /** Stage 3: web pages subscribed to chat changes (SSE), one controller each. */
  const chatClients = new Set<ReadableStreamDefaultController<Uint8Array>>()
  const encoder = new TextEncoder()

  function broadcastChat(payload: unknown) {
    const data = JSON.stringify(payload)
    for (const controller of chatClients) send(controller, 'chat', data)
  }

  const authorize = (request: Request): boolean => {
    const header = request.headers.get('authorization') ?? ''
    if (header === `Bearer ${token}`) return true
    const url = new URL(request.url)
    return url.searchParams.get('token') === token
  }

  function send(controller: ReadableStreamDefaultController<Uint8Array>, event: string, data: string) {
    try {
      controller.enqueue(encoder.encode(`event: ${event}\ndata: ${data}\n\n`))
    } catch {
      // the stream is gone; the session will be cleaned up on close
    }
  }

  async function callTool(name: string, args: Json): Promise<Json> {
    const library = await store.read()
    const stamp = nowIso()

    // Stage 18：黑板与模型能力不读写 library，交给独立 handler。
    if (
      name.startsWith('blackboard_') ||
      name.startsWith('model_') ||
      name.startsWith('sync_')
    ) {
      if (!options.blackboard) throw new RpcToolError('Blackboard is not available')
      const result = await options.blackboard(name, args)
      options.onActivity?.({ tool: name, at: stamp })
      return text(result)
    }

    switch (name) {
      case 'list_tasks': {
        const view = typeof args.view === 'string' ? args.view : null
        const stage = resolveStage(args.stage)
        const status = typeof args.status === 'string' ? args.status : 'open'
        const query = typeof args.query === 'string' ? args.query.trim().toLowerCase() : ''
        const limit = Math.min(Math.max(Number(args.limit) || 50, 1), 200)
        const project =
          typeof args.project === 'string' ? findProject(library, args.project) : undefined
        const tagTitle =
          typeof args.tag === 'string' ? args.tag.trim().replace(/^#/, '').toLowerCase() : null

        let tasks = library.tasks.filter((task) => !task.deletedAt)
        if (status === 'open') tasks = tasks.filter(isOpen)
        else if (status !== 'all') tasks = tasks.filter((task) => task.status === status)
        if (stage) tasks = tasks.filter((task) => task.stage === stage)
        if (project) tasks = tasks.filter((task) => task.projectId === project.id)
        if (tagTitle) {
          const tagIds = library.tags
            .filter((tag) => !tag.deletedAt && tag.title.toLowerCase() === tagTitle)
            .map((tag) => tag.id)
          tasks = tasks.filter((task) => task.tagIds.some((id) => tagIds.includes(id)))
        }
        if (query) {
          tasks = tasks.filter(
            (task) =>
              task.title.toLowerCase().includes(query) ||
              task.notes.toLowerCase().includes(query) ||
              task.checklist.some((item) => item.title.toLowerCase().includes(query)),
          )
        }
        if (view && TASK_VIEWS.has(view)) {
          tasks = tasks.filter((task) => {
            switch (view) {
              case 'inbox':
                return task.stage === 'inbox'
              case 'today':
                return taskIsToday(task)
              case 'upcoming':
                return (
                  typeof task.when === 'string' && task.when > dayKey() && task.when !== 'someday'
                )
              case 'anytime':
                return !task.when && Boolean(task.projectId)
              case 'someday':
                return task.when === 'someday'
              case 'logbook':
                return task.status !== 'open'
              default:
                return true
            }
          })
        }

        tasks = tasks
          .sort(
            (a, b) =>
              Number(b.pinned) - Number(a.pinned) ||
              a.order - b.order ||
              a.createdAt.localeCompare(b.createdAt),
          )
          .slice(0, limit)

        return text({
          count: tasks.length,
          tasks: tasks.map((task) => presentTask(library, task)),
        })
      }

      case 'get_task': {
        const id = String(args.id ?? '')
        const task = findTask(library, id)
        if (!task || task.deletedAt) throw new RpcToolError(`No to-do with id ${id}`)
        return text(presentTask(library, task))
      }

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
        const result = await summonRoom(store, { topicId, agentIds }, (params) => dispatch(params))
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

      case 'create_task': {
        const title = String(args.title ?? '').trim()
        if (!title) throw new RpcToolError('title is required')
        const projectRef =
          typeof args.projectId === 'string'
            ? args.projectId
            : typeof args.project === 'string'
              ? args.project
              : null
        const when = resolveWhen(args.when)
        const priority = resolvePriority(args.priority) ?? 0
        const requestedStage = resolveStage(args.stage)
        const tagTitles = Array.isArray(args.tags)
          ? args.tags.filter((item): item is string => typeof item === 'string')
          : []
        const id = createId('task')

        const next = await store.write((lib) => {
          const project = projectRef ? findProject(lib, projectRef) : undefined
          if (projectRef && !project) throw new RpcToolError(`No project matching “${projectRef}”`)
          const tagIds = tagTitles.length ? ensureTags(lib, tagTitles, stamp) : []
          const stage = requestedStage ?? (project || when ? 'todo' : 'inbox')
          const task: Task = {
            id,
            title,
            notes: typeof args.notes === 'string' ? args.notes : '',
            status: 'open',
            stage,
            projectId: project ? project.id : null,
            tagIds,
            when,
            deadline: resolveDate(args.deadline),
            priority,
            checklist: [],
            repeat: null,
            pinned: args.pinned === true,
            reviewAt: args.review === true ? stamp : null,
            sourceTaskId: typeof args.sourceTaskId === 'string' ? args.sourceTaskId : null,
            sourceMemoId: typeof args.sourceMemoId === 'string' ? args.sourceMemoId : null,
            order: Date.now(),
            commit: typeof args.commit === 'string' ? args.commit.trim() : '',
            machine: typeof args.machine === 'string' ? args.machine.trim() : '',
            model: typeof args.model === 'string' ? args.model.trim() : '',
            createdAt: stamp,
            updatedAt: stamp,
            completedAt: null,
            deletedAt: null,
          }
          if (stage === 'done') applyStage(task, 'done', stamp)
          return { ...lib, tasks: [...lib.tasks, task] }
        })
        options.onActivity?.({ tool: name, at: stamp })
        const task = findTask(next, id)
        return text({ ok: true, task: task ? presentTask(next, task) : null })
      }

      case 'update_task': {
        const id = String(args.id ?? '')
        const next = await store.write((lib) => {
          const task = findTask(lib, id)
          if (!task) throw new RpcToolError(`No to-do with id ${id}`)
          const patch: Partial<Task> = { updatedAt: stamp }

          if (typeof args.pinned === 'boolean') patch.pinned = args.pinned
          if (args.review === true) patch.reviewAt = stamp
          else if (args.review === false) patch.reviewAt = null
          if (args.sourceTaskId === null) patch.sourceTaskId = null
          else if (typeof args.sourceTaskId === 'string') patch.sourceTaskId = args.sourceTaskId
          if (args.sourceMemoId === null) patch.sourceMemoId = null
          else if (typeof args.sourceMemoId === 'string') patch.sourceMemoId = args.sourceMemoId
          if (typeof args.title === 'string') patch.title = args.title.trim() || task.title
          if (typeof args.notes === 'string') patch.notes = args.notes
          if ('when' in args) patch.when = resolveWhen(args.when)
          if ('deadline' in args) patch.deadline = resolveDate(args.deadline)
          if ('priority' in args) {
            const priority = resolvePriority(args.priority)
            if (priority === null) throw new RpcToolError('priority must be 0–3')
            patch.priority = priority
          }
          if ('projectId' in args || 'project' in args) {
            const ref = 'projectId' in args ? args.projectId : args.project
            if (ref === null || ref === '') patch.projectId = null
            else if (typeof ref === 'string') {
              const project = findProject(lib, ref)
              if (!project) throw new RpcToolError(`No project matching “${ref}”`)
              patch.projectId = project.id
            }
          }
          if (Array.isArray(args.tags)) {
            const titles = args.tags.filter((item): item is string => typeof item === 'string')
            patch.tagIds = ensureTags(lib, titles, stamp)
          }
          for (const key of ['commit', 'machine', 'model'] as const) {
            if (!(key in args)) continue
            const value = args[key]
            if (value === null) patch[key] = ''
            else if (typeof value === 'string') patch[key] = value.trim()
          }

          const merged: Task = { ...task, ...patch }
          if (merged.stage === 'inbox' && (merged.projectId || merged.when)) {
            merged.stage = 'todo'
          }
          if ('stage' in args) {
            const stage = resolveStage(args.stage)
            if (!stage) throw new RpcToolError('stage must be inbox, todo, doing or done')
            applyStage(merged, stage, stamp)
          }
          lib.tasks = lib.tasks.map((item) => (item.id === id ? merged : item))
          return lib
        })
        options.onActivity?.({ tool: name, at: stamp })
        const task = findTask(next, id)
        return text({ ok: true, task: task ? presentTask(next, task) : null })
      }

      case 'complete_task': {
        const id = String(args.id ?? '')
        const completed = args.completed !== false
        const next = await store.write((lib) => {
          const task = findTask(lib, id)
          if (!task) throw new RpcToolError(`No to-do with id ${id}`)
          applyStage(task, completed ? 'done' : 'todo', stamp)
          lib.tasks = lib.tasks.map((item) => (item.id === id ? task : item))
          return lib
        })
        options.onActivity?.({ tool: name, at: stamp })
        const task = findTask(next, id)
        return text({ ok: true, task: task ? presentTask(next, task) : null })
      }

      case 'move_task': {
        const id = String(args.id ?? '')
        const stage = resolveStage(args.stage)
        if (!stage) throw new RpcToolError('stage must be inbox, todo, doing or done')
        const next = await store.write((lib) => {
          const task = findTask(lib, id)
          if (!task) throw new RpcToolError(`No to-do with id ${id}`)
          applyStage(task, stage, stamp)
          lib.tasks = lib.tasks.map((item) => (item.id === id ? task : item))
          return lib
        })
        options.onActivity?.({ tool: name, at: stamp })
        const task = findTask(next, id)
        return text({ ok: true, task: task ? presentTask(next, task) : null })
      }

      case 'delete_task': {
        const id = String(args.id ?? '')
        const next = await store.write((lib) => {
          const task = findTask(lib, id)
          if (!task) throw new RpcToolError(`No to-do with id ${id}`)
          lib.tasks = lib.tasks.map((item) =>
            item.id === id ? { ...item, deletedAt: stamp, updatedAt: stamp } : item,
          )
          return lib
        })
        options.onActivity?.({ tool: name, at: stamp })
        return text({ ok: true, deleted: id, libraryUpdatedAt: next.updatedAt })
      }

      case 'list_projects': {
        const projects = library.projects
          .filter((project) => !project.deletedAt)
          .sort((a, b) => a.order - b.order || a.title.localeCompare(b.title))
          .map((project) => presentProject(library, project))
        return text({ count: projects.length, projects })
      }

      case 'create_project': {
        const title = String(args.title ?? '').trim()
        if (!title) throw new RpcToolError('title is required')
        const areaRef = typeof args.area === 'string' ? args.area : null
        const area = areaRef ? findArea(library, areaRef) : undefined
        if (areaRef && !area) throw new RpcToolError(`No area matching “${areaRef}”`)
        const requestedKey =
          typeof args.key === 'string' && args.key.trim()
            ? slugify(args.key)
            : slugify(title, slugify(createId('proj'), 'project'))
        const id = createId('proj')
        const next = await store.write((lib) => {
          if (lib.projects.some((item) => !item.deletedAt && item.key === requestedKey)) {
            throw new RpcToolError(`Project key “${requestedKey}” is already taken`)
          }
          const project: Project = {
            id,
            key: requestedKey,
            title,
            notes: typeof args.notes === 'string' ? args.notes : '',
            areaId: area ? area.id : null,
            color: typeof args.color === 'string' ? args.color : '#6d5efc',
            icon: 'list',
            repo: parseRepoArg(args.repo) ?? null,
            suspendAfterDays: normalizeSuspendDays(args.suspendAfterDays),
            suspendedAt: null,
            suspendedBy: null,
            order: Date.now(),
            createdAt: stamp,
            updatedAt: stamp,
            completedAt: null,
            deletedAt: null,
          }
          return { ...lib, projects: [...lib.projects, project] }
        })
        options.onActivity?.({ tool: name, at: stamp })
        const project = next.projects.find((item) => item.id === id)
        return text({ ok: true, project: project ? presentProject(next, project) : null })
      }

      case 'ensure_project': {
        // Idempotent: reserve a project key at project-init time. It matches an
        // existing project by key, id or title, fixes a missing key, and only
        // creates a project when nothing matches.
        const requestedKey = slugify(String(args.key ?? args.title ?? ''))
        const title = String(args.title ?? args.key ?? '').trim()
        if (!requestedKey) throw new RpcToolError('key (or title) is required')
        const areaRef = typeof args.area === 'string' ? args.area : null
        let created = false
        const next = await store.write((lib) => {
          const existing =
            lib.projects.find((item) => !item.deletedAt && item.key === requestedKey) ??
            lib.projects.find(
              (item) => !item.deletedAt && item.title.toLowerCase() === (title || requestedKey).toLowerCase(),
            ) ??
            findProject(lib, requestedKey)
          const area = areaRef ? findArea(lib, areaRef) : undefined
          if (areaRef && !area) throw new RpcToolError(`No area matching “${areaRef}”`)

          if (existing) {
            const repo = parseRepoArg(args.repo)
            const suspendAfterDays =
              args.suspendAfterDays === undefined ? undefined : normalizeSuspendDays(args.suspendAfterDays)
            if (existing.key !== requestedKey || repo !== undefined || suspendAfterDays !== undefined) {
              lib.projects = lib.projects.map((item) =>
                item.id === existing.id
                  ? {
                      ...item,
                      key: requestedKey,
                      ...(repo !== undefined ? { repo } : {}),
                      ...(suspendAfterDays !== undefined ? { suspendAfterDays } : {}),
                      updatedAt: stamp,
                    }
                  : item,
              )
            }
            return lib
          }
          created = true
          const project: Project = {
            id: createId('proj'),
            key: requestedKey,
            title: title || requestedKey,
            notes: typeof args.notes === 'string' ? args.notes : '',
            areaId: area ? area.id : null,
            color: typeof args.color === 'string' ? args.color : '#6d5efc',
            icon: 'list',
            repo: parseRepoArg(args.repo) ?? null,
            suspendAfterDays: normalizeSuspendDays(args.suspendAfterDays),
            suspendedAt: null,
            suspendedBy: null,
            order: Date.now(),
            createdAt: stamp,
            updatedAt: stamp,
            completedAt: null,
            deletedAt: null,
          }
          return { ...lib, projects: [...lib.projects, project] }
        })
        options.onActivity?.({ tool: name, at: stamp })
        const project = findProject(next, requestedKey)
        // Stage 26: a project that has a local folder also describes itself
        // there, so the folder can be copied (or re-scanned) elsewhere.
        let file: string | null = null
        if (project?.repo?.kind === 'local' && options.writeProjectFile && options.projectFileFor) {
          try {
            file = await options.writeProjectFile(project.repo.target, options.projectFileFor(project))
          } catch {
            file = null // the key is reserved either way; the file is best-effort
          }
        }
        return text({
          ok: true,
          created,
          project: project ? presentProject(next, project) : null,
          ...(file ? { file } : {}),
        })
      }

      case 'seat_send': {
        if (!options.seatSend) throw new RpcToolError('Seats need the desktop app')
        const seat = args.seat === 'opencode' ? 'opencode' : args.seat === 'pi' ? 'pi' : null
        if (!seat) throw new RpcToolError('`seat` must be pi or opencode')
        const prompt = String(args.text ?? '').trim()
        if (!prompt) throw new RpcToolError('`text` is required')
        const ref = typeof args.project === 'string' ? args.project : ''
        const known = ref ? findProject(library, ref) : undefined
        if (ref && !known) throw new RpcToolError(`No project matching “${ref}”`)
        const cwd =
          typeof args.path === 'string' && args.path.trim()
            ? args.path.trim()
            : known?.repo?.kind === 'local'
              ? known.repo.target
              : ''
        if (!cwd) throw new RpcToolError('Pass `path`, or a project with a local repo')
        const result = await options.seatSend({
          seat,
          cwd,
          threadKey: known ? `project:${known.id}#${seat}` : `path:${cwd}#${seat}`,
          text: prompt,
          approve: args.approve === true,
        })
        options.onActivity?.({ tool: name, at: stamp })
        if (!result.ok) throw new RpcToolError(result.error ?? 'seat failed')
        return text({ ok: true, text: result.text ?? '', sessionId: result.sessionId ?? null })
      }

      case 'scan_projects': {
        if (!options.projectScan) throw new RpcToolError('Folder scanning needs the desktop app')
        const roots = Array.isArray(args.roots)
          ? args.roots.filter((root): root is string => typeof root === 'string' && root.trim().length > 0)
          : undefined
        const result = await options.projectScan(roots)
        const plan = planScan(library, result.folders)
        const dryRun = args.dryRun === true
        if (!dryRun && (plan.creates.length || plan.updates.length)) {
          await store.write((lib) => {
            const patches = new Map(plan.updates.map((update) => [update.id, update.patch]))
            const projects = lib.projects.map((item) => {
              const patch = patches.get(item.id)
              return patch ? { ...item, ...patch } : item
            })
            return { ...lib, projects: [...projects, ...plan.creates] }
          })
        }
        options.onActivity?.({ tool: name, at: stamp })
        return text({
          ok: true,
          dryRun,
          roots: result.roots.length ? result.roots : options.scanRoots?.() ?? [],
          visited: result.visited,
          created: plan.creates.map((project) => ({ key: project.key, path: project.repo?.target ?? '' })),
          updated: plan.updates.map((update) => update.patch.key ?? update.id),
          conflicts: plan.conflicts,
          candidates: result.folders
            .filter((folder) => !folder.hasFile && folder.hasGit)
            .map((folder) => ({ path: folder.path, key: folder.key })),
        })
      }

      case 'write_project_file': {
        if (!options.writeProjectFile) throw new RpcToolError('Writing project files needs the desktop app')
        const ref = typeof args.project === 'string' ? args.project : ''
        const known = ref ? findProject(library, ref) : undefined
        if (ref && !known) throw new RpcToolError(`No project matching “${ref}”`)
        const dir = String(args.path ?? known?.repo?.target ?? '').trim()
        if (!dir) throw new RpcToolError('`project` (with a local repo) or `path` is required')
        const base: ProjectFile = known && options.projectFileFor
          ? options.projectFileFor(known)
          : {
              key: slugify(String(args.key ?? args.title ?? dir.split('/').filter(Boolean).pop() ?? '')),
              title: typeof args.title === 'string' ? args.title.trim() : undefined,
            }
        if (typeof args.title === 'string' && args.title.trim()) base.title = args.title.trim()
        if (typeof args.notes === 'string') base.notes = args.notes
        if (typeof args.color === 'string') base.color = args.color
        if (!base.key) throw new RpcToolError('A key (or a folder name) is required')
        const written = await options.writeProjectFile(dir, base)
        if (!written) throw new RpcToolError(`Could not write into ${dir}`)
        options.onActivity?.({ tool: name, at: stamp })
        return text({ ok: true, path: written, key: base.key, relative: PROJECT_FILE })
      }

      case 'list_agents': {
        const modelById = new Map(
          library.agentModels.filter((model) => !model.deletedAt).map((model) => [model.id, model]),
        )
        const providerById = new Map(
          library.agentProviders
            .filter((provider) => !provider.deletedAt)
            .map((provider) => [provider.id, provider]),
        )
        const serverById = new Map(
          library.mcpServers.filter((server) => !server.deletedAt).map((server) => [server.id, server]),
        )
        const agents = library.agents
          .filter((agent) => !agent.deletedAt)
          .map((agent) => {
            const model = agent.modelId ? (modelById.get(agent.modelId) ?? null) : null
            const provider = model ? (providerById.get(model.providerId) ?? null) : null
            let error: string | null = null
            if (!isTaskAllowedForRole(agent.role, agent.taskType)) error = 'ROLE_TASK_NOT_ALLOWED'
            else if (!model) error = 'NO_MODEL_BOUND'
            else if (!model.enabled) error = 'MODEL_DISABLED'
            else if (!provider) error = 'PROVIDER_MISSING'
            else if (
              !isTaskAllowedForBilling(model.billing, agent.taskType, library.billingPolicy ?? 'any')
            )
              error = 'PAID_MODEL_NOT_ALLOWED_FOR_TASK'
            return {
              id: agent.id,
              name: agent.name,
              role: agent.role,
              taskType: agent.taskType,
              enabled: agent.enabled,
              model: model ? { id: model.id, billing: model.billing, provider: provider?.name ?? null } : null,
              mcpServers: agent.mcpServerIds
                .map((id) => serverById.get(id))
                .filter((server): server is NonNullable<typeof server> => Boolean(server))
                .map((server) => ({ id: server.id, name: server.name, transport: server.transport })),
              ready: agent.enabled && error === null,
              error,
              systemPrompt: agent.systemPrompt,
            }
          })
        return text({ count: agents.length, agents })
      }

      case 'provider_status': {
        const providers = library.agentProviders.filter((provider) => !provider.deletedAt)
        const keys = options.providerKeys ? await options.providerKeys() : []
        const byId = new Map(keys.map((status) => [status.id, status]))
        return text({
          count: providers.length,
          providers: providers.map((provider) => {
            const status = byId.get(provider.id)
            return {
              id: provider.id,
              name: provider.name,
              baseURL: provider.baseURL,
              apiKeyEnv: provider.apiKeyEnv,
              apiKeyRequired: provider.apiKeyRequired,
              // present: an actual key was found (or none is needed)
              keyPresent: status ? status.present : null,
              keyEnvFound: status?.matchedEnv ?? null,
            }
          }),
        })
      }

      case 'dispatch_agent': {
        const prompt = String(args.prompt ?? '').trim()
        if (!prompt) throw new RpcToolError('prompt is required')
        if (!options.dispatch) throw new RpcToolError('dispatch is unavailable')
        const result = await options.dispatch({
          prompt,
          agentIds: Array.isArray(args.agentIds) ? args.agentIds.map((id) => String(id)) : undefined,
          role: typeof args.role === 'string' ? args.role : undefined,
          taskType: typeof args.taskType === 'string' ? args.taskType : undefined,
          taskId: typeof args.taskId === 'string' ? args.taskId : null,
          projectId: typeof args.projectId === 'string' ? args.projectId : null,
        })
        const runs = (result.runs as {
          id: string
          agentName: string
          status: string
          errorCode: string | null
          durationMs: number
          output: string
        }[]).map((run) => ({
          id: run.id,
          agent: run.agentName,
          status: run.status,
          errorCode: run.errorCode,
          durationMs: run.durationMs,
          output: run.output.slice(0, 2000),
        }))
        return text({ count: runs.length, skipped: result.skipped, runs })
      }

      case 'list_runs': {
        const limit = Math.min(Math.max(Number(args.limit) || 20, 1), 100)
        const runs = library.agentRuns
          .filter((run) => !run.deletedAt)
          .filter((run) => (args.agentId ? run.agentId === String(args.agentId) : true))
          .filter((run) => (args.taskId ? run.taskId === String(args.taskId) : true))
          .slice(0, limit)
          .map((run) => ({
            id: run.id,
            agent: run.agentName,
            model: run.modelId,
            billing: run.billing,
            status: run.status,
            errorCode: run.errorCode,
            durationMs: run.durationMs,
            startedAt: run.startedAt,
            taskId: run.taskId,
            output: run.output.slice(0, 500),
          }))
        return text({ count: runs.length, runs })
      }

      case 'get_run': {
        const id = String(args.id ?? '')
        const run = library.agentRuns.find((item) => item.id === id && !item.deletedAt)
        if (!run) throw new RpcToolError(`No run with id ${id}`)
        return text({ run })
      }

      case 'test_agent': {
        const id = String(args.id ?? '')
        if (!id) throw new RpcToolError('id is required')
        if (!options.testAgent) throw new RpcToolError('model probing is unavailable')
        return text({ id, ...(await options.testAgent(id)) })
      }

      case 'list_mcp_servers': {
        const servers = library.mcpServers.filter((server) => !server.deletedAt)
        return text({
          count: servers.length,
          servers: servers.map((server) => ({
            id: server.id,
            name: server.name,
            transport: server.transport,
            endpoint: server.endpoint,
            args: server.args,
            tokenEnv: server.tokenEnv,
            builtin: server.builtin,
            enabled: server.enabled,
          })),
        })
      }

      case 'delete_project': {
        const id = String(args.id ?? '')
        const next = await store.write((lib) => {
          const project = lib.projects.find((item) => item.id === id && !item.deletedAt)
          if (!project) throw new RpcToolError(`No project with id ${id}`)
          lib.projects = lib.projects.map((item) =>
            item.id === id ? { ...item, deletedAt: stamp, updatedAt: stamp } : item,
          )
          lib.tasks = lib.tasks.map((task) =>
            task.projectId === id && !task.deletedAt
              ? {
                  ...task,
                  projectId: null,
                  stage: task.stage === 'inbox' ? 'inbox' : 'todo',
                  updatedAt: stamp,
                }
              : task,
          )
          return lib
        })
        options.onActivity?.({ tool: name, at: stamp })
        return text({ ok: true, deleted: id, libraryUpdatedAt: next.updatedAt })
      }

      case 'delete_tag': {
        const id = String(args.id ?? '')
        const next = await store.write((lib) => {
          const tag = lib.tags.find((item) => item.id === id && !item.deletedAt)
          if (!tag) throw new RpcToolError(`No tag with id ${id}`)
          lib.tags = lib.tags.map((item) =>
            item.id === id ? { ...item, deletedAt: stamp, updatedAt: stamp } : item,
          )
          lib.tasks = lib.tasks.map((task) =>
            task.tagIds.includes(id)
              ? { ...task, tagIds: task.tagIds.filter((tagId) => tagId !== id), updatedAt: stamp }
              : task,
          )
          return lib
        })
        options.onActivity?.({ tool: name, at: stamp })
        return text({ ok: true, deleted: id, libraryUpdatedAt: next.updatedAt })
      }

      case 'list_tags': {
        const tags = library.tags
          .filter((tag) => !tag.deletedAt)
          .map((tag) => ({
            id: tag.id,
            title: tag.title,
            color: tag.color,
            openTasks: library.tasks.filter((task) => task.tagIds.includes(tag.id) && isOpen(task))
              .length,
          }))
        return text({ count: tags.length, tags })
      }

      case 'board': {
        const columns = (['inbox', 'todo', 'doing', 'done'] as const).map((stage) => ({
          stage,
          count: library.tasks.filter((task) => !task.deletedAt && task.stage === stage).length,
          cards: library.tasks
            .filter((task) => !task.deletedAt && task.stage === stage)
            .sort((a, b) => a.order - b.order)
            .map((task) => presentTask(library, task)),
        }))
        return text({ columns })
      }

      case 'list_memos': {
        const limit = Math.min(200, Math.max(1, Number(args.limit) || 50))
        const query = typeof args.query === 'string' ? args.query.trim().toLowerCase() : ''
        let taskIds: Set<string> | null = null
        if (typeof args.task === 'string' && args.task.trim()) {
          const task = findTaskRef(library, args.task)
          if (!task) throw new RpcToolError(`No to-do matching “${args.task}”`)
          taskIds = new Set([task.id])
        } else if (typeof args.project === 'string' && args.project.trim()) {
          const project = findProject(library, args.project)
          if (!project) throw new RpcToolError(`No project matching “${args.project}”`)
          taskIds = new Set(
            library.tasks
              .filter((task) => task.projectId === project.id && !task.deletedAt)
              .map((task) => task.id),
          )
        }
        const memos = library.memos
          .filter((memo) => !memo.deletedAt)
          .filter((memo) => (taskIds ? memo.taskId !== null && taskIds.has(memo.taskId) : true))
          .filter((memo) =>
            query
              ? memo.title.toLowerCase().includes(query) || memo.body.toLowerCase().includes(query)
              : true,
          )
          .sort(
            (a, b) =>
              Number(b.pinned) - Number(a.pinned) ||
              a.order - b.order ||
              a.createdAt.localeCompare(b.createdAt),
          )
          .slice(0, limit)
          .map((memo) => presentMemo(library, memo))
        return text({ count: memos.length, memos })
      }

      case 'get_memo': {
        const ref = String(args.id ?? '')
        const memo = findMemo(library, ref)
        if (!memo) throw new RpcToolError(`No memo with id ${ref}`)
        return text(presentMemo(library, memo))
      }

      case 'create_memo': {
        const taskRef = String(args.task ?? '')
        if (!taskRef) throw new RpcToolError('task is required')
        const id = createId('memo')
        const next = await store.write((lib) => {
          const task = findTaskRef(lib, taskRef)
          if (!task) throw new RpcToolError(`No to-do matching “${taskRef}”`)
          const memo: Memo = {
            id,
            taskId: task.id,
            title: typeof args.title === 'string' ? args.title : '',
            body: typeof args.body === 'string' ? args.body : '',
            pinned: args.pinned === true,
            order: Date.now(),
            createdAt: stamp,
            updatedAt: stamp,
            deletedAt: null,
          }
          return { ...lib, memos: [...lib.memos, memo] }
        })
        options.onActivity?.({ tool: name, at: stamp })
        const memo = findMemo(next, id)
        return text({ ok: true, memo: memo ? presentMemo(next, memo) : null })
      }

      case 'update_memo': {
        const id = String(args.id ?? '')
        const next = await store.write((lib) => {
          const memo = findMemo(lib, id)
          if (!memo) throw new RpcToolError(`No memo with id ${id}`)
          const patch: Partial<Memo> = { updatedAt: stamp }
          if (typeof args.title === 'string') patch.title = args.title
          if (typeof args.body === 'string') patch.body = args.body
          if (typeof args.pinned === 'boolean') patch.pinned = args.pinned
          if ('task' in args) {
            if (args.task === null || args.task === '') patch.taskId = null
            else {
              const task = findTaskRef(lib, String(args.task))
              if (!task) throw new RpcToolError(`No to-do matching “${String(args.task)}”`)
              patch.taskId = task.id
            }
          }
          lib.memos = lib.memos.map((item) => (item.id === id ? { ...item, ...patch } : item))
          return lib
        })
        options.onActivity?.({ tool: name, at: stamp })
        const memo = findMemo(next, id)
        return text({ ok: true, memo: memo ? presentMemo(next, memo) : null })
      }

      case 'delete_memo': {
        const id = String(args.id ?? '')
        const next = await store.write((lib) => {
          const memo = findMemo(lib, id)
          if (!memo) throw new RpcToolError(`No memo with id ${id}`)
          lib.memos = lib.memos.map((item) =>
            item.id === id ? { ...item, deletedAt: stamp, updatedAt: stamp } : item,
          )
          return lib
        })
        options.onActivity?.({ tool: name, at: stamp })
        return text({ ok: true, deleted: id, libraryUpdatedAt: next.updatedAt })
      }

      case 'chat_list': {
        const taskRef = typeof args.task === 'string' ? args.task.trim() : ''
        const projectRefArg = typeof args.project === 'string' ? args.project.trim() : ''
        if (!taskRef && !projectRefArg) throw new RpcToolError('task or project is required')
        const limit = Math.min(200, Math.max(1, Number(args.limit) || 50))
        let messages = library.chatMessages.filter((message) => !message.deletedAt)
        if (taskRef) {
          const task = findTaskRef(library, taskRef)
          if (!task) throw new RpcToolError(`No to-do matching “${taskRef}”`)
          messages = messages.filter((message) => message.taskId === task.id)
        } else {
          const project = findProject(library, projectRefArg)
          if (!project) throw new RpcToolError(`No project matching “${projectRefArg}”`)
          messages = messages.filter(
            (message) => !message.taskId && message.projectId === project.id,
          )
        }
        const list = messages
          .sort(
            (a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id),
          )
          .slice(0, limit)
          .map((message) => presentChatMessage(library, message))
        return text({ count: list.length, messages: list })
      }

      case 'chat_post': {
        const taskRef = typeof args.task === 'string' ? args.task.trim() : ''
        const projectRefArg = typeof args.project === 'string' ? args.project.trim() : ''
        if (!taskRef && !projectRefArg) throw new RpcToolError('task or project is required')
        const content = String(args.content ?? '').trim()
        if (!content) throw new RpcToolError('content is required')
        const sender: ChatMessage['sender'] = args.sender === 'user' ? 'user' : 'agent'
        const agentId = typeof args.agentId === 'string' ? args.agentId.trim() : ''
        const id = createId('chat')
        const next = await store.write((lib) => {
          const task = taskRef ? findTaskRef(lib, taskRef) : undefined
          if (taskRef && !task) throw new RpcToolError(`No to-do matching “${taskRef}”`)
          const project = task?.projectId
            ? lib.projects.find((item) => item.id === task.projectId && !item.deletedAt)
            : projectRefArg
              ? findProject(lib, projectRefArg)
              : undefined
          if (!task && !project) {
            throw new RpcToolError(`No project matching “${projectRefArg}”`)
          }
          const message: ChatMessage = {
            id,
            taskId: task?.id ?? null,
            projectId: project?.id ?? null,
            sender,
            content,
            agentId: agentId || null,
            agentName:
              sender === 'agent'
                ? lib.agents.find((agent) => agent.id === agentId)?.name ?? ''
                : '',
            action: null,
            meta: null,
            createdAt: stamp,
            updatedAt: stamp,
            deletedAt: null,
          }
          return { ...lib, chatMessages: [...lib.chatMessages, message] }
        })
        options.onActivity?.({ tool: name, at: stamp })
        const message = next.chatMessages.find((item) => item.id === id)
        broadcastChat({
          type: 'chat',
          taskId: message?.taskId ?? null,
          projectId: message?.projectId ?? null,
          source: 'mcp',
        })
        return text({
          ok: true,
          message: message ? presentChatMessage(next, message) : null,
        })
      }

      case 'list_skills': {
        const catalog = (await options.catalog?.()) ?? null
        if (!catalog) throw new RpcToolError('No skill catalog available (SKILL-ROUTE not found)')
        const query = typeof args.query === 'string' ? args.query.trim().toLowerCase() : ''
        const category = typeof args.category === 'string' ? args.category.trim().toLowerCase() : ''
        const limit = Math.min(Math.max(Number(args.limit) || 30, 1), 200)

        let allowed: Set<string> | null = null
        if (typeof args.project === 'string' && args.project.trim()) {
          const project = findProject(library, args.project)
          if (!project) throw new RpcToolError(`No project matching “${args.project}”`)
          allowed = new Set(
            library.skillLinks
              .filter((link) => !link.deletedAt && link.projectId === project.id)
              .map((link) => link.skillId),
          )
        }

        const skills = catalog.skills
          .filter((skill) => (allowed ? allowed.has(skill.id) : true))
          .filter((skill) => (category ? skill.categoryId.toLowerCase() === category : true))
          .filter((skill) =>
            query
              ? [skill.name, skill.description, skill.relDir, skill.path, ...skill.headings]
                  .join(' ')
                  .toLowerCase()
                  .includes(query)
              : true,
          )
          .slice(0, limit)
          .map((skill) => presentSkill(library, skill))

        return text({
          count: skills.length,
          total: catalog.skills.length,
          scannedAt: catalog.scannedAt,
          categories: catalog.groups,
          skills,
        })
      }

      case 'get_skill': {
        const catalog = (await options.catalog?.()) ?? null
        const ref = String(args.skill ?? args.id ?? '')
        const skill = findSkill(catalog, ref)
        if (!skill) throw new RpcToolError(`No skill matching “${ref}”`)
        return text(presentSkill(library, skill))
      }

      case 'add_skill_to_project': {
        const catalog = (await options.catalog?.()) ?? null
        const skillRef = String(args.skill ?? '')
        const skill = findSkill(catalog, skillRef)
        if (!skill) throw new RpcToolError(`No skill matching “${skillRef}”`)
        const projectArg = String(args.project ?? '')
        const note = typeof args.note === 'string' ? args.note : undefined

        let created = false
        const next = await store.write((lib) => {
          const project = findProject(lib, projectArg)
          if (!project) throw new RpcToolError(`No project matching “${projectArg}”`)
          const existing = lib.skillLinks.find(
            (link) => link.skillId === skill.id && link.projectId === project.id,
          )
          if (existing) {
            if (existing.deletedAt || note !== undefined) {
              lib.skillLinks = lib.skillLinks.map((link) =>
                link.id === existing.id
                  ? { ...link, deletedAt: null, note: note ?? link.note, updatedAt: stamp }
                  : link,
              )
            }
            return lib
          }
          created = true
          const link: SkillLink = {
            id: createId('link'),
            skillId: skill.id,
            projectId: project.id,
            note: note ?? '',
            order: Date.now(),
            createdAt: stamp,
            updatedAt: stamp,
            deletedAt: null,
          }
          lib.skillLinks = [...lib.skillLinks, link]
          return lib
        })
        options.onActivity?.({ tool: name, at: stamp })
        return text({ ok: true, created, skill: presentSkill(next, skill) })
      }

      case 'remove_skill_from_project': {
        const catalog = (await options.catalog?.()) ?? null
        const skillRef = String(args.skill ?? '')
        const skill = findSkill(catalog, skillRef)
        if (!skill) throw new RpcToolError(`No skill matching “${skillRef}”`)
        const projectArg = String(args.project ?? '')

        let removed = false
        const next = await store.write((lib) => {
          const project = findProject(lib, projectArg)
          if (!project) throw new RpcToolError(`No project matching “${projectArg}”`)
          lib.skillLinks = lib.skillLinks.map((link) => {
            if (link.skillId !== skill.id || link.projectId !== project.id || link.deletedAt) return link
            removed = true
            return { ...link, deletedAt: stamp, updatedAt: stamp }
          })
          return lib
        })
        options.onActivity?.({ tool: name, at: stamp })
        return text({ ok: true, removed, skill: presentSkill(next, skill) })
      }

      case 'list_links': {
        const category = typeof args.category === 'string' ? args.category.trim() : ''
        const query = typeof args.query === 'string' ? args.query.trim().toLowerCase() : ''
        const limit = Math.min(Math.max(Number(args.limit) || 50, 1), 200)
        let categoryId: string | null = null
        if (category) {
          const match = findLinkCategory(library, category)
          if (!match) throw new RpcToolError(`No link category matching “${category}”`)
          categoryId = match.id
        }
        const links = library.links
          .filter((link) => !link.deletedAt)
          .filter((link) => (categoryId ? link.categoryId === categoryId : true))
          .filter((link) =>
            query
              ? [link.title, link.url, link.notes].join(' ').toLowerCase().includes(query)
              : true,
          )
          .slice(0, limit)
          .map((link) => presentLink(library, link))
        return text({
          count: links.length,
          total: library.links.filter((link) => !link.deletedAt).length,
          categories: library.linkCategories
            .filter((item) => !item.deletedAt)
            .map((item) => ({
              id: item.id,
              title: item.title,
              count: library.links.filter((link) => !link.deletedAt && link.categoryId === item.id)
                .length,
            })),
          links,
        })
      }

      case 'add_link': {
        const url = normalizeLinkUrl(String(args.url ?? ''))
        if (!url) throw new RpcToolError('`url` must be an http(s) URL')
        const title = typeof args.title === 'string' ? args.title.trim() : ''
        const notes = typeof args.notes === 'string' ? args.notes : ''
        const pinned = Boolean(args.pinned)
        const modeArg = typeof args.accessMode === 'string' ? args.accessMode : ''
        const accessMode: WebLink['accessMode'] =
          modeArg === 'human-only' || modeArg === 'api-endpoint' ? modeArg : 'mcp-proxy'
        const categoryRef = typeof args.category === 'string' ? args.category.trim() : ''

        let created = false
        let linkId = ''
        const next = await store.write((lib) => {
          let categoryId: string | null = null
          if (categoryRef) {
            const existing = findLinkCategory(lib, categoryRef)
            if (existing) {
              categoryId = existing.id
            } else {
              categoryId = createId('linkcat')
              const category: LinkCategory = {
                id: categoryId,
                title: categoryRef,
                color: '#6d5efc',
                order: Date.now(),
                createdAt: stamp,
                updatedAt: stamp,
                deletedAt: null,
              }
              lib.linkCategories = [...lib.linkCategories, category]
            }
          }

          const sameUrl = lib.links.find(
            (link) => !link.deletedAt && link.url.toLowerCase() === url.toLowerCase(),
          )
          if (sameUrl) {
            linkId = sameUrl.id
            return lib
          }

          const link: WebLink = {
            id: createId('link'),
            categoryId,
            title: title || url.replace(/^https?:\/\//, '').replace(/\/$/, ''),
            url,
            notes,
            accessMode,
            pinned,
            order: Date.now(),
            createdAt: stamp,
            updatedAt: stamp,
            deletedAt: null,
          }
          linkId = link.id
          created = true
          lib.links = [...lib.links, link]
          return lib
        })
        const saved = next.links.find((link) => link.id === linkId)
        options.onActivity?.({ tool: name, at: stamp })
        return text({
          ok: true,
          created,
          link: saved ? presentLink(next, saved) : null,
        })
      }

      case 'delete_link': {
        const ref = String(args.link ?? '')
        const target = findLink(library, ref)
        if (!target) throw new RpcToolError(`No link matching “${ref}”`)
        const next = await store.write((lib) => {
          lib.links = lib.links.map((link) =>
            link.id === target.id && !link.deletedAt
              ? { ...link, deletedAt: stamp, updatedAt: stamp }
              : link,
          )
          return lib
        })
        options.onActivity?.({ tool: name, at: stamp })
        return text({ ok: true, deleted: true, link: presentLink(next, target) })
      }

      case 'fetch_link_content': {
        const ref = String(args.link ?? '')
        const target = findLink(library, ref)
        if (!target) throw new RpcToolError(`No link matching “${ref}”`)
        if (target.accessMode === 'human-only') {
          throw new RpcToolError(
            `“${target.title}” is marked human-only — open it yourself instead of reading it here`,
          )
        }
        let fetched
        try {
          fetched = await fetchLinkContent(target.url, target.accessMode)
        } catch (error) {
          throw new RpcToolError(
            `Could not fetch “${target.title}”: ${error instanceof Error ? error.message : String(error)}`,
          )
        }
        const limit = Math.min(Math.max(Number(args.maxChars) || 40_000, 500), 40_000)
        const body = fetched.text.slice(0, limit)
        options.onActivity?.({ tool: name, at: stamp })
        return text({
          ok: fetched.status >= 200 && fetched.status < 400,
          link: presentLink(library, target),
          status: fetched.status,
          contentType: fetched.contentType,
          pageTitle: fetched.title || null,
          finalUrl: fetched.finalUrl,
          bytes: fetched.bytes,
          chars: body.length,
          truncated: fetched.truncated || body.length < fetched.text.length,
          text: body,
        })
      }

      default:
        throw new RpcToolError(`Unknown tool: ${name}`)
    }
  }

  async function handleRpc(message: RpcRequest): Promise<Json | null> {
    const id = message.id ?? null
    const respond = (result: unknown): Json => ({ jsonrpc: '2.0', id, result })

    switch (message.method) {
      case 'initialize': {
        const requested = message.params?.protocolVersion
        const protocolVersion =
          typeof requested === 'string' && PROTOCOL_VERSIONS.includes(requested)
            ? requested
            : PROTOCOL_VERSIONS[0]
        return respond({
          protocolVersion,
          capabilities: { tools: { listChanged: false }, resources: { subscribe: false } },
          serverInfo: { name: 'todo', title: 'Todo', version },
          instructions:
            'Todo is a local task manager with a kanban board, markdown memos, a Skill browser and a link shelf. Read with list_tasks/board/get_task/list_memos/list_skills/list_links, write with create_task/update_task/complete_task/move_task/delete_task, create_memo/update_memo/delete_memo, add_skill_to_project/remove_skill_from_project and add_link/delete_link. Dates are local YYYY-MM-DD keys; `when` accepts today, tomorrow, someday or a date. Memos are markdown and addressable as tiny-todo://memos/<id>; skills as tiny-todo://skills/<skill-id>; shelf links open in an app window by URL.',
        })
      }
      case 'notifications/initialized':
      case 'notifications/cancelled':
      case 'initialized':
        return null
      case 'ping':
        return respond({})
      case 'tools/list':
        return respond({ tools: TOOLS })
      case 'tools/call': {
        const name = String(message.params?.name ?? '')
        const args = (message.params?.arguments ?? {}) as Json
        try {
          const result = await callTool(name, args)
          return respond(result)
        } catch (error) {
          if (error instanceof RpcToolError) {
            return respond({
              content: [{ type: 'text', text: error.message }],
              isError: true,
            })
          }
          return {
            jsonrpc: '2.0',
            id,
            error: {
              code: -32603,
              message: error instanceof Error ? error.message : String(error),
            },
          }
        }
      }
      case 'resources/list':
        return respond({
          resources: [
            {
              uri: 'todo://library',
              name: 'Todo library',
              title: 'Whole library',
              description: 'Every task, project, area and tag as JSON.',
              mimeType: 'application/json',
            },
            {
              uri: 'todo://board',
              name: 'Kanban board',
              title: 'Board',
              description: 'The four kanban columns with their cards.',
              mimeType: 'application/json',
            },
          ],
        })
      case 'resources/templates/list':
        return respond({
          resourceTemplates: [
            {
              uriTemplate: 'tiny-todo://projects/{projectKey}/tasks',
              name: 'Project tasks',
              title: 'Tasks in a project',
              description:
                'Open to-dos of the project with this key (also served as todo://projects/<key>/tasks).',
              mimeType: 'application/json',
            },
            {
              uriTemplate: 'tiny-todo://projects/{projectKey}/tasks/{taskId}',
              name: 'Project task',
              title: 'One to-do of a project',
              description: 'A single to-do addressed through its project.',
              mimeType: 'application/json',
            },
            {
              uriTemplate: 'tiny-todo://memos/{memoId}',
              name: 'Memo',
              title: 'One markdown memo',
              description: 'A memo with its body, pinned flag and attached to-do.',
              mimeType: 'application/json',
            },
            {
              uriTemplate: 'tiny-todo://projects/{projectKey}/tasks/{taskId}/memos/{memoId}',
              name: 'Task memo',
              title: 'One memo addressed through its to-do',
              description: 'A memo in the context of the project and to-do it belongs to.',
              mimeType: 'application/json',
            },
          ],
        })
      case 'resources/read': {
        const uri = String(message.params?.uri ?? '')
        const library = await store.read()
        if (uri === 'todo://library') {
          return respond({
            contents: [
              { uri, mimeType: 'application/json', text: JSON.stringify(library) },
            ],
          })
        }
        if (uri === 'todo://board') {
          const result = await callTool('board', {})
          return respond({
            contents: [
              {
                uri,
                mimeType: 'application/json',
                text: (result.content as { text: string }[])[0].text,
              },
            ],
          })
        }

        // Project-scoped resources: both tiny-todo:// and todo:// schemes.
        const link = parseTodoUri(uri.replace(/^todo:\/\//, 'tiny-todo://'))
        if (link?.memoId) {
          const memo = findMemo(library, link.memoId)
          if (!memo) {
            return {
              jsonrpc: '2.0',
              id,
              error: { code: -32602, message: `No memo ${link.memoId}` },
            }
          }
          return respond({
            contents: [
              {
                uri,
                mimeType: 'application/json',
                text: JSON.stringify(presentMemo(library, memo), null, 2),
              },
            ],
          })
        }
        if (link?.project && /tasks/.test(uri)) {
          const project = findProject(library, link.project)
          if (!project) {
            return {
              jsonrpc: '2.0',
              id,
              error: { code: -32602, message: `No project with key ${link.project}` },
            }
          }
          if (link.taskId) {
            const task = library.tasks.find(
              (item) => item.id === link.taskId && !item.deletedAt && item.projectId === project.id,
            )
            if (!task) {
              return {
                jsonrpc: '2.0',
                id,
                error: { code: -32602, message: `No to-do ${link.taskId} in ${projectRef(project)}` },
              }
            }
            return respond({
              contents: [
                {
                  uri,
                  mimeType: 'application/json',
                  text: JSON.stringify(presentTask(library, task), null, 2),
                },
              ],
            })
          }
          const tasks = library.tasks
            .filter((task) => task.projectId === project.id && isOpen(task))
            .sort((a, b) => a.order - b.order)
            .map((task) => presentTask(library, task))
          options.onActivity?.({ tool: 'resources/read', at: nowIso() })
          return respond({
            contents: [
              {
                uri,
                mimeType: 'application/json',
                text: JSON.stringify(
                  { project: presentProject(library, project), count: tasks.length, tasks },
                  null,
                  2,
                ),
              },
            ],
          })
        }
        return { jsonrpc: '2.0', id, error: { code: -32602, message: `Unknown resource ${uri}` } }
      }
      case 'prompts/list':
        return respond({ prompts: [] })
      default:
        return {
          jsonrpc: '2.0',
          id,
          error: { code: -32601, message: `Method not found: ${message.method}` },
        }
    }
  }

  async function handleHttp(body: unknown): Promise<{ status: number; payload: unknown }> {
    const messages = Array.isArray(body) ? (body as RpcRequest[]) : [body as RpcRequest]
    if (!messages.length) {
      return { status: 400, payload: { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Empty batch' } } }
    }
    const responses: Json[] = []
    for (const message of messages) {
      if (!message || message.jsonrpc !== '2.0' || typeof message.method !== 'string') {
        responses.push({
          jsonrpc: '2.0',
          id: (message as RpcRequest)?.id ?? null,
          error: { code: -32600, message: 'Invalid Request' },
        })
        continue
      }
      const result = await handleRpc(message)
      if (result) responses.push(result)
    }
    if (!responses.length) return { status: 202, payload: null }
    return {
      status: 200,
      payload: Array.isArray(body) ? responses : responses[0],
    }
  }

  function jsonHeaders(extra: Record<string, string> = {}) {
    return {
      'content-type': 'application/json; charset=utf-8',
      'access-control-allow-origin': '*',
      'access-control-allow-headers':
        'authorization, content-type, mcp-protocol-version, x-todo-api-token',
      'access-control-allow-methods': 'GET, POST, DELETE, OPTIONS',
      ...extra,
    }
  }

  function json(payload: unknown, status = 200, extra: Record<string, string> = {}) {
    return new Response(JSON.stringify(payload), { status, headers: jsonHeaders(extra) })
  }

  const fetchHandler = async (request: Request): Promise<Response> => {
    const url = new URL(request.url)

    /** 同源 JSON 路由共用：解析失败返回 null。 */
    const readJson = async (): Promise<Record<string, unknown> | null> => {
      try {
        const parsed = await request.json()
        return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {}
      } catch {
        return null
      }
    }

    /** Stage 24: 只允许读库里已经登记过的仓库，避免 /api 变成任意路径读取。 */
    const allowedRepo = async (): Promise<RepoRef | null> => {
      const kind = url.searchParams.get('kind') === 'remote' ? 'remote' : 'local'
      const target = (url.searchParams.get('target') ?? '').trim()
      const library = await options.store.read()
      return isKnownRepo(library, kind, target) ? { kind, target } : null
    }

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: jsonHeaders() })
    }

    if (url.pathname === '/health') {
      return json({ ok: true, name: 'todo', version, protocol: PROTOCOL_VERSIONS[0] })
    }

    // 页面 API 只接受 loopback Host，并校验 Vite 代理注入的共享 token。
    // 浏览器不持有 token；直接访问后端端口或将来暴露的 A2A 端口都必须带它。
    if (url.pathname.startsWith('/api/')) {
      if (!isLoopbackHost(request.headers.get('host'))) {
        return json({ error: 'Forbidden host' }, 403)
      }
      if (!apiTokenMatches(request.headers, apiToken)) {
        return json({ error: 'Unauthorized' }, 401, { 'www-authenticate': 'Bearer' })
      }
    }

    // Web 端跨设备同步：同源（经 Vite 代理）读写库，复用桌面端的合并逻辑。
    // 只监听 127.0.0.1，外部仅能通过 tailnet 的 dev server 访问。
    if (url.pathname === '/api/library') {
      if (request.method === 'GET') return json(await options.store.read())
      if (request.method === 'PUT' || request.method === 'POST') {
        let body: unknown
        try {
          body = await request.json()
        } catch {
          return json({ error: 'Parse error' }, 400)
        }
        const record = body as { library?: Library }
        const incoming = record.library ?? (body as Library)
        const next = await options.store.write(() => incoming)
        return json({ library: next })
      }
      return json({ error: 'Method not allowed' }, 405)
    }

    // Stage 24 — 网页端（经 Tailscale 直连 dev server）读项目文档 / Git 图 / 快照。
    // 取代 Stage 20 的 public/projects 快照包；仓库必须已经在库里登记。
    if (url.pathname === '/api/project/docs' || url.pathname === '/api/project/git') {
      if (request.method !== 'GET') return json({ error: 'Method not allowed' }, 405)
      if (!options.project) return json({ error: 'Project reading is not available' }, 503)
      const repo = await allowedRepo()
      if (!repo) return json({ error: 'Unknown project repo' }, 404)
      return json(
        url.pathname === '/api/project/docs'
          ? await options.project.docs(repo)
          : await options.project.graph(repo),
      )
    }

    if (url.pathname === '/api/project/image' && request.method === 'GET') {
      if (!options.project) return json({ error: 'Project reading is not available' }, 503)
      const repo = await allowedRepo()
      if (!repo) return json({ error: 'Unknown project repo' }, 404)
      const image = await options.project.image(repo, url.searchParams.get('rel') ?? '')
      if (!image.ok || !image.dataUrl) {
        return json({ error: image.error ?? 'Image not found' }, 404)
      }
      // `<img src>` 直接指向这里，所以回原始字节而不是 data URL。
      const mime = image.dataUrl.slice(5, image.dataUrl.indexOf(';')) || 'image/png'
      const binary = atob(image.dataUrl.slice(image.dataUrl.indexOf(',') + 1))
      const bytes = new Uint8Array(binary.length)
      for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
      return new Response(bytes, {
        headers: { 'content-type': mime, 'cache-control': 'no-store' },
      })
    }

    // Stage 3: chat updates without polling. The page only needs the task id;
    // it then reloads the library through /api/library and merges as usual.
    if (url.pathname === '/api/chat/events' && request.method === 'GET') {
      let controllerRef: ReadableStreamDefaultController<Uint8Array> | null = null
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controllerRef = controller
          chatClients.add(controller)
          send(controller, 'ready', JSON.stringify({ ok: true }))
        },
        cancel() {
          if (controllerRef) chatClients.delete(controllerRef)
        },
      })
      return new Response(stream, {
        status: 200,
        headers: {
          'content-type': 'text/event-stream',
          'cache-control': 'no-cache, no-transform',
          connection: 'keep-alive',
        },
      })
    }

    // Stage 2: one user message → one or more built-in agent replies.
    if (url.pathname === '/api/chat/send' && request.method === 'POST') {
      if (!options.dispatch) return json({ error: 'Agent dispatch is not available' }, 503)
      let body: unknown
      try {
        body = await request.json()
      } catch {
        return json({ error: 'Parse error' }, 400)
      }
      const record = body as {
        taskId?: unknown
        task?: unknown
        projectId?: unknown
        project?: unknown
        text?: unknown
        agentId?: unknown
        agentIds?: unknown
      }
      const taskId = typeof record.taskId === 'string' ? record.taskId : typeof record.task === 'string' ? record.task : ''
      const projectId =
        typeof record.projectId === 'string'
          ? record.projectId
          : typeof record.project === 'string'
            ? record.project
            : ''
      const text = typeof record.text === 'string' ? record.text : ''
      const agentIds = [
        ...(Array.isArray(record.agentIds)
          ? record.agentIds.filter((id): id is string => typeof id === 'string')
          : []),
        ...(typeof record.agentId === 'string' ? [record.agentId] : []),
      ]
      try {
        const result = await sendChatToAgents({
          store,
          dispatch: options.dispatch,
          taskId,
          projectId,
          text,
          agentIds,
        })
        options.onActivity?.({ tool: 'chat_send', at: nowIso() })
        broadcastChat({
          type: 'chat',
          taskId: taskId || null,
          projectId: projectId || null,
          source: 'agent',
          count: result.replies.length,
        })
        return json({ ok: true, ...result })
      } catch (error) {
        return json({ ok: false, error: error instanceof Error ? error.message : String(error) }, 400)
      }
    }

    // Stage 20: 从本机导入 ChatRoom-4-Agent 的黑板镜像。网页端跨设备时
    // 后端读不到文件，会以 400 + JSON 错误返回，前端可原样展示。
    if (url.pathname === '/api/rooms/import' && request.method === 'POST') {
      if (!options.importRooms) return json({ ok: false, error: 'Room import is not available' }, 503)
      try {
        const result = await options.importRooms()
        options.onActivity?.({ tool: 'room_import', at: nowIso() })
        return json({ ok: true, ...result })
      } catch (error) {
        return json({ ok: false, error: error instanceof Error ? error.message : String(error) }, 400)
      }
    }

    // Stage 20：网页端写黑板镜像。与上面的导入一样，只在能读到本地库的
    // 后端上可用；跨设备失败时以 400 JSON 返回，前端原样展示。
    if (url.pathname === '/api/rooms/topics' && request.method === 'POST') {
      const body = await readJson()
      if (!body) return json({ ok: false, error: 'Parse error' }, 400)
      try {
        const result = await createRoomTopicSynced(store, {
          roomId:
            typeof body.roomId === 'string'
              ? body.roomId
              : typeof body.room === 'string'
                ? body.room
                : undefined,
          title: String(body.title ?? ''),
          kind: body.kind === 'request' ? 'request' : 'note',
          body: typeof body.body === 'string' ? body.body : '',
          createdBy: typeof body.createdBy === 'string' && body.createdBy ? body.createdBy : 'human',
        }, options.roomService?.() ?? null)
        options.onActivity?.({ tool: 'room_create_topic', at: nowIso() })
        return json({ ok: true, ...result })
      } catch (error) {
        return json({ ok: false, error: error instanceof Error ? error.message : String(error) }, 400)
      }
    }

    // 外部代理卡：注册与删除。鉴权与上面的 /api/* 完全一致。
    if (url.pathname === '/api/rooms/agents' && request.method === 'POST') {
      const body = await readJson()
      if (!body) return json({ ok: false, error: 'Parse error' }, 400)
      try {
        const result = await addRoomAgent(store, {
          roomId:
            typeof body.roomId === 'string'
              ? body.roomId
              : typeof body.room === 'string'
                ? body.room
                : '',
          name: String(body.name ?? ''),
          url: String(body.url ?? ''),
          description: typeof body.description === 'string' ? body.description : '',
          agentId: typeof body.agentId === 'string' ? body.agentId : null,
          skillId: typeof body.skillId === 'string' ? body.skillId : null,
          timeoutMs: typeof body.timeoutMs === 'number' ? body.timeoutMs : undefined,
        })
        options.onActivity?.({ tool: 'room_agent_add', at: nowIso() })
        return json({ ok: true, ...result })
      } catch (error) {
        return json({ ok: false, error: error instanceof Error ? error.message : String(error) }, 400)
      }
    }

    const roomAgentPrefix = '/api/rooms/agents/'
    if (url.pathname.startsWith(roomAgentPrefix) && request.method === 'DELETE') {
      let id: string
      try {
        id = decodeURIComponent(url.pathname.slice(roomAgentPrefix.length))
      } catch {
        return json({ ok: false, error: 'Invalid agent id' }, 400)
      }
      try {
        const result = await removeRoomAgent(store, id)
        options.onActivity?.({ tool: 'room_agent_remove', at: nowIso() })
        return json({ ok: true, ...result })
      } catch (error) {
        return json({ ok: false, error: error instanceof Error ? error.message : String(error) }, 400)
      }
    }

    if (url.pathname === '/api/rooms/posts' && request.method === 'POST') {
      const body = await readJson()
      if (!body) return json({ ok: false, error: 'Parse error' }, 400)
      try {
        const result = await postRoomPostSynced(store, {
          topicId: String(body.topicId ?? body.topic ?? ''),
          body: String(body.body ?? ''),
          sender: body.sender === 'agent' ? 'agent' : 'human',
          agentId: typeof body.agentId === 'string' ? body.agentId : undefined,
          agentName: typeof body.agentName === 'string' ? body.agentName : undefined,
        }, options.roomService?.() ?? null)
        options.onActivity?.({ tool: 'room_post', at: nowIso() })
        return json({ ok: true, ...result })
      } catch (error) {
        return json({ ok: false, error: error instanceof Error ? error.message : String(error) }, 400)
      }
    }

    if (url.pathname === '/api/rooms/resolve' && request.method === 'POST') {
      const body = await readJson()
      if (!body) return json({ ok: false, error: 'Parse error' }, 400)
      try {
        const result = await resolveRoomTopicSynced(store, {
          topicId: String(body.topicId ?? body.topic ?? ''),
          resolved: body.resolved !== false,
        }, options.roomService?.() ?? null)
        options.onActivity?.({ tool: 'room_resolve', at: nowIso() })
        return json({ ok: true, ...result })
      } catch (error) {
        return json({ ok: false, error: error instanceof Error ? error.message : String(error) }, 400)
      }
    }

    // Stage 25 — ChatRoom 实时名册与「召唤它自己的 Agent」。
    if (url.pathname === '/api/chatroom/agents' && request.method === 'GET') {
      const service = options.roomService?.() ?? null
      if (!service) return json({ ok: true, agents: [] })
      try {
        return json({ ok: true, agents: await listChatRoomAgents(service) })
      } catch (error) {
        return json(
          { ok: false, agents: [], error: error instanceof Error ? error.message : String(error) },
          502,
        )
      }
    }

    if (url.pathname === '/api/chatroom/summon' && request.method === 'POST') {
      const body = await readJson()
      if (!body) return json({ ok: false, error: 'Parse error' }, 400)
      const service = options.roomService?.() ?? null
      if (!service) return json({ ok: false, error: 'ChatRoom service is not running' }, 503)
      try {
        const result = await summonChatRoomAgent(
          store,
          {
            topicId: String(body.topicId ?? body.topic ?? ''),
            agentId: String(body.agentId ?? ''),
            agentName: typeof body.agentName === 'string' ? body.agentName : undefined,
          },
          service,
        )
        options.onActivity?.({ tool: 'room_summon_chatroom', at: nowIso() })
        return json({ ok: true, ...result })
      } catch (error) {
        return json({ ok: false, error: error instanceof Error ? error.message : String(error) }, 400)
      }
    }

    if (url.pathname === '/api/rooms/summon' && request.method === 'POST') {
      if (!options.dispatch) return json({ ok: false, error: 'Agent dispatch is not available' }, 503)
      const body = await readJson()
      if (!body) return json({ ok: false, error: 'Parse error' }, 400)
      try {
        const result = await summonRoom(
          store,
          {
            topicId: String(body.topicId ?? body.topic ?? ''),
            agentIds: Array.isArray(body.agentIds)
              ? body.agentIds.filter((id): id is string => typeof id === 'string')
              : [],
          },
          (params) => options.dispatch!(params),
        )
        options.onActivity?.({ tool: 'room_summon', at: nowIso() })
        return json({ ok: true, ...result })
      } catch (error) {
        return json({ ok: false, error: error instanceof Error ? error.message : String(error) }, 400)
      }
    }

    if (!authorize(request)) {
      const hint = options.tokenHint
        ? `send 'Authorization: Bearer <token>' (or ?token=<token>). The token is in Todo → Settings → MCP`
        : 'send the token in the Authorization header'
      return json(
        {
          jsonrpc: '2.0',
          id: null,
          error: {
            code: -32001,
            message: `Unauthorized — ${hint}${options.tokenHint ? `, also written to ${options.tokenHint}` : ''}`,
          },
        },
        401,
        { 'www-authenticate': 'Bearer' },
      )
    }

    if (url.pathname === '/mcp' && request.method === 'POST') {
      let body: unknown
      try {
        body = await request.json()
      } catch {
        return json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }, 400)
      }
      const { status, payload } = await handleHttp(body)
      if (payload === null) return new Response(null, { status, headers: jsonHeaders() })
      return json(payload, status)
    }

    if (url.pathname === '/sse' && request.method === 'GET') {
      const sessionId = createId('sess')
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          sessions.set(sessionId, controller)
          send(controller, 'endpoint', `/messages?sessionId=${sessionId}&token=${encodeURIComponent(token)}`)
        },
        cancel() {
          sessions.delete(sessionId)
        },
      })
      return new Response(stream, {
        status: 200,
        headers: {
          'content-type': 'text/event-stream',
          'cache-control': 'no-cache, no-transform',
          connection: 'keep-alive',
          'access-control-allow-origin': '*',
        },
      })
    }

    if (url.pathname === '/messages' && request.method === 'POST') {
      const sessionId = url.searchParams.get('sessionId') ?? ''
      const controller = sessions.get(sessionId)
      if (!controller) return json({ error: 'Unknown session' }, 404)
      let body: unknown
      try {
        body = await request.json()
      } catch {
        return json({ error: 'Parse error' }, 400)
      }
      const { payload } = await handleHttp(body)
      if (payload) {
        const messages = Array.isArray(payload) ? payload : [payload]
        for (const message of messages) send(controller, 'message', JSON.stringify(message))
      }
      return new Response('Accepted', { status: 202, headers: jsonHeaders() })
    }

    return json({ error: 'Not found' }, 404)
  }

  return {
    async start(): Promise<McpServerHandle> {
      const tryServe = (port: number) =>
        tjs.serve({ fetch: fetchHandler, port, listenIp: '127.0.0.1' })

      let server: ReturnType<typeof tjs.serve>
      try {
        server = tryServe(options.port)
      } catch {
        log(`port ${options.port} busy, picking a free one`)
        server = tryServe(0)
      }

      const port = server.port
      const base = `http://127.0.0.1:${port}`

      return {
        port,
        url: `${base}/mcp`,
        sseUrl: `${base}/sse`,
        async close() {
          for (const controller of sessions.values()) {
            try {
              controller.close()
            } catch {
              // already closed
            }
          }
          sessions.clear()
          await server.close()
        },
      }
    },
  }
}

class RpcToolError extends Error {}

export { RpcToolError }
