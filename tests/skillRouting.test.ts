import { createHash } from 'node:crypto'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  hashSkillContent,
  makeSkillId,
  normalizeCatalog,
  normalizeSkillMap,
  parseSkillSections,
  skillSectionSlice,
  stripFrontmatter,
  type SkillMap,
  type SkillMapEntry,
  type SkillReadResult,
} from '../src/shared/skills'
import { routeSkills, tokenizeSkillQuery } from '../src/shared/skillRouting'
import { normalizeLibrary } from '../src/shared/library'
import type { Library } from '../src/shared/types'
import { handleSkills, skillsTools } from '../backend/mcp/tools/skills'
import { readSkillSection } from '../backend/skillRoute'
import { ASSISTANT_READ_ONLY_TOOLS, TODO_TOOL_DEFINITIONS } from '../backend/mcp/dispatch'
import {
  RpcToolError,
  type Json,
  type McpOptions,
  type McpStore,
  type ToolCallContext,
} from '../backend/mcp/types'

const ROOT = '/skills-root'
const T1 = '2026-12-18T08:00:00.000Z'

function rawMapSkills() {
  return [
    {
      name: 'tdd',
      description: 'Test-driven development. Use when building features with red green refactor.',
      rootId: 'repo',
      relDir: 'DEV-Flow/tdd',
      path: `${ROOT}/tdd/SKILL.md`,
      bytes: 1200,
      mtime: T1,
      hash: 'aaaaaaaaaaaa',
      copyCount: 1,
      categoryId: 'testing',
      categoryLabel: '测试 / 调试',
      source: 'rules',
      sections: [
        { title: 'Rules of the loop', level: 2, line: 7, endLine: 15 },
        { title: 'Seams', level: 2, line: 16, endLine: 22 },
      ],
    },
    {
      name: 'react-ui',
      description: 'Frontend React component design and CSS layout.',
      rootId: 'repo',
      relDir: 'FrontEnd/react-ui',
      path: `${ROOT}/react-ui/SKILL.md`,
      bytes: 900,
      mtime: T1,
      hash: 'bbbbbbbbbbbb',
      copyCount: 1,
      categoryId: 'frontend',
      categoryLabel: '前端 / UI',
      source: 'model',
      sections: [
        { title: 'Component patterns', level: 2, line: 4, endLine: 10 },
        { title: 'Layout rules', level: 2, line: 11, endLine: 20 },
      ],
    },
    {
      name: 'deploy-a',
      description: 'Deployment pipeline helper for infrastructure.',
      rootId: 'repo',
      relDir: 'Infra/deploy-a',
      path: `${ROOT}/deploy-a/SKILL.md`,
      bytes: 400,
      mtime: T1,
      hash: 'cccccccccccc',
      copyCount: 1,
      categoryId: 'infra',
      categoryLabel: '基础设施 / 运维',
      source: 'rules',
      sections: [{ title: 'Deploy steps', level: 2, line: 3, endLine: 9 }],
    },
    {
      name: 'deploy-b',
      description: 'Deployment pipeline helper for infrastructure.',
      rootId: 'repo',
      relDir: 'Infra/deploy-b',
      path: `${ROOT}/deploy-b/SKILL.md`,
      bytes: 400,
      mtime: T1,
      hash: 'dddddddddddd',
      copyCount: 1,
      categoryId: 'infra',
      categoryLabel: '基础设施 / 运维',
      source: 'rules',
      sections: [{ title: 'Deploy steps', level: 2, line: 3, endLine: 9 }],
    },
  ]
}

function fixtureRaw() {
  return {
    version: 1,
    scannedAt: T1,
    roots: [{ id: 'repo', label: '本仓库', path: ROOT, exists: true }],
    skills: rawMapSkills(),
  }
}

function fixtureMap(): SkillMap {
  return normalizeSkillMap(fixtureRaw())
}

function parseTool(result: Json): Json {
  const content = (result as { content: { text: string }[] }).content
  return JSON.parse(content[0].text) as Json
}

function makeLibrary(): Library {
  const tddId = makeSkillId('repo', 'DEV-Flow/tdd')
  return normalizeLibrary({
    projects: [{ id: 'p1', key: 'proj', title: 'Proj' }],
    tasks: [
      {
        id: 'task_1',
        title: 'Test-driven feature',
        notes: 'red green refactor loop',
        projectId: 'p1',
        status: 'open',
        stage: 'todo',
        order: 1,
        createdAt: T1,
        updatedAt: T1,
      },
    ],
    skillLinks: [
      {
        id: 'link_1',
        skillId: tddId,
        projectId: 'p1',
        note: '',
        order: 1,
        createdAt: T1,
        updatedAt: T1,
        deletedAt: null,
      },
    ],
  })
}

const FAKE_READ: SkillReadResult = {
  skill: { id: makeSkillId('repo', 'DEV-Flow/tdd'), name: 'tdd', path: `${ROOT}/tdd/SKILL.md` },
  section: { title: 'Rules of the loop', level: 2, line: 7, endLine: 15 },
  stale: false,
  hash: { map: 'aaaaaaaaaaaa', file: 'aaaaaaaaaaaa' },
  truncated: false,
  body: '## Rules of the loop\n- red\n- green\n- refactor',
  bytes: 1200,
}

function makeCtx(
  name: string,
  args: Json,
  optionsPatch: Partial<McpOptions> = {},
  library: Library = makeLibrary(),
): { ctx: ToolCallContext; writes: () => number } {
  let writes = 0
  const store: McpStore = {
    read: async () => library,
    write: async (mutate) => {
      writes += 1
      return mutate(library)
    },
  }
  const options: McpOptions = {
    store,
    token: 't',
    apiToken: 'a',
    port: 0,
    version: 'test',
    skillMap: async () => fixtureMap(),
    ...optionsPatch,
  }
  return {
    ctx: {
      name,
      args,
      library,
      stamp: T1,
      store,
      options,
      log: () => {},
    },
    writes: () => writes,
  }
}

describe('normalizeSkillMap', () => {
  it('derives the same ids as normalizeCatalog and sorts deterministically', () => {
    const map = fixtureMap()
    const catalog = normalizeCatalog({
      scannedAt: T1,
      groups: [],
      results: [],
      skills: rawMapSkills().map((skill) => ({ ...skill, headings: [] })),
    })
    for (const entry of map.skills) {
      const catalogEntry = catalog.skills.find((skill) => skill.relDir === entry.relDir)
      expect(catalogEntry?.id, entry.name).toBe(entry.id)
      expect(entry.id).toBe(makeSkillId(entry.rootId, entry.relDir))
    }
    expect(map.version).toBe(1)
    expect(map.hashAlgorithm).toBe('sha1-12')
    expect(map.roots).toEqual([{ id: 'repo', label: '本仓库', path: ROOT, exists: true }])
    expect(map.skills.map((s) => s.name)).toEqual([
      'react-ui',
      'deploy-a',
      'deploy-b',
      'tdd',
    ])
  })

  it('normalizes sections and skips malformed rows', () => {
    const map = normalizeSkillMap({
      version: 1,
      scannedAt: T1,
      roots: [{ id: 'repo', path: ROOT, exists: true }, { nope: true }],
      skills: [
        null,
        {
          name: 'x',
          relDir: 'X/x',
          rootId: 'repo',
          path: `${ROOT}/x/SKILL.md`,
          sections: [
            { title: 'Late', level: 2, line: 20, endLine: 19 },
            { title: 'Early', level: 1, line: 2, endLine: 5 },
            { title: 'Bad level', level: 4, line: 3, endLine: 4 },
            { title: '', level: 2, line: 6, endLine: 7 },
          ],
        },
        { name: 'no-path', relDir: 'no-path', rootId: 'repo' },
      ],
    })
    expect(map.skills).toHaveLength(1)
    expect(map.skills[0].sections).toEqual([
      { title: 'Early', level: 1, line: 2, endLine: 5 },
      { title: 'Late', level: 2, line: 20, endLine: 20 },
    ])
    expect(map.roots).toHaveLength(1)
  })

  it('rejects broken payloads and unsupported versions', () => {
    expect(() => normalizeSkillMap(null)).toThrow(/expected an object/)
    expect(() => normalizeSkillMap({ version: 2, skills: [] })).toThrow(/Unsupported skill map version/)
    expect(() => normalizeSkillMap({ version: 1 })).toThrow(/skills must be an array/)
    expect(() => normalizeSkillMap({ version: 1, hashAlgorithm: 'md5', skills: [] })).toThrow(
      /Unsupported skill map hash algorithm/,
    )
    expect(normalizeSkillMap({ version: 1, hashAlgorithm: 'sha1-12', skills: [] }).hashAlgorithm).toBe(
      'sha1-12',
    )
  })
})

describe('skill markdown sections and hash', () => {
  const RAW = `---
name: demo
description: demo skill
---
# Demo Skill
Intro
## Setup
text
\`\`\`bash
## not a heading
\`\`\`
## Usage
run me
`

  it('parses level 1–3 headings with original line anchors and skips code fences', () => {
    expect(parseSkillSections(RAW)).toEqual([
      { title: 'Demo Skill', level: 1, line: 5, endLine: 13 },
      { title: 'Setup', level: 2, line: 7, endLine: 11 },
      { title: 'Usage', level: 2, line: 12, endLine: 13 },
    ])
  })

  it('strips frontmatter and slices a section by current heading text', () => {
    const whole = stripFrontmatter(RAW)
    expect(whole.startsWith('# Demo Skill')).toBe(true)
    expect(whole).not.toContain('description: demo skill')
    const setup = skillSectionSlice(RAW, 'setup')
    expect(setup.section).toEqual({ title: 'Setup', level: 2, line: 7, endLine: 11 })
    expect(setup.body.startsWith('## Setup')).toBe(true)
    expect(setup.body).toContain('## not a heading')
    expect(setup.body).not.toContain('## Usage')

    const broad = skillSectionSlice(RAW, 'Us')
    expect(broad.section?.title).toBe('Usage')
    expect(() => skillSectionSlice(RAW, 'missing')).toThrow(/Section not found/)
    expect(() => skillSectionSlice(RAW, 'e')).toThrow(/Ambiguous section/)
  })

  it('hashes content with the scanner sha1 convention', () => {
    const expected = createHash('sha1').update(RAW).digest('hex').slice(0, 12)
    expect(hashSkillContent(RAW)).toBe(expected)
    expect(hashSkillContent('')).toBe(
      createHash('sha1').update('').digest('hex').slice(0, 12),
    )
  })
})

describe('routeSkills', () => {
  it('tokenizes ascii words and CJK bigrams deterministically', () => {
    expect(tokenizeSkillQuery('Test-driven development 技能路由')).toEqual([
      'test-driven',
      'development',
      '技能路由',
      '技能',
      '能路',
      '路由',
    ])
  })

  it('routes a query to the most relevant skill with matched sections', () => {
    const out = routeSkills(fixtureMap(), 'tdd rules')
    expect(out.scope).toBe('all')
    expect(out.results[0].name).toBe('tdd')
    expect(out.results[0].sections.map((section) => section.title)).toEqual(['Rules of the loop'])
    expect(out.results[0].reason).toContain('name: tdd')
    expect(JSON.stringify(out.results[0])).not.toContain('description')
  })

  it('returns compact results, clamps k to 1–5, and caps matched sections', () => {
    const skills = rawMapSkills().map((skill) =>
      skill.name === 'tdd'
        ? {
            ...skill,
            description: 'skill skill skill',
            sections: Array.from({ length: 5 }, (_, i) => ({
              title: `Skill section ${i + 1}`,
              level: 2,
              line: i * 3 + 1,
              endLine: i * 3 + 2,
            })),
          }
        : { ...skill, description: `${skill.description} skill` },
    )
    const map = normalizeSkillMap({ ...fixtureRaw(), skills })
    const defaults = routeSkills(map, 'skill')
    expect(defaults.count).toBe(3)
    expect(routeSkills(map, 'skill', { k: 99 }).count).toBe(4)
    expect(routeSkills(map, 'skill', { k: 20 }).results.length).toBe(4)
    expect(routeSkills(map, 'skill', { k: 0 }).count).toBe(1)
    expect(JSON.stringify(defaults).length).toBeLessThanOrEqual(4000)
    for (const result of defaults.results) {
      expect(Object.keys(result).sort()).toEqual([
        'attached',
        'category',
        'categoryLabel',
        'id',
        'name',
        'path',
        'reason',
        'score',
        'sections',
      ])
      expect(result.sections.length).toBeLessThanOrEqual(3)
    }
    expect(Object.keys(defaults.results[0])).not.toContain('description')
    expect(Object.keys(defaults.results[0])).not.toContain('body')
  })

  it('boosts attached skills and narrows with project scope', () => {
    const map = fixtureMap()
    const deployB = map.skills.find((skill) => skill.name === 'deploy-b')!
    const global = routeSkills(map, 'deployment pipeline')
    expect(global.results.map((r) => r.name)).toEqual(['deploy-a', 'deploy-b'])
    const boosted = routeSkills(map, 'deployment pipeline', { attachedIds: [deployB.id] })
    expect(boosted.results.map((r) => r.name)).toEqual(['deploy-b', 'deploy-a'])
    expect(boosted.results[0].attached).toBe(true)
    expect(boosted.results[0].reason).toContain('attached')

    const scoped = routeSkills(map, 'deployment pipeline', {
      scope: 'project',
      attachedIds: [deployB.id],
    })
    expect(scoped.results.map((r) => r.name)).toEqual(['deploy-b'])
    const empty = routeSkills(map, 'deployment pipeline', { scope: 'project' })
    expect(empty.count).toBe(0)
    expect(empty.results).toEqual([])
  })

  it('attached boost overcomes a stronger non-attached candidate (not just a tie)', () => {
    const skills = [
      {
        name: 'strong-x',
        description: 'helper deploy',
        rootId: 'repo',
        relDir: 'Misc/strong-x',
        path: `${ROOT}/strong-x/SKILL.md`,
        bytes: 100,
        mtime: T1,
        hash: 'aaaaaaaaaaaa',
        copyCount: 1,
        categoryId: 'misc',
        categoryLabel: '其他 / 未分类',
        source: 'rules',
        sections: [],
      },
      {
        name: 'attached-y',
        description: 'helper',
        rootId: 'repo',
        relDir: 'Misc/attached-y',
        path: `${ROOT}/attached-y/SKILL.md`,
        bytes: 100,
        mtime: T1,
        hash: 'bbbbbbbbbbbb',
        copyCount: 1,
        categoryId: 'misc',
        categoryLabel: '其他 / 未分类',
        source: 'rules',
        sections: [],
      },
    ]
    const map = normalizeSkillMap({
      version: 1,
      scannedAt: T1,
      roots: [{ id: 'repo', path: ROOT, exists: true }],
      skills,
    })
    const attached = map.skills.find((skill) => skill.name === 'attached-y')!

    // Without the boost, strong-x wins on two description hits (2 vs 1) — a
    // plain tiebreak by `attached` alone would not flip this.
    const unboosted = routeSkills(map, 'helper deploy')
    expect(unboosted.results.map((r) => r.name)).toEqual(['strong-x', 'attached-y'])

    // The +3 attached boost lifts attached-y (1 → 4) over strong-x (2).
    const boosted = routeSkills(map, 'helper deploy', { attachedIds: [attached.id] })
    expect(boosted.results.map((r) => r.name)).toEqual(['attached-y', 'strong-x'])
    expect(boosted.results[0].score).toBeGreaterThan(unboosted.results[0].score)
  })

  it('returns an empty result for an empty query', () => {
    const out = routeSkills(fixtureMap(), '   ')
    expect(out.count).toBe(0)
    expect(out.results).toEqual([])
  })
})

describe('MCP skill tools', () => {
  it('advertises and registers route_skills / read_skill as read-only tools', () => {
    const names = skillsTools.map((tool) => tool.name)
    expect(names).toContain('route_skills')
    expect(names).toContain('read_skill')
    expect(TODO_TOOL_DEFINITIONS.some((tool) => tool.name === 'route_skills')).toBe(true)
    expect(TODO_TOOL_DEFINITIONS.some((tool) => tool.name === 'read_skill')).toBe(true)
    expect(ASSISTANT_READ_ONLY_TOOLS.has('route_skills')).toBe(true)
    expect(ASSISTANT_READ_ONLY_TOOLS.has('read_skill')).toBe(true)
  })

  it('routes with project attached boost and project-only scope without writing', async () => {
    const { ctx, writes } = makeCtx('route_skills', {
      query: 'test-driven development',
      project: 'proj',
    })
    const result = await handleSkills(ctx)
    const payload = parseTool(result!)
    expect(payload.project).toEqual({ id: 'p1', key: 'proj', title: 'Proj' })
    expect(payload.scope).toBe('all')
    expect(payload.total).toBe(4)
    const results = payload.results as { name: string; attached: boolean; sections: unknown[] }[]
    expect(results[0].name).toBe('tdd')
    expect(results[0].attached).toBe(true)
    expect(writes()).toBe(0)

    const { ctx: scopedCtx } = makeCtx('route_skills', {
      query: 'deployment pipeline',
      project: 'proj',
      scope: 'project',
    })
    const scoped = parseTool((await handleSkills(scopedCtx))!)
    expect((scoped.results as { name: string }[]).map((r) => r.name)).toEqual([])
  })

  it('accepts a task ref as query text', async () => {
    const { ctx } = makeCtx('route_skills', { task: 'task_1', project: 'proj' })
    const payload = parseTool((await handleSkills(ctx))!)
    expect(String(payload.query)).toContain('Test-driven feature')
    expect((payload.results as { name: string }[])[0].name).toBe('tdd')
  })

  it('rejects missing query/task, unknown projects/tasks and a missing map', async () => {
    await expect(handleSkills(makeCtx('route_skills', {}).ctx)).rejects.toBeInstanceOf(RpcToolError)
    await expect(
      handleSkills(makeCtx('route_skills', { query: 'x', project: 'nope' }).ctx),
    ).rejects.toThrow(/No project matching/)
    await expect(
      handleSkills(makeCtx('route_skills', { task: 'task_nope' }).ctx),
    ).rejects.toThrow(/No to-do matching/)
    await expect(
      handleSkills(
        makeCtx('route_skills', { query: 'x', scope: 'project' }).ctx,
      ),
    ).rejects.toThrow(/requires project/)
    await expect(
      handleSkills(
        makeCtx('route_skills', { query: 'x' }, { skillMap: async () => null }).ctx,
      ),
    ).rejects.toThrow(/node src\/cli\.mjs scan/)
  })

  it('reads a skill section and surfaces uri, stale and reader errors', async () => {
    const { ctx, writes } = makeCtx(
      'read_skill',
      { skill: 'tdd', section: 'Rules of the loop' },
      { readSkill: async () => FAKE_READ },
    )
    const payload = parseTool((await handleSkills(ctx))!)
    expect(payload.skill).toMatchObject({
      id: makeSkillId('repo', 'DEV-Flow/tdd'),
      name: 'tdd',
      uri: `tiny-todo://skills/${encodeURIComponent(makeSkillId('repo', 'DEV-Flow/tdd'))}`,
    })
    expect(payload.section).toEqual(FAKE_READ.section)
    expect(payload.stale).toBe(false)
    expect(payload.body).toBe(FAKE_READ.body)
    expect(writes()).toBe(0)

    await expect(handleSkills(makeCtx('read_skill', {}).ctx)).rejects.toThrow(/skill is required/)
    await expect(
      handleSkills(makeCtx('read_skill', { skill: 'missing' }).ctx),
    ).rejects.toThrow(/No skill matching/)
    await expect(
      handleSkills(
        makeCtx(
          'read_skill',
          { skill: 'tdd' },
          {
            readSkill: async () => {
              throw new Error('Outside the scanned roots')
            },
          },
        ).ctx,
      ),
    ).rejects.toThrow(/Outside the scanned roots/)
    await expect(
      handleSkills(
        makeCtx('read_skill', { skill: 'tdd' }, { skillMap: async () => null }).ctx,
      ),
    ).rejects.toThrow(/node src\/cli\.mjs scan/)
  })

  it('reads through the default disk reader using map roots with one map read', async () => {
    const savedTjs = (globalThis as { tjs?: unknown }).tjs
    const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'skill-map-mcp-'))
    try {
      const skillDir = path.join(temp, 'demo')
      await fs.mkdir(skillDir, { recursive: true })
      const file = path.join(skillDir, 'SKILL.md')
      const raw = `---\nname: demo\n---\n# Demo\n## Run\nrun it\n`
      await fs.writeFile(file, raw, 'utf8')
      ;(globalThis as { tjs?: unknown }).tjs = {
        readFile: async (p: string) => new Uint8Array(await fs.readFile(p)),
      }
      const map = normalizeSkillMap({
        version: 1,
        hashAlgorithm: 'sha1-12',
        scannedAt: T1,
        roots: [{ id: 'repo', label: 'temp', path: temp, exists: true }],
        skills: [
          {
            name: 'demo',
            description: 'demo skill',
            rootId: 'repo',
            relDir: 'demo',
            path: file,
            bytes: raw.length,
            mtime: T1,
            hash: hashSkillContent(raw),
            copyCount: 1,
            categoryId: 'testing',
            categoryLabel: '测试 / 调试',
            source: 'rules',
            sections: parseSkillSections(raw),
          },
        ],
      })
      let mapReads = 0
      const { ctx } = makeCtx(
        'read_skill',
        { skill: 'demo', section: 'Run' },
        {
          skillMap: async () => {
            mapReads += 1
            return map
          },
        },
      )
      const payload = parseTool((await handleSkills(ctx))!)
      expect(payload.section).toMatchObject({ title: 'Run' })
      expect(payload.body).toBe('## Run\nrun it')
      expect(payload.stale).toBe(false)
      expect(mapReads).toBe(1)
    } finally {
      ;(globalThis as { tjs?: unknown }).tjs = savedTjs
      await fs.rm(temp, { recursive: true, force: true })
    }
  })
})

describe('readSkillSection (disk reader)', () => {
  const savedTjs = (globalThis as { tjs?: unknown }).tjs
  let tempDir = ''

  afterEach(async () => {
    ;(globalThis as { tjs?: unknown }).tjs = savedTjs
    if (tempDir) await fs.rm(tempDir, { recursive: true, force: true })
    tempDir = ''
  })

  it('reads whole/section bodies, flags stale files and guards roots', async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'skill-map-'))
    const skillDir = path.join(tempDir, 'tdd')
    await fs.mkdir(skillDir, { recursive: true })
    const file = path.join(skillDir, 'SKILL.md')
    const raw = `---\nname: tdd\n---\n# TDD\n## Setup\nwrite a test\n## Run\nrun it\n`
    await fs.writeFile(file, raw, 'utf8')
    ;(globalThis as { tjs?: unknown }).tjs = {
      readFile: async (p: string) => new Uint8Array(await fs.readFile(p)),
    }
    const base: SkillMapEntry = {
      id: makeSkillId('repo', 'tdd'),
      name: 'tdd',
      description: 'tdd',
      rootId: 'repo',
      relDir: 'tdd',
      path: file,
      bytes: raw.length,
      mtime: T1,
      hash: hashSkillContent(raw),
      copyCount: 1,
      categoryId: 'testing',
      categoryLabel: '测试 / 调试',
      source: 'rules',
      sections: parseSkillSections(raw),
    }
    const roots = [{ id: 'repo', label: 'temp', path: tempDir, exists: true }]

    const whole = await readSkillSection(base, roots)
    expect(whole.stale).toBe(false)
    expect(whole.hash).toEqual({ map: base.hash, file: base.hash })
    expect(whole.body.startsWith('# TDD')).toBe(true)
    expect(whole.body).not.toContain('name: tdd')

    const section = await readSkillSection(base, roots, 'setup')
    expect(section.section).toEqual({ title: 'Setup', level: 2, line: 5, endLine: 6 })
    expect(section.body).toBe('## Setup\nwrite a test')

    await fs.writeFile(file, `${raw}\nmore notes\n`, 'utf8')
    const stale = await readSkillSection(base, roots, 'Run')
    expect(stale.stale).toBe(true)
    expect(stale.hash.map).toBe(base.hash)
    expect(stale.hash.file).not.toBe(base.hash)
    expect(stale.body).toContain('run it')

    await expect(
      readSkillSection({ ...base, path: path.join(tempDir, 'missing.md') }, roots),
    ).rejects.toThrow(/Cannot read/)
    await expect(
      readSkillSection({ ...base, path: '/etc/hosts' }, roots),
    ).rejects.toThrow(/Not a markdown file/)
    await expect(
      readSkillSection({ ...base, path: '/outside/SKILL.md' }, roots),
    ).rejects.toThrow(/Outside the scanned roots/)
  })
})
