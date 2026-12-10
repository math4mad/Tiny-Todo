// Stage 26 — a project carries its own metadata inside its folder.
//
// The board still lives in the synced library (tasks, memos, git history), but
// *what a project is* — its key, title, color, notes and agent hints — is
// written next to the code, in a hidden folder, the way `.git/` and `.vscode/`
// do it:
//
//   my-project/
//   ├── .ProjectTask/project.json   ← this module
//   ├── .git/
//   └── …
//
// That makes the folder self-describing: copy it to another machine, drop it
// under a scanned root, and the app adopts it without anyone re-typing the
// project. `project.json` is the distributable form; the library stays the
// per-device index.
import { slugify } from './uri'
import { normalizeSuspendDays } from './suspend'
import type { Project, RepoKind } from './types'

/** Hidden folder the app owns inside a project folder. */
export const PROJECT_DIR = '.ProjectTask'
/** The one file in it. */
export const PROJECT_FILE_NAME = 'project.json'
/** Path relative to the project folder. */
export const PROJECT_FILE = `${PROJECT_DIR}/${PROJECT_FILE_NAME}`

/** What `.ProjectTask/project.json` may contain. Only `key` is required. */
export interface ProjectFile {
  /** identity: `tiny-todo://projects/<key>` links depend on it */
  key: string
  title?: string
  notes?: string
  color?: string
  icon?: string
  /** area title or key, resolved against the library on adoption */
  area?: string
  order?: number
  /** tracked by the app, but not listed as a project card */
  hidden?: boolean
  /** Stage 28 — go dormant after this many days without a commit */
  suspendAfterDays?: number | null
  /** agent-facing hints, shown on the project page */
  stack?: string[]
  commands?: Record<string, string>
  /** skill names linked to the project */
  skills?: string[]
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function list(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0).map((item) => item.trim())
}

function commandMap(value: unknown): Record<string, string> {
  const source = record(value)
  if (!source) return {}
  const out: Record<string, string> = {}
  for (const [key, raw] of Object.entries(source)) {
    if (typeof raw === 'string' && raw.trim()) out[key] = raw.trim()
  }
  return out
}

/**
 * Read `.ProjectTask/project.json` (already `JSON.parse`d).
 *
 * Returns `null` when there is no identity to work with — a folder without a
 * usable key is simply not a project, and guessing one from a title that is
 * also missing would create phantom projects on every scan.
 */
export function parseProjectFile(raw: unknown): ProjectFile | null {
  const source = record(raw)
  if (!source) return null
  const key = slugify(text(source.key) || text(source.title))
  if (!key) return null
  const file: ProjectFile = { key }
  const title = text(source.title)
  if (title) file.title = title
  const notes = text(source.notes)
  if (notes) file.notes = notes
  const color = text(source.color)
  if (color) file.color = color
  const icon = text(source.icon)
  if (icon) file.icon = icon
  const area = text(source.area)
  if (area) file.area = area
  if (typeof source.order === 'number' && Number.isFinite(source.order)) file.order = source.order
  if (typeof source.hidden === 'boolean' && source.hidden) file.hidden = true
  const suspendAfterDays = normalizeSuspendDays(source.suspendAfterDays)
  if (suspendAfterDays) file.suspendAfterDays = suspendAfterDays
  const stack = list(source.stack)
  if (stack.length) file.stack = stack
  const commands = commandMap(source.commands)
  if (Object.keys(commands).length) file.commands = commands
  const skills = list(source.skills)
  if (skills.length) file.skills = skills
  return file
}

/** The file for an existing project — what “write it into the folder” saves. */
export function projectFileFrom(project: Project): ProjectFile {
  const file: ProjectFile = { key: slugify(project.key || project.title, project.id) }
  if (project.title) file.title = project.title
  if (project.notes) file.notes = project.notes
  if (project.color) file.color = project.color
  if (project.icon) file.icon = project.icon
  if (typeof project.order === 'number') file.order = project.order
  if (project.suspendAfterDays) file.suspendAfterDays = project.suspendAfterDays
  return file
}

/**
 * What to write when the app refreshes a file it does not fully own.
 *
 * The app manages identity and presentation (key, title, notes, color, icon,
 * order, suspend window); the agent-facing parts of the file — `area`, `stack`,
 * `commands`, `skills`, `hidden` — belong to whoever wrote them by hand. A
 * refresh must not wipe them, so `next` wins only where it has a value.
 */
export function mergeProjectFile(base: ProjectFile | null, next: ProjectFile): ProjectFile {
  if (!base) return next
  const merged: ProjectFile = { ...base, ...next }
  for (const key of ['area', 'stack', 'commands', 'skills', 'hidden'] as const) {
    if (next[key] === undefined && base[key] !== undefined) {
      // keep the hand-written field
      ;(merged as unknown as Record<string, unknown>)[key] = base[key]
    }
  }
  return merged
}

/**
 * Stable JSON: two-space indent, a fixed field order, trailing newline.
 *
 * A file that rewrites itself on every save would show up as a git diff (and
 * as a changed mtime to the scanner) even when nothing changed.
 */
export function serializeProjectFile(file: ProjectFile): string {
  const ordered: Record<string, unknown> = { key: file.key }
  if (file.title) ordered.title = file.title
  if (file.notes) ordered.notes = file.notes
  if (file.color) ordered.color = file.color
  if (file.icon) ordered.icon = file.icon
  if (file.area) ordered.area = file.area
  if (typeof file.order === 'number') ordered.order = file.order
  if (file.hidden) ordered.hidden = true
  if (file.suspendAfterDays) ordered.suspendAfterDays = file.suspendAfterDays
  if (file.stack?.length) ordered.stack = file.stack
  if (file.commands && Object.keys(file.commands).length) ordered.commands = file.commands
  if (file.skills?.length) ordered.skills = file.skills
  return `${JSON.stringify(ordered, null, 2)}\n`
}

/** `My-Project` → `my-project`: the key a folder without a file would get. */
export function keyFromFolder(folderName: string): string {
  return slugify(folderName)
}

/**
 * The library patch a discovered file implies.
 *
 * `repo` always points at the folder the file was found in, so a project that
 * moved (or arrived on another machine) re-links itself on the next scan.
 */
export function projectPatchFromFile(
  file: ProjectFile,
  path: string,
  repoKind: RepoKind = 'local',
): Partial<Project> {
  const patch: Partial<Project> = { repo: { kind: repoKind, target: path } }
  if (file.title) patch.title = file.title
  if (file.notes) patch.notes = file.notes
  if (file.color) patch.color = file.color
  if (file.icon) patch.icon = file.icon
  if (typeof file.order === 'number') patch.order = file.order
  if (file.suspendAfterDays) patch.suspendAfterDays = file.suspendAfterDays
  return patch
}

/** Fields a scan compares before deciding a project needs updating. */
export function projectFileDiffers(project: Project, file: ProjectFile, path: string): boolean {
  const patch = projectPatchFromFile(file, path)
  if (project.repo?.kind !== 'local' || project.repo.target !== path) return true
  if (patch.title && patch.title !== project.title) return true
  if (patch.notes !== undefined && patch.notes !== project.notes) return true
  if (patch.color && patch.color !== project.color) return true
  if (patch.icon && patch.icon !== project.icon) return true
  if (patch.order !== undefined && patch.order !== project.order) return true
  if (patch.suspendAfterDays !== undefined && patch.suspendAfterDays !== project.suspendAfterDays) {
    return true
  }
  return false
}
