import { useState } from 'react'
import { FileText } from 'lucide-react'
import type { ProjectDoc } from '@/shared/docs'
import { useT, type MessageKey } from '@/i18n'
import { ProjectDocsPage, DocDialog, Missing } from './ProjectDocPanels'

/**
 * Stage 15 / 16 / 29 — the project page's front door.
 *
 * A project is a folder with a story: README, AGENTS.md, the `Stage/` notes it
 * was built from, its screenshots, and the skills / MCP servers its agents use.
 *
 * Stage 29: the documents themselves open in a dialog — a card says *what* is
 * there (title, file name, size), clicking it reads the document, and closing
 * it puts you back exactly where you were. Rendering the README inline pushed
 * the rest of the page down by a screen.
 */
function DocCard({
  doc,
  title,
  hint,
  icon: Icon = FileText,
}: {
  doc: ProjectDoc | null
  title: string
  hint: MessageKey
  icon?: typeof FileText
}) {
  const { t } = useT()
  const [open, setOpen] = useState(false)

  if (!doc) {
    return (
      <div className="rounded-xl border border-line/80 bg-panel/50 px-3.5 py-3">
        <div className="mb-1 flex items-center gap-2">
          <Icon className="size-3.5 shrink-0 text-muted/70" />
          <span className="text-[12px] font-semibold uppercase tracking-[0.06em] text-muted">{title}</span>
        </div>
        <Missing note={hint} />
      </div>
    )
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex w-full items-center gap-2.5 rounded-xl border border-line/80 bg-panel/50 px-3.5 py-3 text-left transition-colors hover:bg-hover/60"
      >
        <Icon className="size-4 shrink-0 text-accent/80" />
        <span className="min-w-0 flex-1">
          <span className="block text-[12px] font-semibold uppercase tracking-[0.06em] text-muted">
            {title}
          </span>
          <span className="block truncate text-[12.5px] text-fg/90">{doc.heading}</span>
        </span>
        <span className="shrink-0 font-mono text-[10.5px] text-muted/60">
          {doc.name} · {Math.max(1, Math.round(doc.bytes / 1024))} KB
        </span>
        <span className="shrink-0 text-[10.5px] text-muted/60">{t('overview.openDoc')}</span>
      </button>
      <DocDialog doc={doc} title={title} open={open} onOpenChange={setOpen} limit={200_000} />
    </>
  )
}

export function ProjectOverview({ projectId }: { projectId: string }) {
  const { t } = useT()
  return (
    <ProjectDocsPage projectId={projectId}>
      {({ docs }) => (
        <>
          <DocCard doc={docs.readme} title={t('overview.readme')} hint="overview.readmeHint" />
          <DocCard doc={docs.agents} title={t('overview.agents')} hint="overview.agentsHint" />
        </>
      )}
    </ProjectDocsPage>
  )
}
