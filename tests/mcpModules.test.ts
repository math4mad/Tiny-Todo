import { describe, expect, it } from 'vitest'
import { normalizeLibrary } from '../src/shared/library'
import type { Library } from '../src/shared/types'
import { RpcToolError, type McpOptions, type McpStore, type ToolCallContext } from '../backend/mcp/types'
import { alignmentTools, handleAlignment } from '../backend/mcp/tools/alignment'
import { commentsTools, handleComments } from '../backend/mcp/tools/comments'
import { consultationsTools, handleConsultations } from '../backend/mcp/tools/consultations'
import { linksTools, handleLinks } from '../backend/mcp/tools/links'
import { memosTools, handleMemos } from '../backend/mcp/tools/memos'
import { projectsTools, handleProjects } from '../backend/mcp/tools/projects'
import { runsTools, handleRuns } from '../backend/mcp/tools/runs'
import { seatsTools, handleSeats } from '../backend/mcp/tools/seats'
import { skillsTools, handleSkills } from '../backend/mcp/tools/skills'
import { capabilitiesTools, handleCapabilities } from '../backend/mcp/tools/capabilities'
import { tasksTools, handleTasks } from '../backend/mcp/tools/tasks'

/**
 * The MCP server is split into per-domain modules under `backend/mcp/tools`.
 * These tests pin the wiring: every advertised tool has exactly one handler,
 * a handler never claims a tool from another domain, and no tool fails with a
 * plain TypeError when called with empty arguments (i.e. every case is wired
 * to real code, not a half-moved block).
 */
const modules = [
  { domain: 'tasks', tools: tasksTools, handle: handleTasks },
  { domain: 'projects', tools: projectsTools, handle: handleProjects },
  { domain: 'alignment', tools: alignmentTools, handle: handleAlignment },
  { domain: 'memos', tools: memosTools, handle: handleMemos },
  { domain: 'skills', tools: skillsTools, handle: handleSkills },
  { domain: 'links', tools: linksTools, handle: handleLinks },
  { domain: 'runs', tools: runsTools, handle: handleRuns },
  { domain: 'comments', tools: commentsTools, handle: handleComments },
  { domain: 'consultations', tools: consultationsTools, handle: handleConsultations },
  { domain: 'seats', tools: seatsTools, handle: handleSeats },
  { domain: 'capabilities', tools: capabilitiesTools, handle: handleCapabilities },
]

const names = (tools: { name: string }[]) => tools.map((tool) => tool.name)

const library: Library = normalizeLibrary({})
const store: McpStore = {
  read: async () => library,
  write: async (mutate) => mutate(library),
}
const options = {
  store,
  token: 't',
  apiToken: 'a',
  port: 0,
  version: 'test',
} satisfies McpOptions

const ctx = (name: string): ToolCallContext => ({
  name,
  args: {},
  library,
  stamp: new Date().toISOString(),
  store,
  options,
  log: () => {},
})

describe('mcp tool modules', () => {
  it('advertises every tool exactly once', () => {
    const all = modules.flatMap((module) => names(module.tools))
    expect(all.length).toBeGreaterThan(30)
    expect(new Set(all).size).toBe(all.length)
    expect(all).toContain('create_task')
    expect(all).toContain('seat_send')
    expect(all).toContain('record_verification')
    expect(all).toContain('add_review_comment')
    expect(all).toContain('get_plan_ledger')
    expect(all).toContain('ask_human')
  })

  it('only claims the tools of its own domain', async () => {
    for (const module of modules) {
      const own = new Set(names(module.tools))
      for (const other of modules) {
        for (const name of names(other.tools)) {
          if (own.has(name)) continue
          await expect(module.handle(ctx(name))).resolves.toBeNull()
        }
      }
    }
  })

  it('never leaks an unknown-tool error for its own tools', async () => {
    for (const module of modules) {
      for (const name of names(module.tools)) {
        try {
          const result = await module.handle(ctx(name))
          expect(result).not.toBeNull()
        } catch (error) {
          // Missing arguments are reported as RpcToolError; a TypeError would
          // mean the case body lost a helper when it moved.
          expect(error).toBeInstanceOf(RpcToolError)
        }
      }
    }
  })

  it('dispatches a real mutation through the tasks module', async () => {
    const result = await handleTasks({
      ...ctx('create_task'),
      args: { title: 'Split mcp.ts', stage: 'todo', tags: ['refactor'] },
    })
    expect(result).not.toBeNull()
    const content = (result as { content: { text: string }[] }).content
    const payload = JSON.parse(content[0].text) as {
      task: { title: string; tags: string[] }
    }
    expect(payload.task.title).toBe('Split mcp.ts')
    expect(payload.task.tags).toEqual(['refactor'])
  })
})
