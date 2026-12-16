import { useState } from 'react'
import { ArrowDown, ArrowUp, ChevronDown, ChevronUp, FileText } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { ProjectDoc } from '@/shared/docs'
import {
  STAGE_VISIBLE_LIMIT,
  stageOrdinal,
  visibleStages,
  type StageSortMode,
} from '@/lib/stageList'
import { useT } from '@/i18n'
import { DocDialog, Missing, Panel, ProjectDocsPage } from './ProjectDocPanels'

/** P1 — one Stage/ note row; the leading number is the stage ordinal. */
export function StageRow({ doc }: { doc: ProjectDoc }) {
  const [open, setOpen] = useState(false)
  const ordinal = stageOrdinal(doc.name)
  return (
    <li className="border-t border-line/60 first:border-t-0">
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex w-full items-center gap-2 px-2 py-1.5 text-left transition-colors hover:bg-hover/50"
      >
        <FileText className="size-3.5 shrink-0 text-muted/50" />
        <span className="w-6 shrink-0 text-right font-mono text-[10.5px] tabular-nums text-muted/50">
          {ordinal ?? '—'}
        </span>
        <span className="min-w-0 flex-1 truncate text-[12.5px] text-fg/90">{doc.heading}</span>
        <span className="shrink-0 font-mono text-[10.5px] text-muted/60">{doc.name}</span>
      </button>
      <DocDialog
        doc={doc}
        title={doc.heading || doc.name}
        open={open}
        onOpenChange={setOpen}
        limit={200_000}
      />
    </li>
  )
}

/** Stage notes with a time sort toggle; latest 10 expanded, the rest folded. */
export function ProjectStagesPanel({ projectId }: { projectId: string }) {
  const { t } = useT()
  const [sort, setSort] = useState<StageSortMode>('newest')
  const [expanded, setExpanded] = useState(false)

  return (
    <ProjectDocsPage projectId={projectId}>
      {({ docs }) => {
        const { visible, hidden } = visibleStages(docs.stages, { sort, expanded })
        const foldable = docs.stages.length > STAGE_VISIBLE_LIMIT
        return (
          <Panel>
            {docs.stages.length ? (
              <>
                <div className="mb-1.5 flex items-center justify-between gap-2 px-0.5">
                  <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted">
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
                            'flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] transition-colors',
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
                  {visible.map((doc) => (
                    <StageRow key={doc.rel} doc={doc} />
                  ))}
                </ul>
                {foldable ? (
                  <button
                    type="button"
                    onClick={() => setExpanded((value) => !value)}
                    className="mt-1 flex w-full items-center justify-center gap-1 border-t border-line/60 px-2 py-1.5 text-[11px] text-muted transition-colors hover:bg-hover/50 hover:text-fg"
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
      }}
    </ProjectDocsPage>
  )
}
