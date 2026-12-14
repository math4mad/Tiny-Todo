import { useState } from 'react'
import { AlertTriangle, Check, FlaskConical, GitBranch, RotateCcw, Terminal } from 'lucide-react'
import { cn } from '@/lib/utils'
import { SECTION_LABEL } from '@/lib/styles'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { entitiesActions } from '@/store/librarySlice'
import { selectLatestRunByTask } from '@/store/selectors'
import { hasRunEvidence, type Task } from '@/shared/types'
import { splitAcceptance } from '@/shared/review'
import { formatDateTime } from '@/shared/dates'
import { useT } from '@/i18n'
import { Button } from '../ui/button'

const SOURCE_LABEL = {
  agent: 'review.source.agent',
  manual: 'review.source.manual',
  git: 'review.source.git',
} as const

/**
 * Stage 53 — 待验收面板。
 *
 * 顺序刻意是「证据 → 验收标准 → 判定」：先看这次运行到底跑了什么、退出码和测试
 * 结果，再决定通过还是退回。没有证据时直说没有，而不是让人去读 agent 的自述。
 * 退回必须写原因，原因会跟着下一次派单回到 agent 手上。
 */
export function ReviewPanel({ task, onViewDiff }: { task: Task; onViewDiff?: () => void }) {
  const dispatch = useAppDispatch()
  const { t, tn, lang } = useT()
  const latestRuns = useAppSelector(selectLatestRunByTask)
  const run = latestRuns.get(task.id) ?? null
  const verification = run?.verification ?? null
  const evidence = hasRunEvidence(run)
  const acceptance = splitAcceptance(task.checklist)
  const [backOpen, setBackOpen] = useState(false)
  const [reason, setReason] = useState('')

  const accept = () => dispatch(entitiesActions.taskReviewResolved({ id: task.id, accept: true }))
  const sendBack = () => {
    const note = reason.trim()
    if (!note) return
    dispatch(entitiesActions.taskReviewResolved({ id: task.id, accept: false, reason: note }))
  }

  return (
    <div className="mt-3 rounded-xl border border-warning/40 bg-warning/10 px-3 py-2">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="text-[12px] font-medium text-warning">{t('detail.reviewTitle')}</div>
          <div className="mt-0.5 text-[11px] leading-relaxed text-muted">{t('detail.reviewBody')}</div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <Button size="sm" variant="ghost" onClick={onViewDiff}>
            {t('diff.open')}
          </Button>
          <Button size="sm" onClick={accept}>
            {t('task.reviewAccept')}
          </Button>
          <Button size="sm" variant="secondary" onClick={() => setBackOpen((open) => !open)}>
            <RotateCcw className="size-3.5" /> {t('task.reviewBack')}
          </Button>
        </div>
      </div>

      {task.checklist.length > 0 ? (
        <div className="mt-2 rounded-lg bg-panel/55 px-2 py-1.5">
          <div className={cn('flex items-center justify-between', SECTION_LABEL)}>
            <span>{t('review.acceptance')}</span>
            <span
              className={cn(
                'tabular-nums tracking-normal',
                acceptance.unmetRequired > 0 ? 'text-danger' : 'text-muted/80',
              )}
            >
              {acceptance.metRequired}/{acceptance.required.length}
            </span>
          </div>
          {acceptance.required.length === 0 ? (
            <div className="mt-1 text-[11px] text-muted/75">{t('review.noRequired')}</div>
          ) : (
            <ul className="mt-1 space-y-0.5">
              {acceptance.required.map((item) => (
                <li key={item.id} className="flex items-center gap-1.5 text-[11.5px]">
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
            <div className="mt-1 text-[11px] text-danger">
              {tn('review.unmet', acceptance.unmetRequired)}
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="mt-2 rounded-lg bg-panel/55 px-2 py-1.5">
        <div className={cn('flex items-center justify-between', SECTION_LABEL)}>
          <span>{t('review.evidence')}</span>
          {verification ? (
            <span className="tracking-normal text-muted/70">
              {t(SOURCE_LABEL[verification.source])}
              {verification.recordedAt
                ? ` · ${formatDateTime(verification.recordedAt, lang)}`
                : ''}
            </span>
          ) : null}
        </div>
        {!evidence || !verification ? (
          <div className="mt-1 text-[11px] leading-relaxed text-muted/75">{t('review.noEvidence')}</div>
        ) : (
          <div className="mt-1 space-y-1 font-mono text-[11px] leading-snug">
            {verification.commands.map((item, index) => (
              <div key={`${item.command}-${index}`} className="flex items-start gap-1.5">
                <Terminal className="mt-[2px] size-3 shrink-0 text-muted/70" />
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
                <FlaskConical className="mt-[2px] size-3 shrink-0 text-muted/70" />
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
                <GitBranch className="mt-[2px] size-3 shrink-0 text-muted/70" />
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
        )}
      </div>

      {task.reviewNote ? (
        <div className="mt-2 rounded-lg bg-panel/55 px-2 py-1.5 text-[11px] leading-relaxed">
          <span className="text-muted/80">{t('review.lastRejection')}</span>
          <span className="text-fg">{task.reviewNote}</span>
        </div>
      ) : null}

      {backOpen ? (
        <div className="mt-2">
          <textarea
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            rows={2}
            autoFocus
            placeholder={t('review.reasonPlaceholder')}
            className="w-full resize-none rounded-md border border-line bg-panel px-2 py-1.5 text-[12px] leading-relaxed outline-none transition-colors placeholder:text-muted/55 focus:border-accent/40"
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
