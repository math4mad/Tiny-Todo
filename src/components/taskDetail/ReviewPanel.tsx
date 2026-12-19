import { useEffect, useState } from 'react'
import { AlertTriangle, Check, FlaskConical, GitBranch, RotateCcw, Terminal } from 'lucide-react'
import { cn } from '@/lib/utils'
import { SECTION_LABEL } from '@/lib/styles'
import { isDesktop } from '@/lib/bridge'
import { seatPolicies } from '@/lib/seats'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { entitiesActions } from '@/store/librarySlice'
import { selectLatestRunByTask, selectLibrary } from '@/store/selectors'
import { hasRunEvidence, type Task } from '@/shared/types'
import { buildFailureReworkNote, hasTestFailureEvidence, splitAcceptance } from '@/shared/review'
import { gradeTask, type DoneGrade, type DoneIssue } from '@/shared/rubric'
import { projectPolicyFor } from '@/shared/projectPolicy'
import { formatDateTime } from '@/shared/dates'
import { useT } from '@/i18n'
import { Button } from '../ui/button'
import { ReviewFailures } from './ReviewFailures'
import { RunManifestSummary } from './RunManifestSummary'

const SOURCE_LABEL = {
  agent: 'review.source.agent',
  manual: 'review.source.manual',
  git: 'review.source.git',
  run: 'review.source.run',
} as const

const GRADE_TONE: Record<DoneGrade, string> = {
  complete: 'bg-accent-soft text-accent',
  'mostly-complete': 'bg-warning/15 text-warning',
  'needs-rework': 'bg-danger/10 text-danger',
  'needs-human': 'bg-hover text-muted',
}

/**
 * Stage 53 — 待验收面板。
 *
 * 顺序刻意是「证据 → 验收标准 → 判定」：先看这次运行到底跑了什么、退出码和测试
 * 结果，再决定通过还是退回。没有证据时直说没有，而不是让人去读 agent 的自述。
 * 退回必须写原因，原因会跟着下一次派单回到 agent 手上。
 *
 * Stage 56 — 顶部给出判定档位与缺口：只有 canAccept 的档位才允许通过，
 * 无证据 / 运行失败 / 测试未通过时「通过」按钮禁用，只能退回返工。
 */
export function ReviewPanel({ task, onViewDiff }: { task: Task; onViewDiff?: () => void }) {
  const dispatch = useAppDispatch()
  const { t, tn, lang } = useT()
  const latestRuns = useAppSelector(selectLatestRunByTask)
  const library = useAppSelector(selectLibrary)
  const openComments = library.reviewComments.filter(
    (comment) => !comment.deletedAt && comment.status === 'open' && comment.taskId === task.id,
  ).length
  const run = latestRuns.get(task.id) ?? null
  const verification = run?.verification ?? null
  const evidence = hasRunEvidence(run)
  const acceptance = splitAcceptance(task.checklist)
  const [backOpen, setBackOpen] = useState(false)
  const [reason, setReason] = useState('')
  // Stage 56 — 默认严格（必须有证据）；只有项目策略把 verification 设为 optional 才放宽。
  const [requireEvidence, setRequireEvidence] = useState(true)

  useEffect(() => {
    if (!isDesktop) return
    let live = true
    void seatPolicies().then((prefs) => {
      if (!live || !prefs) return
      setRequireEvidence(
        projectPolicyFor(prefs.projectPolicy, task.projectId).verification === 'required',
      )
    })
    return () => {
      live = false
    }
  }, [task.projectId])

  const verdict = gradeTask(task, run, { requireEvidence })
  const issueLabel = (issue: DoneIssue): string => {
    switch (issue.kind) {
      case 'missing-evidence':
        return t('review.issue.missingEvidence')
      case 'run-failed':
        return t('review.issue.runFailed')
      case 'run-canceled':
        return t('review.issue.runCanceled')
      case 'run-running':
        return t('review.issue.runRunning')
      case 'failed-commands':
        return t('review.issue.failedCommands', {
          commands: issue.commands.slice(0, 2).join(' · '),
        })
      case 'failed-tests':
        return tn('review.issue.failedTests', issue.failed)
      case 'unmet-required':
        return tn('review.issue.unmetRequired', issue.titles.length)
    }
  }

  const accept = () => {
    if (!verdict.canAccept) return
    dispatch(
      entitiesActions.taskReviewResolved({ id: task.id, accept: true, requireEvidence }),
    )
  }
  const sendBack = () => {
    const note = reason.trim()
    if (!note) return
    dispatch(entitiesActions.taskReviewResolved({ id: task.id, accept: false, reason: note }))
  }
  const toggleBack = () => {
    const next = !backOpen
    if (next && !reason.trim() && hasTestFailureEvidence(verification)) {
      const note = buildFailureReworkNote({
        verification,
        labels: {
          intro: t('review.reworkIntro'),
          instruction: t('review.reworkInstruction'),
          more: (n) => t('review.reworkMore', { n }),
        },
      })
      if (note) setReason(note)
    }
    setBackOpen(next)
  }

  return (
    <div className="mt-3 rounded-xl border border-warning/40 bg-warning/10 px-3 py-2">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-meta font-medium text-warning">{t('detail.reviewTitle')}</span>
            <span
              className={cn(
                'rounded-full px-1.5 py-[1px] text-caption font-medium',
                GRADE_TONE[verdict.grade],
              )}
            >
              {t(`review.grade.${verdict.grade}`)}
            </span>
            {openComments > 0 ? (
              <span className="rounded-full bg-info/10 px-1.5 py-[1px] text-caption font-medium text-info">
                {t('review.comments.openCount', { n: openComments })}
              </span>
            ) : null}
          </div>
          <div className="mt-0.5 text-caption leading-relaxed text-muted">{t('detail.reviewBody')}</div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <Button size="sm" variant="ghost" onClick={onViewDiff}>
            {t('diff.open')}
          </Button>
          <Button
            size="sm"
            onClick={accept}
            disabled={!verdict.canAccept}
            title={verdict.canAccept ? undefined : t('review.acceptBlocked')}
          >
            {t('task.reviewAccept')}
          </Button>
          <Button size="sm" variant="secondary" onClick={toggleBack}>
            <RotateCcw className="size-3.5" /> {t('task.reviewBack')}
          </Button>
        </div>
      </div>

      {verdict.issues.length > 0 ? (
        <div className="mt-2 rounded-lg bg-panel/55 px-2 py-1.5">
          <div className={cn(SECTION_LABEL)}>{t('review.gaps')}</div>
          <ul className="mt-1 space-y-0.5">
            {verdict.issues.map((issue, index) => (
              <li
                key={`${issue.kind}-${index}`}
                className={cn(
                  'flex items-start gap-1.5 text-caption leading-snug',
                  verdict.canAccept ? 'text-muted' : 'text-danger',
                )}
              >
                <AlertTriangle className="mt-[2px] size-3 shrink-0" />
                <span className="min-w-0 break-words">{issueLabel(issue)}</span>
              </li>
            ))}
          </ul>
          {!verdict.canAccept ? (
            <div className="mt-1 text-caption leading-relaxed text-danger">
              {t('review.acceptBlocked')}
            </div>
          ) : null}
        </div>
      ) : null}

      {task.checklist.length > 0 ? (
        <div className="mt-2 rounded-lg bg-panel/55 px-2 py-1.5">
          <div className={cn('flex items-center justify-between', SECTION_LABEL)}>
            <span>{t('review.acceptance')}</span>
            <span
              className={cn(
                'tabular-nums tracking-normal',
                acceptance.unmetRequired > 0 ? 'text-danger' : 'text-muted',
              )}
            >
              {acceptance.metRequired}/{acceptance.required.length}
            </span>
          </div>
          {acceptance.required.length === 0 ? (
            <div className="mt-1 text-caption text-muted">{t('review.noRequired')}</div>
          ) : (
            <ul className="mt-1 space-y-0.5">
              {acceptance.required.map((item) => (
                <li key={item.id} className="flex items-center gap-1.5 text-meta">
                  {item.done ? (
                    <Check className="size-3 shrink-0 text-accent" />
                  ) : (
                    <AlertTriangle className="size-3 shrink-0 text-warning" />
                  )}
                  <span className={cn('truncate', item.done ? 'text-muted' : 'text-fg')}>
                    {item.title}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {acceptance.unmetRequired > 0 ? (
            <div className="mt-1 text-caption text-danger">
              {tn('review.unmet', acceptance.unmetRequired)}
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="mt-2 rounded-lg bg-panel/55 px-2 py-1.5">
        <div className={cn('flex items-center justify-between', SECTION_LABEL)}>
          <span>{t('review.evidence')}</span>
          {verification ? (
            <span className="tracking-normal text-muted">
              {t(SOURCE_LABEL[verification.source])}
              {verification.manifest ? ` · ${t('review.manifest.badge')}` : ''}
              {verification.recordedAt
                ? ` · ${formatDateTime(verification.recordedAt, lang)}`
                : ''}
            </span>
          ) : null}
        </div>
        {!evidence || !verification ? (
          <div className="mt-1 text-caption leading-relaxed text-muted">{t('review.noEvidence')}</div>
        ) : (
          <>
          <div className="mt-1 space-y-1 font-mono text-caption leading-snug">
            {verification.commands.map((item, index) => (
              <div key={`${item.command}-${index}`} className="flex items-start gap-1.5">
                <Terminal className="mt-[2px] size-3 shrink-0 text-muted" />
                <span className="min-w-0 flex-1 break-all text-fg">{item.command}</span>
                <span
                  className={cn(
                    'shrink-0 rounded px-1 tabular-nums',
                    item.exitCode === 0
                      ? 'bg-accent-soft text-accent'
                      : item.exitCode === null
                        ? 'bg-hover text-muted'
                        : 'bg-danger/10 text-danger',
                  )}
                >
                  {item.exitCode === null ? '?' : item.exitCode}
                </span>
              </div>
            ))}
            {verification.tests ? (
              <div className="flex items-start gap-1.5">
                <FlaskConical className="mt-[2px] size-3 shrink-0 text-muted" />
                <span className="min-w-0 flex-1 break-all text-fg">
                  {verification.tests.summary ||
                    t('review.tests', {
                      passed: String(verification.tests.passed ?? '?'),
                      failed: String(verification.tests.failed ?? '?'),
                    })}
                </span>
              </div>
            ) : null}
            {verification.diff ? (
              <div className="flex items-start gap-1.5">
                <GitBranch className="mt-[2px] size-3 shrink-0 text-muted" />
                <span className="min-w-0 flex-1 text-fg">
                  {t('review.diff', {
                    files: String(verification.diff.files),
                    insertions: String(verification.diff.insertions),
                    deletions: String(verification.diff.deletions),
                  })}
                </span>
              </div>
            ) : null}
          </div>
          <ReviewFailures verification={verification} />
          {verification.manifest ? (
            <RunManifestSummary manifest={verification.manifest} />
          ) : null}
          </>
        )}
      </div>

      {task.reviewNote ? (
        <div className="mt-2 rounded-lg bg-panel/55 px-2 py-1.5 text-caption leading-relaxed">
          <span className="text-muted">{t('review.lastRejection')}</span>
          <span className="text-fg">{task.reviewNote}</span>
        </div>
      ) : null}

      {backOpen ? (
        <div className="mt-2">
          <textarea
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            rows={4}
            autoFocus
            placeholder={t('review.reasonPlaceholder')}
            className="w-full resize-none rounded-md border border-line bg-panel px-2 py-1.5 text-meta leading-relaxed outline-none transition-colors placeholder:text-muted focus:border-accent/40"
          />
          <div className="mt-1.5 flex justify-end gap-1.5">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setBackOpen(false)
                setReason('')
              }}
            >
              {t('review.cancel')}
            </Button>
            <Button size="sm" variant="danger" disabled={!reason.trim()} onClick={sendBack}>
              {t('review.confirmBack')}
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  )
}
