/** MCP tool domain: chat. */
import { createId, type ChatMessage } from '../../../src/shared/types'
import { text, presentChatMessage, findProject, findTaskRef } from '../present'
import { RpcToolError, type Json, type ToolCallContext } from '../types'

export const chatTools = [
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
]

/** Dispatch the chat tools; returns null when `name` belongs to another domain. */
export async function handleChat(ctx: ToolCallContext): Promise<Json | null> {
  const { name, args, store, options, library, stamp, broadcastChat } = ctx
  switch (name) {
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

    default:
      return null
  }
}
