import { describe, expect, it } from 'vitest'
import {
  buildMcpCapabilities,
  buildMcpInstructions,
  buildMcpToolPolicySnapshot,
  disabledBy,
  disabledToolErrorMessage,
  effectiveToolDescription,
  EMPTY_MCP_TOOL_POLICY,
  isAlwaysEnabledTool,
  isToolEnabled,
  MCP_TOOL_DESCRIPTION_MAX,
  MCP_TOOL_FAMILIES,
  MCP_TOOL_METADATA,
  normalizeMcpToolPolicy,
  summarizeToolPolicy,
  toolAnnotations,
  toolDisabledError,
  type McpToolMeta,
} from '../src/shared/mcpTools'
import { TODO_TOOL_DEFINITIONS } from '../backend/mcp/dispatch'
import { capabilitiesTools } from '../backend/mcp/tools/capabilities'
import { messages } from '../src/i18n/translations'

const names = (list: { name: string }[]) => list.map((tool) => tool.name)

describe('MCP tool registry', () => {
  it('maps every tool (including capabilities) to exactly one metadata row', () => {
    const tools = names(TODO_TOOL_DEFINITIONS)
    expect(tools.length).toBe(63)
    expect(new Set(tools).size).toBe(63)
    expect(tools).toContain('capabilities')
    expect(Object.keys(MCP_TOOL_METADATA).sort()).toEqual([...tools].sort())
    expect(names(capabilitiesTools)).toEqual(['capabilities'])

    for (const tool of tools) {
      const meta = MCP_TOOL_METADATA[tool]
      expect(meta, tool).toBeTruthy()
      expect(['read', 'write', 'destructive']).toContain(meta.access)
      if (tool === 'capabilities') {
        expect(meta.family).toBeNull()
        expect(isAlwaysEnabledTool(tool)).toBe(true)
      } else {
        expect(MCP_TOOL_FAMILIES).toContain(meta.family)
        expect(isAlwaysEnabledTool(tool)).toBe(false)
      }
    }
    for (const family of MCP_TOOL_FAMILIES) {
      expect(
        Object.values(MCP_TOOL_METADATA).some((meta) => meta.family === family),
        family,
      ).toBe(true)
    }
    expect(MCP_TOOL_METADATA['get_alignment'].family).toBe('proposals')
    expect(MCP_TOOL_METADATA['board'].family).toBe('tasks')
    expect(MCP_TOOL_METADATA['list_tags'].family).toBe('tasks')
    expect(MCP_TOOL_METADATA['delete_tag'].family).toBe('tasks')
  })

  it('maps read / write / destructive access to standard MCP annotations', () => {
    const read: McpToolMeta = { family: 'tasks', access: 'read' }
    const write: McpToolMeta = { family: 'tasks', access: 'write' }
    const destructive: McpToolMeta = { family: 'tasks', access: 'destructive' }
    expect(toolAnnotations(read)).toEqual({
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    })
    expect(toolAnnotations(write)).toEqual({
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    })
    expect(toolAnnotations(destructive)).toEqual({
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: false,
    })
    expect(toolAnnotations({ ...write, idempotentHint: true })).toMatchObject({
      idempotentHint: true,
    })
    expect(toolAnnotations(MCP_TOOL_METADATA['fetch_link_content'])).toMatchObject({
      readOnlyHint: true,
      openWorldHint: true,
    })
    expect(toolAnnotations(MCP_TOOL_METADATA['seat_send'])).toMatchObject({
      readOnlyHint: false,
      openWorldHint: true,
    })
    expect(toolAnnotations(MCP_TOOL_METADATA['delete_task'])).toMatchObject({
      destructiveHint: true,
    })
    expect(capabilitiesTools[0].annotations).toEqual(toolAnnotations(MCP_TOOL_METADATA['capabilities']))
  })
})

describe('MCP tool policy', () => {
  it('normalizes unknown names, non-booleans, empty and overlong descriptions', () => {
    const policy = normalizeMcpToolPolicy({
      families: { tasks: true, links: false, nope: false },
      tools: { delete_task: false, nope: true, list_tasks: 'yes' },
      descriptions: {
        list_tasks: '  custom  ',
        delete_task: '   ',
        nope: 'x',
        get_task: 'a'.repeat(MCP_TOOL_DESCRIPTION_MAX + 100),
      },
    })
    expect(policy.families).toEqual({ tasks: true, links: false })
    expect(policy.tools).toEqual({ delete_task: false })
    expect(policy.descriptions['list_tasks']).toBe('custom')
    expect(policy.descriptions['delete_task']).toBeUndefined()
    expect(policy.descriptions['nope']).toBeUndefined()
    expect(policy.descriptions['get_task']).toHaveLength(MCP_TOOL_DESCRIPTION_MAX)
    expect(normalizeMcpToolPolicy('garbage')).toEqual(EMPTY_MCP_TOOL_POLICY)
    expect(normalizeMcpToolPolicy(null)).toEqual(EMPTY_MCP_TOOL_POLICY)
  })

  it('resolves effective enablement with tool > family > default and always-on capabilities', () => {
    const linksOff = { families: { links: false } }
    expect(isToolEnabled('list_links')).toBe(true)
    expect(isToolEnabled('list_links', linksOff)).toBe(false)
    expect(disabledBy('list_links', linksOff)).toBe('family')
    expect(isToolEnabled('list_links', { families: { links: false }, tools: { list_links: true } })).toBe(true)
    expect(disabledBy('list_links', { families: { links: false }, tools: { list_links: true } })).toBeNull()
    expect(isToolEnabled('list_tasks', { families: { tasks: false }, tools: { list_tasks: true } })).toBe(true)
    expect(isToolEnabled('delete_task', { tools: { delete_task: false } })).toBe(false)
    expect(disabledBy('delete_task', { tools: { delete_task: false } })).toBe('tool')
    expect(isToolEnabled('capabilities', { families: { tasks: false }, tools: { capabilities: false } })).toBe(true)
    expect(disabledBy('capabilities', { tools: { capabilities: false } })).toBeNull()
    expect(isToolEnabled('missing_tool')).toBe(false)
  })

  it('applies description overrides and summarizes counts', () => {
    const policy = { families: { links: false }, tools: { delete_task: false }, descriptions: { list_tasks: 'Mine' } }
    expect(effectiveToolDescription('list_tasks', 'Default', policy)).toBe('Mine')
    expect(effectiveToolDescription('get_task', 'Default', policy)).toBe('Default')
    expect(effectiveToolDescription('list_tasks', 'Default', { descriptions: { list_tasks: '   ' } })).toBe(
      'Default',
    )
    const base = summarizeToolPolicy({})
    expect(base).toEqual({ total: 63, enabled: 63, families: 11, overriddenDescriptions: 0 })
    const linkCount = Object.values(MCP_TOOL_METADATA).filter((meta) => meta.family === 'links').length
    const summary = summarizeToolPolicy(policy)
    expect(summary.total).toBe(63)
    expect(summary.enabled).toBe(63 - linkCount - 1)
    expect(summary.families).toBe(11)
    expect(summary.overriddenDescriptions).toBe(1)
  })

  it('builds dynamic instructions from enabled families only', () => {
    const familiesLine = (text: string) => /Currently enabled tool families: ([^.]+)\./.exec(text)?.[1]
    expect(familiesLine(buildMcpInstructions({}))).toBe(
      'tasks, projects, proposals, consultations, memos, skills, links, seats, runs, comments, blackboard',
    )
    expect(familiesLine(buildMcpInstructions({ families: { links: false } }))).toBe(
      'tasks, projects, proposals, consultations, memos, skills, seats, runs, comments, blackboard',
    )
    expect(
      familiesLine(buildMcpInstructions({ families: { links: false }, tools: { list_links: true } })),
    ).toContain('links')
    const text = buildMcpInstructions({ families: { memos: false } })
    expect(text).toContain('Call capabilities for the tool catalog')
    expect(text).toContain('YYYY-MM-DD')
    expect(text).toContain('tiny-todo://memos/<id>')
  })

  it('flags disabled calls for registered tools only', () => {
    expect(toolDisabledError('delete_task', { tools: { delete_task: false } })).toBe(
      disabledToolErrorMessage('delete_task'),
    )
    expect(toolDisabledError('delete_task', { tools: { delete_task: false } })).toContain(
      'Settings → MCP → MCP tools',
    )
    expect(toolDisabledError('list_tasks', { families: { tasks: false } })).toContain('list_tasks')
    expect(toolDisabledError('list_tasks', {})).toBeNull()
    expect(toolDisabledError('capabilities', { tools: { capabilities: false } })).toBeNull()
    expect(toolDisabledError('missing_tool', {})).toBeNull()
  })
})

describe('capabilities report and policy snapshot', () => {
  it('builds a compact capabilities report without secrets', () => {
    const report = buildMcpCapabilities({
      version: '0.1.0',
      schema: 17,
      protocol: '2025-06-18',
      policy: {
        families: { memos: false, links: false },
        tools: { list_links: true, delete_task: false },
        descriptions: { list_tasks: 'Mine' },
      },
    })
    expect(report.server).toEqual({
      name: 'todo',
      version: '0.1.0',
      schema: 17,
      protocol: '2025-06-18',
    })
    expect(report.policy).toMatchObject({
      scope: 'global',
      storage: 'machine-local',
      totalTools: 63,
      overriddenDescriptions: 1,
    })
    expect(report.policy.disabledTools).toBe(report.policy.totalTools - report.policy.enabledTools)
    expect(report.longTask).toEqual({ convention: 'finished:false + waitSec', supported: false })
    expect(report.families).toHaveLength(11)
    expect(report.alwaysEnabled).toEqual([{ name: 'capabilities', access: 'read' }])
    const all = [
      ...report.families.flatMap((family) => family.tools),
      ...report.alwaysEnabled,
    ]
    expect(all).toHaveLength(63)

    const memos = report.families.find((family) => family.id === 'memos')!
    expect(memos.enabled).toBe(false)
    expect(memos.tools.every((tool) => !tool.enabled && tool.disabledBy === 'family')).toBe(true)

    const links = report.families.find((family) => family.id === 'links')!
    expect(links.enabled).toBe(false)
    const listLinks = links.tools.find((tool) => tool.name === 'list_links')!
    expect(listLinks).toMatchObject({ enabled: true, disabledBy: null })
    expect(links.tools.find((tool) => tool.name === 'delete_link')).toMatchObject({
      enabled: false,
      disabledBy: 'family',
    })

    const tasks = report.families.find((family) => family.id === 'tasks')!
    expect(tasks.tools.find((tool) => tool.name === 'delete_task')).toMatchObject({
      enabled: false,
      disabledBy: 'tool',
    })
    expect(tasks.tools.find((tool) => tool.name === 'list_tasks')).toMatchObject({
      enabled: true,
      disabledBy: null,
      descriptionOverridden: true,
    })

    const serialized = JSON.stringify(report)
    expect(serialized).not.toContain('Bearer')
    expect(serialized).not.toContain('mcp.json')
    expect(serialized).not.toContain('/Users/')
    expect(serialized).not.toContain('apiToken')
  })

  it('builds the settings snapshot with effective and default descriptions', () => {
    const snapshot = buildMcpToolPolicySnapshot(
      { families: { links: false }, descriptions: { list_tasks: 'Mine' } },
      TODO_TOOL_DEFINITIONS,
    )
    expect(snapshot.families).toHaveLength(11)
    expect(snapshot.families.reduce((n, family) => n + family.tools.length, 0)).toBe(62)
    expect(snapshot.metaTools).toHaveLength(1)
    expect(snapshot.metaTools[0]).toMatchObject({
      name: 'capabilities',
      enabled: true,
      canDisable: false,
      access: 'read',
      descriptionOverridden: false,
    })
    const tasks = snapshot.families.find((family) => family.id === 'tasks')!
    const listTasks = tasks.tools.find((tool) => tool.name === 'list_tasks')!
    expect(listTasks.description).toBe('Mine')
    expect(listTasks.defaultDescription).not.toBe('Mine')
    const links = snapshot.families.find((family) => family.id === 'links')!
    expect(links.tools.every((tool) => !tool.enabled)).toBe(true)
    expect(snapshot.counts.overriddenDescriptions).toBe(1)
    expect(snapshot.policy).toEqual({
      families: { links: false },
      tools: {},
      descriptions: { list_tasks: 'Mine' },
    })
  })
})

describe('MCP governance copy', () => {
  it('has both languages for every panel key, family and access label', () => {
    const keys = [
      'settings.mcpTools',
      'settings.mcpToolsHint',
      'settings.mcpToolsLoading',
      'settings.mcpToolsCount',
      'settings.mcpToolsEffective',
      'settings.mcpToolsSave',
      'settings.mcpToolsSaving',
      'settings.mcpToolsResetAll',
      'settings.mcpToolsAlwaysOn',
      'settings.mcpToolsToggleFamily',
      'settings.mcpToolsToggleTool',
      'settings.mcpToolsDescription',
      'settings.mcpToolsDescriptionPlaceholder',
      'settings.mcpToolsDefault',
      'settings.mcpToolsResetDescription',
      'settings.mcpToolsError',
      ...MCP_TOOL_FAMILIES.map((family) => `settings.mcpFamily.${family}`),
      ...['read', 'write', 'destructive'].map((access) => `settings.mcpAccess.${access}`),
    ]
    for (const key of keys) {
      for (const lang of ['en', 'zh'] as const) {
        const value = messages[lang][key as keyof typeof messages.en]
        expect(value, `${lang}:${key}`).toBeTruthy()
        expect(value, `${lang}:${key}`).not.toBe(key)
      }
    }
  })
})
