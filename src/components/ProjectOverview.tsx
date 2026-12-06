import { useState } from 'react'
import { ChevronDown, ChevronRight, FileText } from 'lucide-react'
import type { ProjectDoc } from '@/shared/docs'
import { useT, type MessageKey } from '@/i18n'
import { ProjectDocsPage, DocBody, Missing } from './ProjectDocPanels'

/** `<details>` without the browser chrome — keeps the scroll position stable. */
function Section({
  icon: Icon,
  title,
  meta,
  open,
  onToggle,
  children,
}: {
  icon: typeof FileText
  title: string
  meta?: string
  open: boolean
  onToggle: () => void
  children: React.ReactNode
}) {
  return (
    <section className="overflow-hidden rounded-xl border border-line/80 bg-panel/50">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex h-10 w-full items-center gap-2 px-3.5 text-left transition-colors hover:bg-hover/50"
      >
        {open ? (
          <ChevronDown className="size-3.5 shrink-0 text-muted/70" />
        ) : (
          <ChevronRight className="size-3.5 shrink-0 text-muted/70" />
        )}
        <Icon className="size-3.5 shrink-0 text-accent/80" />
        <span className="text-[12px] font-semibold uppercase tracking-[0.06em] text-muted">{title}</span>
        {meta ? <span className="min-w-0 truncate text-[11.5px] text-muted/60">{meta}</span> : null}
      </button>
      {open ? <div className="border-t border-line/70 px-3.5 py-3">{children}</div> : null}
    </section>
  )
}

function DocSection({
  doc,
  title,
  hint,
  icon = FileText,
}: {
  doc: ProjectDoc | null
  title: string
  hint: MessageKey
  icon?: typeof FileText
}) {
  const [open, setOpen] = useState(true)
  return (
    <Section icon={icon} title={title} meta={doc?.name} open={open} onToggle={() => setOpen((value) => !value)}>
      {doc ? <DocBody doc={doc} limit={20_000} /> : <Missing note={hint} />}
    </Section>
  )
}

/**
 * Stage 15 / 16 — the project page's front door.
 *
 * A project is a folder with a story: README, AGENTS.md, the `Stage/` notes it
 * was built from, its screenshots, and the skills / MCP servers its agents use.
 * The story stays here; the parts you go *into* (Stage notes, screenshots,
 * skills, MCP servers) are their own tabs, so none of them has to be a
 * collapsed accordion at the bottom of a long scroll.
 */
export function ProjectOverview({ projectId }: { projectId: string }) {
  const { t } = useT()
  return (
    <ProjectDocsPage projectId={projectId}>
      {({ docs }) => (
        <>
          <DocSection doc={docs.readme} title={t('overview.readme')} hint="overview.readmeHint" />
          <DocSection doc={docs.agents} title={t('overview.agents')} hint="overview.agentsHint" />
        </>
      )}
    </ProjectDocsPage>
  )
}
