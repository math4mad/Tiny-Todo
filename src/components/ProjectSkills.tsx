import { useEffect, useMemo, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { Plus, Sparkles, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { entitiesActions } from '@/store/librarySlice'
import { uiActions } from '@/store/uiSlice'
import { selectSkillLinksForProject } from '@/store/selectors'
import { matchesSkill, skillById, type SkillCatalog } from '@/shared/skills'
import { currentSkillCatalog, loadSkillCatalog } from '@/lib/skillCatalog'
import { makeSkillLink } from '@/lib/skills'
import { useT } from '@/i18n'
import { Input } from './ui/input'
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover'

const MAX_CANDIDATES = 40

/**
 * “This project uses these skills” — the project page's view of the
 * `SkillLink` records. The catalog itself stays on disk; only the attachment
 * lives in the library.
 */
export function ProjectSkills({ projectId, projectTitle }: { projectId: string; projectTitle: string }) {
  const dispatch = useAppDispatch()
  const { t } = useT()
  const links = useAppSelector((state) => selectSkillLinksForProject(state, projectId))

  const [catalog, setCatalog] = useState<SkillCatalog>(() => currentSkillCatalog())
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')

  useEffect(() => {
    let disposed = false
    void loadSkillCatalog().then((next) => {
      if (!disposed) setCatalog(next)
    })
    return () => {
      disposed = true
    }
  }, [])

  const linked = useMemo(
    () =>
      links
        .map((link) => ({ link, skill: skillById(catalog, link.skillId) }))
        .filter((item): item is { link: (typeof links)[number]; skill: NonNullable<ReturnType<typeof skillById>> } =>
          Boolean(item.skill),
        ),
    [links, catalog],
  )

  const candidates = useMemo(() => {
    const linkedIds = new Set(links.map((link) => link.skillId))
    return catalog.skills
      .filter((skill) => !linkedIds.has(skill.id) && matchesSkill(skill, query))
      .slice(0, MAX_CANDIDATES)
  }, [catalog, links, query])

  const attach = (skillId: string, name: string) => {
    dispatch(entitiesActions.skillLinked({ ...makeSkillLink(skillId, projectId) }))
    dispatch(uiActions.showToast({ message: t('skills.added', { skill: name, project: projectTitle }) }))
  }

  const detach = (linkId: string, name: string) => {
    dispatch(entitiesActions.skillUnlinked(linkId))
    dispatch(uiActions.showToast({ message: t('skills.removed', { skill: name, project: projectTitle }) }))
  }

  const openSkill = (skillId: string) => {
    dispatch(uiActions.setView({ kind: 'skills' }))
    dispatch(uiActions.selectSkill(skillId))
  }

  return (
    <section className="mb-3">
      <div className="mb-1 flex items-baseline gap-2 px-2.5">
        <h3 className="text-[11px] font-semibold uppercase tracking-[0.07em] text-muted">
          {t('skills.projectSection')}
        </h3>
        <span className="text-[11px] tabular-nums text-muted/60">{linked.length}</span>
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <button
              type="button"
              className={cn(
                'ml-auto inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-[11.5px] transition-colors',
                open ? 'bg-accent-soft text-accent' : 'text-muted hover:bg-hover hover:text-fg',
              )}
            >
              <Plus className="size-3.5" />
              {t('skills.projectAdd')}
            </button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-[300px] p-2">
            <Input
              autoFocus
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t('skills.projectSearch', { n: catalog.skills.length })}
              className="h-7 text-[12px]"
            />
            <div className="mt-1.5 max-h-[260px] overflow-y-auto">
              {candidates.length === 0 ? (
                <p className="px-1.5 py-2 text-[11.5px] text-muted">{t('skills.projectNoMatch')}</p>
              ) : (
                <ul className="space-y-px">
                  {candidates.map((skill) => (
                    <li key={skill.id}>
                      <button
                        type="button"
                        onClick={() => attach(skill.id, skill.name)}
                        className="flex w-full items-center gap-1.5 rounded-md px-1.5 py-1 text-left transition-colors hover:bg-hover"
                      >
                        <Sparkles className="size-3 shrink-0 text-accent/70" />
                        <span className="min-w-0 flex-1 truncate text-[12px]">{skill.name}</span>
                        <span className="shrink-0 text-[10px] text-muted/70">{skill.categoryLabel}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </PopoverContent>
        </Popover>
      </div>

      {linked.length === 0 ? (
        <p className="px-2.5 text-[11.5px] leading-relaxed text-muted/80">{t('skills.projectEmpty')}</p>
      ) : (
        <div className="flex flex-wrap gap-1 px-1.5">
          <AnimatePresence initial={false}>
            {linked.map(({ link, skill }) => (
              <motion.span
                key={link.id}
                layout="position"
                initial={{ opacity: 0, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.96 }}
                transition={{ duration: 0.14 }}
                className="group/skill inline-flex h-[23px] max-w-[230px] items-center gap-1 rounded-full border border-line bg-panel pl-2 pr-1 text-[11.5px]"
              >
                <Sparkles className="size-3 shrink-0 text-accent/70" />
                <button
                  type="button"
                  onClick={() => openSkill(skill.id)}
                  className="min-w-0 truncate hover:text-accent"
                  title={skill.description || skill.relDir}
                >
                  {skill.name}
                </button>
                <button
                  type="button"
                  onClick={() => detach(link.id, skill.name)}
                  className="flex size-4 shrink-0 items-center justify-center rounded-full text-muted opacity-0 transition-opacity hover:bg-hover hover:text-danger group-hover/skill:opacity-100"
                  title={t('skills.remove')}
                >
                  <X className="size-2.5" />
                </button>
              </motion.span>
            ))}
          </AnimatePresence>
        </div>
      )}
    </section>
  )
}
