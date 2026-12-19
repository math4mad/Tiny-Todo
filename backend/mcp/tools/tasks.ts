/** MCP tool domain: tasks. */
import { createId, type Task } from '../../../src/shared/types'
import {
  dayKey,
  resolveWhen,
  resolveDate,
  resolveStage,
  resolvePriority,
  TASK_VIEWS,
  isOpen,
  taskIsToday,
  presentTask,
  text,
  findProject,
  findProposal,
  findTask,
  ensureTags,
  applyStage,
} from '../present'
import { RpcToolError, type Json, type ToolCallContext } from '../types'

export const tasksTools = [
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
        proposal: {
          type: 'string',
          description: 'Proposal id or title — only cards attached to that same-origin node',
        },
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
    name: 'create_task',
    title: 'Create a to-do',
    description:
      'Create a to-do. `when` accepts today/tomorrow/someday/YYYY-MM-DD. `project` and `tags` accept titles (new tags are created). `review: true` requires a project; personal reminders in Inbox cannot hand in for review. `commit`, `machine` and `model` record what the work landed in — the Git tab matches a to-do to a commit by prefix.',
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
        proposalId: {
          type: 'string',
          description: 'the same-origin proposal this card belongs to (P0-6 aggregation node)',
        },
        commit: { type: 'string', description: 'git sha the work landed in (short is fine)' },
        branch: { type: 'string', description: 'git branch the work happened on' },
        worktree: { type: 'string', description: 'linked worktree folder or name hint (empty = main tree)' },
        stageUri: {
          type: 'string',
          description: 'tiny-todo://projects/<key>/stages/<StageN.md> URI of the audit note (copy it from the project Stages tab)',
        },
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
      'Update fields of a to-do. Pass `project: null` to move it to Inbox, `when: null` to clear the schedule. Setting stage=done completes it. `review: true` requires a project (attach one in the same call or beforehand). `commit`/`branch`/`worktree`/`stageUri`/`machine`/`model` record where the work landed and its Stage audit note (empty string clears one).',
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
        proposalId: {
          type: ['string', 'null'],
          description:
            'attach to a proposal id/title, or null to detach; one card belongs to one proposal',
        },
        commit: { type: ['string', 'null'] },
        branch: { type: ['string', 'null'] },
        worktree: { type: ['string', 'null'] },
        stageUri: { type: ['string', 'null'] },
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
    name: 'board',
    title: 'Read the board',
    description: 'The four kanban columns (inbox, todo, doing, done) with their cards.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'list_tags',
    title: 'List tags',
    description: 'List tags and how many open to-dos carry each.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'delete_tag',
    title: 'Delete a tag',
    description: 'Soft-delete a tag and remove it from every to-do.',
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
  },
]

/** Dispatch the tasks tools; returns null when `name` belongs to another domain. */
export async function handleTasks(ctx: ToolCallContext): Promise<Json | null> {
  const { name, args, store, options, library, stamp } = ctx
  switch (name) {
    case 'list_tasks': {
      const view = typeof args.view === 'string' ? args.view : null
      const stage = resolveStage(args.stage)
      const status = typeof args.status === 'string' ? args.status : 'open'
      const query = typeof args.query === 'string' ? args.query.trim().toLowerCase() : ''
      const limit = Math.min(Math.max(Number(args.limit) || 50, 1), 200)
      const project =
        typeof args.project === 'string' ? findProject(library, args.project) : undefined
      const proposal =
        typeof args.proposal === 'string' ? findProposal(library, args.proposal) : undefined
      const tagTitle =
        typeof args.tag === 'string' ? args.tag.trim().replace(/^#/, '').toLowerCase() : null

      let tasks = library.tasks.filter((task) => !task.deletedAt)
      if (status === 'open') tasks = tasks.filter(isOpen)
      else if (status !== 'all') tasks = tasks.filter((task) => task.status === status)
      if (stage) tasks = tasks.filter((task) => task.stage === stage)
      if (project) tasks = tasks.filter((task) => task.projectId === project.id)
      if (proposal) tasks = tasks.filter((task) => task.proposalId === proposal.id)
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
        const proposalRef = typeof args.proposalId === 'string' ? args.proposalId : null
        const proposal = proposalRef ? findProposal(lib, proposalRef) : undefined
        if (proposalRef && !proposal) throw new RpcToolError(`No proposal matching “${proposalRef}”`)
        if (args.review === true && !project) {
          throw new RpcToolError(
            'review: true requires a project; personal reminders in Inbox (no project) cannot be handed in for review — attach a project first',
          )
        }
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
          reviewNote: '',
          sourceTaskId: typeof args.sourceTaskId === 'string' ? args.sourceTaskId : null,
          sourceMemoId: typeof args.sourceMemoId === 'string' ? args.sourceMemoId : null,
          proposalId: proposal ? proposal.id : null,
          order: Date.now(),
          commit: typeof args.commit === 'string' ? args.commit.trim() : '',
          branch: typeof args.branch === 'string' ? args.branch.trim() : '',
          worktree: typeof args.worktree === 'string' ? args.worktree.trim() : '',
          stageUri: typeof args.stageUri === 'string' ? args.stageUri.trim() : '',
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
        if (args.proposalId === null) patch.proposalId = null
        else if (typeof args.proposalId === 'string') {
          const proposal = findProposal(lib, args.proposalId)
          if (!proposal) throw new RpcToolError(`No proposal matching “${args.proposalId}”`)
          patch.proposalId = proposal.id
        }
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
        for (const key of ['commit', 'branch', 'worktree', 'stageUri', 'machine', 'model'] as const) {
          if (!(key in args)) continue
          const value = args[key]
          if (value === null) patch[key] = ''
          else if (typeof value === 'string') patch[key] = value.trim()
        }

        const merged: Task = { ...task, ...patch }
        if (args.review === true && !merged.projectId) {
          throw new RpcToolError(
            'review: true requires a project; personal reminders in Inbox (no project) cannot be handed in for review — attach a project first',
          )
        }
        if (Array.isArray(args.tags)) {
          const titles = args.tags.filter((item): item is string => typeof item === 'string')
          // `merged` is what gets persisted; assign to it directly so a tag
          // patch is never silently dropped after the review gate.
          merged.tagIds = ensureTags(lib, titles, stamp)
        }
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

    case 'list_tags': {
      const tags = library.tags
        .filter((tag) => !tag.deletedAt)
        .sort(
          (a, b) =>
            Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) ||
            a.order - b.order ||
            a.title.localeCompare(b.title),
        )
        .map((tag) => ({
          id: tag.id,
          title: tag.title,
          color: tag.color,
          pinned: tag.pinned,
          openTasks: library.tasks.filter((task) => task.tagIds.includes(tag.id) && isOpen(task))
            .length,
        }))
      return text({ count: tags.length, tags })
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

    default:
      return null
  }
}
