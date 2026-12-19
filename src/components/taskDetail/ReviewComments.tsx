// Stage 81 — M6 anchored review comments in the task detail pane.
import { useMemo, useState } from 'react'
import { Check, MessageSquare, RotateCcw } from 'lucide-react'
import { cn } from '@/lib/utils'
import { SECTION_LABEL } from '@/lib/styles'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { selectLibrary } from '@/store/selectors'
import { entitiesActions } from '@/store/librarySlice'
import { formatDateTime } from '@/shared/dates'
import {
  commentsForTask,
  createReviewComment,
  normalizeCommentDelta,
  resolveReviewComment,
} from '@/shared/reviewComments'
import type {
  ReviewComment,
  ReviewCommentAnchorKind,
  Task,
} from '@/shared/types'
import { useT, type MessageKey } from '@/i18n'

interface AnchorOption {
  key: string
  kind: ReviewCommentAnchorKind
  id: string
  label: string
}

const ANCHOR_KEY: Record<ReviewCommentAnchorKind, MessageKey> = {
  'checklist-item': 'review.comments.anchor.checklistItem',
  'task-notes': 'review.comments.anchor.taskNotes',
  'run-evidence': 'review.comments.anchor.runEvidence',
  'evidence-command': 'review.comments.anchor.evidenceCommand',
  'diff-file': 'review.comments.anchor.diffFile',
  'proposal-goal': 'review.comments.anchor.proposalGoal',
  'plan-step': 'review.comments.anchor.planStep',
}

function deltaParts(comment: ReviewComment, t: (key: MessageKey, vars?: Record<string, string | number>) => string): string[] {
  const delta = comment.resolution?.delta
  if (!delta) return []
  const parts: string[] = []
  if (delta.runId) parts.push(t('review.comments.delta.run', { runId: delta.runId }))
  if (delta.commit) parts.push(t('review.comments.delta.commit', { commit: delta.commit }))
  if (delta.evidenceAdded) parts.push(t('review.comments.delta.evidence'))
  if (delta.checklistChanged) parts.push(t('review.comments.delta.checklist'))
  if (delta.planStep) parts.push(t('review.comments.delta.planStep', { step: delta.planStep }))
  return parts
}

export function ReviewComments({ task }: { task: Task }) {
  const { t, lang } = useT()
  const dispatch = useAppDispatch()
  const library = useAppSelector(selectLibrary)
  const comments = useMemo(
    () => commentsForTask(library.reviewComments, task.id),
    [library.reviewComments, task.id],
  )
  const latestRun = useMemo(
    () =>
      library.agentRuns
        .filter((run) => !run.deletedAt && run.taskId === task.id)
        .sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0] ?? null,
    [library.agentRuns, task.id],
  )
  const anchors = useMemo<AnchorOption[]>(() => {
    const list: AnchorOption[] = [
      {
        key: 'task-notes',
        kind: 'task-notes',
        id: '',
        label: t('review.comments.anchor.taskNotes'),
      },
    ]
    if (latestRun) {
      list.push({
        key: `run:${latestRun.id}`,
        kind: 'run-evidence',
        id: latestRun.id,
        label: t('review.comments.anchor.runEvidence'),
      })
    }
    if (task.commit.trim()) {
      list.push({
        key: `diff:${task.commit.trim()}`,
        kind: 'diff-file',
        id: task.commit.trim(),
        label: t('review.comments.anchor.diffFile', { path: task.commit.trim() }),
      })
    }
    if (task.proposalId) {
      list.push({
        key: `proposal:${task.proposalId}`,
        kind: 'proposal-goal',
        id: task.proposalId,
        label: t('review.comments.anchor.proposalGoal'),
      })
    }
    for (const item of task.checklist) {
      list.push({
        key: `check:${item.id}`,
        kind: 'checklist-item',
        id: item.id,
        label: item.title,
      })
    }
    return list
  }, [task, latestRun, t])

  const [anchorKey, setAnchorKey] = useState(anchors[0]?.key ?? 'task-notes')
  const [body, setBody] = useState('')
  const [resolvingId, setResolvingId] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const [commit, setCommit] = useState('')
  const [runId, setRunId] = useState('')
  const [evidenceAdded, setEvidenceAdded] = useState(false)
  const [checklistChanged, setChecklistChanged] = useState(false)
  const [planStep, setPlanStep] = useState('')

  const openCount = comments.filter((comment) => comment.status === 'open').length
  const selectedAnchor = anchors.find((item) => item.key === anchorKey) ?? anchors[0]

  const addComment = () => {
    const text = body.trim()
    if (!text || !selectedAnchor) return
    const comment = createReviewComment({
      projectId: task.projectId,
      taskId: task.id,
      proposalId: task.proposalId,
      anchor: {
        kind: selectedAnchor.kind,
        id: selectedAnchor.id,
        label: selectedAnchor.label,
      },
      body: text,
      author: 'human',
      at: new Date().toISOString(),
    })
    dispatch(entitiesActions.reviewCommentCreated(comment))
    setBody('')
  }

  const beginResolve = (comment: ReviewComment) => {
    setResolvingId(comment.id)
    setNote('')
    setCommit(comment.anchor.kind === 'diff-file' ? comment.anchor.id : '')
    setRunId(comment.anchor.kind === 'run-evidence' ? comment.anchor.id : '')
    setEvidenceAdded(false)
    setChecklistChanged(false)
    setPlanStep('')
  }

  const canResolve =
    Boolean(note.trim()) &&
    Boolean(commit.trim() || runId.trim() || evidenceAdded || checklistChanged || planStep.trim())

  const submitResolve = (comment: ReviewComment) => {
    if (!canResolve) return
    const delta = normalizeCommentDelta({
      commit: commit.trim() || null,
      runId: runId.trim() || null,
      evidenceAdded,
      checklistChanged,
      planStep: planStep.trim() || null,
    })
    const next = resolveReviewComment(comment, {
      resolvedBy: 'human',
      note,
      delta,
      at: new Date().toISOString(),
    })
    dispatch(
      entitiesActions.reviewCommentUpdated({
        id: comment.id,
        patch: { status: next.status, resolution: next.resolution },
      }),
    )
    setResolvingId(null)
  }

  return (
    <div className="mt-5 border-t border-line pt-4" data-review-comments={task.id}>
      <div className="mb-2 flex items-center justify-between">
        <div className={cn('flex items-center gap-2', SECTION_LABEL)}>
          <MessageSquare className="size-3.5" />
          {t('review.comments.title')}
          {openCount > 0 ? (
            <span className="rounded bg-info/10 px-1.5 py-px text-caption font-medium normal-case tracking-normal text-info">
              {t('review.comments.openCount', { n: openCount })}
            </span>
          ) : null}
        </div>
      </div>

      {comments.length === 0 ? (
        <p className="text-caption leading-relaxed text-muted">{t('review.comments.empty')}</p>
      ) : (
        <ul className="space-y-1.5">
          {comments.map((comment) => {
            const resolved = comment.status !== 'open' && comment.resolution
            const parts = deltaParts(comment, t)
            return (
              <li
                key={comment.id}
                className="rounded-md border border-line/70 bg-panel/50 px-2.5 py-1.5"
              >
                <div className="flex flex-wrap items-center gap-1.5 text-caption">
                  <span className="rounded bg-hover px-1.5 py-px font-medium text-muted">
                    {t(`review.comments.anchorKind.${comment.anchor.kind}` as MessageKey)}
                  </span>
                  <span className="min-w-0 truncate text-soft">
                    {comment.anchor.label || comment.anchor.id || '—'}
                  </span>
                  <span
                    className={cn(
                      'rounded px-1.5 py-px font-medium',
                      resolved
                        ? 'bg-accent-soft text-accent'
                        : comment.status === 'wontfix'
                          ? 'bg-hover text-muted'
                          : 'bg-warning/15 text-warning',
                    )}
                  >
                    {t(`review.comments.status.${comment.status}` as MessageKey)}
                  </span>
                  <span className="ml-auto text-muted">
                    {comment.author === 'agent' ? t('review.comments.authorAgent') : t('review.comments.authorHuman')}
                  </span>
                </div>
                <p className="mt-1 whitespace-pre-wrap break-words text-caption leading-relaxed text-fg">
                  {comment.body}
                </p>
                {comment.resolution ? (
                  <div className="mt-1 rounded bg-panel/60 px-2 py-1 text-caption text-muted">
                    <div className="flex items-start gap-1.5">
                      <Check className="mt-[2px] size-3 shrink-0 text-accent" />
                      <span className="min-w-0 break-words text-soft">
                        {comment.resolution.note || t('review.comments.resolvedNoNote')}
                      </span>
                    </div>
                    {parts.length > 0 ? (
                      <div className="mt-0.5 break-words">
                        {t('review.comments.deltaPrefix', { changes: parts.join(' · ') })}
                      </div>
                    ) : null}
                    <div className="mt-0.5">
                      {formatDateTime(comment.resolution.resolvedAt, lang)}
                    </div>
                  </div>
                ) : null}

                {comment.status === 'open' && resolvingId !== comment.id ? (
                  <button
                    type="button"
                    onClick={() => beginResolve(comment)}
                    className="mt-1 inline-flex items-center gap-1 rounded border border-line px-1.5 py-0.5 text-caption text-muted transition-colors hover:border-line-strong hover:bg-hover hover:text-fg"
                  >
                    <RotateCcw className="size-3" />
                    {t('review.comments.resolve')}
                  </button>
                ) : null}

                {resolvingId === comment.id ? (
                  <div className="mt-1.5 space-y-1.5 rounded-md border border-line/70 bg-panel/45 p-2">
                    <textarea
                      value={note}
                      onChange={(event) => setNote(event.target.value)}
                      rows={2}
                      placeholder={t('review.comments.resolveNotePlaceholder')}
                      className="w-full resize-none rounded-md border border-line bg-panel px-2 py-1 text-caption outline-none focus:border-accent/40"
                    />
                    <div className="grid gap-1.5 sm:grid-cols-2">
                      <input
                        value={commit}
                        onChange={(event) => setCommit(event.target.value)}
                        placeholder={t('review.comments.deltaCommitPlaceholder')}
                        className="h-7 rounded-md border border-line bg-panel px-2 font-mono text-caption outline-none focus:border-accent/40"
                      />
                      <input
                        value={runId}
                        onChange={(event) => setRunId(event.target.value)}
                        placeholder={t('review.comments.deltaRunPlaceholder')}
                        className="h-7 rounded-md border border-line bg-panel px-2 font-mono text-caption outline-none focus:border-accent/40"
                      />
                    </div>
                    <input
                      value={planStep}
                      onChange={(event) => setPlanStep(event.target.value)}
                      placeholder={t('review.comments.deltaPlanStepPlaceholder')}
                      className="h-7 w-full rounded-md border border-line bg-panel px-2 text-caption outline-none focus:border-accent/40"
                    />
                    <div className="flex flex-wrap items-center gap-3 text-caption text-muted">
                      <label className="inline-flex items-center gap-1">
                        <input
                          type="checkbox"
                          checked={evidenceAdded}
                          onChange={(event) => setEvidenceAdded(event.target.checked)}
                        />
                        {t('review.comments.deltaEvidence')}
                      </label>
                      <label className="inline-flex items-center gap-1">
                        <input
                          type="checkbox"
                          checked={checklistChanged}
                          onChange={(event) => setChecklistChanged(event.target.checked)}
                        />
                        {t('review.comments.deltaChecklist')}
                      </label>
                    </div>
                    <div className="flex justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => setResolvingId(null)}
                        className="rounded px-2 py-1 text-caption text-muted hover:bg-hover hover:text-fg"
                      >
                        {t('common.cancel')}
                      </button>
                      <button
                        type="button"
                        disabled={!canResolve}
                        onClick={() => submitResolve(comment)}
                        className="rounded bg-accent px-2 py-1 text-caption font-medium text-accent-fg transition-opacity disabled:opacity-45"
                      >
                        {t('review.comments.resolveSubmit')}
                      </button>
                    </div>
                  </div>
                ) : null}
              </li>
            )
          })}
        </ul>
      )}

      <div className="mt-2 rounded-md border border-line/70 bg-panel/45 p-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <select
            value={selectedAnchor?.key ?? ''}
            onChange={(event) => setAnchorKey(event.target.value)}
            className="h-7 min-w-0 max-w-full rounded-md border border-line bg-panel px-1.5 text-caption text-fg outline-none focus:border-accent/40"
          >
            {anchors.map((anchor) => (
              <option key={anchor.key} value={anchor.key}>
                {t(ANCHOR_KEY[anchor.kind])} · {anchor.label}
              </option>
            ))}
          </select>
        </div>
        <textarea
          value={body}
          onChange={(event) => setBody(event.target.value)}
          rows={2}
          placeholder={t('review.comments.placeholder')}
          className="mt-1.5 w-full resize-none rounded-md border border-line bg-panel px-2 py-1 text-caption outline-none focus:border-accent/40"
        />
        <div className="mt-1 flex justify-end">
          <button
            type="button"
            disabled={!body.trim()}
            onClick={addComment}
            className="rounded border border-line px-2 py-1 text-caption text-soft transition-colors hover:border-line-strong hover:bg-hover disabled:opacity-45"
          >
            {t('review.comments.add')}
          </button>
        </div>
      </div>
    </div>
  )
}
