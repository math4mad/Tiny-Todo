import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import {
  ChevronDown,
  FolderOpen,
  GitBranch,
  Loader2,
  Monitor,
  Pencil,
  RefreshCw,
  TriangleAlert,
  X,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { entitiesActions } from '@/store/librarySlice'
import { uiActions } from '@/store/uiSlice'
import { selectProjectById, selectProjectTasksByCommit, selectTaskById } from '@/store/selectors'
import type { GitGraph } from '@/shared/git'
import { MAX_COMMITS, repoLabel } from '@/shared/git'
import type { RepoKind, RepoRef, Task } from '@/shared/types'
import { call, isDesktop } from '@/lib/bridge'
import { commitAge, laneColor, layoutGitGraph } from '@/lib/gitGraph'
import { useT } from '@/i18n'
import { Button } from './ui/button'
import { Input } from './ui/input'

const ROW_H = 26
const LANE_W = 12
const DOT_R = 3.2

/** Stable identity for the selector while no commit is picked. */
const EMPTY_TASKS: Task[] = []

function repoKey(repo: RepoRef | null): string {
  return repo ? `${repo.kind}:${repo.target}` : ''
}

/**
 * Stage 7 — the git tree of a *project*.
 *
 * Only `Project` carries a `repo` (`RepoRef`), so the tree never appears on an
 * area, a tag or a task. The history itself comes from the backend
 * (`git:graph`); this file only lays the commits out in lanes and draws them.
 */
export function GitTree({
  projectId,
  variant = 'panel',
}: {
  projectId: string
  /**
   * `panel` is the collapsible section above a task list; `page` is the Git tab
   * of the project page (Stage 12) — always open, no collapse control, and a
   * taller history, because it owns the whole view instead of sharing it.
   */
  variant?: 'panel' | 'page'
}) {
  const dispatch = useAppDispatch()
  const { t } = useT()
  const project = useAppSelector((state) => selectProjectById(state, projectId))
  const repo = project?.repo ?? null
  const kind = repo?.kind ?? 'local'
  const target = repo?.target ?? ''

  // `null` = follow the repo (form open exactly when there is none); an
  // explicit value wins until the user saves or cancels. Deriving it keeps the
  // form in step with a repo that arrives from a sync, without an effect.
  const [editOverride, setEditOverride] = useState<boolean | null>(null)
  const editing = editOverride ?? !repo

  // The panel's open/closed state belongs to the project, not to this page:
  // it lives in `ui.projectPanels[projectId]` so navigating away and back keeps it.
  const storedOpen = useAppSelector((state) => state.ui.projectPanels[projectId]?.git ?? false)
  const page = variant === 'page'
  const open = page || storedOpen
  const setOpen = (value: boolean) =>
    dispatch(uiActions.setProjectPanel({ projectId, panel: 'git', open: value }))
  /** kept together with the repo it belongs to, so switching projects can't show stale commits */
  const [loaded, setLoaded] = useState<{ key: string; graph: GitGraph } | null>(null)
  const [loading, setLoading] = useState(false)
  const request = useRef(0)
  /** the commit whose to-dos are on screen (Stage 12) */
  const [commitHash, setCommitHash] = useState<string | null>(null)

  const load = useCallback(
    async (ref: RepoRef) => {
      const ticket = ++request.current
      const key = repoKey(ref)
      if (!isDesktop) {
        setLoaded({
          key,
          graph: { ok: false, error: t('git.needDesktop'), kind: ref.kind, target: ref.target, commits: [] },
        })
        return
      }
      setLoading(true)
      try {
        const graph = await call<GitGraph>('git:graph', { repo: ref })
        if (ticket === request.current) setLoaded({ key, graph })
      } catch (error) {
        if (ticket === request.current) {
          setLoaded({
            key,
            graph: {
              ok: false,
              error: error instanceof Error ? error.message : String(error),
              kind: ref.kind,
              target: ref.target,
              commits: [],
            },
          })
        }
      } finally {
        if (ticket === request.current) setLoading(false)
      }
    },
    [t],
  )

  // Read once when the section is opened, and again whenever the repo changes.
  useEffect(() => {
    if (!open || !kind || !target) return
    void load({ kind, target })
  }, [open, kind, target, load])

  const graph = loaded && loaded.key === repoKey(repo) ? loaded.graph : null
  const layout = useMemo(() => layoutGitGraph(graph?.commits ?? []), [graph?.commits])
  // Derived, not stored: a reloaded or swapped history must not keep a hash that
  // is no longer in it.
  const commit = graph?.commits.find((item) => item.hash === commitHash) ?? null
  const related = useAppSelector((state) =>
    commit ? selectProjectTasksByCommit(state, projectId, commit.hash) : EMPTY_TASKS,
  )
  const selectedTask = useAppSelector((state) => selectTaskById(state, state.ui.selectedTaskId))

  const gutter = Math.max(26, layout.lanes * LANE_W + 10)
  const height = Math.max(ROW_H, layout.nodes.length * ROW_H)
  const laneX = (lane: number) => lane * LANE_W + LANE_W / 2 + 2
  const rowY = (row: number) => row * ROW_H + ROW_H / 2

  if (!project) return null

  return (
    <section
      className={cn(
        'overflow-hidden rounded-xl border border-line/80 bg-panel/50',
        page ? 'rounded-2xl' : 'mb-3',
      )}
    >
      <header className="flex h-9 items-center gap-1.5 px-2.5">
        <GitBranch className="size-3.5 shrink-0 text-accent/80" />
        <span className="text-[11px] font-semibold uppercase tracking-[0.07em] text-muted">{t('git.title')}</span>

        {repo ? (
          <>
            <span className="min-w-0 truncate text-[12px] text-fg/90" title={repo.target}>
              {repoLabel(repo)}
            </span>
            {graph?.branch ? (
              <span className="shrink-0 rounded-full border border-accent/35 px-1.5 text-[10.5px] leading-[16px] text-accent">
                {graph.branch}
              </span>
            ) : null}
            {graph?.ok ? (
              <span className="shrink-0 tabular-nums text-[10.5px] text-muted/70">
                {t('git.commits', { n: graph.commits.length })}
              </span>
            ) : null}
          </>
        ) : (
          <span className="truncate text-[12px] text-muted">{t('git.connect')}</span>
        )}

        <div className="ml-auto flex shrink-0 items-center gap-0.5">
          {repo ? (
            <>
              <Button
                variant="ghost"
                size="icon-sm"
                title={t('git.refresh')}
                onClick={() => void load(repo)}
                disabled={loading}
                className="text-muted hover:text-fg"
              >
                {loading ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                title={t('git.edit')}
                onClick={() => setEditOverride((value) => !(value ?? false))}
                className="text-muted hover:text-fg"
              >
                <Pencil className="size-3.5" />
              </Button>
              {page ? null : (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  title={open ? t('common.dismiss') : t('git.showTree')}
                  onClick={() => setOpen(!open)}
                  className="text-muted hover:text-fg"
                >
                  <ChevronDown className={cn('size-3.5 transition-transform', open && 'rotate-180')} />
                </Button>
              )}
            </>
          ) : null}
        </div>
      </header>

      {editing ? (
        <RepoForm
          // remount per repo so the fields start from what is stored
          key={repoKey(repo)}
          repo={repo}
          projectId={project.id}
          onCancel={repo ? () => setEditOverride(false) : null}
          onSaved={() => {
            setEditOverride(false)
            setOpen(true)
          }}
          onDisconnected={() => {
            setEditOverride(null)
            setOpen(false)
          }}
        />
      ) : null}

      <AnimatePresence initial={false}>
        {open && repo && !editing ? (
          <motion.div
            key="tree"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="overflow-hidden border-t border-line/70"
          >
            {graph && !graph.ok ? (
              <p className="flex items-start gap-1.5 px-2.5 py-2 text-[11.5px] leading-relaxed text-danger/90">
                <TriangleAlert className="mt-px size-3.5 shrink-0" />
                <span className="min-w-0 break-words">{graph.error}</span>
              </p>
            ) : layout.nodes.length === 0 ? (
              <p className="px-2.5 py-2 text-[11.5px] text-muted">{loading ? t('git.loading') : t('git.empty')}</p>
            ) : (
              <div className={cn('overflow-y-auto overflow-x-hidden', page ? 'max-h-[62vh]' : 'max-h-[330px]')}>
                <div className="relative py-1.5">
                  <svg
                    aria-hidden
                    width={gutter}
                    height={height}
                    className="pointer-events-none absolute left-1 top-1.5 overflow-visible"
                  >
                    {layout.links.map((link, index) => {
                      const x1 = laneX(link.fromLane)
                      const y1 = rowY(link.fromRow)
                      const x2 = laneX(link.toLane)
                      const y2 = rowY(link.toRow)
                      const mid = (y1 + y2) / 2
                      return (
                        <path
                          key={`${index}-${link.fromRow}-${link.toRow}`}
                          d={`M ${x1} ${y1} C ${x1} ${mid} ${x2} ${mid} ${x2} ${y2}`}
                          fill="none"
                          stroke={laneColor(link.toLane)}
                          strokeWidth={1.4}
                          strokeLinecap="round"
                          opacity={0.75}
                        />
                      )
                    })}
                    {layout.nodes.map((node) => (
                      <circle
                        key={node.commit.hash}
                        cx={laneX(node.lane)}
                        cy={rowY(node.row)}
                        r={node.commit.refs.length > 0 ? DOT_R + 0.6 : DOT_R}
                        fill={laneColor(node.lane)}
                      />
                    ))}
                  </svg>
                  <ul>
                    {layout.nodes.map((node) => (
                      <li key={node.commit.hash}>
                        <button
                          type="button"
                          onClick={() =>
                            setCommitHash((current) =>
                              current === node.commit.hash ? null : node.commit.hash,
                            )
                          }
                          aria-pressed={commit?.hash === node.commit.hash}
                          className={cn(
                            'flex h-[26px] w-full items-center gap-2 pr-2.5 text-left transition-colors hover:bg-hover/60',
                            commit?.hash === node.commit.hash && 'bg-accent-soft/70 hover:bg-accent-soft/80',
                          )}
                          style={{ paddingLeft: gutter + 10 }}
                          title={`${node.commit.hash}\n${node.commit.author} · ${new Date(node.commit.time * 1000).toLocaleString()}\n\n${node.commit.subject}`}
                        >
                          <span className="shrink-0 font-mono text-[10.5px] text-muted/70">
                            {node.commit.hash.slice(0, 7)}
                          </span>
                          <span className="min-w-0 truncate text-[12px] text-fg/90">{node.commit.subject}</span>
                          {node.commit.refs.slice(0, 3).map((ref) => (
                            <span
                              key={`${ref.kind}-${ref.name}`}
                              className={cn(
                                'shrink-0 truncate rounded-full px-1.5 text-[10px] leading-[15px]',
                                ref.kind === 'head' && 'bg-accent text-accent-fg',
                                ref.kind === 'branch' && 'border border-accent/40 text-accent',
                                ref.kind === 'remote' && 'border border-line text-muted',
                                ref.kind === 'tag' && 'border border-line text-soft',
                              )}
                            >
                              {ref.name}
                            </span>
                          ))}
                          <span className="ml-auto shrink-0 text-[10.5px] tabular-nums text-muted/55">
                            {commitAge(node.commit.time)}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            )}
            {graph?.ok && graph.commits.length >= MAX_COMMITS ? (
              <p className="border-t border-line/60 px-2.5 py-1 text-[10.5px] text-muted/70">
                {t('git.truncated', { n: MAX_COMMITS })}
              </p>
            ) : null}
            {/*
              Stage 12 — the to-dos this commit brought in. Only commits whose
              work was annotated have any, which is the whole point: old history
              shows the empty state instead of a backfill.
            */}
            {commit ? (
              <div className="border-t border-line/70 bg-panel/70 px-2.5 py-2">
                <div className="flex items-baseline gap-1.5">
                  <span className="shrink-0 font-mono text-[10.5px] text-accent">
                    {commit.hash.slice(0, 7)}
                  </span>
                  <span className="min-w-0 truncate text-[11.5px] text-fg/90">{commit.subject}</span>
                  <span className="ml-auto shrink-0 text-[10.5px] text-muted/70">
                    {t('git.commitTodos', { n: related.length })}
                  </span>
                  <button
                    type="button"
                    onClick={() => setCommitHash(null)}
                    className="rounded p-0.5 text-muted hover:bg-hover hover:text-fg"
                    aria-label={t('common.dismiss')}
                  >
                    <X className="size-3" />
                  </button>
                </div>

                {related.length === 0 ? (
                  <p className="mt-1 text-[11.5px] leading-relaxed text-muted/80">{t('git.commitEmpty')}</p>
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

                {/* Attach the to-do the user is looking at, so annotating needs no typing. */}
                {selectedTask && selectedTask.commit !== commit.hash.slice(0, 7) ? (
                  <button
                    type="button"
                    onClick={() => {
                      dispatch(
                        entitiesActions.taskUpdated({
                          id: selectedTask.id,
                          patch: { commit: commit.hash.slice(0, 7) },
                        }),
                      )
                      dispatch(
                        uiActions.showToast({
                          message: t('git.commitLinked', {
                            task: selectedTask.title,
                            commit: commit.hash.slice(0, 7),
                          }),
                        }),
                      )
                    }}
                    className="mt-1.5 flex items-center gap-1 rounded-md border border-line bg-panel px-2 py-1 text-[11px] text-muted transition-colors hover:border-accent/40 hover:text-accent"
                  >
                    <GitBranch className="size-3" />
                    {t('git.commitLinkTask', { task: selectedTask.title })}
                  </button>
                ) : null}
              </div>
            ) : null}
          </motion.div>
        ) : null}
      </AnimatePresence>
    </section>
  )
}

/**
 * The connect / change form. Mounted with a `key` per repo, so its fields are
 * simply initialised from the stored `repo` instead of being re-synced by an
 * effect every time the project or a sync changes it.
 */
function RepoForm({
  repo,
  projectId,
  onCancel,
  onSaved,
  onDisconnected,
}: {
  repo: RepoRef | null
  projectId: string
  onCancel: (() => void) | null
  onSaved: () => void
  onDisconnected: () => void
}) {
  const dispatch = useAppDispatch()
  const { t } = useT()
  const [kind, setKind] = useState<RepoKind>(repo?.kind ?? 'local')
  const [target, setTarget] = useState(repo?.target ?? '')

  const save = () => {
    const value = target.trim()
    if (!value || !projectId) return
    dispatch(entitiesActions.projectUpdated({ id: projectId, patch: { repo: { kind, target: value } } }))
    onSaved()
  }

  const disconnect = () => {
    if (!projectId) return
    dispatch(entitiesActions.projectUpdated({ id: projectId, patch: { repo: null } }))
    onDisconnected()
  }

  const pickFolder = async () => {
    if (!isDesktop) return
    try {
      const folder = await tiny.dialog.pickFolder()
      if (folder) setTarget(folder)
    } catch {
      // cancelled, or no dialog available — the field stays editable
    }
  }

  return (
    <motion.div
      initial={{ height: 0, opacity: 0 }}
      animate={{ height: 'auto', opacity: 1 }}
      transition={{ duration: 0.16 }}
      className="overflow-hidden"
    >
      <div className="space-y-1.5 border-t border-line/70 p-2.5">
        <div className="flex items-center gap-1">
          <div className="flex h-7 shrink-0 items-center rounded-md border border-line bg-panel p-0.5">
            {(['local', 'remote'] as RepoKind[]).map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => setKind(option)}
                className={cn(
                  'h-6 whitespace-nowrap rounded px-2 text-[11.5px] transition-colors',
                  kind === option ? 'bg-accent-soft text-accent' : 'text-muted hover:text-fg',
                )}
              >
                {t(option === 'local' ? 'git.local' : 'git.remote')}
              </button>
            ))}
          </div>
          <Input
            value={target}
            onChange={(event) => setTarget(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') save()
              if (event.key === 'Escape') onCancel?.()
            }}
            spellCheck={false}
            placeholder={t(kind === 'local' ? 'git.localPlaceholder' : 'git.remotePlaceholder')}
            className="h-7 font-mono text-[12px]"
          />
          {kind === 'local' ? (
            <Button variant="secondary" size="icon-sm" title={t('git.browse')} onClick={() => void pickFolder()}>
              <FolderOpen className="size-3.5" />
            </Button>
          ) : null}
        </div>
        <div className="flex items-center gap-1">
          <p className="min-w-0 flex-1 truncate text-[11px] text-muted/80">{t('git.hint')}</p>
          {repo ? (
            <Button variant="danger" size="sm" onClick={disconnect}>
              <X className="size-3" />
              {t('git.disconnect')}
            </Button>
          ) : null}
          {onCancel ? (
            <Button variant="ghost" size="sm" onClick={onCancel}>
              {t('common.cancel')}
            </Button>
          ) : null}
          <Button size="sm" onClick={save} disabled={!target.trim()}>
            {t('common.save')}
          </Button>
        </div>
      </div>
    </motion.div>
  )
}
