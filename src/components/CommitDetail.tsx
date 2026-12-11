import { useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { Check, Copy, GitBranch, GitCommitHorizontal, Loader2, Monitor, TriangleAlert, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { entitiesActions } from '@/store/librarySlice'
import { uiActions } from '@/store/uiSlice'
import { selectProjectById, selectProjectTasksByCommit, selectTaskById } from '@/store/selectors'
import type { GitCommitDetail, GitCommitFile } from '@/shared/git'
import type { Task } from '@/shared/types'
import { call, isDesktop } from '@/lib/bridge'
import { useT } from '@/i18n'
import { Button } from './ui/button'

const EMPTY_TASKS: Task[] = []

const STATUS_STYLE: Record<GitCommitFile['status'], string> = {
  added: 'text-success',
  modified: 'text-accent',
  deleted: 'text-danger',
  renamed: 'text-soft',
  unknown: 'text-muted',
}

const STATUS_LETTER: Record<GitCommitFile['status'], string> = {
  added: 'A',
  modified: 'M',
  deleted: 'D',
  renamed: 'R',
  unknown: '?',
}

function shortPath(path: string): { dir: string; name: string } {
  const cut = path.lastIndexOf('/')
  if (cut < 0) return { dir: '', name: path }
  return { dir: path.slice(0, cut + 1), name: path.slice(cut + 1) }
}

/**
 * Stage 14 — the right-hand pane for a commit.
 *
 * The Git tree used to grow an inline panel under the row it was clicked on,
 * which pushed the history around and gave the to-dos nowhere to live. Here the
 * tree stays put, the commit gets the same pane a to-do gets (sha, message,
 * files, and the to-dos whose work landed in it), and a related to-do opens its
 * own detail in that same pane.
 */
export function CommitDetail() {
  const dispatch = useAppDispatch()
  const { t, locale } = useT()
  const picked = useAppSelector((state) => state.ui.selectedCommit)
  const project = useAppSelector((state) => selectProjectById(state, picked?.projectId ?? null))
  const related = useAppSelector((state) =>
    picked ? selectProjectTasksByCommit(state, picked.projectId, picked.hash) : EMPTY_TASKS,
  )
  /** a to-do left open before the commit was picked — one click links it */
  const openTask = useAppSelector((state) => selectTaskById(state, state.ui.selectedTaskId))

  const repo = project?.repo ?? null
  const key = picked && repo ? `${picked.hash}:${repo.kind}:${repo.target}` : ''
  const [loaded, setLoaded] = useState<{ key: string; detail: GitCommitDetail } | null>(null)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!picked || !repo) return
    const requestKey = `${picked.hash}:${repo.kind}:${repo.target}`
    let live = true
    // The fetch is an async step inside the effect: no state is written during
    // the render pass that scheduled it.
    void (async () => {
      if (!isDesktop) {
        if (live) {
          setLoaded({
            key: requestKey,
            detail: { ok: false, error: t('git.needDesktop'), files: [], additions: 0, deletions: 0 },
          })
        }
        return
      }
      try {
        const detail = await call<GitCommitDetail>('git:commit', { repo, hash: picked.hash })
        if (live) setLoaded({ key: requestKey, detail })
      } catch (error) {
        if (!live) return
        setLoaded({
          key: requestKey,
          detail: {
            ok: false,
            error: error instanceof Error ? error.message : String(error),
            files: [],
            additions: 0,
            deletions: 0,
          },
        })
      }
    })()
    return () => {
      live = false
    }
  }, [picked, repo, t])

  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 1400)
    return () => clearTimeout(timer)
  }, [copied])

  const detail = loaded && loaded.key === key ? loaded.detail : null
  // Nothing cached for this commit *is* the loading state.
  const loading = Boolean(key) && !detail
  const commit = detail?.commit ?? null
  const short = picked ? picked.hash.slice(0, 7) : ''
  const linkable = commit && openTask && openTask.commit !== commit.hash.slice(0, 7) ? openTask : null

  const link = () => {
    if (!commit || !linkable) return
    dispatch(
      entitiesActions.taskUpdated({ id: linkable.id, patch: { commit: commit.hash.slice(0, 7) } }),
    )
    dispatch(
      uiActions.showToast({
        message: t('git.commitLinked', { task: linkable.title, commit: commit.hash.slice(0, 7) }),
      }),
    )
  }

  const copySha = () => {
    if (!commit) return
    void navigator.clipboard?.writeText(commit.hash).then(
      () => setCopied(true),
      () => undefined,
    )
  }

  return (
    <AnimatePresence initial={false}>
      {picked ? (
        <motion.aside
          key="commit-detail"
          initial={{ width: 0, opacity: 0 }}
          animate={{ width: 360, opacity: 1 }}
          exit={{ width: 0, opacity: 0 }}
          transition={{ duration: 0.24, ease: [0.25, 0.1, 0.25, 1] }}
          className="relative shrink-0 overflow-hidden border-l border-line/80 bg-panel/65"
        >
          <div className="flex h-full w-[360px] flex-col">
            <div className="flex h-[62px] shrink-0 items-center gap-2 border-b border-line/80 px-5">
              <span className="text-[11px] font-semibold uppercase tracking-[0.07em] text-muted">
                {t('commit.title')}
              </span>
              <span className="truncate font-mono text-[11.5px] text-accent">{short}</span>
              {project ? <span className="min-w-0 truncate text-[11px] text-muted/80">{project.title}</span> : null}
              <div className="ml-auto flex shrink-0 items-center gap-0.5">
                <Button
                  variant="ghost"
                  size="icon-sm"
                  title={t('commit.copy')}
                  onClick={copySha}
                  disabled={!commit}
                  className="text-muted hover:text-fg"
                >
                  {copied ? <Check className="size-3.5 text-success" /> : <Copy className="size-3.5" />}
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  title={t('common.dismiss')}
                  onClick={() => dispatch(uiActions.selectCommit(null))}
                  className="text-muted hover:text-fg"
                >
                  <X className="size-3.5" />
                </Button>
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
              {!detail ? (
                <p className="flex items-center gap-1.5 text-[12px] text-muted">
                  <Loader2 className="size-3.5 animate-spin" />
                  {t('commit.loading')}
                </p>
              ) : !detail.ok || !commit ? (
                <p className="flex items-start gap-1.5 text-[12px] leading-relaxed text-danger/90">
                  <TriangleAlert className="mt-px size-3.5 shrink-0" />
                  <span className="min-w-0 break-words">
                    {detail.error || (loading ? t('commit.loading') : t('commit.empty'))}
                  </span>
                </p>
              ) : (
                <>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {commit.refs.map((ref) => (
                      <span
                        key={`${ref.kind}-${ref.name}`}
                        className={cn(
                          'rounded-full px-1.5 text-[10px] leading-[16px]',
                          ref.kind === 'head' && 'bg-accent text-accent-fg',
                          ref.kind === 'branch' && 'border border-accent/40 text-accent',
                          ref.kind === 'remote' && 'border border-line text-muted',
                          ref.kind === 'tag' && 'border border-line text-soft',
                        )}
                      >
                        {ref.name}
                      </span>
                    ))}
                    {commit.parents.length > 1 ? (
                      <span className="rounded-full border border-line px-1.5 text-[10px] leading-[16px] text-muted">
                        {t('commit.merge')}
                      </span>
                    ) : null}
                  </div>

                  <h2 className="mt-2 text-[15px] font-semibold leading-snug text-fg">{commit.subject}</h2>

                  <p className="mt-1.5 flex flex-wrap items-baseline gap-x-1.5 text-[11.5px] text-muted">
                    <span className="text-soft">{commit.author}</span>
                    <span className="text-muted/50">·</span>
                    <span>{new Date(commit.time * 1000).toLocaleString(locale)}</span>
                    <span className="text-muted/50">·</span>
                    <span className="font-mono">{commit.hash.slice(0, 7)}</span>
                  </p>

                  {detail.body ? (
                    <p className="mt-3 whitespace-pre-wrap text-[12.5px] leading-relaxed text-soft">
                      {detail.body}
                    </p>
                  ) : null}

                  <div className="mt-4 flex items-center gap-2 border-t border-line/70 pt-3">
                    <GitCommitHorizontal className="size-3.5 shrink-0 text-muted/70" />
                    <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted">
                      {t('commit.changes', { n: detail.files.length })}
                    </span>
                    <span className="ml-auto shrink-0 font-mono text-[11px] tabular-nums">
                      <span className="text-success">+{detail.additions}</span>{' '}
                      <span className="text-danger">−{detail.deletions}</span>
                    </span>
                  </div>

                  {detail.files.length === 0 ? (
                    <p className="mt-1.5 text-[11.5px] text-muted/80">{t('commit.noFiles')}</p>
                  ) : (
                    <ul className="mt-1.5 space-y-px">
                      {detail.files.map((file) => {
                        const { dir, name } = shortPath(file.path)
                        return (
                          <li
                            key={`${file.status}:${file.path}`}
                            className="flex items-center gap-1.5 rounded-md px-1.5 py-0.5 hover:bg-hover/60"
                            title={file.path}
                          >
                            <span
                              className={cn(
                                'w-2.5 shrink-0 text-center font-mono text-[10.5px]',
                                STATUS_STYLE[file.status],
                              )}
                            >
                              {STATUS_LETTER[file.status]}
                            </span>
                            <span className="min-w-0 flex-1 truncate font-mono text-[11.5px] text-fg/85">
                              <span className="text-muted/60">{dir}</span>
                              {name}
                            </span>
                            {file.binary ? (
                              <span className="shrink-0 text-[10px] text-muted/60">{t('commit.binary')}</span>
                            ) : (
                              <span className="shrink-0 font-mono text-[10.5px] tabular-nums text-muted/70">
                                {file.additions ? `+${file.additions}` : ''}
                                {file.additions && file.deletions ? ' ' : ''}
                                {file.deletions ? `−${file.deletions}` : ''}
                              </span>
                            )}
                          </li>
                        )
                      })}
                    </ul>
                  )}

                  <div className="mt-4 flex items-center gap-2 border-t border-line/70 pt-3">
                    <GitBranch className="size-3.5 shrink-0 text-muted/70" />
                    <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted">
                      {t('commit.todos')}
                    </span>
                    <span className="ml-auto shrink-0 text-[11px] tabular-nums text-muted/70">
                      {related.length}
                    </span>
                  </div>

                  {related.length === 0 ? (
                    <p className="mt-1.5 text-[11.5px] leading-relaxed text-muted/80">{t('git.commitEmpty')}</p>
                  ) : (
                    <ul className="mt-1.5 space-y-0.5">
                      {related.map((task) => (
                        <li key={task.id}>
                          <button
                            type="button"
                            onClick={() => {
                              dispatch(uiActions.selectTask(task.id))
                              dispatch(uiActions.setDetailOpen(true))
                            }}
                            className="flex w-full items-center gap-1.5 rounded-md px-1.5 py-1 text-left transition-colors hover:bg-hover"
                          >
                            <span
                              className={cn(
                                'size-1.5 shrink-0 rounded-full',
                                task.status === 'open' ? 'bg-accent' : 'bg-muted/50',
                              )}
                            />
                            <span
                              className={cn(
                                'min-w-0 flex-1 truncate text-[12px]',
                                task.status === 'open' ? 'text-fg/90' : 'text-muted line-through',
                              )}
                            >
                              {task.title}
                            </span>
                            {task.model ? (
                              <span className="shrink-0 truncate rounded-full border border-line px-1.5 text-[10px] leading-[15px] text-muted">
                                {task.model}
                              </span>
                            ) : null}
                            {task.machine ? (
                              <span className="flex shrink-0 items-center gap-0.5 text-[10px] text-muted/70">
                                <Monitor className="size-2.5" />
                                {task.machine}
                              </span>
                            ) : null}
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}

                  {linkable ? (
                    <button
                      type="button"
                      onClick={link}
                      className="mt-2 flex items-center gap-1 rounded-md border border-line bg-panel px-2 py-1 text-[11px] text-muted transition-colors hover:border-accent/40 hover:text-accent"
                    >
                      <GitBranch className="size-3" />
                      {t('git.commitLinkTask', { task: linkable.title })}
                    </button>
                  ) : null}
                </>
              )}
            </div>
          </div>
        </motion.aside>
      ) : null}
    </AnimatePresence>
  )
}
