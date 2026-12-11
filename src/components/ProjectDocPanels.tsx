import { useEffect, useMemo, useState } from 'react'
import {
  FileText,
  FolderOpen,
  Image as ImageIcon,
  Loader2,
  Moon,
  RefreshCw,
  Sparkles,
  TriangleAlert,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { uiActions } from '@/store/uiSlice'
import { selectMcpServers, selectSkillLinksForProject } from '@/store/selectors'
import type { ProjectDoc, ProjectDocs, ProjectSnapshot } from '@/shared/docs'
import { skillById, type SkillCatalog } from '@/shared/skills'
import { repoLabel } from '@/shared/git'
import { call, isDesktop } from '@/lib/bridge'
import { setProjectSuspended } from '@/lib/projectSuspend'
import { markdown } from '@/lib/markdown'
import { projectImageUrl } from '@/lib/projectApi'
import { currentSkillCatalog, loadSkillCatalog } from '@/lib/skillCatalog'
import { useT, type MessageKey } from '@/i18n'
import { useProjectDocs, type RepoRef } from '@/hooks/useProjectDocs'
import { Button } from './ui/button'
import { Dialog, DialogContent } from './ui/dialog'

/** The scroll + column every project page shares. */
export function PageShell({
  children,
  width = 'max-w-[760px]',
}: {
  children: React.ReactNode
  width?: string
}) {
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className={cn('mx-auto w-full space-y-2.5 px-7 pb-24 pt-4', width)}>{children}</div>
    </div>
  )
}

/** A rounded card holding a page's content, matching the Overview sections. */
export function Panel({ children }: { children: React.ReactNode }) {
  return <div className="rounded-xl border border-line/80 bg-panel/50 px-3.5 py-3">{children}</div>
}

export function DocBody({ doc, limit }: { doc: ProjectDoc; limit?: number }) {
  const { t } = useT()
  const source = limit ? doc.text.slice(0, limit) : doc.text
  const html = useMemo(() => markdown.render(source), [source])
  return (
    <div className="memo-prose max-w-none">
      <div dangerouslySetInnerHTML={{ __html: html }} />
      {doc.truncated || (limit && doc.text.length > limit) ? (
        <p className="mt-2 text-[11.5px] text-muted/70">
          {t('overview.truncated', { n: Math.round(doc.bytes / 1024) })}
        </p>
      ) : null}
    </div>
  )
}

/**
 * Stage 29 — documents open in a dialog instead of unfolding inline.
 *
 * A README or a Stage note is read once and then closed; growing it inside the
 * page pushed everything below it down and made the scroll position jump.
 */
export function DocDialog({
  doc,
  title,
  open,
  onOpenChange,
  limit = 120_000,
}: {
  doc: ProjectDoc | null
  title: string
  open: boolean
  onOpenChange: (open: boolean) => void
  limit?: number
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={title}
        description={doc?.name}
        className="flex max-h-[min(86vh,820px)] w-[min(94vw,820px)] flex-col"
      >
        <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-5 pt-1">
          {doc ? <DocBody doc={doc} limit={limit} /> : null}
        </div>
      </DialogContent>
    </Dialog>
  )
}

export function StageRow({ doc, index }: { doc: ProjectDoc; index: number }) {
  const [open, setOpen] = useState(false)
  return (
    <li className="border-t border-line/60 first:border-t-0">
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex w-full items-center gap-2 px-2 py-1.5 text-left transition-colors hover:bg-hover/50"
      >
        <FileText className="size-3.5 shrink-0 text-muted/50" />
        <span className="w-6 shrink-0 text-right font-mono text-[10.5px] tabular-nums text-muted/50">
          {index + 1}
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

export function Missing({ note }: { note: MessageKey }) {
  const { t } = useT()
  return <p className="text-[12px] leading-relaxed text-muted/75">{t(note)}</p>
}

interface DocsContext {
  docs: ProjectDocs
  repo: RepoRef
}

/**
 * The folder header + the loading / empty states every document page needs.
 * `children` receives the loaded documents, so each page is just its own view.
 */
export function ProjectDocsPage({
  projectId,
  width,
  children,
}: {
  projectId: string
  width?: string
  children: (context: DocsContext) => React.ReactNode
}) {
  const { t } = useT()
  const { project, repo, docs, loading, reload, suspended } = useProjectDocs(projectId)

  if (!project) return null

  return (
    <PageShell width={width}>
      <header className="flex items-center gap-2 px-0.5 pb-1">
        <FolderOpen className="size-3.5 shrink-0 text-muted/70" />
        <span className="min-w-0 truncate font-mono text-[11.5px] text-muted" title={repo?.target}>
          {repo ? repoLabel(repo) : t('overview.noRepo')}
        </span>
        {project.key ? (
          <span className="shrink-0 rounded-full border border-line px-1.5 text-[10px] leading-[16px] text-muted/70">
            {project.key}
          </span>
        ) : null}
        <Button
          variant="ghost"
          size="icon-sm"
          title={t('overview.refresh')}
          onClick={reload}
          disabled={!repo || loading}
          className="ml-auto text-muted hover:text-fg"
        >
          {loading ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
        </Button>
      </header>

      {suspended ? (
        <SuspendedNotice projectId={projectId} since={project.suspendedAt} />
      ) : !repo ? (
        <Panel>
          <p className="text-[12px] leading-relaxed text-muted">{t('overview.noRepo')}</p>
        </Panel>
      ) : !docs ? (
        <p className="flex items-center gap-1.5 px-1 pt-1 text-[12px] text-muted">
          <Loader2 className="size-3.5 animate-spin" />
          {t('overview.loading')}
        </p>
      ) : (
        <>
          {docs.error && !docs.ok ? (
            <p className="flex items-start gap-1.5 rounded-xl border border-line/80 bg-panel/50 px-3.5 py-3 text-[12px] leading-relaxed text-muted">
              <TriangleAlert className="mt-px size-3.5 shrink-0 text-danger/70" />
              <span className="min-w-0 break-words">{docs.error}</span>
            </p>
          ) : null}
          {children({ docs, repo })}
        </>
      )}
    </PageShell>
  )
}

/**
 * Stage 28 — what a sleeping project shows instead of its folder.
 *
 * The check stopped reading README / Stage/ / Snapshot; one click wakes it and
 * the page loads as usual. Nothing was deleted, so this is reversible.
 */
function SuspendedNotice({ projectId, since }: { projectId: string; since: string | null }) {
  const { t } = useT()
  // Frozen per mount: the notice re-renders on hover/scroll, and the day count
  // must not drift under the reader.
  const [now] = useState(() => Date.now())
  const suspendedFor = since
    ? Math.max(0, Math.floor((now - Date.parse(since)) / 86_400_000))
    : 0
  return (
    <Panel>
      <div className="flex items-start gap-2.5">
        <Moon className="mt-0.5 size-4 shrink-0 text-muted/70" />
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="text-[13px] font-medium">{t('overview.suspendedTitle')}</div>
          <p className="text-[12px] leading-relaxed text-muted">
            {t('overview.suspendedBody')}
            {suspendedFor > 0 ? ` · ${suspendedFor}d` : ''}
          </p>
          <Button variant="secondary" size="sm" onClick={() => setProjectSuspended(projectId, false)}>
            {t('overview.resume')}
          </Button>
        </div>
      </div>
    </Panel>
  )
}

/** Stage notes, newest first? — no: `Stage/` order, one row per file, expandable. */
export function ProjectStagesPanel({ projectId }: { projectId: string }) {
  return (
    <ProjectDocsPage projectId={projectId}>
      {({ docs }) => (
        <Panel>
          {docs.stages.length ? (
            <ul className="-mx-1.5">
              {docs.stages.map((doc, index) => (
                <StageRow key={doc.rel} doc={doc} index={index} />
              ))}
            </ul>
          ) : (
            <Missing note="overview.stageHint" />
          )}
        </Panel>
      )}
    </ProjectDocsPage>
  )
}

/** The skills linked to this project — clicking one opens it in the browser. */
export function ProjectSkillsPanel({ projectId }: { projectId: string }) {
  const dispatch = useAppDispatch()
  const skillLinks = useAppSelector((state) => selectSkillLinksForProject(state, projectId))
  const [catalog, setCatalog] = useState<SkillCatalog>(() => currentSkillCatalog())

  useEffect(() => {
    let disposed = false
    void loadSkillCatalog().then((next) => {
      if (!disposed) setCatalog(next)
    })
    return () => {
      disposed = true
    }
  }, [])

  const skills = useMemo(
    () =>
      skillLinks
        .map((link) => ({ link, skill: skillById(catalog, link.skillId) }))
        .filter((item) => Boolean(item.skill)),
    [skillLinks, catalog],
  )

  return (
    <PageShell>
      <Panel>
        {skills.length ? (
          <ul className="space-y-0.5">
            {skills.map(({ link, skill }) => (
              <li key={link.id}>
                <button
                  type="button"
                  onClick={() => {
                    dispatch(uiActions.selectSkill(skill!.id))
                    dispatch(uiActions.setView({ kind: 'skills' }))
                  }}
                  className="flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left transition-colors hover:bg-hover"
                >
                  <Sparkles className="size-3 shrink-0 text-accent/70" />
                  <span className="min-w-0 flex-1 truncate text-[12px] text-fg/90">{skill!.name}</span>
                  {skill!.categoryLabel ? (
                    <span className="shrink-0 text-[10.5px] text-muted/60">{skill!.categoryLabel}</span>
                  ) : null}
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <Missing note="overview.noSkills" />
        )}
      </Panel>
    </PageShell>
  )
}

/** The MCP servers agents may call from this project. */
export function ProjectMcpPanel() {
  const mcpServers = useAppSelector(selectMcpServers)
  return (
    <PageShell>
      <Panel>
        {mcpServers.length ? (
          <ul className="space-y-1">
            {mcpServers.map((server) => (
              <li key={server.id} className="flex items-baseline gap-2">
                <span
                  className={cn(
                    'size-1.5 shrink-0 translate-y-[-1px] rounded-full',
                    server.enabled ? 'bg-success' : 'bg-muted/40',
                  )}
                />
                <span className="shrink-0 text-[12px] text-fg/90">{server.name}</span>
                <span className="shrink-0 rounded-full border border-line px-1.5 text-[10px] leading-[15px] text-muted/70">
                  {server.transport}
                </span>
                <span
                  className="min-w-0 flex-1 truncate font-mono text-[10.5px] text-muted/60"
                  title={server.endpoint}
                >
                  {server.endpoint}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <Missing note="overview.noMcp" />
        )}
      </Panel>
    </PageShell>
  )
}

/** A snapshot's bytes is the whole tile: one fetch per image, then resized by CSS. */
function useSnapshotImage(repo: RepoRef, rel: string) {
  const [state, setState] = useState<{ src: string | null; failed: boolean }>({ src: null, failed: false })

  useEffect(() => {
    let live = true
    // The fetch (and the "no image yet" reset) runs as an async step, not
    // during the render pass that scheduled it.
    void (async () => {
      if (!isDesktop) {
        // 网页端：图片经 /api 直读本机（Tailscale 直连 dev server）。
        setState({ src: projectImageUrl(repo, rel), failed: false })
        return
      }
      setState({ src: null, failed: false })
      try {
        const result = await call<{ ok: boolean; dataUrl?: string }>('project:image', { repo, rel })
        if (!live) return
        if (result.ok && result.dataUrl) setState({ src: result.dataUrl, failed: false })
        else setState({ src: null, failed: true })
      } catch {
        if (live) setState({ src: null, failed: true })
      }
    })()
    return () => {
      live = false
    }
  }, [repo, rel])

  return state
}

function SnapshotTile({
  repo,
  shot,
  onOpen,
}: {
  repo: RepoRef
  shot: ProjectSnapshot
  onOpen: (src: string) => void
}) {
  const { src, failed } = useSnapshotImage(repo, shot.rel)

  return (
    <figure className="group min-w-0 overflow-hidden rounded-lg border border-line/70 bg-bg/40">
      <button
        type="button"
        disabled={!src}
        onClick={() => src && onOpen(src)}
        title={src ? shot.rel : undefined}
        className={cn(
          'flex aspect-[4/3] w-full items-center justify-center overflow-hidden bg-hover/40 transition-colors',
          src && 'cursor-zoom-in hover:bg-hover/70',
        )}
      >
        {src ? (
          <img
            src={src}
            alt={shot.name}
            className="h-full w-full object-contain transition-transform duration-300 group-hover:scale-[1.03]"
          />
        ) : failed ? (
          <TriangleAlert className="size-4 text-danger/70" />
        ) : (
          <Loader2 className="size-4 animate-spin text-muted/60" />
        )}
      </button>
      <figcaption className="truncate px-2 py-1 font-mono text-[10.5px] text-muted/70" title={shot.rel}>
        {shot.name}
      </figcaption>
    </figure>
  )
}

/** Full-size look at one snapshot — the tile is a crop box, this is the image. */
function SnapshotLightbox({ shot, src, onClose }: { shot: ProjectSnapshot; src: string; onClose: () => void }) {
  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent
        showClose={false}
        description={shot.name}
        className="w-[min(94vw,1180px)] border-line/60 bg-panel p-0"
      >
        <figure className="flex max-h-[86vh] flex-col">
          <div className="flex min-h-0 items-center justify-center overflow-auto bg-bg/60 p-2">
            <img src={src} alt={shot.name} className="max-h-[80vh] w-auto max-w-full object-contain" />
          </div>
          <figcaption className="flex items-center gap-2 border-t border-line/60 px-3 py-1.5 font-mono text-[11px] text-muted/70">
            <ImageIcon className="size-3 shrink-0 text-accent/70" />
            <span className="min-w-0 flex-1 truncate" title={shot.rel}>
              {shot.rel}
            </span>
            <span className="shrink-0 tabular-nums">{Math.max(1, Math.round(shot.bytes / 1024))} KB</span>
          </figcaption>
        </figure>
      </DialogContent>
    </Dialog>
  )
}

/**
 * Screenshots in the project's `Snapshot/` folder. The grid reflows with the
 * window (`auto-fill`), each image is `object-contain` inside its tile so a
 * tall screenshot is never cropped, and a click opens it full size.
 */
export function ProjectSnapshotsPanel({ projectId }: { projectId: string }) {
  const [zoom, setZoom] = useState<{ shot: ProjectSnapshot; src: string } | null>(null)

  return (
    <ProjectDocsPage projectId={projectId} width="max-w-[980px]">
      {({ docs, repo }) =>
        docs.snapshots.length ? (
          <>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-2">
              {docs.snapshots.map((shot) => (
                <SnapshotTile
                  key={shot.rel}
                  repo={repo}
                  shot={shot}
                  onOpen={(src) => setZoom({ shot, src })}
                />
              ))}
            </div>
            {zoom ? (
              <SnapshotLightbox shot={zoom.shot} src={zoom.src} onClose={() => setZoom(null)} />
            ) : null}
          </>
        ) : (
          <Panel>
            <Missing note="overview.snapshotHint" />
          </Panel>
        )
      }
    </ProjectDocsPage>
  )
}
