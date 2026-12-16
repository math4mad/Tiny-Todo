import { useEffect, useMemo, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { BookMarked, Boxes, Check, RefreshCw, Search, Sparkles } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { uiActions } from '@/store/uiSlice'
import { selectProjects, selectSearchQuery, selectSkillLinks } from '@/store/selectors'
import { matchesSkill, skillById, type SkillCatalog, type SkillEntry } from '@/shared/skills'
import { bundledCatalog, invalidateSkillCatalog, loadSkillCatalog } from '@/lib/skillCatalog'
import { isDesktop } from '@/lib/bridge'
import { useT } from '@/i18n'
import { Button } from './ui/button'
import { SkillDetail } from './SkillDetail'

type CategoryFilter = 'all' | 'linked' | string

function Card({
  skill,
  projectTitles,
  active,
  onSelect,
}: {
  skill: SkillEntry
  projectTitles: string[]
  active: boolean
  onSelect: () => void
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      className={cn(
        'flex h-full flex-col rounded-xl border bg-panel px-3 py-2.5 text-left transition-all duration-150',
        active
          ? 'border-accent/60 shadow-[0_2px_12px_var(--accent-soft)]'
          : 'border-line hover:-translate-y-px hover:border-line-strong hover:shadow-[0_4px_16px_rgba(0,0,0,0.06)]',
      )}
    >
      <div className="flex items-baseline gap-1.5">
        <h3 className="min-w-0 flex-1 truncate text-[12.5px] font-semibold tracking-[-0.01em]">
          {skill.name}
        </h3>
        {skill.source === 'model' ? (
          <span className="shrink-0 rounded-full bg-accent-soft px-1.5 py-px text-[9.5px] font-medium text-accent">
            AI
          </span>
        ) : null}
        {skill.copyCount > 1 ? (
          <span className="shrink-0 rounded-full bg-hover px-1.5 py-px text-[9.5px] text-muted">
            ×{skill.copyCount}
          </span>
        ) : null}
      </div>
      <p className="mt-1 line-clamp-2 text-[11.5px] leading-[1.5] text-muted">{skill.description}</p>
      <div className="mt-auto flex flex-wrap items-center gap-1 pt-2">
        <span className="truncate font-mono text-[10px] text-muted/70">{skill.relDir}</span>
        {projectTitles.slice(0, 2).map((title) => (
          <span
            key={title}
            className="inline-flex items-center gap-0.5 rounded-full bg-accent-soft px-1.5 py-px text-[9.5px] text-accent"
          >
            <Check className="size-2.5" />
            {title}
          </span>
        ))}
      </div>
    </button>
  )
}

/** The Skill browser: category rail + catalog grid + detail column. */
export function SkillBrowser() {
  const dispatch = useAppDispatch()
  const { t } = useT()
  const query = useAppSelector(selectSearchQuery)
  const projects = useAppSelector(selectProjects)
  const links = useAppSelector(selectSkillLinks)
  const selectedId = useAppSelector((state) => state.ui.selectedSkillId)

  const [catalog, setCatalog] = useState<SkillCatalog>(bundledCatalog)
  const [filter, setFilter] = useState<CategoryFilter>('all')
  const [refreshing, setRefreshing] = useState(false)

  useEffect(() => {
    let disposed = false
    void loadSkillCatalog().then((next) => {
      if (!disposed) setCatalog(next)
    })
    return () => {
      disposed = true
    }
  }, [])

  const refresh = async () => {
    setRefreshing(true)
    invalidateSkillCatalog()
    try {
      const next = await loadSkillCatalog(true)
      setCatalog(next)
      dispatch(
        uiActions.showToast({
          message:
            next.origin === 'skill-route'
              ? t('skills.refreshed', { n: next.skills.length })
              : t('skills.refreshedBundled', { n: next.skills.length }),
        }),
      )
    } finally {
      setRefreshing(false)
    }
  }

  const linkedIds = useMemo(() => new Set(links.map((link) => link.skillId)), [links])
  const projectTitleById = useMemo(
    () => new Map(projects.map((project) => [project.id, project.title])),
    [projects],
  )
  const projectsBySkill = useMemo(() => {
    const map = new Map<string, string[]>()
    for (const link of links) {
      const title = projectTitleById.get(link.projectId)
      if (!title) continue
      map.set(link.skillId, [...(map.get(link.skillId) ?? []), title])
    }
    return map
  }, [links, projectTitleById])

  const skills = useMemo(
    () =>
      catalog.skills.filter((skill) => {
        if (filter === 'linked' && !linkedIds.has(skill.id)) return false
        if (filter !== 'all' && filter !== 'linked' && skill.categoryId !== filter) return false
        return matchesSkill(skill, query)
      }),
    [catalog, filter, linkedIds, query],
  )

  const selected = skillById(catalog, selectedId)
  const groups = catalog.groups.filter((group) => group.count > 0)
  const linkedCount = catalog.skills.filter((skill) => linkedIds.has(skill.id)).length

  const navItems: { id: CategoryFilter; label: string; count: number; icon?: typeof Boxes }[] = [
    { id: 'all', label: t('skills.all'), count: catalog.skills.length, icon: Boxes },
    ...groups.map((group) => ({ id: group.id, label: group.label, count: group.count })),
    { id: 'linked', label: t('skills.linked'), count: linkedCount, icon: BookMarked },
  ]

  return (
    <div className="flex min-h-0 flex-1">
      <nav className="flex w-[186px] shrink-0 flex-col gap-px overflow-y-auto border-r border-line px-2 py-2.5">
        <p className="px-2 pb-1.5 text-[10.5px] font-semibold uppercase tracking-[0.07em] text-muted">
          {t('skills.catalog')}
        </p>
        {navItems.map((item) => {
          const Icon = item.icon
          const active = filter === item.id
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setFilter(item.id)}
              className={cn(
                'flex h-7 items-center gap-1.5 rounded-md px-2 text-[12px] transition-colors',
                active ? 'bg-accent-soft font-medium text-accent' : 'text-soft hover:bg-hover',
              )}
            >
              {Icon ? <Icon className="size-3.5 shrink-0 opacity-70" /> : null}
              <span className="min-w-0 flex-1 truncate text-left">{item.label}</span>
              <span className={cn('text-[10.5px] tabular-nums', active ? 'text-accent/70' : 'text-muted/70')}>
                {item.count}
              </span>
            </button>
          )
        })}
        <div className="mt-2 px-2 pt-2 text-[10.5px] leading-relaxed text-muted/70">
          {t('skills.scannedAt', { when: catalog.scannedAt.slice(0, 16).replace('T', ' ') })}
        </div>
      </nav>

      <section className="flex min-w-0 flex-1 flex-col">
        <div className="flex h-[42px] shrink-0 items-center gap-2 border-b border-line px-4">
          <Sparkles className="size-3.5 shrink-0 text-accent" />
          <p className="min-w-0 flex-1 truncate text-[11.5px] text-muted">
            {t('skills.summary', { n: skills.length, total: catalog.skills.length })}
            {query ? ` · ${t('skills.searching', { q: query })}` : ''}
          </p>
          <Button
            variant="ghost"
            size="sm"
            className="h-7 gap-1 px-2 text-[11.5px] text-soft"
            onClick={() => void refresh()}
            disabled={refreshing}
            title={isDesktop ? t('skills.refreshHint') : t('skills.refreshBundledHint')}
          >
            <RefreshCw className={cn('size-3.5', refreshing && 'animate-spin')} />
            {t('skills.refresh')}
          </Button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-24 pt-3" data-route-scroll="main">
          {skills.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-6 pb-10 pt-24 text-center">
              <div className="mb-4 flex size-14 items-center justify-center rounded-2xl bg-hover/80 text-muted">
                <Search className="size-6" />
              </div>
              <div className="text-[15px] font-semibold tracking-tight">{t('skills.empty.title')}</div>
              <p className="mt-1 max-w-[300px] text-[12.5px] leading-relaxed text-muted">
                {t('skills.empty.body')}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(232px,1fr))] gap-2">
              <AnimatePresence initial={false}>
                {skills.map((skill, index) => (
                  <motion.div
                    key={skill.id}
                    layout="position"
                    initial={{ opacity: 0, y: 5 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.16, delay: Math.min(index * 0.006, 0.1) }}
                  >
                    <Card
                      skill={skill}
                      projectTitles={projectsBySkill.get(skill.id) ?? []}
                      active={selectedId === skill.id}
                      onSelect={() => dispatch(uiActions.selectSkill(skill.id))}
                    />
                  </motion.div>
                ))}
              </AnimatePresence>
            </div>
          )}
        </div>
      </section>

      {selected ? <SkillDetail key={selected.id} skill={selected} /> : null}
    </div>
  )
}
