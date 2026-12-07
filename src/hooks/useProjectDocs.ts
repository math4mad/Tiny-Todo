import { useCallback, useEffect, useMemo, useState } from 'react'
import { useAppSelector } from '@/store/hooks'
import { selectProjectById } from '@/store/selectors'
import type { ProjectDocs } from '@/shared/docs'
import { call, isDesktop } from '@/lib/bridge'
import { fetchBundleFile } from '@/lib/syncWeb'
import { useT } from '@/i18n'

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
  const { t } = useT()
  const project = useAppSelector((state) => selectProjectById(state, projectId))
  const repo: RepoRef | null = project?.repo ?? null
  const projectKey = project?.key ?? ''
  const key = repo ? `${repo.kind}:${repo.target}` : ''

  const [loaded, setLoaded] = useState<{ key: string; docs: ProjectDocs } | null>(null)
  const [loading, setLoading] = useState(false)

  const load = useCallback(
    async (ref: RepoRef) => {
      if (!isDesktop) {
        if (!projectKey) {
          setLoaded({
            key: `${ref.kind}:${ref.target}`,
            docs: { ...EMPTY_DOCS, error: t('git.needDesktop') },
          })
          return
        }
        setLoading(true)
        try {
          const docs = await fetchBundleFile<ProjectDocs>(projectKey, 'docs.json')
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
    [t, projectKey],
  )

  useEffect(() => {
    if (!repo) return
    void load(repo)
  }, [repo, load])

  const docs = loaded && loaded.key === key ? loaded.docs : null
  const reload = useMemo(() => () => (repo ? void load(repo) : undefined), [repo, load])

  return { project, repo, docs, loading, reload }
}
