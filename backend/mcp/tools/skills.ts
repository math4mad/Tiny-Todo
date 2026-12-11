/** MCP tool domain: skills. */
import { createId, type SkillLink } from '../../../src/shared/types'
import { text, presentSkill, findProject, findSkill } from '../present'
import { RpcToolError, type Json, type ToolCallContext } from '../types'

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
