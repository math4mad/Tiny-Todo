/** MCP tool domain: memos. */
import { createId, type Memo } from '../../../src/shared/types'
import { memoExcerpt } from '../../../src/shared/library'
import { text, presentMemo, findProject, findTaskRef, findMemo } from '../present'
import { RpcToolError, type Json, type ToolCallContext } from '../types'

export const memosTools = [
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
]

/** Dispatch the memos tools; returns null when `name` belongs to another domain. */
export async function handleMemos(ctx: ToolCallContext): Promise<Json | null> {
  const { name, args, store, options, library, stamp } = ctx
  switch (name) {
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
        const body = typeof args.body === 'string' ? args.body : ''
        const memo: Memo = {
          id,
          taskId: task.id,
          title: typeof args.title === 'string' ? args.title : '',
          body,
          bodyLoaded: true,
          excerpt: memoExcerpt(body),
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
        if (typeof args.body === 'string') {
          patch.body = args.body
          patch.bodyLoaded = true
          patch.excerpt = memoExcerpt(args.body)
        }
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

    default:
      return null
  }
}
