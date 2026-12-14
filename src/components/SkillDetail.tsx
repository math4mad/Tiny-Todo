import { useEffect, useMemo, useState } from 'react'
import {
  Check,
  ChevronRight,
  Copy,
  FolderOpen,
  Link2,
  Plus,
  X,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { entitiesActions } from '@/store/librarySlice'
import { uiActions } from '@/store/uiSlice'
import { selectLanguage, selectProjects, selectSkillLinksForSkill } from '@/store/selectors'
import { skillUri, type SkillEntry } from '@/shared/skills'
import { formatDay } from '@/shared/dates'
import { markdown } from '@/lib/markdown'
import { useMarkdownSettings } from '@/lib/markdown/features'
import { makeSkillLink } from '@/lib/skills'
import { loadSkillDoc, type SkillDoc } from '@/lib/skillCatalog'
import { isDesktop, call } from '@/lib/bridge'
import { translate, useT } from '@/i18n'
import { Button } from './ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from './ui/dropdown-menu'

function copy(text: string) {
  void navigator.clipboard?.writeText(text).catch(() => {})
}

function Bytes({ value, lang }: { value: number; lang: 'en' | 'zh' }) {
  const kb = value / 1024
  const label = kb >= 1024 ? `${(kb / 1024).toFixed(1)} MB` : `${Math.max(0.1, kb).toFixed(1)} KB`
  return <span title={`${value} bytes`}>{lang === 'zh' ? `约 ${label}` : `~${label}`}</span>
}

/** Right column of the Skill browser: everything about one skill. */
export function SkillDetail({ skill }: { skill: SkillEntry }) {
  const dispatch = useAppDispatch()
  const { t, lang } = useT()
  const projects = useAppSelector(selectProjects)
  const links = useAppSelector((state) => selectSkillLinksForSkill(state, skill.id))
  const language = useAppSelector(selectLanguage)
  const [doc, setDoc] = useState<SkillDoc | null>(null)
  const [view, setView] = useState<'preview' | 'outline'>('preview')

  useEffect(() => {
    let disposed = false
    void loadSkillDoc(skill).then((result) => {
      if (!disposed) setDoc(result)
    })
    return () => {
      disposed = true
    }
  }, [skill])

  const { features } = useMarkdownSettings()
  const html = useMemo(() => (doc?.ok ? markdown.render(doc.body, { features }) : ''), [doc, features])
  const linkedProjects = links
    .map((link) => projects.find((project) => project.id === link.projectId))
    .filter((project): project is NonNullable<typeof project> => Boolean(project))

  const attach = (projectId: string) => {
    dispatch(entitiesActions.skillLinked({ ...makeSkillLink(skill.id, projectId) }))
    const project = projects.find((item) => item.id === projectId)
    dispatch(
      uiActions.showToast({
        message: t('skills.added', { skill: skill.name, project: project?.title ?? projectId }),
      }),
    )
  }

  const detach = (linkId: string, projectTitle: string) => {
    dispatch(entitiesActions.skillUnlinked(linkId))
    dispatch(
      uiActions.showToast({
        message: t('skills.removed', { skill: skill.name, project: projectTitle }),
      }),
    )
  }

  return (
    <aside className="flex w-[352px] shrink-0 flex-col border-l border-line bg-panel/40">
      <header className="flex items-start gap-2 border-b border-line px-4 pb-3 pt-3.5">
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-[14px] font-semibold leading-tight tracking-[-0.01em]">
            {skill.name}
          </h2>
          <p className="mt-0.5 truncate text-[11px] text-muted">
            {skill.categoryLabel}
            {skill.source === 'model' ? t('skills.modelTag') : t('skills.ruleTag')}
          </p>
        </div>
        <button
          type="button"
          onClick={() => dispatch(uiActions.selectSkill(null))}
          className="flex size-6 shrink-0 items-center justify-center rounded-md text-muted transition-colors hover:bg-hover hover:text-fg"
          title={t('skills.close')}
        >
          <X className="size-3.5" />
        </button>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
        <p className="text-[12.5px] leading-relaxed text-soft">{skill.description || t('skills.noDescription')}</p>

        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="secondary" size="sm" className="h-7 gap-1 px-2.5 text-[11.5px]">
                <Plus className="size-3.5" />
                {t('skills.addToProject')}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-[228px]">
              <DropdownMenuLabel>{t('skills.chooseProject')}</DropdownMenuLabel>
              {projects.length === 0 ? (
                <div className="px-2 py-1.5 text-[12px] text-muted">{t('skills.noProjects')}</div>
              ) : null}
              {projects.map((project) => {
                const linked = links.find((link) => link.projectId === project.id)
                return (
                  <DropdownMenuItem
                    key={project.id}
                    onSelect={() => {
                      if (linked) detach(linked.id, project.title)
                      else attach(project.id)
                    }}
                  >
                    <span
                      className="size-2 shrink-0 rounded-full"
                      style={{ backgroundColor: project.color }}
                    />
                    <span className="min-w-0 flex-1 truncate">{project.title}</span>
                    {linked ? <Check className="size-3.5 text-accent" /> : null}
                  </DropdownMenuItem>
                )
              })}
            </DropdownMenuContent>
          </DropdownMenu>

          <Button
            variant="ghost"
            size="sm"
            className="h-7 gap-1 px-2 text-[11.5px] text-soft"
            onClick={() => {
              copy(skillUri(skill.id))
              dispatch(uiActions.showToast({ message: t('skills.linkCopied', { uri: skillUri(skill.id) }) }))
            }}
          >
            <Link2 className="size-3.5" />
            {t('skills.copyLink')}
          </Button>

          {isDesktop ? (
            <Button
              variant="ghost"
              size="sm"
              className="h-7 gap-1 px-2 text-[11.5px] text-soft"
              onClick={() => void call('skills:reveal', { path: skill.path }).catch(() => {})}
            >
              <FolderOpen className="size-3.5" />
              {t('skills.reveal')}
            </Button>
          ) : null}
        </div>

        <section className="mt-4">
          <h3 className="mb-1 text-[10.5px] font-semibold uppercase tracking-[0.07em] text-muted">
            {t('skills.projects')}
          </h3>
          {linkedProjects.length === 0 ? (
            <p className="text-[12px] leading-relaxed text-muted">{t('skills.notLinked')}</p>
          ) : (
            <ul className="space-y-1">
              {linkedProjects.map((project) => {
                const link = links.find((item) => item.projectId === project.id)
                return (
                  <li key={project.id} className="group flex items-center gap-2 rounded-md px-1 py-1 hover:bg-hover">
                    <span
                      className="size-2 shrink-0 rounded-full"
                      style={{ backgroundColor: project.color }}
                    />
                    <button
                      type="button"
                      onClick={() => dispatch(uiActions.setView({ kind: 'project', id: project.id }))}
                      className="min-w-0 flex-1 truncate text-left text-[12.5px] hover:text-accent"
                    >
                      {project.title}
                    </button>
                    <button
                      type="button"
                      onClick={() => link && detach(link.id, project.title)}
                      className="text-muted opacity-0 transition-opacity hover:text-danger group-hover:opacity-100"
                      title={translate(language, 'skills.remove')}
                    >
                      <X className="size-3" />
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </section>

        <section className="mt-4">
          <div className="mb-1.5 flex items-center gap-1">
            <h3 className="text-[10.5px] font-semibold uppercase tracking-[0.07em] text-muted">
              {t('skills.content')}
            </h3>
            <div className="ml-auto flex rounded-md bg-hover/70 p-0.5">
              {(['preview', 'outline'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setView(mode)}
                  className={cn(
                    'rounded px-1.5 py-0.5 text-[10.5px] transition-colors',
                    view === mode ? 'bg-panel text-fg shadow-sm' : 'text-muted hover:text-fg',
                  )}
                >
                  {t(mode === 'preview' ? 'skills.preview' : 'skills.outline')}
                </button>
              ))}
            </div>
          </div>

          {view === 'outline' ? (
            <ul className="space-y-0.5">
              {skill.headings.length === 0 ? (
                <li className="text-[12px] text-muted">{t('skills.noHeadings')}</li>
              ) : null}
              {skill.headings.map((heading, index) => (
                <li
                  key={`${heading}-${index}`}
                  className="flex items-start gap-1.5 text-[12px] leading-relaxed text-soft"
                >
                  <ChevronRight className="mt-[3px] size-3 shrink-0 text-muted/70" />
                  <span className="min-w-0">{heading}</span>
                </li>
              ))}
            </ul>
          ) : doc === null ? (
            <div className="space-y-1.5">
              <div className="h-3 w-4/5 animate-pulse rounded bg-hover" />
              <div className="h-3 w-full animate-pulse rounded bg-hover" />
              <div className="h-3 w-2/3 animate-pulse rounded bg-hover" />
            </div>
          ) : doc.ok ? (
            <div className="memo-prose">
              <div dangerouslySetInnerHTML={{ __html: html }} />
            </div>
          ) : (
            <div className="rounded-lg border border-dashed border-line px-3 py-2.5 text-[11.5px] leading-relaxed text-muted">
              {doc.error ?? t('skills.noPreview')}
            </div>
          )}
        </section>

        <section className="mt-4 border-t border-line pt-3">
          <h3 className="mb-1 text-[10.5px] font-semibold uppercase tracking-[0.07em] text-muted">
            {t('skills.details')}
          </h3>
          <dl className="space-y-0.5 text-[11.5px] text-soft">
            <div className="flex gap-2">
              <dt className="w-[62px] shrink-0 text-muted">{t('skills.id')}</dt>
              <dd className="flex min-w-0 items-center gap-1">
                <code className="truncate font-mono text-[10.5px]">{skill.id}</code>
                <button
                  type="button"
                  onClick={() => copy(skill.id)}
                  className="text-muted hover:text-fg"
                  title={t('skills.copyId')}
                >
                  <Copy className="size-3" />
                </button>
              </dd>
            </div>
            <div className="flex gap-2">
              <dt className="w-[62px] shrink-0 text-muted">{t('skills.folder')}</dt>
              <dd className="min-w-0 break-all font-mono text-[10.5px]">{skill.relDir || '—'}</dd>
            </div>
            <div className="flex gap-2">
              <dt className="w-[62px] shrink-0 text-muted">{t('skills.size')}</dt>
              <dd>
                <Bytes value={skill.bytes} lang={lang} /> · {formatDay(skill.mtime.slice(0, 10), lang)}
              </dd>
            </div>
            <div className="flex gap-2">
              <dt className="w-[62px] shrink-0 text-muted">{t('skills.hash')}</dt>
              <dd className="font-mono text-[10.5px]">{skill.hash || '—'}</dd>
            </div>
            {skill.copyCount > 1 ? (
              <div className="flex gap-2">
                <dt className="w-[62px] shrink-0 text-muted">{t('skills.copies')}</dt>
                <dd>{skill.copyCount}</dd>
              </div>
            ) : null}
          </dl>
          <a
            href={skill.path}
            onClick={(event) => {
              event.preventDefault()
              copy(skill.path)
              dispatch(uiActions.showToast({ message: t('skills.pathCopied') }))
            }}
            className="mt-2 inline-flex items-center gap-1 text-[11.5px] text-accent hover:underline"
          >
            <Copy className="size-3" />
            {t('skills.copyPath')}
          </a>
        </section>
      </div>
    </aside>
  )
}
