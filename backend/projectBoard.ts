// Stage 67 — the filesystem half of `.ProjectTask/board.json`.
//
// The snapshot is a portable, git-friendly copy of one project's work history:
// tasks (including completed ones), memos, proposals and referenced tags.
// Export is best-effort after the regular store write; import reads the file
// once when the app adopts a project for the first time.
import { PROJECT_DIR } from '../src/shared/projectFile'
import {
  PROJECT_BOARD_FILE,
  parseProjectBoard,
  projectBoardFrom,
  serializeProjectBoard,
  type ProjectBoardFile,
} from '../src/shared/projectBoard'
import type { Library } from '../src/shared/types'

const decoder = new TextDecoder()
/** A board file is a handoff snapshot, not a code preview; keep a generous cap. */
export const PROJECT_BOARD_READ_LIMIT = 16 * 1024 * 1024

/** Serialized content already confirmed on disk, so debounced saves do no I/O. */
const writtenCache = new Map<string, string>()

export function expandHome(target: string, home: string): string {
  const trimmed = String(target ?? '').trim().replace(/\/+$/, '')
  if (!trimmed) return ''
  if (trimmed === '~') return home
  if (trimmed.startsWith('~/')) return `${home}/${trimmed.slice(2)}`
  return trimmed
}

export function projectBoardPath(dir: string, home = ''): string {
  const root = expandHome(dir, home)
  return root ? `${root}/${PROJECT_BOARD_FILE}` : ''
}

async function isDir(path: string): Promise<boolean> {
  try {
    return (await tjs.stat(path)).isDirectory
  } catch {
    return false
  }
}

async function exists(path: string): Promise<boolean> {
  try {
    await tjs.stat(path)
    return true
  } catch {
    return false
  }
}

async function readText(path: string): Promise<string | null> {
  try {
    return decoder.decode(await tjs.readFile(path))
  } catch {
    return null
  }
}

/**
 * Read one project's `board.json`. Missing, oversized or malformed files are
 * simply "no snapshot" — adoption must never fail because of a bad history file.
 */
export async function readProjectBoard(
  dir: string,
  home = '',
): Promise<ProjectBoardFile | null> {
  const path = projectBoardPath(dir, home)
  if (!path) return null
  try {
    const stat = await tjs.stat(path)
    if (!stat.isFile || stat.size > PROJECT_BOARD_READ_LIMIT) return null
    return parseProjectBoard(JSON.parse(await readText(path) ?? ''))
  } catch {
    return null
  }
}

/**
 * Write `.ProjectTask/board.json` atomically (unique temp + rename).
 *
 * Only folders that already carry a `.ProjectTask/` directory are touched: the
 * app does not create the marker folder behind the user's back. Returns the
 * written path, or `null` when the folder/marker is gone.
 */
export async function writeProjectBoard(
  dir: string,
  board: ProjectBoardFile,
  home = '',
): Promise<string | null> {
  const root = expandHome(dir, home)
  if (!root) return null
  if (!(await isDir(root))) return null
  if (!(await isDir(`${root}/${PROJECT_DIR}`))) return null

  const path = `${root}/${PROJECT_BOARD_FILE}`
  const json = serializeProjectBoard(board)
  const current = await readText(path)
  if (current === json) return path

  const temp = `${path}.${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}.tmp`
  await tjs.writeFile(temp, json)
  try {
    await tjs.rename(temp, path)
  } catch (error) {
    await tjs.remove(temp).catch(() => undefined)
    throw error
  }
  return path
}

export interface ProjectBoardSyncResult {
  written: string[]
  failed: string[]
}

/**
 * Refresh every local project's snapshot from the authoritative library.
 *
 * Called after the SQLite + JSON write. Each project is independent: one failed
 * folder is logged and skipped, never blocking the save or other projects.
 */
export async function syncProjectBoards(
  library: Library,
  home = '',
): Promise<ProjectBoardSyncResult> {
  const result: ProjectBoardSyncResult = { written: [], failed: [] }
  for (const project of library.projects) {
    if (project.deletedAt || project.repo?.kind !== 'local') continue
    const dir = expandHome(project.repo.target, home)
    if (!dir || !(await isDir(`${dir}/${PROJECT_DIR}`))) continue

    const board = projectBoardFrom(library, project.id)
    if (!board) continue
    const path = `${dir}/${PROJECT_BOARD_FILE}`
    const hasData = board.tasks.length + board.memos.length + board.proposals.length > 0
    if (!hasData && !(await exists(path))) continue

    const json = serializeProjectBoard(board)
    if (writtenCache.get(path) === json) {
      if (await exists(path)) continue
      writtenCache.delete(path)
    }
    try {
      const written = await writeProjectBoard(dir, board, home)
      if (!written) continue
      writtenCache.set(path, json)
      result.written.push(written)
    } catch (error) {
      result.failed.push(project.key)
      console.error(`todo board: could not write ${path}`, error)
    }
  }
  return result
}

/** Test helper: forget which files this process has already written. */
export function resetProjectBoardCache(): void {
  writtenCache.clear()
}
