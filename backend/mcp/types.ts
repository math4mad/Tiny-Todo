/** Shared contracts for the MCP server modules. */
import type { Library } from '../../src/shared/types'
import type { SkillCatalog } from '../../src/shared/skills'
import type { ProjectDocs } from '../../src/shared/docs'
import type { GitCommitDetail, GitGraph } from '../../src/shared/git'
import type { CodeDiff, CodeFile, CodeTree } from '../../src/shared/code'
import type { RepoRef, ChatRoomConfig, ChatRoomStatus } from '../../src/shared/types'
import type { ProjectFile } from '../../src/shared/projectFile'
import type { ProjectBoardFile } from '../../src/shared/projectBoard'
import type { ScanResult } from '../../src/shared/projectScan'
import type { ChatRoomService } from '../chatRoomBridge'
import type { AuditSource } from '../audit'

export type Json = Record<string, unknown>

/** A tool call failed in a way the client should see as text, not a crash. */
export class RpcToolError extends Error {}

export interface McpStore {
  /** Freshest library: merge of what the page last saved and what is on disk. */
  read(): Promise<Library>
  /** Apply a pure mutation and persist it; resolves with the merged library. */
  write(mutate: (library: Library) => Library, source?: AuditSource): Promise<Library>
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
  /** P1-1 — the shared runtime snapshot served on GET /health. */
  health?: () => Promise<Json>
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
    /** Stage 42 — the read-only code view, for the web build too. */
    files?: (repo: RepoRef) => Promise<CodeTree>
    file?: (repo: RepoRef, rel: string) => Promise<CodeFile>
    /** Stage 42 — one file's two versions around a commit (the review diff). */
    fileDiff?: (repo: RepoRef, rel: string, hash: string) => Promise<CodeDiff>
    /** Stage 42 — one commit's file list, for the review dialog (web build). */
    commit?: (repo: RepoRef, hash: string) => Promise<GitCommitDetail>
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
  projectFileFor?: (project: import('../../src/shared/types').Project) => ProjectFile
  /** Stage 67: read a newly adopted folder's `.ProjectTask/board.json`. */
  readProjectBoard?: (dir: string) => Promise<ProjectBoardFile | null>
}

/** Everything a tool-domain handler needs for one call. */
export interface ToolCallContext {
  /** Tool name being dispatched, e.g. `create_task`. */
  name: string
  /** Raw JSON-RPC arguments for this call. */
  args: Json
  /** Library snapshot taken when the call started. */
  library: Library
  /** Timestamp shared by every mutation in this call. */
  stamp: string
  store: McpStore
  options: McpOptions
  /** Push a chat-change event to subscribed web pages. */
  broadcastChat: (payload: unknown) => void
  log: (message: string) => void
}

/** One tool domain: definitions plus the dispatcher for its tools. */
export type ToolHandler = (
  ctx: ToolCallContext,
) => Promise<Json | null>
