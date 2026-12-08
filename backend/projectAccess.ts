/**
 * Stage 24 — which repositories `/api/project/*` may read.
 *
 * The web build asks the desktop backend for a project's docs, git graph and
 * snapshots. The query carries the repo, so the backend must refuse anything
 * the library does not already point at — otherwise the endpoint would be an
 * arbitrary local path reader for whoever can reach the dev server.
 */
import type { Library, RepoRef } from '../src/shared/types'

export function isKnownRepo(library: Library, kind: string, target: string): boolean {
  const wanted = String(target ?? '').trim()
  if (!wanted) return false
  const repoKind: RepoRef['kind'] = kind === 'remote' ? 'remote' : 'local'
  return library.projects.some(
    (project) =>
      !project.deletedAt && project.repo?.kind === repoKind && project.repo.target === wanted,
  )
}
