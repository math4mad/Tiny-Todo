/** MCP tool domain: seats. */
import { text, findProject } from '../present'
import { RpcToolError, type Json, type ToolCallContext } from '../types'

export const seatsTools = [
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
]

/** Dispatch the seats tools; returns null when `name` belongs to another domain. */
export async function handleSeats(ctx: ToolCallContext): Promise<Json | null> {
  const { name, args, options, library, stamp } = ctx
  switch (name) {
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

    default:
      return null
  }
}
