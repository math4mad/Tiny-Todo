// Stage 26 — the filesystem half of the distributed project store.
//
// A project folder is a folder carrying `.ProjectTask/project.json` (or, before
// it is adopted, one carrying `.git/`). The app scans the roots configured in
// Settings at boot, so dropping a checkout under `~/Programming` is enough to
// have its project appear — nothing is registered centrally.
//
// The walk is bounded on purpose: depth 3, at most MAX_VISITED directories, and
// a noise list of folders that never hold a project of their own. A scan over
// `~/Programming` must cost milliseconds, not minutes.
import {
  PROJECT_DIR,
  PROJECT_FILE_NAME,
  keyFromFolder,
  parseProjectFile,
  mergeProjectFile,
  serializeProjectFile,
  type ProjectFile,
} from '../src/shared/projectFile'
import {
  linkedWorktreeMainPath,
  parseGitdirPointer,
  type ScannedFolder,
  type ScanResult,
} from '../src/shared/projectScan'

const MAX_DEPTH = 3
const MAX_VISITED = 5000
const FILE_LIMIT = 64 * 1024

/** Folders that are never a project and never worth descending into. */
const SKIP = new Set([
  'node_modules',
  'dist',
  'build',
  'out',
  '.build',
  '.next',
  '.nuxt',
  '.output',
  '.venv',
  'venv',
  'env',
  'Pods',
  'Library',
  '.Trash',
  '.git',
  '.hg',
  '.svn',
  'DerivedData',
  'target',
  'vendor',
])

const decoder = new TextDecoder()

function expandHome(target: string, home: string): string {
  const trimmed = target.trim().replace(/\/+$/, '')
  if (trimmed === '~') return home
  if (trimmed.startsWith('~/')) return `${home}/${trimmed.slice(2)}`
  return trimmed
}

async function isDir(path: string): Promise<boolean> {
  try {
    return (await tjs.stat(path)).isDirectory
  } catch {
    return false
  }
}

async function isFile(path: string): Promise<boolean> {
  try {
    return (await tjs.stat(path)).isFile
  } catch {
    return false
  }
}

interface WalkContext {
  home: string
  visited: number
  folders: ScannedFolder[]
}

async function readProjectFile(dir: string): Promise<ProjectFile | null> {
  const path = `${dir}/${PROJECT_DIR}/${PROJECT_FILE_NAME}`
  try {
    const stat = await tjs.stat(path)
    if (!stat.isFile || stat.size > FILE_LIMIT) return null
    return parseProjectFile(JSON.parse(decoder.decode(await tjs.readFile(path))))
  } catch {
    return null
  }
}

/** Main tree path for a linked worktree's `.git` file, or `null`. */
async function worktreeMainPath(dir: string): Promise<string | null> {
  const gitPath = `${dir}/.git`
  if (await isDir(gitPath)) return null
  if (!(await isFile(gitPath))) return null
  try {
    const stat = await tjs.stat(gitPath)
    if (stat.size > 4096) return null
    const gitdir = parseGitdirPointer(decoder.decode(await tjs.readFile(gitPath)))
    if (!gitdir) return null
    const resolved = gitdir.startsWith('/') ? gitdir : `${dir}/${gitdir}`
    return linkedWorktreeMainPath(resolved)
  } catch {
    return null
  }
}

/** One folder → what the board may do with it. */
export async function inspectFolder(dir: string): Promise<ScannedFolder | null> {
  const markerDir = await isDir(`${dir}/${PROJECT_DIR}`)
  const gitDir = await isDir(`${dir}/.git`)
  const gitFile = gitDir ? false : await isFile(`${dir}/.git`)
  const hasGit = gitDir || gitFile
  const file = await readProjectFile(dir)
  if (!file && !hasGit && !markerDir) return null
  const slash = dir.split('/').filter(Boolean)
  const folderName = slash[slash.length - 1] ?? dir
  const worktreeOf = gitFile ? await worktreeMainPath(dir) : null
  return {
    path: dir,
    key: file?.key ?? keyFromFolder(folderName),
    file,
    hasFile: Boolean(file),
    hasGit,
    ...(worktreeOf ? { worktreeOf } : {}),
  }
}

async function walk(dir: string, depth: number, ctx: WalkContext): Promise<void> {
  if (ctx.visited >= MAX_VISITED) return
  ctx.visited += 1

  const found = await inspectFolder(dir)
  if (found) ctx.folders.push(found)
  if (depth >= MAX_DEPTH) return

  let entries: { name: string; isDirectory: boolean; isSymbolicLink: boolean }[]
  try {
    entries = []
    for await (const entry of await tjs.readDir(dir)) {
      entries.push({
        name: entry.name,
        isDirectory: entry.isDirectory,
        isSymbolicLink: entry.isSymbolicLink,
      })
    }
  } catch {
    return
  }
  entries.sort((a, b) => a.name.localeCompare(b.name))
  for (const entry of entries) {
    if (!entry.isDirectory || entry.isSymbolicLink) continue
    if (entry.name.startsWith('.') || SKIP.has(entry.name)) continue
    if (ctx.visited >= MAX_VISITED) return
    await walk(`${dir}/${entry.name}`, depth + 1, ctx)
  }
}

/**
 * Scan every root and report what is there.
 *
 * A root may be a single project folder (`~/Programming/TinyJS/Tiny-Todo`) or
 * an aggregate of many (`~/Programming/TinyJS`), as the memo asks — walking
 * from a project folder reports that folder and its (skipped) children.
 */
export async function scanProjectFolders(
  roots: string[],
  home: string,
  at = new Date().toISOString(),
): Promise<ScanResult> {
  const ctx: WalkContext = { home, visited: 0, folders: [] }
  const seen = new Set<string>()
  const normalized: string[] = []

  for (const root of roots) {
    const dir = expandHome(String(root ?? ''), home)
    if (!dir || seen.has(dir)) continue
    if (!(await isDir(dir))) continue
    seen.add(dir)
    normalized.push(dir)
    await walk(dir, 0, ctx)
  }

  const unique = new Map<string, ScannedFolder>()
  for (const folder of ctx.folders) {
    const current = unique.get(folder.path)
    if (!current || (!current.hasFile && folder.hasFile)) unique.set(folder.path, folder)
  }

  return {
    roots: normalized,
    folders: [...unique.values()].sort((a, b) => a.path.localeCompare(b.path)),
    visited: ctx.visited,
    at,
  }
}

/**
 * Write `.ProjectTask/project.json` into a folder.
 *
 * Atomic (temp + rename) and skipped when the bytes are already identical, so
 * re-adopting a project does not touch the mtime and does not show up as a git
 * diff. Returns the absolute file path, or `null` when the folder is gone.
 */
export async function writeProjectFile(dir: string, file: ProjectFile): Promise<string | null> {
  if (!(await isDir(dir))) return null
  const folder = `${dir}/${PROJECT_DIR}`
  const path = `${folder}/${PROJECT_FILE_NAME}`
  // Refresh rather than overwrite: `area` / `stack` / `commands` / `skills` /
  // `hidden` are written by hand and the app has nothing to say about them.
  const merged = mergeProjectFile(await readProjectFile(dir), file)
  const json = serializeProjectFile(merged)
  await tjs.makeDir(folder, { recursive: true })
  try {
    if (decoder.decode(await tjs.readFile(path)) === json) return path
  } catch {
    // no file yet, or unreadable: the write below replaces it
  }
  const temp = `${path}.${Date.now().toString(36)}.tmp`
  await tjs.writeFile(temp, json)
  await tjs.rename(temp, path)
  return path
}
