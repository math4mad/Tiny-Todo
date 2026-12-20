import { useEffect, useMemo, useState } from 'react'
import { useAppSelector } from '@/store/hooks'
import { selectProjectById } from '@/store/selectors'
import type { ProjectDocs } from '@/shared/docs'
import { call, isDesktop } from '@/lib/bridge'
import { fetchProjectDocs } from '@/lib/projectApi'

export const EMPTY_DOCS: ProjectDocs = {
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

export interface RepoRef {
  kind: 'local' | 'remote'
  target: string
}

/** Read one repo's docs; a failure is data (shown by the page), not a throw. */
async function readDocs(ref: RepoRef): Promise<ProjectDocs> {
  try {
    return isDesktop
      ? await call<ProjectDocs>('project:docs', { repo: ref })
      : await fetchProjectDocs(ref)
  } catch (error) {
    return { ...EMPTY_DOCS, error: error instanceof Error ? error.message : String(error) }
  }
}

/**
 * Stage 15 — one project's documents (`README` / `AGENTS` / `Stage/` /
 * `Snapshot/`), read once per page instead of once per section.
 *
 * The Overview, Stages, and Snapshots pages are separate tabs now, so the load
 * lives here: whichever of them opens first fetches, the others read the same
 * value from `docs` — but only the one on screen is mounted, so each tab still
 * loads on its own. `reload` re-reads the folder from disk.
 */
export function useProjectDocs(projectId: string) {
  const project = useAppSelector((state) => selectProjectById(state, projectId))
  const suspended = Boolean(project?.suspendedAt)
  // Stage 28 — a suspended project is not scanned at all: no README, no
  // Stage/, no Snapshot listing. That is the point of putting it to sleep.
  const repo: RepoRef | null = suspended ? null : (project?.repo ?? null)
  const key = repo ? `${repo.kind}:${repo.target}` : ''

  const [loaded, setLoaded] = useState<{ key: string; docs: ProjectDocs } | null>(null)

  const reload = useMemo(
    () => () => {
      if (!repo) return
      void readDocs(repo).then((docs) => setLoaded({ key: `${repo.kind}:${repo.target}`, docs }))
    },
    [repo],
  )

  // The fetch lives in the effect (with an async boundary + cancellation)
  // instead of in a callback the effect calls: no setState during the render
  // pass that scheduled it.
  useEffect(() => {
    if (!repo || suspended) return
    let cancelled = false
    void readDocs(repo).then((docs) => {
      if (!cancelled) setLoaded({ key: `${repo.kind}:${repo.target}`, docs })
    })
    return () => {
      cancelled = true
    }
  }, [repo, suspended])

  // Derived: the docs on screen are the ones for the current repo, and a
  // missing cache entry *is* the loading state (no setState in the effect).
  const docs = loaded && loaded.key === key ? loaded.docs : null
  const loading = Boolean(key) && !docs

  const displayRepo: RepoRef | null = project?.repo ?? null
  return { project, repo: displayRepo, docs, loading, reload, suspended }
}
