/** tiny API handlers: git graphs, project docs and the project folder scan. */
import type { RepoRef } from '../../src/shared/types'
import { inspectFolder, scanProjectFolders, writeProjectFile } from '../projectScan'
import { readProjectBoard } from '../projectBoard'
import { planScan } from '../../src/shared/projectScan'
import type { ScanResult } from '../../src/shared/projectScan'
import { PROJECT_FILE, projectFileFrom } from '../../src/shared/projectFile'
import {
  gitCommitDetail,
  gitFileDiff,
  gitGraph,
  gitWorktreeCreate,
  gitWorktreePrune,
  gitWorktreeRemove,
  gitWorktrees,
  lastCommitTimes,
} from '../git'
import { projectDocs, projectImage } from '../docs'
import { listRepoFiles, readRepoFile } from '../codeView'
import { planProjectInit, runProjectInit } from '../projectInit'
import { currentLibrary, mutateLibrary } from '../storage'
import { currentScanRoots, saveScanRoots } from '../projectRoots'
import { updateTray } from '../tray'

export const projectsApi: Record<string, TinyApiHandler> = {
  'git:graph': async ({ repo }: { repo: RepoRef }, app: TinyApp) => {
    const paths = await app.paths()
    const kind = repo?.kind === 'remote' ? 'remote' : 'local'
    return gitGraph({ kind, target: String(repo?.target ?? '') }, paths.cache, paths.home)
  },

  /** Stage 37 — the repository's working trees (read-only). */
  'git:worktrees': async ({ repo }: { repo: RepoRef }, app: TinyApp) => {
    const paths = await app.paths()
    const kind = repo?.kind === 'remote' ? 'remote' : 'local'
    return gitWorktrees({ kind, target: String(repo?.target ?? '') }, paths.home)
  },

  /** Stage 83 — explicit worktree create / remove / prune (never forced). */
  'git:worktree:create': async (
    { repo, branch, path }: { repo: RepoRef; branch?: string; path?: string },
    app: TinyApp,
  ) => {
    const paths = await app.paths()
    const kind = repo?.kind === 'remote' ? 'remote' : 'local'
    return gitWorktreeCreate(
      { kind, target: String(repo?.target ?? '') },
      { branch, path },
      paths.home,
    )
  },

  'git:worktree:remove': async (
    { repo, path }: { repo: RepoRef; path?: string },
    app: TinyApp,
  ) => {
    const paths = await app.paths()
    const kind = repo?.kind === 'remote' ? 'remote' : 'local'
    return gitWorktreeRemove({ kind, target: String(repo?.target ?? '') }, { path }, paths.home)
  },

  'git:worktree:prune': async ({ repo }: { repo: RepoRef }, app: TinyApp) => {
    const paths = await app.paths()
    const kind = repo?.kind === 'remote' ? 'remote' : 'local'
    return gitWorktreePrune({ kind, target: String(repo?.target ?? '') }, paths.home)
  },

  /** Stage 14 — one commit in full, for the right-hand pane on the Git tab. */
  'git:commit': async ({ repo, hash }: { repo: RepoRef; hash: string }, app: TinyApp) => {
    const paths = await app.paths()
    const kind = repo?.kind === 'remote' ? 'remote' : 'local'
    return gitCommitDetail({ kind, target: String(repo?.target ?? '') }, hash, paths.cache, paths.home)
  },

  /** Stage 15 — README / AGENTS / Stage / Snapshot of a project's folder. */
  'project:docs': async ({ repo }: { repo: RepoRef }, app: TinyApp) => {
    const paths = await app.paths()
    const kind = repo?.kind === 'remote' ? 'remote' : 'local'
    return projectDocs({ kind, target: String(repo?.target ?? '') }, paths.home)
  },

  /** Stage 42 — the project folder as a read-only file tree. */
  'project:files': async ({ repo }: { repo: RepoRef }, app: TinyApp) => {
    const paths = await app.paths()
    const kind = repo?.kind === 'remote' ? 'remote' : 'local'
    return listRepoFiles({ kind, target: String(repo?.target ?? '') }, paths.home)
  },

  /** Stage 42 — one file of the project folder, as text, bounded. */
  'project:file': async ({ repo, rel }: { repo: RepoRef; rel: string }, app: TinyApp) => {
    const paths = await app.paths()
    const kind = repo?.kind === 'remote' ? 'remote' : 'local'
    return readRepoFile({ kind, target: String(repo?.target ?? '') }, String(rel ?? ''), paths.home)
  },

  /**
   * Stage 42 — one file's two versions around a commit, for the review diff.
   * The card records `task.commit`; this is what renders "what changed".
   */
  'project:fileDiff': async (
    { repo, rel, hash }: { repo: RepoRef; rel: string; hash: string },
    app: TinyApp,
  ) => {
    const paths = await app.paths()
    const kind = repo?.kind === 'remote' ? 'remote' : 'local'
    return gitFileDiff(
      { kind, target: String(repo?.target ?? '') },
      String(rel ?? ''),
      String(hash ?? ''),
      paths.cache,
      paths.home,
    )
  },

  /** Stage 28 — newest commit per project, for the suspend check. */
  'project:activity': async (
    { repos }: { repos?: { id: string; target: string }[] } = {},
    app: TinyApp,
  ) => {
    const paths = await app.paths()
    const wanted = (Array.isArray(repos) ? repos : [])
      .filter((item) => item && typeof item.id === 'string' && typeof item.target === 'string')
      .slice(0, 500)
    return { commits: await lastCommitTimes(wanted, paths.home) }
  },

  /** Stage 15 — one snapshot as a data URL (the webview cannot read file://). */
  'project:image': async ({ repo, rel }: { repo: RepoRef; rel: string }, app: TinyApp) => {
    const paths = await app.paths()
    const kind = repo?.kind === 'remote' ? 'remote' : 'local'
    return projectImage({ kind, target: String(repo?.target ?? '') }, rel, paths.home)
  },

  /** Stage 33 — dry run for the “add project” dialog. */
  'project:initPlan': async (input: Parameters<typeof planProjectInit>[0], app: TinyApp) => {
    const paths = await app.paths()
    return planProjectInit(input ?? { path: '', title: '', readme: '', stack: '' }, {
      home: paths.home,
      library: await currentLibrary(),
    })
  },

  /** Stage 33 — create `.ProjectTask/`, README, AGENTS.MD, Stage/init.md … */
  'project:init': async (input: Parameters<typeof runProjectInit>[0], app: TinyApp) => {
    const paths = await app.paths()
    const result = await runProjectInit(input ?? { path: '', title: '', readme: '', stack: '' }, {
      home: paths.home,
      library: await currentLibrary(),
    })
    if (!result.ok) return { ...result, projectId: null }

    // Adopt the folder right away: it may sit outside the configured scan
    // roots, and a project created in the app must appear on the board in the
    // same breath — not after the next scan.
    const folder = await inspectFolder(result.path)
    if (!folder?.hasFile) return { ...result, projectId: null }
    const plan = planScan(await currentLibrary(), [folder])
    if (plan.creates.length === 0 && plan.updates.length === 0) {
      const existing = (await currentLibrary()).projects.find(
        (project) => !project.deletedAt && project.key === result.key,
      )
      return { ...result, projectId: existing?.id ?? null }
    }
    const merged = await mutateLibrary(app, (library) => {
      const patches = new Map(plan.updates.map((update) => [update.id, update.patch]))
      const projects = library.projects.map((project) => {
        const patch = patches.get(project.id)
        return patch ? { ...project, ...patch } : project
      })
      return { ...library, projects: [...projects, ...plan.creates] }
    })
    const created = plan.creates[0]?.id ?? null
    const adopted =
      created ??
      merged.projects.find((project) => !project.deletedAt && project.key === result.key)?.id ??
      null
    updateTray(app)
    return { ...result, projectId: adopted }
  },

  /** Stage 26 — which folders a scan walks (Settings → Project folders). */
  'project:roots': async () => ({ roots: currentScanRoots() }),

  'project:setRoots': async ({ roots }: { roots?: unknown }, app: TinyApp) => ({
    roots: await saveScanRoots(
      app,
      Array.isArray(roots) ? roots.filter((root): root is string => typeof root === 'string') : [],
    ),
  }),

  /**
   * Stage 26 — walk the roots for `.ProjectTask/project.json`.
   *
   * Read-only: the page decides what to adopt (shared/projectScan.planScan), so
   * the MCP server can run the same scan without the two disagreeing.
   */
  'project:scan': async ({ roots }: { roots?: string[] } = {}, app: TinyApp): Promise<ScanResult> => {
    const paths = await app.paths()
    const wanted = Array.isArray(roots) && roots.length ? roots : currentScanRoots()
    return scanProjectFolders(wanted, paths.home)
  },

  /**
   * Stage 67 — read a folder's `.ProjectTask/board.json` for first-time adoption.
   * Missing/malformed files answer `null`; the caller decides whether to import.
   */
  'project:board': async ({ path }: { path?: string } = {}, app: TinyApp) => {
    const dir = String(path ?? '').trim()
    if (!dir) return null
    const paths = await app.paths()
    return readProjectBoard(dir, paths.home)
  },

  /** Stage 26 — write `.ProjectTask/project.json` into one folder. */
  'project:writeFile': async ({
    path,
    project,
  }: { path?: string; project?: { key?: string } } = {}) => {
    const dir = String(path ?? '').trim()
    if (!dir) return { ok: false, error: 'path is required' }
    const found = await inspectFolder(dir)
    if (!found) return { ok: false, error: 'not a folder' }
    const library = await currentLibrary()
    const known = project?.key
      ? library.projects.find((item) => !item.deletedAt && item.key === project.key)
      : library.projects.find(
          (item) => !item.deletedAt && item.repo?.kind === 'local' && item.repo.target === dir,
        )
    const file = known
      ? projectFileFrom(known)
      : { key: found.key, title: found.key.replace(/-/g, ' '), color: '#6d5efc' }
    const written = await writeProjectFile(dir, file)
    if (!written) return { ok: false, error: 'folder is not writable' }
    return { ok: true, path: written, key: file.key, relative: PROJECT_FILE }
  },

  /**
   * Stage 26 — write the file for every project that has a local folder.
   * What the “make my existing projects distributable” button runs.
   */
  'project:adopt': async () => {
    const library = await currentLibrary()
    let written = 0
    const failed: { key: string; path: string }[] = []
    for (const project of library.projects) {
      if (project.deletedAt || project.repo?.kind !== 'local' || !project.repo.target) continue
      try {
        const path = await writeProjectFile(project.repo.target, projectFileFrom(project))
        if (path) written += 1
        else failed.push({ key: project.key, path: project.repo.target })
      } catch {
        failed.push({ key: project.key, path: project.repo.target })
      }
    }
    return { written, failed, relative: PROJECT_FILE }
  },

  /** Point the catalog at another SKILL-ROUTE checkout. */
}
