// P1-1 — one reusable app-tool dispatcher.
//
// The HTTP MCP server and the global assistant both call the same tool
// handlers through this module, so read/write validation and the write queue
// stay identical without the assistant opening an HTTP connection back into
// the app's own MCP port.
import { blackboardTools } from '../blackboardApi'
import { alignmentTools, handleAlignment } from './tools/alignment'
import { commentsTools, handleComments } from './tools/comments'
import { consultationsTools, handleConsultations } from './tools/consultations'
import { linksTools, handleLinks } from './tools/links'
import { tasksTools, handleTasks } from './tools/tasks'
import { projectsTools, handleProjects } from './tools/projects'
import { proposalsTools, handleProposals } from './tools/proposals'
import { memosTools, handleMemos } from './tools/memos'
import { skillsTools, handleSkills } from './tools/skills'
import { seatsTools, handleSeats } from './tools/seats'
import { runsTools, handleRuns } from './tools/runs'
import { capabilitiesTools, handleCapabilities } from './tools/capabilities'
import {
  effectiveToolDescription,
  isToolEnabled,
  MCP_TOOL_METADATA,
  normalizeMcpToolPolicy,
  toolAnnotations,
} from '../../src/shared/mcpTools'
import { nowIso, text } from './present'
import { RpcToolError, type Json, type McpOptions, type McpStore, type ToolCallContext } from './types'

export const TODO_TOOL_DEFINITIONS = [
  ...blackboardTools(),
  ...tasksTools,
  ...projectsTools,
  ...proposalsTools,
  ...consultationsTools,
  ...alignmentTools,
  ...memosTools,
  ...skillsTools,
  ...linksTools,
  ...seatsTools,
  ...runsTools,
  ...commentsTools,
  ...capabilitiesTools,
]

/** Effective tools/list for a policy: disabled tools removed, descriptions/annotations applied. */
export function effectiveToolDefinitions(rawPolicy?: unknown) {
  const policy = normalizeMcpToolPolicy(rawPolicy)
  return TODO_TOOL_DEFINITIONS.filter((tool) => isToolEnabled(tool.name, policy)).map((tool) => {
    const meta = MCP_TOOL_METADATA[tool.name]
    const annotations = meta
      ? toolAnnotations(meta)
      : { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false }
    return {
      ...tool,
      description: effectiveToolDescription(tool.name, tool.description, policy),
      annotations,
    }
  })
}

const HANDLERS = [
  handleTasks,
  handleProjects,
  handleProposals,
  handleConsultations,
  handleAlignment,
  handleMemos,
  handleSkills,
  handleLinks,
  handleSeats,
  handleRuns,
  handleComments,
  handleCapabilities,
]

/** Tool names the global assistant may call automatically (read-only). */
export const ASSISTANT_READ_ONLY_TOOLS = new Set([
  'list_tasks',
  'get_task',
  'board',
  'list_projects',
  'list_proposals',
  'get_proposal',
  'get_alignment',
  'list_resolutions',
  'get_plan_ledger',
  'list_review_comments',
  'list_consultations',
  'get_consultation',
  'list_memos',
  'get_memo',
  'list_tags',
  'route_skills',
  'read_skill',
])

export interface TodoToolDispatcher {
  callTool(name: string, args: Json): Promise<Json>
}

export interface TodoToolDispatcherInput {
  store: McpStore
  options: McpOptions
  log?: (message: string) => void
}

export function createTodoToolDispatcher(input: TodoToolDispatcherInput): TodoToolDispatcher {
  const { store, options } = input
  const log = input.log ?? (() => undefined)

  return {
    async callTool(name: string, args: Json): Promise<Json> {
      // Stage 18：黑板与模型能力不读写 library，交给独立 handler。
      if (
        name.startsWith('blackboard_') ||
        name.startsWith('sync_')
      ) {
        if (!options.blackboard) throw new RpcToolError('Blackboard is not available')
        const result = await options.blackboard(name, args)
        options.onActivity?.({ tool: name, at: nowIso() })
        return text(result)
      }

      const ctx: ToolCallContext = {
        name,
        args,
        library: await store.read(),
        stamp: nowIso(),
        store,
        options,
        log,
      }
      for (const handler of HANDLERS) {
        const result = await handler(ctx)
        if (result !== null) return result
      }
      throw new RpcToolError(`Unknown tool: ${name}`)
    },
  }
}

/** Unwrap the `{ content: [{ type:'text', text }] }` envelope tools return. */
export function toolResultText(result: Json): string {
  const content = Array.isArray(result.content) ? result.content : []
  const first = content[0] as { text?: unknown } | undefined
  if (first && typeof first.text === 'string') return first.text
  try {
    return JSON.stringify(result)
  } catch {
    return String(result)
  }
}
