import { useCallback, useEffect, useRef, useState } from 'react'
import type { GitWorktreeResult, GitWorktrees } from '@/shared/git'
import type { RepoRef } from '@/shared/types'
import { call, isDesktop } from '@/lib/bridge'

function nowIso(): string {
  return new Date().toISOString()
}

/**
 * Stage 83 — one repo's worktrees and the explicit create / remove / prune
 * actions. Reads refresh on open, repo change and manual refresh; successful
 * mutations replace the list with the backend's refreshed copy.
 */
export function useWorktrees(repo: RepoRef | null, enabled: boolean) {
  const [trees, setTrees] = useState<GitWorktrees | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const ticket = useRef(0)
  const kind = repo?.kind ?? 'local'
  const target = repo?.target ?? ''

  const reload = useCallback(async () => {
    // Let the effect settle before touching state (no synchronous setState-in-effect).
    await Promise.resolve()
    if (!enabled || kind !== 'local' || !target || !isDesktop) {
      setTrees(null)
      setError(null)
      return
    }
    const mine = ++ticket.current
    try {
      const next = await call<GitWorktrees>('git:worktrees', { repo: { kind, target } })
      if (mine !== ticket.current) return
      if (next && Array.isArray(next.worktrees)) {
        setTrees(next)
        setError(next.ok ? null : (next.error ?? null))
      } else {
        setTrees(null)
        setError(null)
      }
    } catch (failure) {
      if (mine !== ticket.current) return
      setTrees(null)
      setError(failure instanceof Error ? failure.message : String(failure))
    }
  }, [enabled, kind, target])

  useEffect(() => {
    void (async () => {
      await Promise.resolve()
      await reload()
    })()
  }, [reload])

  const run = useCallback(
    async (method: string, params: Record<string, unknown>, fallback: string): Promise<GitWorktreeResult> => {
      if (!isDesktop) {
        return { ok: false, code: 'git_failed', error: fallback, worktrees: [], readAt: nowIso() }
      }
      setBusy(true)
      try {
        const result = await call<GitWorktreeResult>(method, { repo: { kind, target }, ...params })
        if (result && Array.isArray(result.worktrees)) {
          if (result.ok) {
            setTrees({
              ok: true,
              path: result.worktrees.find((tree) => tree.isMain)?.path,
              worktrees: result.worktrees,
              readAt: result.readAt,
            })
            setError(null)
          }
          return result
        }
        return { ok: false, code: 'git_failed', error: fallback, worktrees: [], readAt: nowIso() }
      } catch (failure) {
        return {
          ok: false,
          code: 'git_failed',
          error: failure instanceof Error ? failure.message : String(failure),
          worktrees: [],
          readAt: nowIso(),
        }
      } finally {
        setBusy(false)
      }
    },
    [kind, target],
  )

  const create = useCallback(
    (branch: string, path: string) =>
      run(
        'git:worktree:create',
        { branch, ...(path.trim() ? { path: path.trim() } : {}) },
        'Could not create worktree',
      ),
    [run],
  )

  const remove = useCallback(
    (path: string) => run('git:worktree:remove', { path }, 'Could not remove worktree'),
    [run],
  )

  const prune = useCallback(
    () => run('git:worktree:prune', {}, 'Could not prune worktrees'),
    [run],
  )

  return { trees, busy, error, reload, create, remove, prune }
}

export type WorktreesState = ReturnType<typeof useWorktrees>
