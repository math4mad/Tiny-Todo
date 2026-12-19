// Stage 26 — adopting project folders into the library.
//
// The backend walks the folders (it has the filesystem); this module decides
// what that walk *means* for the board: which folders become projects, which
// existing project a folder refreshes, and which folders only look like
// projects because they carry a `.git/` but no `.ProjectTask/project.json` yet.
//
// Pure on purpose — every rule below is unit-tested without a filesystem.
import { createId, type Library, type Project } from './types'
import { slugify } from './uri'
import {
  keyFromFolder,
  projectFileDiffers,
  projectPatchFromFile,
  type ProjectFile,
} from './projectFile'

/** One folder the backend found worth reporting. */
export interface ScannedFolder {
  /** absolute path of the folder */
  path: string
  /** identity: from the file when present, else the folder name */
  key: string
  /** parsed `.ProjectTask/project.json`; `null` = candidate only */
  file: ProjectFile | null
  /** the file exists and parsed cleanly */
  hasFile: boolean
  /** `.git` (directory or worktree file) is present */
  hasGit: boolean
  /**
   * Stage 83 — for a linked worktree, the main working tree's folder derived
   * from `.git` (`gitdir: …/.git/worktrees/<name>`). Absent/null for a normal
   * checkout or bare folder.
   */
  worktreeOf?: string | null
}

/** Read the `gitdir: <path>` pointer inside a linked worktree's `.git` file. */
export function parseGitdirPointer(text: string): string | null {
  const match = /^\s*gitdir:\s*(.+?)\s*$/m.exec(String(text ?? ''))
  return match ? match[1].trim() : null
}

/** Main working-tree folder for a gitdir pointing at `<main>/.git/worktrees/<name>`. */
export function linkedWorktreeMainPath(gitDir: string): string | null {
  const normalized = String(gitDir ?? '').replace(/\\/g, '/').replace(/\/+$/, '')
  const at = normalized.lastIndexOf('/worktrees/')
  if (at === -1) return null
  const common = normalized.slice(0, at)
  if (common.endsWith('/.git')) return common.slice(0, -'/.git'.length) || '/'
  return null
}

/** What `project:scan` returns. */
export interface ScanResult {
  roots: string[]
  folders: ScannedFolder[]
  /** directories looked at, so a scan over a huge root is explainable */
  visited: number
  at: string
}

export interface ScanPlan {
  creates: Project[]
  updates: { id: string; patch: Partial<Project> }[]
  /** folder has a file, but its key belongs to a folder that is already linked */
  conflicts: { path: string; key: string }[]
}

export interface ScanPlanOptions {
  /** injected for tests */
  now?: string
  makeId?: () => string
}

function baseName(path: string): string {
  const parts = path.split('/').filter(Boolean)
  return parts[parts.length - 1] ?? path
}

function samePath(a: string | null | undefined, b: string): boolean {
  if (!a) return false
  return a.replace(/\/+$/, '') === b.replace(/\/+$/, '')
}

/**
 * Turn a scan into board changes.
 *
 * Identity is the key first (`tiny-todo://` links depend on it) and the folder
 * path second — that is what lets a project survive a moved folder *and* a
 * folder survive a renamed key. Folders without a file are left alone: the UI
 * offers to write one instead of inventing metadata the folder never had.
 */
export function planScan(
  library: Library,
  folders: ScannedFolder[],
  options: ScanPlanOptions = {},
): ScanPlan {
  const now = options.now ?? new Date().toISOString()
  const makeId = options.makeId ?? (() => createId('proj'))
  const plan: ScanPlan = { creates: [], updates: [], conflicts: [] }

  const projects = library.projects.filter((project) => !project.deletedAt)
  const areas = library.areas.filter((area) => !area.deletedAt)
  const claimed = new Map<string, string>() // key → path

  for (const project of projects) {
    if (project.repo?.kind === 'local') claimed.set(project.key.toLowerCase(), project.repo.target)
  }

  for (const folder of folders) {
    if (!folder.hasFile || !folder.file) continue
    const file = folder.file
    const key = slugify(file.key) || keyFromFolder(baseName(folder.path))
    if (!key) continue
    // Stage 83 — a linked worktree shares the main tree's `.ProjectTask` file.
    // Treat it as that same project working tree (canonical path = main tree)
    // instead of reporting a key conflict or creating a duplicate project.
    const canonicalPath = folder.worktreeOf?.trim() || folder.path

    const owner = claimed.get(key.toLowerCase())
    if (owner && !samePath(owner, canonicalPath)) {
      plan.conflicts.push({ path: folder.path, key })
      continue
    }

    const existing =
      projects.find((project) => project.key.toLowerCase() === key.toLowerCase()) ??
      projects.find(
        (project) => project.repo?.kind === 'local' && samePath(project.repo.target, canonicalPath),
      )

    if (existing) {
      // When both trees are in this scan, the main tree's copy is the source
      // of truth; the linked worktree only acts as a proxy if it is scanned alone.
      if (folder.worktreeOf && folders.some((item) => samePath(item.path, folder.worktreeOf!))) {
        claimed.set(key.toLowerCase(), canonicalPath)
        continue
      }
      const patch = projectPatchFromFile(file, canonicalPath)
      if (existing.key !== key) patch.key = key
      if (file.area) {
        const area = areas.find(
          (item) =>
            item.title.toLowerCase() === file.area!.toLowerCase() ||
            slugify(item.title) === slugify(file.area!),
        )
        // only a *moved* area is a change: re-scanning must not rewrite the
        // board (and schedule a save) just because the file names its area
        if (area && area.id !== existing.areaId) patch.areaId = area.id
      }
      if (
        (projectFileDiffers(existing, file, canonicalPath) || patch.key || patch.areaId) &&
        !plan.updates.some((item) => item.id === existing.id)
      ) {
        plan.updates.push({ id: existing.id, patch: { ...patch, updatedAt: now } })
      }
      claimed.set(key.toLowerCase(), canonicalPath)
      continue
    }

    const area = file.area
      ? areas.find(
          (item) =>
            item.title.toLowerCase() === file.area!.toLowerCase() ||
            slugify(item.title) === slugify(file.area!),
        )
      : undefined
    const project: Project = {
      id: makeId(),
      key,
      title: file.title ?? baseName(canonicalPath),
      notes: file.notes ?? '',
      areaId: area ? area.id : null,
      color: file.color ?? '#6d5efc',
      icon: file.icon ?? 'list',
      repo: { kind: 'local', target: canonicalPath },
      suspendAfterDays: file.suspendAfterDays ?? null,
      suspendedAt: null,
      suspendedBy: null,
      order: file.order ?? Date.now(),
      createdAt: now,
      updatedAt: now,
      completedAt: null,
      deletedAt: null,
    }
    plan.creates.push(project)
    projects.push(project)
    claimed.set(key.toLowerCase(), canonicalPath)
  }

  return plan
}

/**
 * Projects whose folder exists locally but has no `.ProjectTask/project.json`.
 *
 * These are the ones “write the file into the folder” is for: after it, the
 * project is portable and a scan on another machine finds it.
 */
export function projectsWithoutFile(
  library: Library,
  folders: ScannedFolder[],
): { id: string; key: string; path: string }[] {
  const linked = new Set<string>()
  for (const folder of folders) {
    if (!folder.hasFile) continue
    linked.add(folder.path.replace(/\/+$/, ''))
    // A linked worktree's shared project.json also covers the main tree.
    if (folder.worktreeOf) linked.add(folder.worktreeOf.replace(/\/+$/, ''))
  }
  return library.projects
    .filter((project) => !project.deletedAt && project.repo?.kind === 'local')
    .map((project) => ({
      id: project.id,
      key: project.key,
      path: (project.repo as { target: string }).target,
    }))
    .filter((item) => !linked.has(item.path.replace(/\/+$/, '')))
}

/** Folders with `.git/` but no `.ProjectTask/project.json`. */
export function candidateFolders(folders: ScannedFolder[]): ScannedFolder[] {
  return folders.filter((folder) => !folder.hasFile && folder.hasGit)
}
