import { describe, expect, it } from 'vitest'
import { defaultPrompt } from '../src/lib/autopilot'

describe('defaultPrompt', () => {
  const prompt = defaultPrompt('tiny-todo://projects/tinytodo/tasks/task_1')

  it('names the card and points at the project contract', () => {
    expect(prompt).toContain('tiny-todo://projects/tinytodo/tasks/task_1')
    expect(prompt).toContain('AGENTS.MD')
    expect(prompt).toContain('Stage/init.md')
  })

  it('asks for the run to be recorded on the card', () => {
    expect(prompt).toContain('update_task')
    expect(prompt).toContain('commit')
    expect(prompt).toContain('不确定')
  })
})
