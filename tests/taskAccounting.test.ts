import { describe, expect, it } from 'vitest'
import { normalizeLibrary } from '../src/shared/library'
import { dayKey } from '../src/shared/dates'
import { LIBRARY_VERSION } from '../src/shared/types'
import { canHandInForReview, isPersonalTask } from '../src/shared/review'
import { entitiesActions, entitiesReducer } from '../src/store/librarySlice'
import { handleTasks } from '../backend/mcp/tools/tasks'
import { TODO_TOOL_DEFINITIONS } from '../backend/mcp/dispatch'
import {
  RpcToolError,
  type Json,
  type McpOptions,
  type McpStore,
  type ToolCallContext,
} from '../backend/mcp/types'

const T1 = '2026-12-18T00:00:00.000Z'
const STAMP = '2026-12-19T03:00:00.000Z'

function makeLibrary() {
  return normalizeLibrary({
    version: 19,
    projects: [
      {
        id: 'proj_todo',
        key: 'tinytodo',
        title: 'TinyTodo',
        order: 1,
        createdAt: T1,
        updatedAt: T1,
      },
    ],
    tasks: [
      {
        id: 'task_personal',
        title: 'Buy milk',
        projectId: null,
        stage: 'inbox',
        status: 'open',
        order: 1,
        createdAt: T1,
        updatedAt: T1,
      },
      {
        id: 'task_project',
        title: 'Fix bug',
        projectId: 'proj_todo',
        stage: 'todo',
        status: 'open',
        order: 2,
        createdAt: T1,
        updatedAt: T1,
      },
      {
        id: 'task_legacy_review',
        title: 'Legacy personal review',
        projectId: null,
        stage: 'inbox',
        status: 'open',
        reviewAt: T1,
        order: 3,
        createdAt: T1,
        updatedAt: T1,
      },
    ],
  })
}

function makeHarness(initial = makeLibrary()) {
  let current = initial
  let writes = 0
  const store: McpStore = {
    read: async () => current,
    write: async (mutate) => {
      writes += 1
      current = mutate(current)
      return current
    },
  }
  const options: McpOptions = {
    store,
    token: 't',
    apiToken: 'a',
    port: 0,
    version: 'test',
  }
  const call = (name: string, args: Json): Promise<Json | null> =>
    handleTasks({
      name,
      args,
      library: current,
      stamp: STAMP,
      store,
      options,
      log: () => {},
    } satisfies ToolCallContext)
  return {
    call,
    get: () => current,
    writeCount: () => writes,
  }
}

function parsePayload(result: Json | null): Record<string, unknown> {
  if (!result) throw new Error('expected a result')
  const content = result.content as { text: string }[]
  return JSON.parse(content[0].text) as Record<string, unknown>
}

describe('task accounting predicates', () => {
  it('treats projectId: null (Inbox) as a personal reminder', () => {
    expect(isPersonalTask({ projectId: null })).toBe(true)
    expect(isPersonalTask({ projectId: 'proj_todo' })).toBe(false)
    expect(canHandInForReview({ projectId: null })).toBe(false)
    expect(canHandInForReview({ projectId: 'proj_todo' })).toBe(true)
  })

  it('keeps scheduling values mapped through taskUpdated', () => {
    expect(LIBRARY_VERSION).toBe(19)
    const lib = normalizeLibrary({
      version: 19,
      tasks: [
        {
          id: 'task_inbox',
          title: 'Inbox item',
          projectId: null,
          stage: 'inbox',
          status: 'open',
          order: 1,
          createdAt: T1,
          updatedAt: T1,
        },
      ],
    })
    const base = entitiesReducer(undefined, entitiesActions.hydrate(lib))
    const values = [
      dayKey(),
      dayKey(new Date(Date.now() + 86_400_000)),
      'someday' as const,
      null,
    ]
    for (const when of values) {
      const next = entitiesReducer(
        base,
        entitiesActions.taskUpdated({ id: 'task_inbox', patch: { when } }),
      )
      const task = next.tasks.entities.task_inbox
      expect(task?.when).toBe(when)
      expect(task?.stage).toBe(when === null ? 'inbox' : 'todo')
    }
  })
})

describe('MCP review gate', () => {
  it('rejects create_task with review: true and no project without writing', async () => {
    const harness = makeHarness()
    const before = harness.get()
    await expect(
      harness.call('create_task', { title: 'Personal reminder', review: true }),
    ).rejects.toBeInstanceOf(RpcToolError)
    const after = harness.get()
    expect(after.tasks).toHaveLength(before.tasks.length)
    expect(after.tasks.some((task) => task.title === 'Personal reminder')).toBe(false)
    expect(after.tasks.every((task) => task.reviewAt === null || task.id === 'task_legacy_review')).toBe(true)
  })

  it('allows create_task with review: true when a project is attached', async () => {
    const harness = makeHarness()
    const result = await harness.call('create_task', {
      title: 'Reviewable work',
      project: 'TinyTodo',
      review: true,
    })
    const payload = parsePayload(result)
    const task = payload.task as { projectId: string; reviewAt: string | null }
    expect(task.projectId).toBe('proj_todo')
    expect(task.reviewAt).toBe(STAMP)
  })

  it('rejects update_task with review: true when the final task has no project', async () => {
    const harness = makeHarness()
    const before = harness.get()
    const beforePersonal = before.tasks.find((task) => task.id === 'task_personal')
    await expect(
      harness.call('update_task', { id: 'task_personal', review: true }),
    ).rejects.toBeInstanceOf(RpcToolError)
    const after = harness.get().tasks.find((task) => task.id === 'task_personal')
    expect(after).toEqual(beforePersonal)
    expect(after?.reviewAt).toBeNull()

    // Detaching the project in the same call also leaves no project.
    await expect(
      harness.call('update_task', { id: 'task_project', projectId: null, review: true }),
    ).rejects.toBeInstanceOf(RpcToolError)
    expect(harness.get().tasks.find((task) => task.id === 'task_project')?.projectId).toBe(
      'proj_todo',
    )

    // A rejected hand-in must not mutate tags or any other library field.
    const beforeTags = harness.get().tags
    await expect(
      harness.call('update_task', {
        id: 'task_personal',
        tags: ['should-not-exist'],
        review: true,
      }),
    ).rejects.toBeInstanceOf(RpcToolError)
    expect(harness.get().tags).toEqual(beforeTags)
    expect(harness.get().tags.some((tag) => tag.title === 'should-not-exist')).toBe(false)
  })

  it('applies tags to the task on a successful update_task (no orphan tag)', async () => {
    const harness = makeHarness()
    const result = await harness.call('update_task', {
      id: 'task_personal',
      tags: ['refactor'],
    })
    const task = parsePayload(result).task as { tags: string[] }
    const tag = harness.get().tags.find((item) => item.title === 'refactor')
    if (!tag) throw new Error('expected the refactor tag to exist')
    expect(task.tags).toContain('refactor')
    expect(harness.get().tasks.find((item) => item.id === 'task_personal')?.tagIds).toContain(
      tag.id,
    )
  })

  it('allows update_task with review: true when attaching a project in the same call', async () => {
    const harness = makeHarness()
    const result = await harness.call('update_task', {
      id: 'task_personal',
      project: 'TinyTodo',
      review: true,
    })
    const task = parsePayload(result).task as { projectId: string; reviewAt: string | null }
    expect(task.projectId).toBe('proj_todo')
    expect(task.reviewAt).toBe(STAMP)
  })

  it('keeps project tasks able to hand in for review and clear review', async () => {
    const harness = makeHarness()
    const result = await harness.call('update_task', { id: 'task_project', review: true })
    expect((parsePayload(result).task as { reviewAt: string | null }).reviewAt).toBe(STAMP)
    const cleared = await harness.call('update_task', { id: 'task_project', review: false })
    expect((parsePayload(cleared).task as { reviewAt: string | null }).reviewAt).toBeNull()
  })

  it('keeps legacy personal reviewAt rows readable and processable without migration', async () => {
    const lib = makeLibrary()
    expect(lib.tasks.find((task) => task.id === 'task_legacy_review')?.reviewAt).toBe(T1)
    const harness = makeHarness(lib)

    const read = await harness.call('get_task', { id: 'task_legacy_review' })
    expect((parsePayload(read) as { reviewAt: string | null }).reviewAt).toBe(T1)

    const listed = await harness.call('list_tasks', { status: 'all', query: 'Legacy personal' })
    const tasks = parsePayload(listed).tasks as { id: string; reviewAt: string | null }[]
    expect(tasks.some((task) => task.id === 'task_legacy_review' && task.reviewAt === T1)).toBe(true)

    const cleared = await harness.call('update_task', {
      id: 'task_legacy_review',
      review: false,
    })
    expect((parsePayload(cleared).task as { reviewAt: string | null }).reviewAt).toBeNull()

    const completed = await harness.call('complete_task', { id: 'task_legacy_review' })
    expect((parsePayload(completed).task as { status: string }).status).toBe('completed')
  })

  it('records and clears task branch / worktree hints through MCP', async () => {
    const harness = makeHarness()
    const created = await harness.call('create_task', {
      title: 'Worktree card',
      branch: ' Agent-Self-Evolve ',
      worktree: ' TIny-Todo-Agent-self-evolve ',
      stageUri: ' tiny-todo://projects/tinytodo/stages/Stage84.md ',
    })
    const task = parsePayload(created).task as {
      id: string
      branch: string
      worktree: string
      stageUri: string
    }
    expect(task).toMatchObject({
      branch: 'Agent-Self-Evolve',
      worktree: 'TIny-Todo-Agent-self-evolve',
      stageUri: 'tiny-todo://projects/tinytodo/stages/Stage84.md',
    })
    const updated = await harness.call('update_task', {
      id: task.id,
      branch: null,
      worktree: '',
      stageUri: null,
    })
    expect(parsePayload(updated).task).toMatchObject({ branch: '', worktree: '', stageUri: '' })
    expect(harness.get().tasks.find((item) => item.id === task.id)).toMatchObject({
      branch: '',
      worktree: '',
      stageUri: '',
    })
  })

  it('keeps the MCP tool count at 63 with no todos_* tools', () => {
    const names = TODO_TOOL_DEFINITIONS.map((tool) => tool.name)
    expect(names).toHaveLength(63)
    expect(names.some((name) => name.startsWith('todos_'))).toBe(false)
  })
})
