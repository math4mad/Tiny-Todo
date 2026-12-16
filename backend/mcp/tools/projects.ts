/** MCP tool domain: projects. */
import { createId, type Project } from '../../../src/shared/types'
import { text, presentProject, findProject, parseRepoArg, findArea } from '../present'
import { RpcToolError, type Json, type ToolCallContext } from '../types'
import { PROJECT_FILE } from '../../../src/shared/projectFile'
import { type ProjectFile } from '../../../src/shared/projectFile'
import { applyProjectBoard, type ProjectBoardFile } from '../../../src/shared/projectBoard'
import { planScan } from '../../../src/shared/projectScan'
import { normalizeSuspendDays } from '../../../src/shared/suspend'
import { slugify } from '../../../src/shared/uri'

export const projectsTools = [
  {
    name: 'list_projects',
    title: 'List projects',
    description: 'List projects with their area and open to-do counts.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'create_project',
    title: 'Create a project',
    description:
      'Create a project, optionally inside an area. `key` is the stable handle used by tiny-todo://projects/<key>/tasks links (slugged from the title when omitted).',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        key: { type: 'string' },
        notes: { type: 'string' },
        area: { type: 'string' },
        color: { type: 'string' },
        suspendAfterDays: {
          type: 'number',
          description:
            'Stage 28 — put the project to sleep after this many days without a commit (0 or omit = never).',
        },
        repo: {
          type: 'object',
          description:
            'Git repository for this project, so its git tree can be drawn. A plain string is also accepted (a path or a git URL).',
          properties: {
            kind: { type: 'string', enum: ['local', 'remote'] },
            target: { type: 'string', description: 'absolute folder path, or a git URL' },
          },
          required: ['target'],
        },
      },
      required: ['title'],
    },
  },
  {
    name: 'ensure_project',
    title: 'Reserve a project key',
    description:
      'Idempotent project link used when initialising a code project: matches a project by key, id or title, assigns the key if it was missing, and creates the project only when nothing matches. Returns the project and its tiny-todo:// URI.',
    inputSchema: {
      type: 'object',
      properties: {
        key: { type: 'string', description: 'e.g. "tiny-todo"; slugged before use' },
        title: { type: 'string' },
        notes: { type: 'string' },
        area: { type: 'string' },
        color: { type: 'string' },
        suspendAfterDays: {
          type: 'number',
          description:
            'Stage 28 — put the project to sleep after this many days without a commit (0 or omit = leave as is).',
        },
        repo: {
          type: 'object',
          description: 'Git repository for this project (local folder or remote URL).',
          properties: {
            kind: { type: 'string', enum: ['local', 'remote'] },
            target: { type: 'string' },
          },
          required: ['target'],
        },
      },
      required: ['key'],
    },
  },
  {
    name: 'delete_project',
    title: 'Delete a project',
    description: 'Soft-delete a project; its to-dos move back to the Inbox column.',
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
  },
  {
    name: 'scan_projects',
    title: 'Scan project folders',
    description:
      'Walk the folders configured in Settings → Project folders (or the `roots` you pass) for `.ProjectTask/project.json`, and adopt what is found into the board: new folders become projects, known ones refresh their title/notes/color/repo. Returns created/updated plus the folders that only have `.git` and need a `.ProjectTask/project.json`.',
    inputSchema: {
      type: 'object',
      properties: {
        roots: {
          type: 'array',
          items: { type: 'string' },
          description: 'absolute folders to walk; omit to use the configured roots',
        },
        dryRun: { type: 'boolean', description: 'report what would change, write nothing' },
      },
    },
  },
  {
    name: 'write_project_file',
    title: 'Write .ProjectTask/project.json',
    description:
      'Write the hidden project file into a folder, so the folder describes itself and another machine can adopt it. Takes a project (key or id) or a folder path plus the fields to write.',
    inputSchema: {
      type: 'object',
      properties: {
        project: { type: 'string', description: 'project key, id or tiny-todo:// link' },
        path: { type: 'string', description: 'absolute folder path; defaults to the project repo' },
        key: { type: 'string', description: 'key to write when the folder is not a project yet' },
        title: { type: 'string' },
        notes: { type: 'string' },
        color: { type: 'string' },
      },
    },
  },
]

/** Dispatch the projects tools; returns null when `name` belongs to another domain. */
export async function handleProjects(ctx: ToolCallContext): Promise<Json | null> {
  const { name, args, store, options, library, stamp } = ctx
  switch (name) {
    case 'list_projects': {
      const projects = library.projects
        .filter((project) => !project.deletedAt)
        .sort((a, b) => a.order - b.order || a.title.localeCompare(b.title))
        .map((project) => presentProject(library, project))
      return text({ count: projects.length, projects })
    }

    case 'create_project': {
      const title = String(args.title ?? '').trim()
      if (!title) throw new RpcToolError('title is required')
      const areaRef = typeof args.area === 'string' ? args.area : null
      const area = areaRef ? findArea(library, areaRef) : undefined
      if (areaRef && !area) throw new RpcToolError(`No area matching “${areaRef}”`)
      const requestedKey =
        typeof args.key === 'string' && args.key.trim()
          ? slugify(args.key)
          : slugify(title, slugify(createId('proj'), 'project'))
      const id = createId('proj')
      const next = await store.write((lib) => {
        if (lib.projects.some((item) => !item.deletedAt && item.key === requestedKey)) {
          throw new RpcToolError(`Project key “${requestedKey}” is already taken`)
        }
        const project: Project = {
          id,
          key: requestedKey,
          title,
          notes: typeof args.notes === 'string' ? args.notes : '',
          areaId: area ? area.id : null,
          color: typeof args.color === 'string' ? args.color : '#6d5efc',
          icon: 'list',
          repo: parseRepoArg(args.repo) ?? null,
          suspendAfterDays: normalizeSuspendDays(args.suspendAfterDays),
          suspendedAt: null,
          suspendedBy: null,
          order: Date.now(),
          createdAt: stamp,
          updatedAt: stamp,
          completedAt: null,
          deletedAt: null,
        }
        return { ...lib, projects: [...lib.projects, project] }
      })
      options.onActivity?.({ tool: name, at: stamp })
      const project = next.projects.find((item) => item.id === id)
      return text({ ok: true, project: project ? presentProject(next, project) : null })
    }

    case 'ensure_project': {
      // Idempotent: reserve a project key at project-init time. It matches an
      // existing project by key, id or title, fixes a missing key, and only
      // creates a project when nothing matches.
      const requestedKey = slugify(String(args.key ?? args.title ?? ''))
      const title = String(args.title ?? args.key ?? '').trim()
      if (!requestedKey) throw new RpcToolError('key (or title) is required')
      const areaRef = typeof args.area === 'string' ? args.area : null
      let created = false
      const next = await store.write((lib) => {
        const existing =
          lib.projects.find((item) => !item.deletedAt && item.key === requestedKey) ??
          lib.projects.find(
            (item) => !item.deletedAt && item.title.toLowerCase() === (title || requestedKey).toLowerCase(),
          ) ??
          findProject(lib, requestedKey)
        const area = areaRef ? findArea(lib, areaRef) : undefined
        if (areaRef && !area) throw new RpcToolError(`No area matching “${areaRef}”`)

        if (existing) {
          const repo = parseRepoArg(args.repo)
          const suspendAfterDays =
            args.suspendAfterDays === undefined ? undefined : normalizeSuspendDays(args.suspendAfterDays)
          if (existing.key !== requestedKey || repo !== undefined || suspendAfterDays !== undefined) {
            lib.projects = lib.projects.map((item) =>
              item.id === existing.id
                ? {
                    ...item,
                    key: requestedKey,
                    ...(repo !== undefined ? { repo } : {}),
                    ...(suspendAfterDays !== undefined ? { suspendAfterDays } : {}),
                    updatedAt: stamp,
                  }
                : item,
            )
          }
          return lib
        }
        created = true
        const project: Project = {
          id: createId('proj'),
          key: requestedKey,
          title: title || requestedKey,
          notes: typeof args.notes === 'string' ? args.notes : '',
          areaId: area ? area.id : null,
          color: typeof args.color === 'string' ? args.color : '#6d5efc',
          icon: 'list',
          repo: parseRepoArg(args.repo) ?? null,
          suspendAfterDays: normalizeSuspendDays(args.suspendAfterDays),
          suspendedAt: null,
          suspendedBy: null,
          order: Date.now(),
          createdAt: stamp,
          updatedAt: stamp,
          completedAt: null,
          deletedAt: null,
        }
        return { ...lib, projects: [...lib.projects, project] }
      })
      options.onActivity?.({ tool: name, at: stamp })
      const project = findProject(next, requestedKey)
      // Stage 26: a project that has a local folder also describes itself
      // there, so the folder can be copied (or re-scanned) elsewhere.
      let file: string | null = null
      if (project?.repo?.kind === 'local' && options.writeProjectFile && options.projectFileFor) {
        try {
          file = await options.writeProjectFile(project.repo.target, options.projectFileFor(project))
        } catch {
          file = null // the key is reserved either way; the file is best-effort
        }
      }
      return text({
        ok: true,
        created,
        project: project ? presentProject(next, project) : null,
        ...(file ? { file } : {}),
      })
    }

    case 'delete_project': {
      const id = String(args.id ?? '')
      const next = await store.write((lib) => {
        const project = lib.projects.find((item) => item.id === id && !item.deletedAt)
        if (!project) throw new RpcToolError(`No project with id ${id}`)
        lib.projects = lib.projects.map((item) =>
          item.id === id ? { ...item, deletedAt: stamp, updatedAt: stamp } : item,
        )
        lib.tasks = lib.tasks.map((task) =>
          task.projectId === id && !task.deletedAt
            ? {
                ...task,
                projectId: null,
                stage: task.stage === 'inbox' ? 'inbox' : 'todo',
                updatedAt: stamp,
              }
            : task,
        )
        return lib
      })
      options.onActivity?.({ tool: name, at: stamp })
      return text({ ok: true, deleted: id, libraryUpdatedAt: next.updatedAt })
    }

    case 'scan_projects': {
      if (!options.projectScan) throw new RpcToolError('Folder scanning needs the desktop app')
      const roots = Array.isArray(args.roots)
        ? args.roots.filter((root): root is string => typeof root === 'string' && root.trim().length > 0)
        : undefined
      const result = await options.projectScan(roots)
      const plan = planScan(library, result.folders)
      const dryRun = args.dryRun === true
      // Stage 67 — a newly adopted folder's board.json seeds the new project.
      // Existing projects are never re-imported: their own library is authoritative.
      const boards = new Map<string, ProjectBoardFile>()
      if (!dryRun) {
        for (const project of plan.creates) {
          if (project.repo?.kind !== 'local' || !options.readProjectBoard) continue
          const board = await options.readProjectBoard(project.repo.target)
          if (board) boards.set(project.id, board)
        }
      }
      const imported = { tasks: 0, memos: 0, proposals: 0, tags: 0 }
      if (!dryRun && (plan.creates.length || plan.updates.length)) {
        await store.write((lib) => {
          const patches = new Map(plan.updates.map((update) => [update.id, update.patch]))
          const projects = lib.projects.map((item) => {
            const patch = patches.get(item.id)
            return patch ? { ...item, ...patch } : item
          })
          let next = { ...lib, projects: [...projects, ...plan.creates] }
          for (const project of plan.creates) {
            const board = boards.get(project.id)
            if (!board) continue
            const applied = applyProjectBoard(next, board, project.id, { now: stamp })
            next = applied.library
            imported.tasks += applied.imported.tasks
            imported.memos += applied.imported.memos
            imported.proposals += applied.imported.proposals
            imported.tags += applied.imported.tags
          }
          return next
        })
      }
      options.onActivity?.({ tool: name, at: stamp })
      return text({
        ok: true,
        dryRun,
        roots: result.roots.length ? result.roots : options.scanRoots?.() ?? [],
        visited: result.visited,
        created: plan.creates.map((project) => ({ key: project.key, path: project.repo?.target ?? '' })),
        updated: plan.updates.map((update) => update.patch.key ?? update.id),
        imported,
        conflicts: plan.conflicts,
        candidates: result.folders
          .filter((folder) => !folder.hasFile && folder.hasGit)
          .map((folder) => ({ path: folder.path, key: folder.key })),
      })
    }

    case 'write_project_file': {
      if (!options.writeProjectFile) throw new RpcToolError('Writing project files needs the desktop app')
      const ref = typeof args.project === 'string' ? args.project : ''
      const known = ref ? findProject(library, ref) : undefined
      if (ref && !known) throw new RpcToolError(`No project matching “${ref}”`)
      const dir = String(args.path ?? known?.repo?.target ?? '').trim()
      if (!dir) throw new RpcToolError('`project` (with a local repo) or `path` is required')
      const base: ProjectFile = known && options.projectFileFor
        ? options.projectFileFor(known)
        : {
            key: slugify(String(args.key ?? args.title ?? dir.split('/').filter(Boolean).pop() ?? '')),
            title: typeof args.title === 'string' ? args.title.trim() : undefined,
          }
      if (typeof args.title === 'string' && args.title.trim()) base.title = args.title.trim()
      if (typeof args.notes === 'string') base.notes = args.notes
      if (typeof args.color === 'string') base.color = args.color
      if (!base.key) throw new RpcToolError('A key (or a folder name) is required')
      const written = await options.writeProjectFile(dir, base)
      if (!written) throw new RpcToolError(`Could not write into ${dir}`)
      options.onActivity?.({ tool: name, at: stamp })
      return text({ ok: true, path: written, key: base.key, relative: PROJECT_FILE })
    }

    default:
      return null
  }
}
