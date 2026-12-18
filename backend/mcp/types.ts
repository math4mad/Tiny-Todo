/** Shared contracts for the MCP server modules. */
import type { Library } from '../../src/shared/types'
import type { SkillCatalog, SkillMap, SkillMapEntry, SkillReadResult } from '../../src/shared/skills'
import type { McpToolPolicy } from '../../src/shared/mcpTools'
import type { ProjectDocs } from '../../src/shared/docs'
import type { GitCommitDetail, GitGraph } from '../../src/shared/git'
import type { CodeDiff, CodeFile, CodeTree } from '../../src/shared/code'
import type { RepoRef } from '../../src/shared/types'
import type { ProjectFile } from '../../src/shared/projectFile'
import type { ProjectBoardFile } from '../../src/shared/projectBoard'
import type { ScanResult } from '../../src/shared/projectScan'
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
  health?: () => Promise<unknown>
  onLog?: (message: string) => void
  /** Live SKILL-ROUTE catalog; absent = skill tools report an empty catalog. */
  catalog?: () => Promise<SkillCatalog | null>
  /** Live SKILL-ROUTE routing map (`data/skill-map.json`); null = missing/invalid. */
  skillMap?: () => Promise<SkillMap | null>
  /** Test hook: override the on-disk reader; production uses readSkillSection(map.roots). */
  readSkill?: (skill: SkillMapEntry, section?: string) => Promise<SkillReadResult>
  /** Effective machine-local MCP tool policy (absent = all tools enabled, default descriptions). */
  toolPolicy?: () => Promise<McpToolPolicy> | McpToolPolicy
  /** Stage 18: blackboard tools, backed by the shared handler. */
  blackboard?: (tool: string, args: Json) => Promise<unknown>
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
    seat: 'pi'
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
  log: (message: string) => void
}

/** One tool domain: definitions plus the dispatcher for its tools. */
export type ToolHandler = (
  ctx: ToolCallContext,
) => Promise<Json | null>
