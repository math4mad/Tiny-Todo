/**
 * P1-4 — 项目能力视图：这个项目「挂了哪些 Skills」「能用哪些 MCP」。
 *
 * 只做聚合与排序，不引入新的事实来源：技能来自 `SkillLink`（已挂载）与
 * SKILL-ROUTE 目录（可用），MCP 来自库里的 `mcpServers`（全局）。因此面板
 * 与 `list_skills`（同一个目录 + 同一批 link）不会各说一套。
 *
 * 没有「状态」字段可用：技能本身没有启用/禁用，只有挂载与否；MCP 只有
 * `enabled`。所以这里的 status 是派生出来的，不是新状态机。
 */
import type { McpServer, SkillLink } from './types'
import type { SkillCatalog, SkillEntry } from './skills'

/** `mounted` 是本项目挂载的；`available` 是目录里还没挂到本项目的。 */
export type ProjectSkillState = 'mounted' | 'available'

export interface ProjectSkillRow {
  id: string
  name: string
  description: string
  categoryLabel: string
  /** 来源根：repo / pi / claude … */
  rootId: string
  /** 相对根目录的路径，面板上就是「来源」那一列 */
  relDir: string
  copyCount: number
  state: ProjectSkillState
  /** 挂载才有：link 的 id 与时间 */
  linkId: string | null
  mountedAt: string | null
}

export interface ProjectMcpRow {
  id: string
  name: string
  transport: McpServer['transport']
  endpoint: string
  enabled: boolean
  /** 内置（Todo 自己的 MCP server）还是用户自定义 */
  origin: 'builtin' | 'custom'
}

export interface ProjectSkillSummary {
  mounted: ProjectSkillRow[]
  available: ProjectSkillRow[]
  /** 目录本身从哪来：磁盘扫描还是打包快照 */
  origin: SkillCatalog['origin'] | null
  scannedAt: string | null
  degraded: boolean
}

function toRow(skill: SkillEntry, state: ProjectSkillState, link?: SkillLink): ProjectSkillRow {
  return {
    id: skill.id,
    name: skill.name,
    description: skill.description,
    categoryLabel: skill.categoryLabel,
    rootId: skill.rootId,
    relDir: skill.relDir,
    copyCount: skill.copyCount,
    state,
    linkId: link?.id ?? null,
    mountedAt: link?.createdAt ?? null,
  }
}

/**
 * 已挂载按 link 的 `order` 排（与 ProjectSkills 面板一致），可用按分类 + 名字排，
 * 这样两次刷新之间顺序不会跳。
 */
export function projectSkillSummary(
  catalog: SkillCatalog | null,
  links: SkillLink[],
  projectId: string,
): ProjectSkillSummary {
  const active = links.filter((link) => !link.deletedAt && link.projectId === projectId)
  const ordered = [...active].sort(
    (a, b) => a.order - b.order || a.createdAt.localeCompare(b.createdAt),
  )

  const mounted: ProjectSkillRow[] = []
  const mountedIds = new Set<string>()
  for (const link of ordered) {
    if (mountedIds.has(link.skillId)) continue
    const skill = catalog?.skills.find((item) => item.id === link.skillId)
    // 目录里消失的技能仍然算「已挂载」，否则删技能会连带项目看起来空了。
    if (!skill) continue
    mountedIds.add(skill.id)
    mounted.push(toRow(skill, 'mounted', link))
  }

  const available = (catalog?.skills ?? [])
    .filter((skill) => !mountedIds.has(skill.id))
    .map((skill) => toRow(skill, 'available'))
    .sort(
      (a, b) =>
        a.categoryLabel.localeCompare(b.categoryLabel) || a.name.localeCompare(b.name),
    )

  return {
    mounted,
    available,
    origin: catalog?.origin ?? null,
    scannedAt: catalog?.scannedAt ?? null,
    degraded: catalog?.degraded ?? false,
  }
}

/** 内置 server 排在最前（它就是本机的 Todo MCP），其余按启用 + 名字。 */
export function projectMcpRows(servers: McpServer[]): ProjectMcpRow[] {
  return servers
    .filter((server) => !server.deletedAt)
    .sort((a, b) => {
      if (a.builtin !== b.builtin) return a.builtin ? -1 : 1
      if (a.enabled !== b.enabled) return a.enabled ? -1 : 1
      return a.order - b.order || a.name.localeCompare(b.name)
    })
    .map((server) => ({
      id: server.id,
      name: server.name,
      transport: server.transport,
      endpoint: server.endpoint,
      enabled: server.enabled,
      origin: server.builtin ? 'builtin' : 'custom',
    }))
}
