/**
 * MCP tool governance — pure shared model.
 *
 * One explicit registry maps every MCP tool to its family and access level
 * (`read` / `write` / `destructive`); the access level maps to standard MCP
 * tool annotations. The machine-local policy (`app.store` key
 * `mcp.toolPolicy`) toggles families/tools and rewrites single tool
 * descriptions. Everything here is deterministic and IO-free so the backend,
 * settings UI and tests share one source of truth.
 */

export const MCP_TOOL_FAMILIES = [
  'tasks',
  'projects',
  'proposals',
  'consultations',
  'memos',
  'skills',
  'links',
  'seats',
  'runs',
  'comments',
  'blackboard',
] as const

export type McpToolFamily = (typeof MCP_TOOL_FAMILIES)[number]

export type McpToolAccess = 'read' | 'write' | 'destructive'

export interface McpToolMeta {
  /** `null` only for always-on meta tools such as `capabilities`. */
  family: McpToolFamily | null
  access: McpToolAccess
  idempotentHint?: boolean
  openWorldHint?: boolean
}

export interface McpToolAnnotations {
  readOnlyHint: boolean
  destructiveHint: boolean
  idempotentHint: boolean
  openWorldHint: boolean
}

export const MCP_TOOL_POLICY_KEY = 'mcp.toolPolicy'
export const MCP_TOOL_DESCRIPTION_MAX = 2000
export const MCP_ALWAYS_ENABLED_TOOLS = ['capabilities'] as const
export const MCP_LONG_TASK_CONVENTION = 'finished:false + waitSec'

/**
 * Explicit metadata for every MCP tool. Adding a tool without adding a row
 * here fails `tests/mcpTools.test.ts`; unknown rows fail the same test.
 */
export const MCP_TOOL_METADATA: Record<string, McpToolMeta> = {
  // tasks (tasks + board + tags)
  list_tasks: { family: 'tasks', access: 'read' },
  get_task: { family: 'tasks', access: 'read' },
  create_task: { family: 'tasks', access: 'write' },
  update_task: { family: 'tasks', access: 'write' },
  complete_task: { family: 'tasks', access: 'write' },
  move_task: { family: 'tasks', access: 'write' },
  delete_task: { family: 'tasks', access: 'destructive' },
  board: { family: 'tasks', access: 'read' },
  list_tags: { family: 'tasks', access: 'read' },
  delete_tag: { family: 'tasks', access: 'destructive' },

  // projects
  list_projects: { family: 'projects', access: 'read' },
  create_project: { family: 'projects', access: 'write' },
  ensure_project: { family: 'projects', access: 'write', idempotentHint: true },
  delete_project: { family: 'projects', access: 'destructive' },
  scan_projects: { family: 'projects', access: 'write' },
  write_project_file: { family: 'projects', access: 'write' },

  // proposals (proposals + alignment)
  list_proposals: { family: 'proposals', access: 'read' },
  get_proposal: { family: 'proposals', access: 'read' },
  create_proposal: { family: 'proposals', access: 'write' },
  update_proposal: { family: 'proposals', access: 'write' },
  delete_proposal: { family: 'proposals', access: 'destructive' },
  get_alignment: { family: 'proposals', access: 'read' },

  // memos
  list_memos: { family: 'memos', access: 'read' },
  get_memo: { family: 'memos', access: 'read' },
  create_memo: { family: 'memos', access: 'write' },
  update_memo: { family: 'memos', access: 'write' },
  delete_memo: { family: 'memos', access: 'destructive' },

  // skills
  list_skills: { family: 'skills', access: 'read' },
  get_skill: { family: 'skills', access: 'read' },
  route_skills: { family: 'skills', access: 'read' },
  read_skill: { family: 'skills', access: 'read' },
  add_skill_to_project: { family: 'skills', access: 'write' },
  remove_skill_from_project: { family: 'skills', access: 'destructive' },

  // links
  list_links: { family: 'links', access: 'read' },
  add_link: { family: 'links', access: 'write' },
  delete_link: { family: 'links', access: 'destructive' },
  fetch_link_content: { family: 'links', access: 'read', openWorldHint: true },

  // seats
  seat_send: { family: 'seats', access: 'write', openWorldHint: true },

  // runs & evidence
  list_runs: { family: 'runs', access: 'read' },
  get_run: { family: 'runs', access: 'read' },
  list_resolutions: { family: 'runs', access: 'read' },
  report_run_progress: { family: 'runs', access: 'write' },
  get_plan_ledger: { family: 'runs', access: 'read' },
  record_verification: { family: 'runs', access: 'write' },

  // review comments (Stage 81)
  list_review_comments: { family: 'comments', access: 'read' },
  add_review_comment: { family: 'comments', access: 'write' },
  resolve_review_comment: { family: 'comments', access: 'write' },

  // consultations (Stage 82)
  ask_human: { family: 'consultations', access: 'write' },
  list_consultations: { family: 'consultations', access: 'read' },
  get_consultation: { family: 'consultations', access: 'read' },
  answer_consultation: { family: 'consultations', access: 'write' },

  // blackboard
  blackboard_read: { family: 'blackboard', access: 'read' },
  blackboard_list: { family: 'blackboard', access: 'read' },
  blackboard_write: { family: 'blackboard', access: 'write' },
  blackboard_snapshot: { family: 'blackboard', access: 'read' },
  blackboard_publish_task: { family: 'blackboard', access: 'write' },
  blackboard_claim_task: { family: 'blackboard', access: 'write' },
  blackboard_progress: { family: 'blackboard', access: 'write' },
  blackboard_complete_task: { family: 'blackboard', access: 'write' },
  blackboard_fail_task: { family: 'blackboard', access: 'write' },
  blackboard_aggregate: { family: 'blackboard', access: 'read' },
  blackboard_lifecycle: { family: 'blackboard', access: 'destructive' },

  // always-on meta tool
  capabilities: { family: null, access: 'read', idempotentHint: true },
}

export interface McpToolPolicy {
  families: Partial<Record<McpToolFamily, boolean>>
  tools: Record<string, boolean>
  descriptions: Record<string, string>
}

export const EMPTY_MCP_TOOL_POLICY: McpToolPolicy = {
  families: {},
  tools: {},
  descriptions: {},
}

export interface McpToolCounts {
  total: number
  enabled: number
  families: number
  overriddenDescriptions: number
}

export interface McpToolDefinitionView {
  name: string
  title?: string
  description: string
}

export interface McpToolSnapshotEntry {
  name: string
  title: string
  description: string
  defaultDescription: string
  access: McpToolAccess
  annotations: McpToolAnnotations
  enabled: boolean
  canDisable: boolean
  descriptionOverridden: boolean
}

export interface McpToolPolicySnapshot {
  policy: McpToolPolicy
  families: { id: McpToolFamily; tools: McpToolSnapshotEntry[] }[]
  metaTools: McpToolSnapshotEntry[]
  counts: McpToolCounts
}

export interface McpCapabilitiesReport {
  server: { name: string; version: string; schema: number; protocol: string }
  policy: {
    scope: 'global'
    storage: 'machine-local'
    totalTools: number
    enabledTools: number
    disabledTools: number
    overriddenDescriptions: number
  }
  longTask: { convention: string; supported: boolean }
  families: {
    id: McpToolFamily
    enabled: boolean
    tools: {
      name: string
      access: McpToolAccess
      enabled: boolean
      disabledBy: 'tool' | 'family' | null
      descriptionOverridden: boolean
    }[]
  }[]
  alwaysEnabled: { name: string; access: McpToolAccess }[]
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function isAlwaysEnabledTool(name: string): boolean {
  return (MCP_ALWAYS_ENABLED_TOOLS as readonly string[]).includes(name)
}

/** Map a registry row to standard MCP `ToolAnnotations` hints. */
export function toolAnnotations(meta: McpToolMeta): McpToolAnnotations {
  return {
    readOnlyHint: meta.access === 'read',
    destructiveHint: meta.access === 'destructive',
    idempotentHint: meta.idempotentHint ?? meta.access === 'read',
    openWorldHint: meta.openWorldHint ?? false,
  }
}

/**
 * Tolerant normalizer for the stored policy: unknown families/tools and
 * non-boolean switches are dropped; descriptions are trimmed, empty entries
 * removed and long values clamped to `MCP_TOOL_DESCRIPTION_MAX`.
 */
export function normalizeMcpToolPolicy(raw: unknown): McpToolPolicy {
  const policy: McpToolPolicy = { families: {}, tools: {}, descriptions: {} }
  if (!isRecord(raw)) return policy

  if (isRecord(raw.families)) {
    for (const family of MCP_TOOL_FAMILIES) {
      const value = raw.families[family]
      if (typeof value === 'boolean') policy.families[family] = value
    }
  }
  if (isRecord(raw.tools)) {
    for (const [name, value] of Object.entries(raw.tools)) {
      if (typeof value === 'boolean' && Object.prototype.hasOwnProperty.call(MCP_TOOL_METADATA, name)) {
        policy.tools[name] = value
      }
    }
  }
  if (isRecord(raw.descriptions)) {
    for (const [name, value] of Object.entries(raw.descriptions)) {
      if (typeof value !== 'string') continue
      if (!Object.prototype.hasOwnProperty.call(MCP_TOOL_METADATA, name)) continue
      const trimmed = value.trim().slice(0, MCP_TOOL_DESCRIPTION_MAX)
      if (trimmed) policy.descriptions[name] = trimmed
    }
  }
  return policy
}

/** Effective enabled state: always-on tool > single-tool override > family override > default on. */
export function isToolEnabled(name: string, rawPolicy?: unknown): boolean {
  if (isAlwaysEnabledTool(name)) return true
  const meta = MCP_TOOL_METADATA[name]
  if (!meta) return false
  const policy = normalizeMcpToolPolicy(rawPolicy)
  const toolOverride = policy.tools[name]
  if (typeof toolOverride === 'boolean') return toolOverride
  if (meta.family) {
    const familyOverride = policy.families[meta.family]
    if (typeof familyOverride === 'boolean') return familyOverride
  }
  return true
}

/** Why a registered tool is disabled, or `null` when it is enabled. */
export function disabledBy(name: string, rawPolicy?: unknown): 'tool' | 'family' | null {
  if (isAlwaysEnabledTool(name)) return null
  const meta = MCP_TOOL_METADATA[name]
  if (!meta) return null
  const policy = normalizeMcpToolPolicy(rawPolicy)
  if (policy.tools[name] === false) return 'tool'
  if (policy.tools[name] === true) return null
  if (meta.family && policy.families[meta.family] === false) return 'family'
  return null
}

export function effectiveToolDescription(name: string, defaultDescription: string, rawPolicy?: unknown): string {
  const policy = normalizeMcpToolPolicy(rawPolicy)
  const custom = policy.descriptions[name]
  return custom && custom.trim() ? custom : defaultDescription
}

export function summarizeToolPolicy(rawPolicy?: unknown): McpToolCounts {
  const policy = normalizeMcpToolPolicy(rawPolicy)
  const names = Object.keys(MCP_TOOL_METADATA)
  const enabled = names.filter((name) => isToolEnabled(name, policy)).length
  const overriddenDescriptions = Object.keys(policy.descriptions).filter((name) =>
    Object.prototype.hasOwnProperty.call(MCP_TOOL_METADATA, name),
  ).length
  return {
    total: names.length,
    enabled,
    families: MCP_TOOL_FAMILIES.length,
    overriddenDescriptions,
  }
}

export function disabledToolErrorMessage(name: string): string {
  return `Tool "${name}" is disabled in Settings → MCP → MCP tools. Enable it there to use it.`
}

/**
 * Error text when a registered tool is disabled by policy, or `null` for an
 * enabled/unknown tool (unknown tools keep the dispatcher's `Unknown tool`).
 */
export function toolDisabledError(name: string, rawPolicy?: unknown): string | null {
  if (!Object.prototype.hasOwnProperty.call(MCP_TOOL_METADATA, name)) return null
  return isToolEnabled(name, rawPolicy) ? null : disabledToolErrorMessage(name)
}

/** Short dynamic `initialize.instructions` text for the effective policy. */
export function buildMcpInstructions(rawPolicy?: unknown): string {
  const policy = normalizeMcpToolPolicy(rawPolicy)
  const enabledFamilies = MCP_TOOL_FAMILIES.filter((family) =>
    Object.entries(MCP_TOOL_METADATA).some(
      ([name, meta]) => meta.family === family && isToolEnabled(name, policy),
    ),
  )
  const familyText = enabledFamilies.length > 0 ? enabledFamilies.join(', ') : 'none'
  return [
    'Todo is a local task manager with a kanban board, markdown memos, a Skill browser and a link shelf.',
    `Currently enabled tool families: ${familyText}.`,
    'Call capabilities for the tool catalog, access hints, disabled tools and long-running conventions.',
    'Disabled tools are omitted from tools/list and rejected when called.',
    'Dates are local YYYY-MM-DD keys; `when` accepts today, tomorrow, someday or a date.',
    'Memos are markdown and addressable as tiny-todo://memos/<id>; skills as tiny-todo://skills/<skill-id>; shelf entries open in an app window by URL.',
  ].join(' ')
}

export interface McpCapabilitiesInput {
  version: string
  schema: number
  protocol: string
  policy?: unknown
}

/** Compact capabilities catalog for the `capabilities` MCP tool. */
export function buildMcpCapabilities(input: McpCapabilitiesInput): McpCapabilitiesReport {
  const policy = normalizeMcpToolPolicy(input.policy)
  const counts = summarizeToolPolicy(policy)
  const families = MCP_TOOL_FAMILIES.map((family) => ({
    id: family,
    enabled: policy.families[family] !== false,
    tools: Object.entries(MCP_TOOL_METADATA)
      .filter(([, meta]) => meta.family === family)
      .map(([name, meta]) => ({
        name,
        access: meta.access,
        enabled: isToolEnabled(name, policy),
        disabledBy: disabledBy(name, policy),
        descriptionOverridden: Boolean(policy.descriptions[name]),
      })),
  }))
  const alwaysEnabled = MCP_ALWAYS_ENABLED_TOOLS.map((name) => ({
    name,
    access: MCP_TOOL_METADATA[name].access,
  }))
  return {
    server: {
      name: 'todo',
      version: input.version,
      schema: input.schema,
      protocol: input.protocol,
    },
    policy: {
      scope: 'global',
      storage: 'machine-local',
      totalTools: counts.total,
      enabledTools: counts.enabled,
      disabledTools: counts.total - counts.enabled,
      overriddenDescriptions: counts.overriddenDescriptions,
    },
    longTask: { convention: MCP_LONG_TASK_CONVENTION, supported: false },
    families,
    alwaysEnabled,
  }
}

/** Settings-API snapshot: policy + every family/tool with effective descriptions. */
export function buildMcpToolPolicySnapshot(
  rawPolicy: unknown,
  definitions: readonly McpToolDefinitionView[],
): McpToolPolicySnapshot {
  const policy = normalizeMcpToolPolicy(rawPolicy)
  const entry = (def: McpToolDefinitionView): McpToolSnapshotEntry | null => {
    const meta = MCP_TOOL_METADATA[def.name]
    if (!meta) return null
    return {
      name: def.name,
      title: def.title ?? def.name,
      description: effectiveToolDescription(def.name, def.description, policy),
      defaultDescription: def.description,
      access: meta.access,
      annotations: toolAnnotations(meta),
      enabled: isToolEnabled(def.name, policy),
      canDisable: !isAlwaysEnabledTool(def.name),
      descriptionOverridden: Boolean(policy.descriptions[def.name]),
    }
  }
  const families = MCP_TOOL_FAMILIES.map((id) => ({
    id,
    tools: definitions
      .filter((def) => MCP_TOOL_METADATA[def.name]?.family === id)
      .map(entry)
      .filter((item): item is McpToolSnapshotEntry => item !== null),
  }))
  const metaTools = definitions
    .filter((def) => MCP_TOOL_METADATA[def.name]?.family === null)
    .map(entry)
    .filter((item): item is McpToolSnapshotEntry => item !== null)
  return { policy, families, metaTools, counts: summarizeToolPolicy(policy) }
}
