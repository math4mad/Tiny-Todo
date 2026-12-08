/**
 * Stage 24 — project data for the web build.
 *
 * The desktop reads folders through the bridge. The browser asks the same
 * machine's backend through the Vite `/api` proxy; over Tailscale the dev
 * server is the host, so there is nothing to pre-generate or publish — the
 * GitHub snapshot repository is gone.
 */
import type { ProjectDocs } from '@/shared/docs'
import type { GitGraph } from '@/shared/git'

export interface ProjectRepoRef {
  kind: 'local' | 'remote'
  target: string
}

function url(path: string, repo: ProjectRepoRef, extra: Record<string, string> = {}): string {
  const params = new URLSearchParams({ kind: repo.kind, target: repo.target, ...extra })
  return `${path}?${params.toString()}`
}

async function fetchJson<T>(path: string, repo: ProjectRepoRef): Promise<T> {
  const response = await fetch(url(path, repo), { cache: 'no-store' })
  const payload = (await response.json().catch(() => ({}))) as T & { error?: string }
  if (!response.ok) throw new Error(payload.error ?? `HTTP ${response.status}`)
  return payload
}

export function fetchProjectDocs(repo: ProjectRepoRef): Promise<ProjectDocs> {
  return fetchJson<ProjectDocs>('/api/project/docs', repo)
}

export function fetchProjectGraph(repo: ProjectRepoRef): Promise<GitGraph> {
  return fetchJson<GitGraph>('/api/project/git', repo)
}

/** `<img src>` target for one snapshot; the backend answers with the bytes. */
export function projectImageUrl(repo: ProjectRepoRef, rel: string): string {
  return url('/api/project/image', repo, { rel })
}
