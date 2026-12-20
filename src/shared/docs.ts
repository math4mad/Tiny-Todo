/**
 * Stage 15 — a project's documents, read straight from its repository.
 *
 * The app is the project manager, so the page should show what the project *is*
 * — README, AGENTS.md, the `Stage/` notes, screenshots — instead of sending the
 * user to Finder. The page never touches the filesystem: the backend reads a
 * bounded slice and hands back plain JSON, exactly like the git tree does.
 */

/** One markdown file of a project. */
export interface ProjectDoc {
  /** file name on disk, e.g. `Stage14.md` */
  name: string
  /** path relative to the repo root, e.g. `Stage/Stage14.md` */
  rel: string
  /** first markdown heading, or the file name when it has none */
  heading: string
  text: string
  truncated: boolean
  bytes: number
  /** modified time, ms — newest stage first */
  mtime: number
}

/** An image in the project's `Snapshot/` folder. */
export interface ProjectSnapshot {
  name: string
  rel: string
  bytes: number
  mtime: number
}

/** Result of `project:docs` — `ok: false` carries a message for the UI. */
export interface ProjectDocs {
  ok: boolean
  error?: string
  /** resolved repository folder */
  path?: string
  readme: ProjectDoc | null
  agents: ProjectDoc | null
  stages: ProjectDoc[]
  /** Markdown reports in the project's `Research/` folder, newest first. */
  research: ProjectDoc[]
  snapshots: ProjectSnapshot[]
  /** folders that exist, for the “missing” hints on the page */
  hasStageDir: boolean
  hasResearchDir: boolean
  hasSnapshotDir: boolean
}

/**
 * Find a Research report by file name (`foo.md`) or relative path
 * (`Research/foo.md`), case-insensitively. Research URIs address files this way.
 */
export function matchResearchDoc(
  research: readonly ProjectDoc[],
  ref: string | null | undefined,
): ProjectDoc | null {
  const raw = String(ref ?? '').trim().replace(/\\/g, '/').replace(/^\/+/, '')
  if (!raw) return null
  const lower = raw.toLowerCase()
  const bare = lower.replace(/^research\//, '')
  return (
    research.find((doc) => {
      const rel = doc.rel.replace(/\\/g, '/').toLowerCase()
      const relBare = rel.replace(/^research\//, '')
      return doc.name.toLowerCase() === bare || rel === lower || relBare === bare
    }) ?? null
  )
}

/**
 * Find a Stage note by file name (`Stage84.md`) or relative path
 * (`Stage/Stage84.md`), case-insensitively. Stage URIs address files this way.
 */
export function matchStageDoc(
  stages: readonly ProjectDoc[],
  ref: string | null | undefined,
): ProjectDoc | null {
  const raw = String(ref ?? '').trim().replace(/\\/g, '/').replace(/^\/+/, '')
  if (!raw) return null
  const lower = raw.toLowerCase()
  const bare = lower.replace(/^stage\//, '')
  return (
    stages.find((doc) => {
      const rel = doc.rel.replace(/\\/g, '/').toLowerCase()
      const relBare = rel.replace(/^stage\//, '')
      return doc.name.toLowerCase() === bare || rel === lower || relBare === bare
    }) ?? null
  )
}
