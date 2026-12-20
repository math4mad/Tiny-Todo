// Stage 15 — read a project's documents (README / AGENTS / Stage / Snapshot).
//
// Everything here is bounded: at most MAX_DOCS files of DOC_LIMIT bytes each, so
// pointing a project at a huge repository cannot freeze the page or the bridge.
// The page passes only a repo (kind + folder) — never a file path — and the
// folder it points at is the same one the git tree reads.
import type { ProjectDoc, ProjectDocs, ProjectSnapshot } from '../src/shared/docs'
import type { RepoRef } from '../src/shared/types'

const DOC_LIMIT = 200_000
const IMAGE_LIMIT = 8 * 1024 * 1024
const MAX_DOCS = 80

const IMAGE_EXT: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
}

const decoder = new TextDecoder()

function decode(bytes: Uint8Array): string {
  return decoder.decode(bytes)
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

async function listDir(path: string) {
  try {
    const entries = []
    for await (const entry of await tjs.readDir(path)) entries.push(entry)
    return entries
  } catch {
    return []
  }
}

function expandHome(target: string, home: string): string {
  if (target === '~') return home
  if (target.startsWith('~/')) return `${home}/${target.slice(2)}`
  return target
}

/** `Stage14.md` → “Stage14”; the page still shows the real file name. */
function headingOf(text: string, fallback: string): string {
  for (const line of text.split('\n')) {
    const match = /^\s{0,3}#{1,6}\s+(.+?)\s*#*\s*$/.exec(line)
    if (match) {
      const heading = match[1].replace(/[*_`]/g, '').trim()
      if (heading) return heading
    }
  }
  return fallback
}

async function readDoc(dir: string, rel: string, name: string): Promise<ProjectDoc | null> {
  try {
    const stat = await tjs.stat(`${dir}/${rel}`)
    const bytes = await tjs.readFile(`${dir}/${rel}`)
    const truncated = bytes.byteLength > DOC_LIMIT
    const text = decode(truncated ? bytes.slice(0, DOC_LIMIT) : bytes)
    return {
      name,
      rel,
      heading: headingOf(text, name.replace(/\.md$/i, '')),
      text,
      truncated,
      bytes: stat.size,
      mtime: stat.mtim instanceof Date ? stat.mtim.getTime() : Number(stat.mtim) || 0,
    }
  } catch {
    return null
  }
}

/** `Stage2` before `Stage10` — numeric when both carry a number, else by name. */
export function stageOrder(a: { name: string }, b: { name: string }): number {
  const num = (name: string) => {
    const match = /(\d+)/.exec(name)
    return match ? Number(match[1]) : Number.POSITIVE_INFINITY
  }
  const diff = num(a.name) - num(b.name)
  return diff !== 0 ? diff : a.name.localeCompare(b.name)
}

/**
 * Read the conventional project files from `repo`. Only local folders can be
 * browsed: a remote repo is a bare clone with no working tree to read.
 */
export async function projectDocs(repo: RepoRef, home: string): Promise<ProjectDocs> {
  const empty: ProjectDocs = {
    ok: false,
    readme: null,
    agents: null,
    stages: [],
    research: [],
    snapshots: [],
    hasStageDir: false,
    hasResearchDir: false,
    hasSnapshotDir: false,
  }
  const target = repo.target.trim()
  if (!target) return { ...empty, error: 'No repository configured' }
  if (repo.kind === 'remote') {
    return { ...empty, error: 'Documents are read from a local folder; this project uses a remote repo.' }
  }
  const dir = expandHome(target, home)
  if (!(await isDir(dir))) return { ...empty, error: `Not a folder: ${dir}` }

  const top = await listDir(dir)
  // macOS and git are case-insensitive in practice but the filesystem is not:
  // match by name so `readme.md` and `README.MD` both count.
  const pick = (wanted: string) => top.find((entry) => entry.name.toLowerCase() === wanted)

  const readmeEntry = pick('readme.md')
  const agentsEntry = pick('agents.md')
  const stageEntry = pick('stage')
  const researchEntry = pick('research')
  const snapshotEntry = pick('snapshot')

  const readme = readmeEntry?.isFile ? await readDoc(dir, readmeEntry.name, readmeEntry.name) : null
  const agents = agentsEntry?.isFile ? await readDoc(dir, agentsEntry.name, agentsEntry.name) : null

  let stages: ProjectDoc[] = []
  if (stageEntry?.isDirectory) {
    const files = (await listDir(`${dir}/${stageEntry.name}`))
      .filter((entry) => entry.isFile && /\.md$/i.test(entry.name))
      .slice(0, MAX_DOCS)
    const docs = await Promise.all(
      files.map((entry) => readDoc(dir, `${stageEntry.name}/${entry.name}`, entry.name)),
    )
    stages = docs
      .filter((doc): doc is ProjectDoc => Boolean(doc))
      .sort(stageOrder)
  }

  let research: ProjectDoc[] = []
  if (researchEntry?.isDirectory) {
    const files = (await listDir(`${dir}/${researchEntry.name}`))
      .filter((entry) => entry.isFile && /\.md$/i.test(entry.name))
      .slice(0, MAX_DOCS)
    const docs = await Promise.all(
      files.map((entry) => readDoc(dir, `${researchEntry.name}/${entry.name}`, entry.name)),
    )
    research = docs
      .filter((doc): doc is ProjectDoc => Boolean(doc))
      .sort((a, b) => b.mtime - a.mtime || a.name.localeCompare(b.name))
  }

  let snapshots: ProjectSnapshot[] = []
  if (snapshotEntry?.isDirectory) {
    const files = (await listDir(`${dir}/${snapshotEntry.name}`))
      .filter((entry) => entry.isFile && IMAGE_EXT[entry.name.slice(entry.name.lastIndexOf('.')).toLowerCase()])
      .slice(0, MAX_DOCS)
    for (const entry of files) {
      try {
        const stat = await tjs.stat(`${dir}/${snapshotEntry.name}/${entry.name}`)
        snapshots.push({
          name: entry.name,
          rel: `${snapshotEntry.name}/${entry.name}`,
          bytes: stat.size,
          mtime: stat.mtim instanceof Date ? stat.mtim.getTime() : Number(stat.mtim) || 0,
        })
      } catch {
        // unreadable entry — skip it rather than fail the whole scan
      }
    }
    snapshots.sort((a, b) => b.mtime - a.mtime)
  }

  return {
    ok: Boolean(readme || agents || stages.length || research.length || snapshots.length),
    path: dir,
    readme,
    agents,
    stages,
    research,
    snapshots,
    hasStageDir: Boolean(stageEntry?.isDirectory),
    hasResearchDir: Boolean(researchEntry?.isDirectory),
    hasSnapshotDir: Boolean(snapshotEntry?.isDirectory),
    ...(readme || agents || stages.length || research.length || snapshots.length
      ? {}
      : { error: 'No README.md, AGENTS.md, Stage/, Research/ or Snapshot/ in this folder yet.' }),
  }
}

/**
 * One snapshot as a data URL. The webview cannot read `file://` paths, so the
 * bytes travel over the bridge — bounded, and only for images the page is about
 * to draw.
 */
export async function projectImage(
  repo: RepoRef,
  rel: string,
  home: string,
): Promise<{ ok: boolean; error?: string; name?: string; dataUrl?: string }> {
  if (repo.kind === 'remote') return { ok: false, error: 'Not a local folder' }
  const dir = expandHome(repo.target.trim(), home)
  const clean = String(rel ?? '').replace(/\\/g, '/')
  // One flat folder, no traversal, image extensions only.
  if (!clean || clean.includes('..') || clean.startsWith('/') || clean.split('/').length !== 2) {
    return { ok: false, error: 'Not a snapshot path' }
  }
  const lower = clean.toLowerCase()
  const ext = lower.slice(lower.lastIndexOf('.'))
  const mime = IMAGE_EXT[ext]
  if (!mime) return { ok: false, error: 'Not an image' }
  const full = `${dir}/${clean}`
  if (!(await isFile(full))) return { ok: false, error: 'Missing file' }
  try {
    const bytes = await tjs.readFile(full)
    if (bytes.byteLength > IMAGE_LIMIT) return { ok: false, error: 'Image is larger than 8 MB' }
    return { ok: true, name: clean.split('/')[1], dataUrl: `data:${mime};base64,${encodeBase64(bytes)}` }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}

/** txiki has no `btoa`; base64 the bytes directly. */
function encodeBase64(bytes: Uint8Array): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
  let out = ''
  for (let i = 0; i < bytes.length; i += 3) {
    const [a, b, c] = [bytes[i], bytes[i + 1], bytes[i + 2]]
    out += alphabet[a >> 2]
    out += alphabet[((a & 3) << 4) | ((b ?? 0) >> 4)]
    out += b === undefined ? '=' : alphabet[((b & 15) << 2) | ((c ?? 0) >> 6)]
    out += c === undefined ? '=' : alphabet[c & 63]
  }
  return out
}
