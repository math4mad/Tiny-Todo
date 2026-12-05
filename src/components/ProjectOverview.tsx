import { useEffect, useMemo, useState } from 'react'
import {
  ChevronDown,
  ChevronRight,
  FileText,
  FolderOpen,
  Image as ImageIcon,
  Loader2,
  Plug,
  RefreshCw,
  Sparkles,
  TriangleAlert,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { uiActions } from '@/store/uiSlice'
import {
  selectMcpServers,
  selectProjectById,
  selectSkillLinksForProject,
} from '@/store/selectors'
import type { ProjectDoc, ProjectDocs, ProjectSnapshot } from '@/shared/docs'
import { skillById, type SkillCatalog } from '@/shared/skills'
import { repoLabel } from '@/shared/git'
import { call, isDesktop } from '@/lib/bridge'
import { markdown } from '@/lib/markdown'
import { currentSkillCatalog, loadSkillCatalog } from '@/lib/skillCatalog'
import { useT, type MessageKey } from '@/i18n'
import { Button } from './ui/button'

const EMPTY_DOCS: ProjectDocs = {
  ok: false,
  readme: null,
  agents: null,
  stages: [],
  snapshots: [],
  hasStageDir: false,
  hasSnapshotDir: false,
}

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

/** One markdown document, rendered with the same renderer as memos. */
function DocBody({ doc, limit }: { doc: ProjectDoc; limit?: number }) {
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

function StageRow({ doc, index }: { doc: ProjectDoc; index: number }) {
  const [open, setOpen] = useState(false)
  return (
    <li className="border-t border-line/60 first:border-t-0">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="flex w-full items-center gap-2 px-2 py-1.5 text-left transition-colors hover:bg-hover/50"
      >
        {open ? (
          <ChevronDown className="size-3.5 shrink-0 text-muted/60" />
        ) : (
          <ChevronRight className="size-3.5 shrink-0 text-muted/60" />
        )}
        <span className="w-6 shrink-0 text-right font-mono text-[10.5px] tabular-nums text-muted/50">
          {index + 1}
        </span>
        <span className="min-w-0 flex-1 truncate text-[12.5px] text-fg/90">{doc.heading}</span>
        <span className="shrink-0 font-mono text-[10.5px] text-muted/60">{doc.name}</span>
      </button>
      {open ? (
        <div className="px-3 pb-3 pl-12">
          <DocBody doc={doc} limit={40_000} />
        </div>
      ) : null}
    </li>
  )
}

/** A snapshot is loaded only once its row is drawn — the bytes cross the bridge. */
function SnapshotTile({ repo, shot }: { repo: { kind: 'local' | 'remote'; target: string }; shot: ProjectSnapshot }) {
  const [src, setSrc] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (!isDesktop) return
    let live = true
    void call<{ ok: boolean; dataUrl?: string }>('project:image', { repo, rel: shot.rel })
      .then((result) => {
        if (!live) return
        if (result.ok && result.dataUrl) setSrc(result.dataUrl)
        else setFailed(true)
      })
      .catch(() => {
        if (live) setFailed(true)
      })
    return () => {
      live = false
    }
  }, [repo, shot.rel])

  return (
    <figure className="overflow-hidden rounded-lg border border-line/70 bg-bg/40">
      <div className="flex aspect-[4/3] items-center justify-center bg-hover/40">
        {src ? (
          <img src={src} alt={shot.name} className="h-full w-full object-cover" />
        ) : failed ? (
          <TriangleAlert className="size-4 text-danger/70" />
        ) : (
          <Loader2 className="size-4 animate-spin text-muted/60" />
        )}
      </div>
      <figcaption className="truncate px-2 py-1 font-mono text-[10.5px] text-muted/70" title={shot.rel}>
        {shot.name}
      </figcaption>
    </figure>
  )
}

function Missing({ note }: { note: MessageKey }) {
  const { t } = useT()
  return <p className="text-[12px] leading-relaxed text-muted/75">{t(note)}</p>
}

/**
 * Stage 15 — the project page's front door.
 *
 * A project is a folder with a story: README, AGENTS.md, the `Stage/` notes it
 * was built from, its screenshots, and the skills / MCP servers its agents use.
 * The page reads all of that (through the backend) so reviewing a project does
 * not mean leaving the app; Board and Git keep their own tabs.
 */
export function ProjectOverview({ projectId }: { projectId: string }) {
  const dispatch = useAppDispatch()
  const { t } = useT()
  const project = useAppSelector((state) => selectProjectById(state, projectId))
  const repo = project?.repo ?? null
  const skillLinks = useAppSelector((state) => selectSkillLinksForProject(state, projectId))
  const mcpServers = useAppSelector(selectMcpServers)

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

  const key = repo ? `${repo.kind}:${repo.target}` : ''
  const [loaded, setLoaded] = useState<{ key: string; docs: ProjectDocs } | null>(null)
  const [loading, setLoading] = useState(false)
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({
    readme: true,
    agents: false,
    stages: true,
    skills: false,
    mcp: false,
    snapshots: true,
  })

  const load = useMemo(
    () => async (ref: { kind: 'local' | 'remote'; target: string }) => {
      if (!isDesktop) {
        setLoaded({
          key: `${ref.kind}:${ref.target}`,
          docs: { ...EMPTY_DOCS, error: t('git.needDesktop') },
        })
        return
      }
      setLoading(true)
      try {
        const docs = await call<ProjectDocs>('project:docs', { repo: ref })
        setLoaded({ key: `${ref.kind}:${ref.target}`, docs })
      } catch (error) {
        setLoaded({
          key: `${ref.kind}:${ref.target}`,
          docs: { ...EMPTY_DOCS, error: error instanceof Error ? error.message : String(error) },
        })
      } finally {
        setLoading(false)
      }
    },
    [t],
  )

  useEffect(() => {
    if (!repo) return
    void load(repo)
  }, [repo, load])

  const docs = loaded && loaded.key === key ? loaded.docs : null
  const toggle = (id: string) => setOpenSections((value) => ({ ...value, [id]: !value[id] }))

  const skills = useMemo(
    () =>
      skillLinks
        .map((link) => ({ link, skill: skillById(catalog, link.skillId) }))
        .filter((item) => Boolean(item.skill)),
    [skillLinks, catalog],
  )

  if (!project) return null

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-[760px] space-y-2.5 px-7 pb-24 pt-4">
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
            onClick={() => repo && void load(repo)}
            disabled={!repo || loading}
            className="ml-auto text-muted hover:text-fg"
          >
            {loading ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
          </Button>
        </header>

        {!repo ? (
          <p className="rounded-xl border border-line/80 bg-panel/50 px-3.5 py-3 text-[12px] leading-relaxed text-muted">
            {t('overview.noRepo')}
          </p>
        ) : !docs ? (
          <p className="flex items-center gap-1.5 px-1 text-[12px] text-muted">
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

            <Section
              icon={FileText}
              title={t('overview.readme')}
              meta={docs.readme?.name}
              open={openSections.readme}
              onToggle={() => toggle('readme')}
            >
              {docs.readme ? <DocBody doc={docs.readme} limit={20_000} /> : <Missing note="overview.readmeHint" />}
            </Section>

            <Section
              icon={FileText}
              title={t('overview.agents')}
              meta={docs.agents?.name}
              open={openSections.agents}
              onToggle={() => toggle('agents')}
            >
              {docs.agents ? <DocBody doc={docs.agents} limit={20_000} /> : <Missing note="overview.agentsHint" />}
            </Section>

            <Section
              icon={FileText}
              title={t('overview.stages', { n: docs.stages.length })}
              meta={docs.hasStageDir ? 'Stage/' : undefined}
              open={openSections.stages}
              onToggle={() => toggle('stages')}
            >
              {docs.stages.length ? (
                <ul className="-mx-1.5">
                  {docs.stages.map((doc, index) => (
                    <StageRow key={doc.rel} doc={doc} index={index} />
                  ))}
                </ul>
              ) : (
                <Missing note="overview.stageHint" />
              )}
            </Section>

            <Section
              icon={Sparkles}
              title={t('overview.skills', { n: skills.length })}
              open={openSections.skills}
              onToggle={() => toggle('skills')}
            >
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
            </Section>

            <Section
              icon={Plug}
              title={t('overview.mcp', { n: mcpServers.length })}
              open={openSections.mcp}
              onToggle={() => toggle('mcp')}
            >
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
                      <span className="min-w-0 flex-1 truncate font-mono text-[10.5px] text-muted/60" title={server.endpoint}>
                        {server.endpoint}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <Missing note="overview.noMcp" />
              )}
            </Section>

            <Section
              icon={ImageIcon}
              title={t('overview.snapshots', { n: docs.snapshots.length })}
              open={openSections.snapshots}
              onToggle={() => toggle('snapshots')}
            >
              {docs.snapshots.length ? (
                <div className="grid grid-cols-3 gap-2">
                  {docs.snapshots.map((shot) => (
                    <SnapshotTile key={shot.rel} repo={repo} shot={shot} />
                  ))}
                </div>
              ) : (
                <Missing note="overview.snapshotHint" />
              )}
            </Section>
          </>
        )}
      </div>
    </div>
  )
}
