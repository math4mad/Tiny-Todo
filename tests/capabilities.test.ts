import { describe, expect, it } from 'vitest'
import { projectMcpRows, projectSkillSummary } from '../src/shared/capabilities'
import type { McpServer, SkillLink } from '../src/shared/types'
import type { SkillCatalog, SkillEntry } from '../src/shared/skills'

const iso = (day = 1) => `2026-01-${String(day).padStart(2, '0')}T00:00:00.000Z`

function skill(id: string, name: string, categoryLabel = 'frontend'): SkillEntry {
  return {
    id,
    name,
    description: `${name} description`,
    rootId: 'repo',
    relDir: `skills/${name}`,
    path: `/repo/skills/${name}/SKILL.md`,
    bytes: 100,
    mtime: iso(),
    hash: `h-${id}`,
    copyCount: 1,
    headings: [],
    categoryId: categoryLabel,
    categoryLabel,
    source: 'rules',
  }
}

function catalog(skills: SkillEntry[], origin: SkillCatalog['origin'] = 'skill-route'): SkillCatalog {
  return {
    scannedAt: iso(),
    provider: 'skill-route',
    degraded: false,
    origin,
    groups: [],
    skills,
  }
}

function link(
  id: string,
  skillId: string,
  order: number,
  overrides: Partial<SkillLink> = {},
): SkillLink {
  return {
    id,
    skillId,
    projectId: 'p1',
    note: '',
    order,
    createdAt: iso(order + 1),
    updatedAt: iso(order + 1),
    deletedAt: null,
    ...overrides,
  }
}

function mcp(id: string, name: string, overrides: Partial<McpServer> = {}): McpServer {
  return {
    id,
    name,
    transport: 'http',
    endpoint: `http://127.0.0.1/${name}`,
    args: [],
    tokenEnv: '',
    builtin: false,
    enabled: true,
    order: 0,
    createdAt: iso(),
    updatedAt: iso(),
    deletedAt: null,
    ...overrides,
  }
}

describe('projectSkillSummary', () => {
  const catalogAll = catalog([
    skill('a', 'alpha'),
    skill('b', 'beta'),
    skill('c', 'gamma'),
    skill('d', 'delta'),
  ])

  it('lists mounted skills in link order and the rest as available', () => {
    const summary = projectSkillSummary(
      catalogAll,
      [link('l2', 'd', 2), link('l1', 'b', 1)],
      'p1',
    )

    expect(summary.mounted.map((row) => row.id)).toEqual(['b', 'd'])
    expect(summary.mounted[0]).toMatchObject({
      state: 'mounted',
      linkId: 'l1',
      rootId: 'repo',
      relDir: 'skills/beta',
    })
    expect(summary.mounted[0].mountedAt).toBe(iso(2))
    expect(summary.available.map((row) => row.id)).toEqual(['a', 'c'])
    expect(summary.available.every((row) => row.state === 'available' && row.linkId === null)).toBe(
      true,
    )
    expect(summary.origin).toBe('skill-route')
    expect(summary.degraded).toBe(false)
  })

  it('ignores deleted links, other projects, and duplicate mounts', () => {
    const summary = projectSkillSummary(
      catalogAll,
      [
        link('l1', 'b', 1),
        link('l2', 'b', 2), // duplicate mount of the same skill
        link('l3', 'c', 3, { deletedAt: iso(9) }),
        link('l4', 'd', 4, { projectId: 'p2' }),
      ],
      'p1',
    )

    expect(summary.mounted.map((row) => row.id)).toEqual(['b'])
    // c and d are still in the catalog and not mounted to *this* project.
    expect(summary.available.map((row) => row.id)).toEqual(['a', 'd', 'c'])
  })

  it('skips links whose skill left the catalog but keeps the rest', () => {
    const summary = projectSkillSummary(
      catalogAll,
      [link('l1', 'gone', 1), link('l2', 'a', 2)],
      'p1',
    )

    expect(summary.mounted.map((row) => row.id)).toEqual(['a'])
    expect(summary.available.map((row) => row.id)).toEqual(['b', 'd', 'c'])
  })

  it('matches what list_skills returns for the project (same catalog + links)', () => {
    const links = [link('l1', 'b', 1), link('l2', 'c', 2, { deletedAt: iso(9) })]
    const summary = projectSkillSummary(catalogAll, links, 'p1')

    // list_skills filters `catalog.skills` by the id set of live links; the
    // panel shows the same set, so the two counts can never disagree.
    const allowed = new Set(
      links.filter((l) => !l.deletedAt && l.projectId === 'p1').map((l) => l.skillId),
    )
    const fromTool = catalogAll.skills.filter((s) => allowed.has(s.id)).map((s) => s.id)

    expect(summary.mounted.map((row) => row.id)).toEqual(fromTool)
  })

  it('degrades to empty lists without a catalog', () => {
    const summary = projectSkillSummary(null, [link('l1', 'b', 1)], 'p1')

    expect(summary.mounted).toEqual([])
    expect(summary.available).toEqual([])
    expect(summary.origin).toBeNull()
    expect(summary.scannedAt).toBeNull()
    expect(summary.degraded).toBe(false)
  })

  it('orders available skills by category, then name', () => {
    const mixed = catalog([
      skill('y', 'yank', 'frontend'),
      skill('x', 'xray', 'backend'),
      skill('z', 'zeta', 'frontend'),
    ])

    // backend before frontend, then alphabetical inside each category.
    expect(projectSkillSummary(mixed, [], 'p1').available.map((row) => row.id)).toEqual([
      'x',
      'y',
      'z',
    ])
  })
})

describe('projectMcpRows', () => {
  it('puts the builtin server first, then enabled, then order', () => {
    const rows = projectMcpRows([
      mcp('m1', 'custom-off', { enabled: false, order: 1 }),
      mcp('m2', 'custom-on', { order: 2 }),
      mcp('m3', 'todo', { builtin: true, order: 9 }),
      mcp('m4', 'another-custom', { order: 0 }),
    ])

    expect(rows.map((row) => row.id)).toEqual(['m3', 'm4', 'm2', 'm1'])
  })

  it('maps origin and drops tombstones', () => {
    const rows = projectMcpRows([
      mcp('m1', 'todo', { builtin: true }),
      mcp('m2', 'gone', { deletedAt: iso(9) }),
      mcp('m3', 'remote', { transport: 'stdio', endpoint: 'node server.mjs' }),
    ])

    expect(rows).toHaveLength(2)
    expect(rows[0]).toMatchObject({ id: 'm1', origin: 'builtin' })
    expect(rows[1]).toMatchObject({
      id: 'm3',
      origin: 'custom',
      transport: 'stdio',
      endpoint: 'node server.mjs',
    })
  })
})
