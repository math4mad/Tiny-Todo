import { useEffect, useState } from 'react'
import { ArrowDown, ArrowUp, ChevronDown, ChevronUp, FileText, Link2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { selectProjectById } from '@/store/selectors'
import { uiActions } from '@/store/uiSlice'
import { matchStageDoc, type ProjectDoc, type ProjectDocs } from '@/shared/docs'
import { stageUri } from '@/shared/uri'
import {
  STAGE_VISIBLE_LIMIT,
  stageOrdinal,
  visibleStages,
  type StageSortMode,
} from '@/lib/stageList'
import { useT } from '@/i18n'
import { DocDialog, Missing, Panel, ProjectDocsPage } from './ProjectDocPanels'

/** P1 / Stage 85 — one Stage/ note row: ordinal, copyable URI and open dialog. */
export function StageRow({
  doc,
  project,
  open,
  onOpenChange,
}: {
  doc: ProjectDoc
  project: { id: string; key?: string | null } | null
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const dispatch = useAppDispatch()
  const { t } = useT()
  const ordinal = stageOrdinal(doc.name)
  const uri = project ? stageUri(project, doc.name) : ''

  const copyUri = async () => {
    if (!uri) return
    try {
      await navigator.clipboard.writeText(uri)
      dispatch(uiActions.showToast({ message: t('overview.stageUriCopied', { uri }) }))
    } catch {
      dispatch(uiActions.showToast({ message: uri }))
    }
  }

  return (
    <li className="border-t border-line/60 first:border-t-0">
      <div className="flex items-center">
        <button
          type="button"
          onClick={() => onOpenChange(true)}
          className="flex min-w-0 flex-1 items-center gap-2 px-2 py-1.5 text-left transition-colors hover:bg-hover/50"
        >
          <FileText className="size-3.5 shrink-0 text-muted" />
          <span className="w-6 shrink-0 text-right font-mono text-caption tabular-nums text-muted">
            {ordinal ?? '—'}
          </span>
          <span className="min-w-0 flex-1 truncate text-ui text-fg">{doc.heading}</span>
          <span className="shrink-0 font-mono text-caption text-muted">{doc.name}</span>
        </button>
        {uri ? (
          <button
            type="button"
            onClick={() => void copyUri()}
            title={`${t('overview.copyStageUri')} · ${uri}`}
            aria-label={t('overview.copyStageUri')}
            className="mr-1 grid size-6 shrink-0 place-items-center rounded text-muted transition-colors hover:bg-hover hover:text-fg"
          >
            <Link2 className="size-3" />
          </button>
        ) : null}
      </div>
      <DocDialog
        doc={doc}
        title={doc.heading || doc.name}
        open={open}
        onOpenChange={onOpenChange}
        limit={200_000}
      />
    </li>
  )
}

function StageList({
  project,
  docs,
}: {
  project: { id: string; key?: string | null } | null
  docs: ProjectDocs
}) {
  const dispatch = useAppDispatch()
  const { t } = useT()
  const [sort, setSort] = useState<StageSortMode>('newest')
  const [expanded, setExpanded] = useState(false)
  const focused = useAppSelector((state) => state.ui.focusedStage)
  const focusedDoc = matchStageDoc(docs.stages, focused)

  // A stage URI whose file no longer exists: say so and fall back to the tab.
  useEffect(() => {
    if (!focused || focusedDoc) return
    dispatch(uiActions.showToast({ message: t('overview.stageMissing', { name: focused }) }))
    dispatch(uiActions.focusStage(null))
  }, [dispatch, focused, focusedDoc, t])

  const { visible, hidden } = visibleStages(docs.stages, { sort, expanded })
  const foldable = docs.stages.length > STAGE_VISIBLE_LIMIT
  return (
    <Panel>
      {docs.stages.length ? (
        <>
          <div className="mb-1.5 flex items-center justify-between gap-2 px-0.5">
            <span className="text-caption font-semibold uppercase tracking-[0.06em] text-muted">
              {t('overview.stages', { n: docs.stages.length })}
            </span>
            <div
              role="group"
              aria-label={t('overview.stagesSort')}
              title={t('overview.stagesSort')}
              className="flex items-center rounded-md border border-line/70 p-0.5"
            >
              {(['newest', 'oldest'] as const).map((mode) => {
                const Icon = mode === 'newest' ? ArrowDown : ArrowUp
                const active = sort === mode
                return (
                  <button
                    key={mode}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setSort(mode)}
                    className={cn(
                      'flex items-center gap-1 rounded px-1.5 py-0.5 text-caption transition-colors',
                      active ? 'bg-accent-soft text-accent' : 'text-muted hover:text-fg',
                    )}
                  >
                    <Icon className="size-2.5" />
                    {t(mode === 'newest' ? 'overview.stagesNewest' : 'overview.stagesOldest')}
                  </button>
                )
              })}
            </div>
          </div>
          <ul className="-mx-1.5">
            {visible.map((doc) => {
              const isOpen = focusedDoc?.name === doc.name
              return (
                <StageRow
                  key={doc.rel}
                  doc={doc}
                  project={project}
                  open={isOpen}
                  onOpenChange={(open) => {
                    if (open) dispatch(uiActions.focusStage(doc.name))
                    else if (isOpen) dispatch(uiActions.focusStage(null))
                  }}
                />
              )
            })}
          </ul>
          {foldable ? (
            <button
              type="button"
              onClick={() => setExpanded((value) => !value)}
              className="mt-1 flex w-full items-center justify-center gap-1 border-t border-line/60 px-2 py-1.5 text-caption text-muted transition-colors hover:bg-hover/50 hover:text-fg"
            >
              {expanded ? (
                <>
                  <ChevronUp className="size-3" />
                  {t('overview.stagesShowLess', { n: STAGE_VISIBLE_LIMIT })}
                </>
              ) : (
                <>
                  <ChevronDown className="size-3" />
                  {t('overview.stagesShowMore', { n: hidden })}
                </>
              )}
            </button>
          ) : null}
        </>
      ) : (
        <Missing note="overview.stageHint" />
      )}
    </Panel>
  )
}

/** Stage notes with a time sort toggle; latest 10 expanded, the rest folded. */
export function ProjectStagesPanel({ projectId }: { projectId: string }) {
  const project = useAppSelector((state) => selectProjectById(state, projectId))
  return (
    <ProjectDocsPage projectId={projectId}>
      {({ docs }) => <StageList project={project} docs={docs} />}
    </ProjectDocsPage>
  )
}
