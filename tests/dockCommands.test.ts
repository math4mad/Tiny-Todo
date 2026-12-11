import { describe, expect, it } from 'vitest'
import {
  DOCK_COMMAND_TASK_LIMIT,
  dockCommandPrompt,
  firstReadyAgentId,
  type DockCommandTask,
} from '../src/lib/dockCommands'

const tasks: DockCommandTask[] = [
  { title: 'write the stage doc', project: 'TinyTodo', when: '2026-12-11', deadline: null },
  { title: 'fix the flaky test', project: 'TinyTodo', when: null, deadline: '2026-12-10' },
]

describe('dockCommands: prompt', () => {
  it('lists the cards with project and dates, and forbids inventing more', () => {
    const prompt = dockCommandPrompt('overdue', {
      today: '2026-12-11',
      lang: 'en',
      tasks,
    })
    expect(prompt).toContain('Local date 2026-12-11')
    expect(prompt).toContain('- write the stage doc | TinyTodo | @2026-12-11')
    expect(prompt).toContain('- fix the flaky test | TinyTodo | !2026-12-10')
    expect(prompt.toLowerCase()).toContain('do not invent')
    expect(prompt).toContain('overdue')
  })

  it('asks for an order tomorrow, and names the date so the model cannot drift', () => {
    const prompt = dockCommandPrompt('tomorrow', {
      today: '2026-12-11',
      tomorrow: '2026-12-12',
      lang: 'en',
      tasks,
    })
    expect(prompt).toContain("tomorrow (2026-12-12)'s work")
    expect(prompt).not.toContain('most urgent first')
  })

  it('says the list is empty instead of trailing off', () => {
    const prompt = dockCommandPrompt('tomorrow', { today: '2026-12-11', lang: 'en', tasks: [] })
    expect(prompt).toContain('- (none)')
  })

  it('speaks Chinese when the app does', () => {
    const prompt = dockCommandPrompt('overdue', { today: '2026-12-11', lang: 'zh', tasks })
    expect(prompt).toContain('本地日期 2026-12-11')
    expect(prompt).toContain('不要编造')
  })

  it('caps the card list so the prompt cannot run away', () => {
    const many: DockCommandTask[] = Array.from({ length: 80 }, (_, index) => ({
      title: `card ${index}`,
      project: null,
      when: null,
      deadline: null,
    }))
    const prompt = dockCommandPrompt('overdue', { today: '2026-12-11', lang: 'en', tasks: many })
    expect(prompt).toContain(`card ${DOCK_COMMAND_TASK_LIMIT - 1}`)
    expect(prompt).not.toContain(`card ${DOCK_COMMAND_TASK_LIMIT}`)
  })
})

describe('dockCommands: agent choice', () => {
  const makeState = (agents: unknown[], models: unknown[]) =>
    ({
      entities: {
        agents: { entities: Object.fromEntries(agents.map((a) => [(a as { id: string }).id, a])) },
        agentModels: { entities: Object.fromEntries(models.map((m) => [(m as { id: string }).id, m])) },
      },
    }) as never

  it('takes the first enabled agent whose model is usable', () => {
    const model = { id: 'm1', enabled: true, deletedAt: null }
    const agents = [
      { id: 'a1', order: 1, enabled: false, modelId: 'm1', deletedAt: null },
      { id: 'a2', order: 2, enabled: true, modelId: 'missing', deletedAt: null },
      { id: 'a3', order: 3, enabled: true, modelId: 'm1', deletedAt: null },
    ]
    expect(firstReadyAgentId(makeState(agents, [model]))).toBe('a3')
  })

  it('says nothing is ready when no model is bound', () => {
    const agents = [{ id: 'a1', order: 1, enabled: true, modelId: null, deletedAt: null }]
    expect(firstReadyAgentId(makeState(agents, []))).toBeNull()
  })
})
