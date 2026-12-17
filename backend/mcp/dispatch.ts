// P1-1 — one reusable app-tool dispatcher.
//
// The HTTP MCP server and the global assistant both call the same tool
// handlers through this module, so read/write validation and the write queue
// stay identical without the assistant opening an HTTP connection back into
// the app's own MCP port.
import { blackboardTools } from '../blackboardApi'
import { linksTools, handleLinks } from './tools/links'
import { tasksTools, handleTasks } from './tools/tasks'
import { projectsTools, handleProjects } from './tools/projects'
import { proposalsTools, handleProposals } from './tools/proposals'
import { memosTools, handleMemos } from './tools/memos'
import { skillsTools, handleSkills } from './tools/skills'
import { roomsTools, handleRooms } from './tools/rooms'
import { seatsTools, handleSeats } from './tools/seats'
import { agentsTools, handleAgents } from './tools/agents'
import { chatTools, handleChat } from './tools/chat'
import { nowIso, text } from './present'
import { RpcToolError, type Json, type McpOptions, type McpStore, type ToolCallContext } from './types'

export const TODO_TOOL_DEFINITIONS = [
  ...blackboardTools(),
  ...tasksTools,
  ...projectsTools,
  ...proposalsTools,
  ...memosTools,
  ...skillsTools,
  ...linksTools,
  ...roomsTools,
  ...seatsTools,
  ...agentsTools,
  ...chatTools,
]

const HANDLERS = [
  handleRooms,
  handleTasks,
  handleProjects,
  handleProposals,
  handleMemos,
  handleSkills,
  handleLinks,
  handleAgents,
  handleSeats,
  handleChat,
]

/** Tool names the global assistant may call automatically (read-only). */
export const ASSISTANT_READ_ONLY_TOOLS = new Set([
  'list_tasks',
  'get_task',
  'board',
  'list_projects',
  'list_proposals',
  'get_proposal',
  'list_memos',
  'get_memo',
  'list_tags',
])

export interface TodoToolDispatcher {
  callTool(name: string, args: Json): Promise<Json>
}

export interface TodoToolDispatcherInput {
  store: McpStore
  options: McpOptions
  broadcastChat?: (payload: unknown) => void
  log?: (message: string) => void
}

export function createTodoToolDispatcher(input: TodoToolDispatcherInput): TodoToolDispatcher {
  const { store, options } = input
  const broadcastChat = input.broadcastChat ?? (() => undefined)
  const log = input.log ?? (() => undefined)

  return {
    async callTool(name: string, args: Json): Promise<Json> {
      // Stage 18：黑板与模型能力不读写 library，交给独立 handler。
      if (
        name.startsWith('blackboard_') ||
        name.startsWith('model_') ||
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
        broadcastChat,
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
