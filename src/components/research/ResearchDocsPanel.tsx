import { useEffect } from 'react'
import { FileText, FlaskConical, Link2 } from 'lucide-react'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { selectProjectById } from '@/store/selectors'
import { uiActions } from '@/store/uiSlice'
import { useProjectDocs } from '@/hooks/useProjectDocs'
import { matchResearchDoc, type ProjectDoc } from '@/shared/docs'
import { researchUri } from '@/shared/uri'
import { useT } from '@/i18n'
import { DocDialog, Panel } from '../ProjectDocPanels'

/**
 * Research report files (`Research/*.md`) listed beside the research tasks.
 *
 * Each row opens the report dialog through `ui.focusedResearch` so a Research
 * URI (`tiny-todo://projects/<key>/research/<file>`) restores the same open
 * report after refresh and can be copied from the link button.
 */
export function ResearchDocsPanel({ projectId }: { projectId: string }) {
  const dispatch = useAppDispatch()
  const { t } = useT()
  const project = useAppSelector((state) => selectProjectById(state, projectId))
  const { docs, suspended } = useProjectDocs(projectId)
  const focused = useAppSelector((state) => state.ui.focusedResearch)
  const files = docs?.research ?? []
  const focusedDoc = matchResearchDoc(files, focused)

  // A Research URI whose file no longer exists: say so and clear the focus.
  // Wait until docs are loaded so a cold deep link does not toast first.
  useEffect(() => {
    if (!focused || !docs || focusedDoc) return
    dispatch(uiActions.showToast({ message: t('research.fileMissing', { name: focused }) }))
    dispatch(uiActions.focusResearch(null))
  }, [dispatch, focused, focusedDoc, docs, t])

  if (suspended || files.length === 0) return null

  return (
    <Panel>
      <div className="mb-1.5 flex items-center gap-1.5">
        <FlaskConical className="size-3.5 shrink-0 text-muted" />
        <span className="text-caption font-semibold uppercase tracking-[0.06em] text-muted">
          {t('research.files', { n: files.length })}
        </span>
        <span className="ml-auto truncate text-caption text-muted">
          {t('research.filesHint')}
        </span>
      </div>
      <ul className="-mx-1.5">
        {files.map((doc) => {
          const isOpen = focusedDoc?.name === doc.name
          return (
            <ResearchDocRow
              key={doc.rel}
              doc={doc}
              project={project}
              open={isOpen}
              onOpenChange={(open) => {
                if (open) dispatch(uiActions.focusResearch(doc.name))
                else if (isOpen) dispatch(uiActions.focusResearch(null))
              }}
            />
          )
        })}
      </ul>
    </Panel>
  )
}

function ResearchDocRow({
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
  const uri = project ? researchUri(project, doc.name) : ''

  const copyUri = async () => {
    if (!uri) return
    try {
      await navigator.clipboard.writeText(uri)
      dispatch(uiActions.showToast({ message: t('research.fileUriCopied', { uri }) }))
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
          <span className="min-w-0 flex-1 truncate text-ui text-fg">{doc.heading}</span>
          <span className="shrink-0 font-mono text-caption text-muted">{doc.name}</span>
        </button>
        {uri ? (
          <button
            type="button"
            onClick={() => void copyUri()}
            title={`${t('research.copyFileUri')} · ${uri}`}
            aria-label={t('research.copyFileUri')}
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
