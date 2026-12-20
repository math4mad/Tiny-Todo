import { useState } from 'react'
import { Check, ChevronRight, FlaskConical, NotebookPen, Pin, Plus, Sparkles } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { entitiesActions } from '@/store/librarySlice'
import { uiActions } from '@/store/uiSlice'
import { selectProjectById, selectProjectResearch } from '@/store/selectors'
import { makeTask } from '@/lib/tasks'
import { followUpDraft, followUpForMemo, type ResearchItem } from '@/shared/research'
import { ensureMemoBody } from '@/lib/memoBodies'
import { formatDateTime } from '@/shared/dates'
import { useT } from '@/i18n'
import { Button } from './ui/button'
import { ResearchFilterBar } from './research/ResearchFilterBar'
import { ResearchDocsPanel } from './research/ResearchDocsPanel'
import { useResearchFilters } from './research/useResearchFilters'
import { PageShell, Panel } from './ProjectDocPanels'
import { StagePill } from './taskRow/RowPills'

/**
 * Stage 30 — research, listed apart from the build work.
 *
 * A research to-do ends with a *finding*, not a shipped change: the memo is the
 * deliverable, and the thing that still needs doing is deciding what to build
 * from it. This page says exactly that:
 *
 *   still digging  → research to-dos that are open, with their running notes
 *   has a finding  → completed research, its memos, and the follow-up to-dos
 *                    spun out of them (one click when there is none yet)
 */
export function ResearchPanel({ projectId }: { projectId: string }) {
  const { t, lang } = useT()
  const groups = useAppSelector((state) => selectProjectResearch(state, projectId))
  const project = useAppSelector((state) => selectProjectById(state, projectId))
  // "as of" the moment the panel opened; a render must not read the clock.
  const [renderedAt] = useState(() => new Date().toISOString())
  const {
    allItems,
    filtered,
    memoCount,
    tagOptions,
    range,
    setRange,
    status,
    setStatus,
    tagId,
    setTagId,
    exporting,
    exportFindings,
  } = useResearchFilters(groups, renderedAt, project?.title ?? t('research.title'))

  const hasItems = allItems.length > 0

  return (
    <PageShell width="max-w-[820px]">
      {hasItems ? (
        <ResearchFilterBar
          range={range}
          status={status}
          tagId={tagId}
          tags={tagOptions}
          memoCount={memoCount}
          exporting={exporting}
          onRangeChange={setRange}
          onStatusChange={setStatus}
          onTagChange={setTagId}
          onExport={() => void exportFindings()}
        />
      ) : null}

      <ResearchDocsPanel projectId={projectId} />

      {filtered.open.length === 0 && filtered.done.length === 0 ? (
        <Panel>
          <div className="flex items-start gap-2.5">
            <FlaskConical className="mt-0.5 size-4 shrink-0 text-muted" />
            <div className="min-w-0 space-y-1">
              <div className="text-ui font-medium">
                {hasItems ? t('research.filter.emptyTitle') : t('research.emptyTitle')}
              </div>
              <p className="text-meta leading-relaxed text-muted">
                {hasItems ? t('research.filter.emptyBody') : t('research.emptyBody')}
              </p>
            </div>
          </div>
        </Panel>
      ) : null}

      {filtered.open.length > 0 ? (
        <section className="space-y-1.5">
          <h2 className="px-0.5 text-caption font-semibold uppercase tracking-[0.06em] text-muted">
            {t('research.digging')} · {filtered.open.length}
          </h2>
          {filtered.open.map((item) => (
            <ResearchCard key={item.task.id} item={item} projectId={projectId} />
          ))}
        </section>
      ) : null}

      {filtered.done.length > 0 ? (
        <section className="space-y-1.5">
          <div className="px-0.5">
            <h2 className="text-caption font-semibold uppercase tracking-[0.06em] text-muted">
              {t('research.findings')} · {filtered.done.length}
            </h2>
            <p className="mt-0.5 text-caption text-muted">{t('research.findingsHint')}</p>
          </div>
          {filtered.done.map((item) => (
            <ResearchCard key={item.task.id} item={item} projectId={projectId} />
          ))}
        </section>
      ) : null}

      {groups.open.length > 0 || groups.done.length > 0 ? (
        <p className="px-0.5 pt-1 text-caption text-muted">
          {t('research.tagHint')} · {formatDateTime(renderedAt, lang)}
        </p>
      ) : null}
    </PageShell>
  )
}

function ResearchCard({ item, projectId }: { item: ResearchItem; projectId: string }) {
  const dispatch = useAppDispatch()
  const { t, lang } = useT()
  const [open, setOpen] = useState(item.task.status === 'open' && item.memos.length > 0)
  const project = useAppSelector((state) => selectProjectById(state, projectId))
  const featureTag = useAppSelector((state) =>
    Object.values(state.entities.tags.entities).find(
      (tag) => tag && !tag.deletedAt && tag.preset === 'feature',
    ),
  )
  const done = item.task.status !== 'open'

  /** One memo → one follow-up: an existing one is opened, never duplicated. */
  const createFollowUp = async (memoId: string | null) => {
    const memo = item.memos.find((candidate) => candidate.id === memoId) ?? item.memos[0]
    if (!memo) return
    const existing = followUpForMemo(item, memo.id)
    if (existing) {
      dispatch(uiActions.selectTask(existing.id))
      dispatch(uiActions.setDetailOpen(true))
      dispatch(uiActions.showToast({ message: t('research.followUpExists') }))
      return
    }
    // Stage 50 — the draft quotes the finding, and the panel only holds the
    // excerpt: fetch the memo body before drafting.
    const draft = followUpDraft(item.task, { ...memo, body: await ensureMemoBody(memo.id) }, project ?? null)
    const task = makeTask({
      title: draft.title,
      notes: draft.notes,
      projectId,
      stage: 'todo',
      tagIds: featureTag ? [featureTag.id] : [],
      sourceTaskId: item.task.id,
      sourceMemoId: memo.id,
    })
    dispatch(entitiesActions.taskCreated(task))
    dispatch(
      uiActions.showToast({
        message: t('research.followUpCreated', { title: task.title }),
      }),
    )
  }

  return (
    <div className="overflow-hidden rounded-xl border border-line/80 bg-panel/50">
      <div className="flex items-start gap-2 px-3.5 py-2.5">
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          className="min-w-0 flex-1 text-left"
          aria-expanded={open}
        >
          <div className="flex items-center gap-1.5">
            <ChevronRight
              className={cn('size-3 shrink-0 text-muted transition-transform', open && 'rotate-90')}
            />
            <span
              className={cn(
                'min-w-0 truncate text-ui font-medium',
                done && 'text-muted line-through decoration-1',
              )}
            >
              {item.task.title}
            </span>
            {item.task.pinned ? <Pin className="size-2.5 shrink-0 text-accent" /> : null}
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 pl-[18px] text-caption text-muted">
            <span>
              {item.memos.length > 0
                ? t('research.memoCount', { n: item.memos.length })
                : t('research.noMemo')}
            </span>
            <span>·</span>
            <StagePill task={item.task} />
            {done ? (
              <>
                <span>·</span>
                <span>{formatDateTime(item.task.completedAt ?? item.task.updatedAt, lang)}</span>
              </>
            ) : null}
            {item.followUps.length > 0 ? (
              <>
                <span>·</span>
                <span className="text-accent">
                  {t('research.followUps', { n: item.followUps.length })}
                </span>
              </>
            ) : null}
          </div>
        </button>
        <Button
          variant="ghost"
          size="sm"
          className="shrink-0 text-muted"
          onClick={() => {
            dispatch(uiActions.selectTask(item.task.id))
            dispatch(uiActions.setDetailOpen(true))
          }}
        >
          {t('research.openTask')}
        </Button>
      </div>

      {open ? (
        <div className="space-y-1 border-t border-line/70 px-3 py-2">
          {item.memos.length === 0 ? (
            <p className="px-1 py-1 text-caption text-muted">{t('research.noMemoHint')}</p>
          ) : (
            item.memos.map((memo) => (
              <div
                key={memo.id}
                className="flex items-start gap-2 rounded-lg px-1.5 py-1.5 transition-colors hover:bg-hover/60"
              >
                <NotebookPen className="mt-[3px] size-3.5 shrink-0 text-muted" />
                <button
                  type="button"
                  onClick={() => dispatch(uiActions.openMemo(memo.id))}
                  className="min-w-0 flex-1 text-left"
                >
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-meta font-medium">
                      {memo.title.trim() || t('memo.untitled')}
                    </span>
                    {memo.pinned ? <Pin className="size-2.5 shrink-0 text-accent" /> : null}
                  </div>
                  <div className="mt-0.5 line-clamp-2 text-caption leading-[1.45] text-muted">
                    {memo.excerpt || t('memo.noContent')}
                  </div>
                </button>
                {(() => {
                  const existing = followUpForMemo(item, memo.id)
                  return existing ? (
                    <button
                      type="button"
                      onClick={() => {
                        dispatch(uiActions.selectTask(existing.id))
                        dispatch(uiActions.setDetailOpen(true))
                      }}
                      title={existing.title}
                      className="flex shrink-0 items-center gap-1 rounded-md px-1.5 py-1 text-caption text-accent transition-colors hover:bg-accent-soft"
                    >
                      <Check className="size-3" /> {t('research.followUpDone')}
                    </button>
                  ) : (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="shrink-0 text-caption text-accent hover:bg-accent-soft"
                      onClick={() => void createFollowUp(memo.id)}
                      title={t('research.followUpHint')}
                    >
                      <Plus className="size-3" /> {t('research.followUp')}
                    </Button>
                  )
                })()}
              </div>
            ))
          )}

          {item.followUps.length > 0 ? (
            <div className="mt-1 space-y-1 border-t border-line/60 pt-2">
              {item.followUps.map((followUp) => (
                <button
                  key={followUp.id}
                  type="button"
                  onClick={() => {
                    dispatch(uiActions.selectTask(followUp.id))
                    dispatch(uiActions.setDetailOpen(true))
                  }}
                  className="flex w-full items-center gap-1.5 rounded-md px-1.5 py-1 text-left text-meta text-muted transition-colors hover:bg-hover hover:text-fg"
                >
                  <Sparkles className="size-3 shrink-0" />
                  <span className="min-w-0 flex-1 truncate">{followUp.title}</span>
                  <span className="shrink-0 font-mono text-caption">{followUp.stage}</span>
                </button>
              ))}
            </div>
          ) : done ? (
            <div className="mt-1 flex items-center gap-2 border-t border-line/60 pt-2">
              <span className="min-w-0 flex-1 text-caption text-muted">
                {t('research.noFollowUp')}
              </span>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => void createFollowUp(null)}
                disabled={item.memos.length === 0 || item.memos.every((memo) => Boolean(followUpForMemo(item, memo.id)))}
              >
                <Plus className="size-3" /> {t('research.followUp')}
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
