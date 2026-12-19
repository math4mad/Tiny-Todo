import { useEffect, useRef, useState } from 'react'
import { ChevronRight, Copy, CopyPlus, GitCompare, Link2, Pin, PinOff, Trash2, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { SECTION_LABEL } from '@/lib/styles'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { entitiesActions } from '@/store/librarySlice'
import { routerActions } from '@/store/routerSlice'
import { uiActions } from '@/store/uiSlice'
import { fallbackTaskRoute } from '@/lib/router'
import { useIntervention } from '@/hooks/useIntervention'
import { useCloseTaskDetail } from '@/hooks/useOverlayRoutes'
import { selectMemosForTask, selectProjects, selectTags, selectTaskById } from '@/store/selectors'
import type { Task } from '@/shared/types'
import { formatDateTime } from '@/shared/dates'
import { taskUri } from '@/shared/uri'
import { makeMemo, makeTask } from '@/lib/tasks'
import { ensureMemoBody } from '@/lib/memoBodies'
import { useT } from '@/i18n'
import { TodoCheckbox, TagChip } from './bits'
import { Button } from './ui/button'
import { Sheet, SheetContent } from './ui/sheet'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from './ui/dropdown-menu'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select'
import { DatePicker, PriorityPicker, RepeatPicker, TagPicker } from './taskDetail/pickers'
import { Checklist } from './taskDetail/Checklist'
import { InterventionPrompt } from './taskDetail/InterventionPrompt'
import { ReadinessPanel } from './taskDetail/ReadinessPanel'
import { ReviewPanel } from './taskDetail/ReviewPanel'
import { ResolutionTimeline } from './taskDetail/ResolutionTimeline'
import { TaskTimeline } from './taskDetail/TaskTimeline'
import { WorkSection } from './taskDetail/WorkSection'
import { MemoSection } from './taskDetail/MemoSection'
import { NotesField } from './taskDetail/NotesField'
import { ReviewComments } from './taskDetail/ReviewComments'
import { SeatArea } from './taskDetail/SeatArea'
import { TaskDiffDialog } from './code/TaskDiffDialog'

/**
 * The to-do detail pane (Things 3 style): one dialog holding the title, the
 * metadata pills, the project, the notes, the work fields, the memos, the seat
 * thread, the checklist and the timestamps. Each of those lives in
 * `./taskDetail/*`; this file owns the shell and the data wiring.
 */
export function TaskDetail() {
  const dispatch = useAppDispatch()
  const { t, lang } = useT()
  const taskId = useAppSelector((state) => state.ui.selectedTaskId)
  const detailOpen = useAppSelector((state) => state.ui.detailOpen)
  const projectTabs = useAppSelector((state) => state.ui.projectTabs)
  const view = useAppSelector((state) => state.ui.view)
  const closeDetail = useCloseTaskDetail()
  const task = useAppSelector((state) => selectTaskById(state, taskId))
  const memos = useAppSelector((state) => selectMemosForTask(state, taskId))
  const projects = useAppSelector(selectProjects)
  const tags = useAppSelector(selectTags)
  const currentProject = task ? (projects.find((item) => item.id === task.projectId) ?? null) : null
  const titleRef = useRef<HTMLTextAreaElement>(null)
  const intervention = useIntervention(task)
  /** Stage 42 — "what did the executor change": the commit's diff, in place. */
  const [diffOpen, setDiffOpen] = useState(false)

  useEffect(() => {
    const element = titleRef.current
    if (!element) return
    element.style.height = '0px'
    element.style.height = `${element.scrollHeight}px`
  }, [task?.id, task?.title])

  // Stage 32 — a to-do created with “open its detail” starts with its title
  // selected, so the placeholder is replaced by what you type.
  const selectTitleFor = useAppSelector((state) => state.ui.selectTitleFor)
  useEffect(() => {
    if (!task || selectTitleFor !== task.id) return
    // The pane is a Radix dialog: it moves focus to its first field *after*
    // mount, which would clear a selection made right now. Two frames later the
    // autofocus has settled, so select then.
    let frame = 0
    frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        const element = titleRef.current
        if (!element) return
        element.focus()
        element.select()
        dispatch(uiActions.selectTitle(null))
      })
    })
    return () => cancelAnimationFrame(frame)
  }, [task, selectTitleFor, dispatch])

  const patch = (changes: Partial<Task>) => {
    if (!task) return
    intervention.capture(changes)
    dispatch(entitiesActions.taskUpdated({ id: task.id, patch: changes }))
  }

  const duplicate = async () => {
    if (!task) return
    const copy = makeTask({
      title: `${task.title} ${t('detail.copySuffix')}`,
      notes: task.notes,
      projectId: task.projectId,
      tagIds: task.tagIds,
      when: task.when,
      deadline: task.deadline,
      priority: task.priority,
      checklist: task.checklist.map((item) => ({ ...item, id: `check_${Math.random().toString(36).slice(2, 10)}`, done: false })),
      repeat: task.repeat,
    })
    dispatch(entitiesActions.taskCreated(copy))
    for (const memo of memos) {
      // Stage 50 — the card only holds memo summaries; a copy needs the text.
      const body = await ensureMemoBody(memo.id)
      dispatch(
        entitiesActions.memoCreated(makeMemo({ taskId: copy.id, title: memo.title, body })),
      )
    }
    dispatch(uiActions.selectTask(copy.id))
  }

  const remove = () => {
    if (!task) return
    dispatch(entitiesActions.taskDeleted(task.id))
    dispatch(uiActions.showToast({ message: t('task.deleted', { title: task.title }), taskId: task.id }))
    // Close the route-backed overlay: back if it came from history, otherwise
    // replace the task URI with its parent (the task is already deleted).
    closeDetail()
  }

  const goProject = () => {
    if (!task || !currentProject) return
    dispatch(
      routerActions.redirect(
        fallbackTaskRoute({ task, projects, projectTabs, view }),
      ),
    )
  }

  /**
   * Stage 48 — the card as a pasteable link. Lists and the board put this in
   * their right-click menu; the open card needs it as well, because that is
   * where a to-do is actually read.
   */
  const copyLink = async (asMarkdown: boolean) => {
    if (!task) return
    const project = projects.find((item) => item.id === task.projectId) ?? null
    const uri = taskUri(project, task.id)
    const text = asMarkdown ? `[${task.title.replace(/\]/g, '\\]')}](${uri})` : uri
    try {
      await navigator.clipboard.writeText(text)
      dispatch(uiActions.showToast({ message: t('task.linkCopied', { uri: text }) }))
    } catch {
      // No clipboard (or the window refused it): show the text so it can still
      // be selected by hand instead of claiming a copy that did not happen.
      dispatch(uiActions.showToast({ message: text }))
    }
  }

  return (
    <Sheet
      open={detailOpen && Boolean(task)}
      onOpenChange={(next) => {
        if (!next) closeDetail()
      }}
    >
      <SheetContent className="p-0" title={task?.title}>
        {task ? (
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="flex h-[62px] shrink-0 items-center gap-2 border-b border-line px-5">
              <div className="flex min-w-0 flex-1 items-center gap-1.5">
                {currentProject ? (
                  <>
                    <button
                      type="button"
                      title={currentProject.title}
                      onClick={goProject}
                      className="flex min-w-0 shrink-0 items-center gap-1.5 text-caption font-semibold uppercase tracking-[0.07em] text-muted transition-colors hover:text-fg"
                    >
                      <span
                        className="size-[7px] shrink-0 rounded-full"
                        style={{ backgroundColor: currentProject.color }}
                      />
                      <span className="max-w-[150px] truncate">{currentProject.title}</span>
                    </button>
                    <ChevronRight className="size-3 shrink-0 text-muted" />
                  </>
                ) : (
                  <span className="shrink-0 text-caption font-semibold uppercase tracking-[0.07em] text-muted">
                    {t('detail.inbox')}
                  </span>
                )}
                <span className="min-w-0 truncate text-meta font-medium text-fg">{task.title}</span>
              </div>
              <div className="ml-auto flex shrink-0 items-center gap-1">
                {/* 有 commit 的卡片，无论停留态 / 待验收 / 已完成都保留查看改动入口 */}
                {task.commit.trim() ? (
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    className="text-muted"
                    onClick={() => setDiffOpen(true)}
                    title={t('diff.open')}
                    aria-label={t('diff.open')}
                  >
                    <GitCompare className="size-3.5" />
                  </Button>
                ) : null}
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      className="text-muted"
                      title={t('task.copyLink')}
                      aria-label={t('task.copyLink')}
                    >
                      <Link2 className="size-3.5" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onSelect={() => void copyLink(true)}>
                      <Link2 className="size-3.5" /> {t('task.copyLinkMarkdown')}
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => void copyLink(false)}>
                      <Copy className="size-3.5" /> {t('task.copyLink')}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
                <Button variant="ghost" size="icon-sm" className="text-muted" onClick={() => void duplicate()} title={t('detail.duplicate')}>
                  <CopyPlus className="size-3.5" />
                </Button>
                <Button variant="ghost" size="icon-sm" className="text-muted" onClick={remove} title={t('detail.delete')}>
                  <Trash2 className="size-3.5" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="text-muted"
                  onClick={closeDetail}
                  title={t('detail.closeDetails')}
                >
                  <X className="size-4" />
                </Button>
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-12 pt-5">
              <div className="flex items-start gap-2.5">
                <button
                  type="button"
                  title={task.pinned ? t('task.unpin') : t('task.pin')}
                  aria-pressed={task.pinned}
                  onClick={() => patch({ pinned: !task.pinned })}
                  className={cn(
                    'mt-[3px] rounded p-0.5 transition-colors',
                    task.pinned ? 'text-accent' : 'text-muted hover:text-fg',
                  )}
                >
                  {task.pinned ? <PinOff className="size-3.5" /> : <Pin className="size-3.5" />}
                </button>
                <TodoCheckbox
                  checked={task.status !== 'open'}
                  priority={task.priority}
                  onToggle={() => dispatch(entitiesActions.taskCompletionToggled(task.id))}
                  className="mt-[3px]"
                />
                <textarea
                  ref={titleRef}
                  value={task.title}
                  rows={1}
                  onChange={(event) => patch({ title: event.target.value })}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault()
                      event.currentTarget.blur()
                    }
                  }}
                  className={cn(
                    'min-h-[26px] w-full resize-none bg-transparent text-heading font-bold leading-[25px] tracking-[-0.028em] outline-none',
                    task.status !== 'open' && 'text-muted line-through',
                  )}
                />
              </div>

              {intervention.pending ? (
                <InterventionPrompt
                  pending={intervention.pending}
                  intent={intervention.intent}
                  onIntent={intervention.setIntent}
                  onSave={intervention.save}
                  onSkip={intervention.skip}
                />
              ) : null}
              <ReadinessPanel key={task.id} task={task} onViewDiff={() => setDiffOpen(true)} />
              {task.reviewAt ? <ReviewPanel task={task} onViewDiff={() => setDiffOpen(true)} /> : null}

              <div className="mt-4 flex flex-wrap gap-1.5">
                <DatePicker
                  value={task.when}
                  onChange={(value) => patch({ when: value })}
                  label={t('detail.when')}
                  allowSomeday
                />
                <DatePicker
                  value={task.deadline}
                  onChange={(value) => patch({ deadline: value })}
                  label={t('detail.deadline')}
                  tone="danger"
                />
                <RepeatPicker task={task} />
                <PriorityPicker value={task.priority} onChange={(value) => patch({ priority: value })} />
                <TagPicker task={task} />
              </div>

              <div className="mt-4 space-y-1.5">
                <div className={SECTION_LABEL}>{t('detail.project')}</div>
                <Select
                  value={task.projectId ?? 'none'}
                  onValueChange={(value) => patch({ projectId: value === 'none' ? null : value })}
                >
                  <SelectTrigger className="h-9 rounded-md bg-panel/80 shadow-[0_1px_2px_hsl(var(--shadow-color)/0.04)]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">{t('detail.inbox')}</SelectItem>
                    {projects.map((project) => (
                      <SelectItem key={project.id} value={project.id}>
                        <span className="flex items-center gap-2">
                          <span className="size-2 rounded-full" style={{ backgroundColor: project.color }} />
                          {project.title}
                        </span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {task.tagIds.length > 0 ? (
                <div className="mt-4 flex flex-wrap gap-1.5">
                  {task.tagIds.map((tagId) => {
                    const tag = tags.find((item) => item.id === tagId)
                    if (!tag) return null
                    return (
                      <TagChip
                        key={tag.id}
                        tag={tag}
                        onRemove={() => patch({ tagIds: task.tagIds.filter((id) => id !== tag.id) })}
                      />
                    )
                  })}
                </div>
              ) : null}

              <div className="mt-4">
                {/* Keyed by task: switching to-dos remounts the field, so its
                    draft and pending autosave never leak into the next card. */}
                <NotesField key={task.id} task={task} onChange={(notes) => patch({ notes })} />
              </div>

              <WorkSection task={task} patch={patch} onViewDiff={() => setDiffOpen(true)} />

              <div className="mt-5 border-t border-line pt-4">
                <MemoSection task={task} />
              </div>

              <SeatArea task={task} />

              <div className="mt-5 border-t border-line pt-4">
                <Checklist task={task} />
              </div>

              <ReviewComments task={task} />

              <ResolutionTimeline task={task} />

              <TaskTimeline task={task} />

              <div className="mt-6 space-y-1 border-t border-line pt-3 text-caption text-muted">
                <div>{t('detail.created', { date: formatDateTime(task.createdAt, lang) })}</div>
                <div>{t('detail.updated', { date: formatDateTime(task.updatedAt, lang) })}</div>
                {task.completedAt ? <div>{t('detail.completedAt', { date: formatDateTime(task.completedAt, lang) })}</div> : null}
              </div>
            </div>
          </div>
        ) : null}
      </SheetContent>
      <TaskDiffDialog
        taskId={task?.id ?? ''}
        commit={task?.commit ?? ''}
        projectId={task?.projectId ?? null}
        open={diffOpen && Boolean(task)}
        onOpenChange={setDiffOpen}
      />
    </Sheet>
  )
}