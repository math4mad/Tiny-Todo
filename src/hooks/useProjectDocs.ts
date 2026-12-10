import { useCallback, useEffect, useMemo, useState } from 'react'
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
  snapshots: [],
  hasStageDir: false,
  hasSnapshotDir: false,
}

export interface RepoRef {
  kind: 'local' | 'remote'
  target: string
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
  const [loading, setLoading] = useState(false)

  const load = useCallback(
    async (ref: RepoRef) => {
      if (!isDesktop) {
        setLoading(true)
        try {
          const docs = await fetchProjectDocs(ref)
          setLoaded({ key: `${ref.kind}:${ref.target}`, docs })
        } catch (error) {
          setLoaded({
            key: `${ref.kind}:${ref.target}`,
            docs: { ...EMPTY_DOCS, error: error instanceof Error ? error.message : String(error) },
          })
        } finally {
          setLoading(false)
        }
        return
      }
      setLoading(true)
      try {
        const docs = await call<ProjectDocs>('project:docs', { repo: ref })
        setLoaded({ key: `${ref.kind}:${ref.target}`, docs })
      } catch (error) {
        setLoaded({
          key: `${ref.kind}:${ref.target}`,
          docs: { ...EMPTY_DOCS, error: error instanceof Error ? error.message : String(error) },
        })
      } finally {
        setLoading(false)
      }
    },
    [],
  )

  useEffect(() => {
    if (!repo || suspended) return
    void load(repo)
  }, [repo, load, suspended])

  const docs = loaded && loaded.key === key ? loaded.docs : null
  const reload = useMemo(() => () => (repo ? void load(repo) : undefined), [repo, load])

  const displayRepo: RepoRef | null = project?.repo ?? null
  return { project, repo: displayRepo, docs, loading, reload, suspended }
}
