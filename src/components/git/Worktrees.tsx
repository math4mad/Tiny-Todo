import { useState } from 'react'
import { GitBranch, Loader2, Plus, RefreshCw, Trash2, TriangleAlert } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { GitWorktree, GitWorktreeResult, GitWorktrees } from '@/shared/git'
import { worktreePathTail } from '@/shared/worktrees'
import { useT, type TranslateFn } from '@/i18n'
import { Button } from '../ui/button'
import { Input } from '../ui/input'
import type { WorktreesState } from './useWorktrees'

function samePath(a: string, b: string): boolean {
  return (a.replace(/\/+$/, '') || '/') === (b.replace(/\/+$/, '') || '/')
}

function treeLabel(tree: GitWorktree): string {
  if (tree.bare) return 'bare'
  if (tree.branch) return tree.branch
  if (tree.detached) return 'detached'
  return tree.head ? tree.head.slice(0, 7) : 'detached'
}

/** Stage 83 — branch / path / state chips shown in the Git header. */
export function WorktreeChips({
  trees,
  activePath,
  open,
  onPick,
  onToggle,
}: {
  trees: GitWorktrees | null
  activePath: string
  open: boolean
  onPick: (path: string | null) => void
  onToggle: () => void
}) {
  const { t } = useT()
  if (!trees?.ok) return null
  const list = trees.worktrees
  if (list.length === 0) return null
  return (
    <span className="ml-1 flex min-w-0 flex-wrap items-center gap-1">
      {list.length > 1
        ? list.map((tree) => {
            const active = samePath(activePath, tree.path)
            const state = [
              tree.dirty ? t('git.worktree.dirty') : '',
              tree.locked ? t('git.worktree.locked') : '',
              tree.prunable ? 'prunable' : '',
            ]
              .filter(Boolean)
              .join(' · ')
            return (
              <button
                key={tree.path}
                type="button"
                onClick={() => onPick(tree.isMain ? null : tree.path)}
                title={`${tree.path}${state ? ` · ${state}` : ''}`}
                className={cn(
                  'flex max-w-[220px] items-center gap-1 rounded-full border px-1.5 text-caption leading-[16px] transition-colors',
                  active
                    ? 'border-accent/40 bg-accent-soft text-accent'
                    : 'border-line text-muted hover:text-fg',
                  tree.prunable && 'opacity-50',
                )}
              >
                {tree.isMain ? '⌂' : '⑂'}
                <span className="truncate">{treeLabel(tree)}</span>
                <span className="truncate text-muted">· {worktreePathTail(tree.path)}</span>
                {tree.dirty ? <span className="size-1.5 shrink-0 rounded-full bg-warning" /> : null}
              </button>
            )
          })
        : null}
      <button
        type="button"
        onClick={onToggle}
        title={t('git.worktree.manageHint')}
        className={cn(
          'flex items-center gap-1 rounded-full border px-1.5 text-caption leading-[16px] transition-colors',
          open ? 'border-accent/40 bg-accent-soft text-accent' : 'border-line text-muted hover:text-fg',
        )}
      >
        <GitBranch className="size-2.5" />
        {t('git.worktree.manage', { n: list.length })}
      </button>
    </span>
  )
}

async function confirmAction(title: string, detail: string, ok: string): Promise<boolean> {
  try {
    if (typeof tiny !== 'undefined' && tiny.dialog?.confirm) {
      return await tiny.dialog.confirm(title, { detail, ok })
    }
  } catch {
    // fall through to the browser dialog
  }
  return window.confirm(`${title}\n\n${detail}`)
}

function errorText(t: TranslateFn, result: GitWorktreeResult): string {
  switch (result.code) {
    case 'remote':
      return t('git.worktree.error.remote')
    case 'not_found':
      return t('git.worktree.error.notFound')
    case 'branch_checked_out':
      return t('git.worktree.error.branchCheckedOut')
    case 'branch_invalid':
      return t('git.worktree.error.branchInvalid')
    case 'path_exists':
      return t('git.worktree.error.pathExists')
    case 'dirty':
      return t('git.worktree.error.dirty')
    case 'is_main':
      return t('git.worktree.error.isMain')
    case 'locked':
      return t('git.worktree.error.locked')
    case 'prunable':
      return t('git.worktree.error.prunable')
    default:
      return result.error || t('git.worktree.error.gitFailed')
  }
}

/** Stage 83 — create form, tree list and remove / prune actions. */
export function WorktreePanel({
  repo,
  activePath,
  worktrees,
  open,
  onPick,
}: {
  repo: { kind: 'local' | 'remote'; target: string }
  activePath: string
  worktrees: WorktreesState
  open: boolean
  onPick: (path: string | null) => void
}) {
  const { t } = useT()
  const [branch, setBranch] = useState('')
  const [path, setPath] = useState('')
  const [failure, setFailure] = useState<{ code?: GitWorktreeResult['code']; message?: string } | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  if (!open) return null
  const { trees, busy, create, remove, prune } = worktrees
  const list = trees?.ok ? trees.worktrees : []
  const prunable = list.filter((tree) => tree.prunable)

  const fail = (result: GitWorktreeResult) => {
    setNotice(null)
    setFailure({ code: result.code, message: result.error })
  }

  const submitCreate = async () => {
    const name = branch.trim()
    if (!name || busy) return
    const target = path.trim()
    const ok = await confirmAction(
      t('git.worktree.createConfirmTitle'),
      t('git.worktree.createConfirmDetail', { branch: name, path: target || t('git.worktree.autoPath') }),
      t('git.worktree.create'),
    )
    if (!ok) return
    const result = await create(name, target)
    if (!result.ok) {
      fail(result)
      return
    }
    setFailure(null)
    setBranch('')
    setPath('')
    setNotice(t('git.worktree.created', { branch: result.branch ?? name }))
    if (result.worktreePath) onPick(result.worktreePath)
  }

  const submitRemove = async (tree: GitWorktree) => {
    if (busy) return
    const ok = await confirmAction(t('git.worktree.removeConfirmTitle'), tree.path, t('git.worktree.remove'))
    if (!ok) return
    const result = await remove(tree.path)
    if (!result.ok) {
      fail(result)
      return
    }
    setFailure(null)
    setNotice(t('git.worktree.removed', { path: worktreePathTail(tree.path) }))
    if (samePath(activePath, tree.path)) onPick(null)
  }

  const submitPrune = async () => {
    if (busy || prunable.length === 0) return
    const ok = await confirmAction(
      t('git.worktree.pruneConfirmTitle'),
      t('git.worktree.pruneConfirmDetail', { n: prunable.length }),
      t('git.worktree.prune'),
    )
    if (!ok) return
    const result = await prune()
    if (!result.ok) {
      fail(result)
      return
    }
    setFailure(null)
    setNotice(t('git.worktree.pruned'))
    if (!result.worktrees.some((tree) => samePath(tree.path, activePath))) onPick(null)
  }

  return (
    <div className="space-y-2 border-t border-line/70 p-2.5">
      <div className="flex flex-wrap items-center gap-1">
        <Input
          value={branch}
          onChange={(event) => setBranch(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') void submitCreate()
          }}
          spellCheck={false}
          placeholder={t('git.worktree.branchPlaceholder')}
          className="h-7 min-w-[140px] max-w-[200px] font-mono text-meta"
        />
        <Input
          value={path}
          onChange={(event) => setPath(event.target.value)}
          spellCheck={false}
          placeholder={t('git.worktree.pathPlaceholder')}
          className="h-7 min-w-[180px] flex-1 font-mono text-meta"
        />
        <Button size="sm" disabled={busy || !branch.trim()} onClick={() => void submitCreate()}>
          {busy ? <Loader2 className="size-3 animate-spin" /> : <Plus className="size-3" />}
          {t('git.worktree.create')}
        </Button>
        {prunable.length > 0 ? (
          <Button variant="secondary" size="sm" disabled={busy} onClick={() => void submitPrune()}>
            <RefreshCw className="size-3" />
            {t('git.worktree.prune')} ({prunable.length})
          </Button>
        ) : null}
      </div>
      <p className="text-caption leading-relaxed text-muted">{t('git.worktree.hint')}</p>

      {failure ? (
        <p className="flex items-start gap-1.5 rounded-md border border-danger/30 bg-danger/10 px-2 py-1 text-meta text-danger">
          <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
          <span className="min-w-0 break-words">
            {errorText(t, { ok: false, code: failure.code, error: failure.message, worktrees: [], readAt: '' })}
          </span>
        </p>
      ) : null}
      {notice ? <p className="text-caption text-muted">{notice}</p> : null}
      {worktrees.error ? (
        <p className="flex items-start gap-1.5 text-meta text-danger">
          <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
          <span className="min-w-0 break-words">{worktrees.error}</span>
        </p>
      ) : null}

      <ul className="max-h-48 space-y-1 overflow-y-auto">
        {list.map((tree) => (
          <li
            key={tree.path}
            className="flex items-center gap-1.5 rounded-md border border-line/60 bg-panel/40 px-2 py-1"
          >
            <span className="shrink-0 text-meta text-muted">{tree.isMain ? '⌂' : '⑂'}</span>
            <span className="min-w-0 flex-1">
              <span className="flex min-w-0 items-center gap-1 text-meta text-fg">
                <span className="truncate font-medium">{treeLabel(tree)}</span>
                <span className="shrink-0 truncate text-caption text-muted">
                  {worktreePathTail(tree.path)}
                </span>
                {tree.dirty ? (
                  <span className="shrink-0 rounded-full border border-warning/40 px-1 text-caption text-warning">
                    {t('git.worktree.dirty')}
                  </span>
                ) : null}
                {tree.locked ? (
                  <span className="shrink-0 rounded-full border border-line px-1 text-caption text-muted">
                    {t('git.worktree.locked')}
                  </span>
                ) : null}
                {tree.prunable ? (
                  <span className="shrink-0 rounded-full border border-line px-1 text-caption text-muted">
                    prunable
                  </span>
                ) : null}
              </span>
              <span className="block truncate font-mono text-caption text-muted" title={tree.path}>
                {tree.path}
              </span>
            </span>
            {!tree.isMain && !tree.prunable ? (
              <Button
                variant="ghost"
                size="icon-sm"
                title={t('git.worktree.remove')}
                disabled={busy}
                onClick={() => void submitRemove(tree)}
                className="shrink-0 text-muted hover:text-danger"
              >
                <Trash2 className="size-3.5" />
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
      <p className="text-caption text-muted">
        {repo.target ? t('git.worktree.safety') : ''}
      </p>
    </div>
  )
}
