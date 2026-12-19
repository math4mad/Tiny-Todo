// Stage 78 — M1/M2 task detail wrapper: a collapsible readiness pack + delta.
import { useEffect, useMemo, useState } from 'react'
import { ChevronDown, PackageCheck } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { selectLibrary } from '@/store/selectors'
import { isDesktop } from '@/lib/bridge'
import { seatPolicies } from '@/lib/seats'
import { navigateTodoLink } from '@/lib/todoLinks'
import { projectPolicyFor } from '@/shared/projectPolicy'
import { buildTaskPack } from '@/shared/readiness'
import type { Task } from '@/shared/types'
import { useT } from '@/i18n'
import { TaskPackView } from '../readiness/TaskPackView'
import { DeltaBadge } from '../readiness/DeltaChanges'

const GRADE_TONE = {
  complete: 'bg-accent-soft text-accent',
  'mostly-complete': 'bg-warning/15 text-warning',
  'needs-rework': 'bg-danger/10 text-danger',
  'needs-human': 'bg-hover text-muted',
} as const

export function ReadinessPanel({
  task,
  onViewDiff,
}: {
  task: Task
  onViewDiff?: () => void
}) {
  const { t } = useT()
  const dispatch = useAppDispatch()
  const library = useAppSelector(selectLibrary)
  const [open, setOpen] = useState(false)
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

  const pack = useMemo(
    () =>
      task.projectId
        ? buildTaskPack(library, task.id, { requireEvidence })
        : null,
    [library, task.id, task.projectId, requireEvidence],
  )

  if (!pack) return null

  const openLink = (uri: string) => {
    navigateTodoLink(uri, {
      dispatch,
      projects: library.projects,
      memos: library.memos,
      tasks: library.tasks,
      proposals: library.proposals,
    })
  }
  const decisionText = pack.decisionKind
    ? t(
        pack.decisionKind === 'review'
          ? 'readiness.decision.review'
          : 'readiness.decision.runFailed',
      )
    : t('readiness.decision.none')

  return (
    <div className="mt-3 rounded-xl border border-line/80 bg-panel/50 px-3 py-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <PackageCheck className="size-3.5 shrink-0 text-muted" />
        <span className="text-meta font-medium text-soft">{t('readiness.title')}</span>
        {pack.grade ? (
          <span
            className={cn(
              'rounded px-1.5 py-px text-caption font-medium',
              GRADE_TONE[pack.grade],
            )}
          >
            {t(`review.grade.${pack.grade}`)}
          </span>
        ) : null}
        <DeltaBadge delta={pack.delta} />
        <button
          type="button"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          className="ml-auto inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-caption text-muted transition-colors hover:bg-hover hover:text-fg"
        >
          {open ? t('readiness.close') : t('readiness.open')}
          <ChevronDown
            className={cn('size-3.5 transition-transform', open && 'rotate-180')}
          />
        </button>
      </div>
      {!open ? (
        <p className="mt-1 text-caption leading-relaxed text-muted">{decisionText}</p>
      ) : (
        <TaskPackView pack={pack} onOpenDiff={onViewDiff} onOpenLink={openLink} />
      )}
    </div>
  )
}
