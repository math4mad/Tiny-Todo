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
  snapshots: ProjectSnapshot[]
  /** folders that exist, for the “missing” hints on the page */
  hasStageDir: boolean
  hasSnapshotDir: boolean
}
