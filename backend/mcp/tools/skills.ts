/** MCP tool domain: skills. */
import { createId, type SkillLink } from '../../../src/shared/types'
import { routeSkills } from '../../../src/shared/skillRouting'
import {
  skillUri,
  type SkillMap,
  type SkillMapEntry,
} from '../../../src/shared/skills'
import { projectRef } from '../../../src/shared/uri'
import { readSkillSection } from '../../skillRoute'
import { text, presentSkill, findProject, findSkill, findTaskRef } from '../present'
import { RpcToolError, type Json, type ToolCallContext } from '../types'

const NO_SKILL_MAP =
  'No skill map available — run "node src/cli.mjs scan" in SKILL-ROUTE to generate data/skill-map.json'

function findMapSkill(map: SkillMap, ref: string): SkillMapEntry | undefined {
  const raw = ref.trim()
  const needle = raw.toLowerCase()
  if (!needle) return undefined
  return (
    map.skills.find((skill) => skill.id === raw) ??
    map.skills.find((skill) => skill.id.toLowerCase() === needle) ??
    map.skills.find((skill) => skill.name.toLowerCase() === needle) ??
    map.skills.find((skill) => skill.relDir.toLowerCase() === needle)
  )
}

export const skillsTools = [
  {
    name: 'list_skills',
    title: 'List skills',
    description:
      'Search the SKILL-ROUTE catalog (skills on this machine, grouped by category). Filter by project to see only the skills attached to it. Each skill has a stable id usable with add_skill_to_project / get_skill.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Substring of name, description, path or headings' },
        category: { type: 'string', description: 'Category id, e.g. frontend, data-science, other' },
        project: { type: 'string', description: 'Only skills attached to this project (title, key or link)' },
        limit: { type: 'number', description: 'Default 30, max 200' },
      },
    },
  },
  {
    name: 'get_skill',
    title: 'Get a skill',
    description:
      'Read one catalog skill in full metadata: description, category, headings, path, hash and the projects it is attached to.',
    inputSchema: {
      type: 'object',
      properties: { skill: { type: 'string', description: 'Skill id or name' } },
      required: ['skill'],
    },
  },
  {
    name: 'route_skills',
    title: 'Route skills',
    description:
      'Route a task or question to the few most relevant SKILL-ROUTE skills (compact top-K). Deterministic keyword + category scoring, no model call. Pass `project` to boost skills attached to that project (global candidates stay visible); pass `scope: "project"` to search only attached skills. Each candidate carries id/name/category/path/attached/score/reason and up to 3 matched SKILL.md sections — never full description or body.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Task or question text' },
        task: {
          type: 'string',
          description: 'Task id or tiny-todo:// link; uses title + first 500 chars of notes',
        },
        project: {
          type: 'string',
          description: 'Project title, key, id or link (for attached boost / project scope)',
        },
        scope: {
          type: 'string',
          enum: ['all', 'project'],
          description: 'Default all; project searches only skills attached to the project',
        },
        k: { type: 'number', description: 'Candidates to return (default 3, clamped to 1–5)' },
      },
    },
  },
  {
    name: 'read_skill',
    title: 'Read a skill',
    description:
      'Read one SKILL.md from the SKILL-ROUTE scan roots: the whole body (frontmatter stripped) or one section matched by heading (case-insensitive exact, then unique substring). Returns stale:true when the current file hash differs from the skill map, and truncated:true past the size limit. Only map-listed .md paths are readable.',
    inputSchema: {
      type: 'object',
      properties: {
        skill: {
          type: 'string',
          description: 'Skill id, exact name or relDir',
        },
        section: {
          type: 'string',
          description: 'Optional heading text to return just that section',
        },
      },
      required: ['skill'],
    },
  },
  {
    name: 'add_skill_to_project',
    title: 'Attach a skill to a project',
    description:
      'Attach a catalog skill to a project (idempotent). `skill` accepts a skill id or an exact name; `project` accepts a title, key or tiny-todo:// link.',
    inputSchema: {
      type: 'object',
      properties: {
        skill: { type: 'string' },
        project: { type: 'string' },
        note: { type: 'string', description: 'Why this project uses the skill' },
      },
      required: ['skill', 'project'],
    },
  },
  {
    name: 'remove_skill_from_project',
    title: 'Detach a skill from a project',
    description: 'Remove a skill → project attachment (soft-delete, synced as a tombstone).',
    inputSchema: {
      type: 'object',
      properties: { skill: { type: 'string' }, project: { type: 'string' } },
      required: ['skill', 'project'],
    },
  },
]

/** Dispatch the skills tools; returns null when `name` belongs to another domain. */
export async function handleSkills(ctx: ToolCallContext): Promise<Json | null> {
  const { name, args, store, options, library, stamp } = ctx
  switch (name) {
    case 'list_skills': {
      const catalog = (await options.catalog?.()) ?? null
      if (!catalog) throw new RpcToolError('No skill catalog available (SKILL-ROUTE not found)')
      const query = typeof args.query === 'string' ? args.query.trim().toLowerCase() : ''
      const category = typeof args.category === 'string' ? args.category.trim().toLowerCase() : ''
      const limit = Math.min(Math.max(Number(args.limit) || 30, 1), 200)

      let allowed: Set<string> | null = null
      if (typeof args.project === 'string' && args.project.trim()) {
        const project = findProject(library, args.project)
        if (!project) throw new RpcToolError(`No project matching “${args.project}”`)
        allowed = new Set(
          library.skillLinks
            .filter((link) => !link.deletedAt && link.projectId === project.id)
            .map((link) => link.skillId),
        )
      }

      const skills = catalog.skills
        .filter((skill) => (allowed ? allowed.has(skill.id) : true))
        .filter((skill) => (category ? skill.categoryId.toLowerCase() === category : true))
        .filter((skill) =>
          query
            ? [skill.name, skill.description, skill.relDir, skill.path, ...skill.headings]
                .join(' ')
                .toLowerCase()
                .includes(query)
            : true,
        )
        .slice(0, limit)
        .map((skill) => presentSkill(library, skill))

      return text({
        count: skills.length,
        total: catalog.skills.length,
        scannedAt: catalog.scannedAt,
        categories: catalog.groups,
        skills,
      })
    }

    case 'get_skill': {
      const catalog = (await options.catalog?.()) ?? null
      const ref = String(args.skill ?? args.id ?? '')
      const skill = findSkill(catalog, ref)
      if (!skill) throw new RpcToolError(`No skill matching “${ref}”`)
      return text(presentSkill(library, skill))
    }

    case 'route_skills': {
      const map = (await options.skillMap?.()) ?? null
      if (!map) throw new RpcToolError(NO_SKILL_MAP)
      const parts: string[] = []
      if (typeof args.query === 'string' && args.query.trim()) parts.push(args.query.trim())
      const taskRef = typeof args.task === 'string' ? args.task.trim() : ''
      if (taskRef) {
        const task = findTaskRef(library, taskRef)
        if (!task) throw new RpcToolError(`No to-do matching “${taskRef}”`)
        const taskText = [task.title, task.notes.slice(0, 500)].filter(Boolean).join(' ').trim()
        if (taskText) parts.push(taskText)
      }
      const query = parts.join(' ').trim()
      if (!query) throw new RpcToolError('query or task is required')

      const scope = args.scope === 'project' ? 'project' : 'all'
      const projectArg = typeof args.project === 'string' ? args.project.trim() : ''
      if (scope === 'project' && !projectArg) {
        throw new RpcToolError('scope "project" requires project')
      }
      const project = projectArg ? findProject(library, projectArg) : undefined
      if (projectArg && !project) throw new RpcToolError(`No project matching “${projectArg}”`)
      const attachedIds = project
        ? library.skillLinks
            .filter((link) => !link.deletedAt && link.projectId === project.id)
            .map((link) => link.skillId)
        : []
      const rawK = typeof args.k === 'number' ? args.k : undefined
      const routed = routeSkills(map, query, { k: rawK, scope, attachedIds })
      return text({
        query: routed.query,
        project: project
          ? { id: project.id, key: projectRef(project), title: project.title }
          : null,
        scope: routed.scope,
        scannedAt: routed.scannedAt,
        total: routed.total,
        count: routed.count,
        results: routed.results,
      })
    }

    case 'read_skill': {
      const map = (await options.skillMap?.()) ?? null
      if (!map) throw new RpcToolError(NO_SKILL_MAP)
      const ref = typeof args.skill === 'string' ? args.skill.trim() : ''
      if (!ref) throw new RpcToolError('skill is required')
      const entry = findMapSkill(map, ref)
      if (!entry) throw new RpcToolError(`No skill matching “${ref}”`)
      const section =
        typeof args.section === 'string' && args.section.trim() ? args.section.trim() : undefined
      const reader =
        options.readSkill ?? ((skill: SkillMapEntry, sec?: string) => readSkillSection(skill, map.roots, sec))
      let result
      try {
        result = await reader(entry, section)
      } catch (error) {
        throw new RpcToolError(error instanceof Error ? error.message : String(error))
      }
      return text({
        skill: { ...result.skill, uri: skillUri(entry.id) },
        section: result.section,
        stale: result.stale,
        hash: result.hash,
        truncated: result.truncated,
        body: result.body,
        bytes: result.bytes,
      })
    }

    case 'add_skill_to_project': {
      const catalog = (await options.catalog?.()) ?? null
      const skillRef = String(args.skill ?? '')
      const skill = findSkill(catalog, skillRef)
      if (!skill) throw new RpcToolError(`No skill matching “${skillRef}”`)
      const projectArg = String(args.project ?? '')
      const note = typeof args.note === 'string' ? args.note : undefined

      let created = false
      const next = await store.write((lib) => {
        const project = findProject(lib, projectArg)
        if (!project) throw new RpcToolError(`No project matching “${projectArg}”`)
        const existing = lib.skillLinks.find(
          (link) => link.skillId === skill.id && link.projectId === project.id,
        )
        if (existing) {
          if (existing.deletedAt || note !== undefined) {
            lib.skillLinks = lib.skillLinks.map((link) =>
              link.id === existing.id
                ? { ...link, deletedAt: null, note: note ?? link.note, updatedAt: stamp }
                : link,
            )
          }
          return lib
        }
        created = true
        const link: SkillLink = {
          id: createId('link'),
          skillId: skill.id,
          projectId: project.id,
          note: note ?? '',
          order: Date.now(),
          createdAt: stamp,
          updatedAt: stamp,
          deletedAt: null,
        }
        lib.skillLinks = [...lib.skillLinks, link]
        return lib
      })
      options.onActivity?.({ tool: name, at: stamp })
      return text({ ok: true, created, skill: presentSkill(next, skill) })
    }

    case 'remove_skill_from_project': {
      const catalog = (await options.catalog?.()) ?? null
      const skillRef = String(args.skill ?? '')
      const skill = findSkill(catalog, skillRef)
      if (!skill) throw new RpcToolError(`No skill matching “${skillRef}”`)
      const projectArg = String(args.project ?? '')

      let removed = false
      const next = await store.write((lib) => {
        const project = findProject(lib, projectArg)
        if (!project) throw new RpcToolError(`No project matching “${projectArg}”`)
        lib.skillLinks = lib.skillLinks.map((link) => {
          if (link.skillId !== skill.id || link.projectId !== project.id || link.deletedAt) return link
          removed = true
          return { ...link, deletedAt: stamp, updatedAt: stamp }
        })
        return lib
      })
      options.onActivity?.({ tool: name, at: stamp })
      return text({ ok: true, removed, skill: presentSkill(next, skill) })
    }

    default:
      return null
  }
}
