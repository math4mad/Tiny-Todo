// Stage 11 — read a project's folder as a bounded tree for the side panel.
//
// The page never touches the filesystem: it asks for one slice via `fs:tree`
// and draws the result. Walking is depth- and entry-capped so a huge repo can
// never freeze the app or flood the webview with JSON.
import {
  IGNORED_DIRS,
  MAX_TREE_DEPTH,
  MAX_TREE_ENTRIES,
  type FileNode,
  type FileTreeResult,
} from '../src/shared/files'
import type { RepoKind } from '../src/shared/types'

function expandHome(target: string, home: string): string {
  if (target === '~') return home
  if (target.startsWith('~/')) return `${home}/${target.slice(2)}`
  return target
}

async function isDir(path: string): Promise<boolean> {
  try {
    return (await tjs.stat(path)).isDirectory
  } catch {
    return false
  }
}

interface Budget {
  entries: number
  capped: boolean
}

/** Depth-first walk. `depth` is 0 at the root's children. */
async function walk(dir: string, depth: number, budget: Budget): Promise<FileNode[]> {
  if (depth > MAX_TREE_DEPTH || budget.capped) {
    budget.capped = true
    return []
  }

  let handle: Awaited<ReturnType<typeof tjs.readDir>>
  try {
    handle = await tjs.readDir(dir)
  } catch {
    return []
  }

  const nodes: FileNode[] = []
  try {
    for await (const entry of handle) {
      if (budget.entries >= MAX_TREE_ENTRIES) {
        budget.capped = true
        break
      }
      const name = entry.name
      if (name.startsWith('.') && IGNORED_DIRS.has(name)) continue
      if (IGNORED_DIRS.has(name)) continue
      budget.entries += 1

      const path = `${dir}/${name}`
      if (entry.isDirectory) {
        const children = budget.capped ? [] : await walk(path, depth + 1, budget)
        const node: FileNode = { name, path, kind: 'dir' }
        if (children.length > 0) node.children = children
        nodes.push(node)
      } else if (entry.isFile) {
        nodes.push({ name, path, kind: 'file' })
      }
      // symlinks / sockets / devices are skipped — a project overview is files
    }
  } finally {
    await handle.close()
  }

  // Directories first, then files; each group alphabetical.
  nodes.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'dir' ? -1 : 1
    return a.name.localeCompare(b.name)
  })
  return nodes
}

/** Entry point behind `tiny.api.call('fs:tree', …)`. Local folders only. */
export async function fileTree(
  target: string,
  home: string,
  kind: RepoKind,
): Promise<FileTreeResult> {
  const trimmed = target.trim()
  if (!trimmed) return { ok: false, error: 'No folder configured', kind, target }
  if (kind === 'remote') {
    return { ok: false, error: 'The folder tree reads local folders only', kind, target }
  }

  const dir = expandHome(trimmed, home)
  if (!(await isDir(dir))) {
    return { ok: false, error: `Not a folder: ${dir}`, kind, target, path: dir }
  }

  const budget: Budget = { entries: 0, capped: false }
  const children = await walk(dir, 0, budget)
  const root: FileNode = { name: dir.split('/').filter(Boolean).pop() ?? dir, path: dir, kind: 'dir', children }
  return {
    ok: true,
    kind,
    target,
    path: dir,
    root,
    truncated: budget.capped,
    count: budget.entries,
  }
}