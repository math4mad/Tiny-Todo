import { describe, expect, it } from 'vitest'
import { normalizeLibrary } from '../src/shared/library'
import {
  ASSISTANT_READ_ONLY_TOOLS,
  TODO_TOOL_DEFINITIONS,
  createTodoToolDispatcher,
  toolResultText,
} from '../backend/mcp/dispatch'
import type { McpOptions, McpStore } from '../backend/mcp/types'

const T1 = '2026-12-10T01:00:00.000Z'

describe('shared MCP tool dispatcher', () => {
  it('lets the assistant call the same read-only handlers as MCP', async () => {
    let library = normalizeLibrary({
      version: 15,
      tasks: [
        {
          id: 'task_1',
          title: 'Ship it',
          status: 'open',
          stage: 'todo',
          order: 1,
          createdAt: T1,
          updatedAt: T1,
        },
      ],
    })
    const store: McpStore = {
      read: async () => library,
      write: async (mutate) => {
        library = normalizeLibrary(mutate(library))
        return library
      },
    }
    const options = { store, token: '', apiToken: '', port: 0, version: 'test' } satisfies McpOptions
    const dispatcher = createTodoToolDispatcher({ store, options })
    const result = await dispatcher.callTool('list_tasks', {})
    const parsed = JSON.parse(toolResultText(result)) as { count: number; tasks: { id: string }[] }
    expect(parsed.count).toBe(1)
    expect(parsed.tasks[0].id).toBe('task_1')
    expect([...ASSISTANT_READ_ONLY_TOOLS]).toContain('list_tasks')
    expect([...ASSISTANT_READ_ONLY_TOOLS]).not.toContain('create_task')
    expect(TODO_TOOL_DEFINITIONS.some((tool) => tool.name === 'create_task')).toBe(true)
  })

  it('routes write handlers through the dispatcher too', async () => {
    let library = normalizeLibrary({ version: 15 })
    const store: McpStore = {
      read: async () => library,
      write: async (mutate) => {
        library = normalizeLibrary(mutate(library))
        return library
      },
    }
    const options = { store, token: '', apiToken: '', port: 0, version: 'test' } satisfies McpOptions
    const dispatcher = createTodoToolDispatcher({ store, options })
    const result = await dispatcher.callTool('create_task', { title: 'New card' })
    expect(toolResultText(result)).toContain('New card')
    expect(library.tasks).toHaveLength(1)
  })
})
