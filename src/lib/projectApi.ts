/**
 * Stage 24 — project data for the web build.
 *
 * The desktop reads folders through the bridge. The browser asks the same
 * machine's backend through the Vite `/api` proxy; over Tailscale the dev
 * server is the host, so there is nothing to pre-generate or publish — the
 * GitHub snapshot repository is gone.
 */
import type { ProjectDocs } from '@/shared/docs'
import type { GitCommitDetail, GitGraph } from '@/shared/git'
import type { CodeDiff, CodeFile, CodeTree } from '@/shared/code'

export interface ProjectRepoRef {
  kind: 'local' | 'remote'
  target: string
}

function url(path: string, repo: ProjectRepoRef, extra: Record<string, string> = {}): string {
  const params = new URLSearchParams({ kind: repo.kind, target: repo.target, ...extra })
  return `${path}?${params.toString()}`
}

async function fetchJson<T>(
  path: string,
  repo: ProjectRepoRef,
  extra: Record<string, string> = {},
): Promise<T> {
  const response = await fetch(url(path, repo, extra), { cache: 'no-store' })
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

/** Stage 42 — the folder as a read-only tree. */
export function fetchProjectFiles(repo: ProjectRepoRef): Promise<CodeTree> {
  return fetchJson<CodeTree>('/api/project/files', repo)
}

/** Stage 42 — one file's text (the backend bounds it). */
export function fetchProjectFile(repo: ProjectRepoRef, rel: string): Promise<CodeFile> {
  return fetchJson<CodeFile>('/api/project/file', repo, { rel })
}

/** Stage 42 — one commit's file list (the review dialog). */
export function fetchProjectCommit(repo: ProjectRepoRef, hash: string): Promise<GitCommitDetail> {
  return fetchJson<GitCommitDetail>('/api/project/git/commit', repo, { hash })
}

/** Stage 42 — one file's two versions around a commit. */
export function fetchProjectFileDiff(
  repo: ProjectRepoRef,
  rel: string,
  hash: string,
): Promise<CodeDiff> {
  return fetchJson<CodeDiff>('/api/project/file/diff', repo, { rel, hash })
}

/** `<img src>` target for one snapshot; the backend answers with the bytes. */
export function projectImageUrl(repo: ProjectRepoRef, rel: string): string {
  return url('/api/project/image', repo, { rel })
}
