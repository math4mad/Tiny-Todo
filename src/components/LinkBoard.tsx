import { useEffect, useMemo, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import {
  ExternalLink,
  Globe,
  Link2,
  Lock,
  MoreHorizontal,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Search,
  Star,
  Trash2,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { entitiesActions } from '@/store/librarySlice'
import { uiActions } from '@/store/uiSlice'
import {
  selectLinkCategories,
  selectLinks,
  selectLinksSeededAt,
  selectSearchQuery,
} from '@/store/selectors'
import { type LinkCategory, type WebLink } from '@/shared/types'
import { hostOf, matchesLink, normalizeUrl } from '@/lib/links'
import { SEED_CATEGORIES, SEED_LINKS, seedCategoryId, seedLinkId } from '@/lib/linkDefaults'
import { openExternal, openInWindow } from '@/lib/bridge'
import { useT } from '@/i18n'
import { Button } from './ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from './ui/dropdown-menu'
import { LinkDialog } from './LinkDialog'
import { LinkCategoryDialog } from './LinkCategoryDialog'

type Filter = 'all' | 'none' | string

/** A link card: favicon, title, host; hover reveals open/edit actions. */
function LinkTile({
  link,
  category,
  onOpen,
  onOpenExternal,
  onEdit,
  onTogglePin,
  onDelete,
}: {
  link: WebLink
  category: LinkCategory | undefined
  onOpen: () => void
  onOpenExternal: () => void
  onEdit: () => void
  onTogglePin: () => void
  onDelete: () => void
}) {
  const { t } = useT()
  const [iconFailed, setIconFailed] = useState(false)
  const host = hostOf(link.url)

  return (
    <div
      className={cn(
        'group relative flex h-full flex-col rounded-xl border bg-panel p-3 transition-all duration-150',
        'border-line hover:-translate-y-px hover:border-line-strong hover:shadow-[0_6px_20px_rgba(0,0,0,0.07)]',
      )}
    >
      <button
        type="button"
        onClick={onOpen}
        onAuxClick={(event) => {
          if (event.button === 1) onOpenExternal()
        }}
        className="flex min-w-0 flex-1 flex-col items-start text-left outline-none"
        title={link.url}
      >
        <div className="flex w-full items-start gap-2">
          {/* A letter tile is always there; the site's icon fades in over it when
              the fetch works (offline / blocked sites keep the letter). */}
          <span className="relative mt-px flex size-7 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-hover/70 text-[12px] font-semibold text-muted">
            <span aria-hidden>{(link.title || host).slice(0, 1).toUpperCase()}</span>
            {iconFailed ? null : (
              <img
                src={`https://icons.duckduckgo.com/ip3/${encodeURIComponent(host)}.ico`}
                alt=""
                className="absolute inset-0 m-auto size-4 opacity-0 transition-opacity [&[data-loaded=true]]:opacity-100"
                loading="lazy"
                onLoad={(event) => {
                  event.currentTarget.dataset.loaded = 'true'
                }}
                onError={() => setIconFailed(true)}
              />
            )}
          </span>
          <div className="min-w-0 flex-1">
            <h3 className="line-clamp-2 text-[12.5px] font-semibold leading-[1.35] tracking-[-0.01em]">
              {link.title}
            </h3>
            <p className="mt-0.5 truncate font-mono text-[10.5px] text-muted/80">{host}</p>
          </div>
          {link.pinned ? <Star className="mt-0.5 size-3 shrink-0 fill-accent/80 text-accent" /> : null}
        </div>
        {link.notes ? (
          <p className="mt-1.5 line-clamp-2 text-[11px] leading-[1.5] text-muted">{link.notes}</p>
        ) : null}
      </button>

      <div className="mt-2 flex items-center gap-1">
        {category ? (
          <span
            className="inline-flex h-[17px] items-center gap-1 rounded-full px-1.5 text-[9.5px] font-medium"
            style={{ backgroundColor: `${category.color}18`, color: category.color }}
          >
            {category.title}
          </span>
        ) : null}
        {/* how an agent may read it */}
        <span
          className="inline-flex h-[17px] items-center gap-0.5 rounded-full px-1 text-[9.5px] text-muted/80"
          title={t(`links.accessHint.${link.accessMode}`)}
        >
          {link.accessMode === 'human-only' ? (
            <Lock className="size-2.5" />
          ) : link.accessMode === 'api-endpoint' ? (
            <Globe className="size-2.5" />
          ) : (
            <span aria-hidden className="font-mono text-[9px]">{'{}'}</span>
          )}
          {t(`links.access.${link.accessMode}`)}
        </span>
        <div className="ml-auto flex items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
          <button
            type="button"
            onClick={onOpenExternal}
            title={t('links.openExternal')}
            className="flex size-5 items-center justify-center rounded text-muted hover:bg-hover hover:text-fg"
          >
            <ExternalLink className="size-3" />
          </button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                title={t('links.more')}
                className="flex size-5 items-center justify-center rounded text-muted hover:bg-hover hover:text-fg"
              >
                <MoreHorizontal className="size-3.5" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-[168px]">
              <DropdownMenuItem onSelect={onEdit}>
                <Pencil className="size-3.5 text-muted" /> {t('links.edit')}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={onTogglePin}>
                {link.pinned ? (
                  <>
                    <PinOff className="size-3.5 text-muted" /> {t('links.unpin')}
                  </>
                ) : (
                  <>
                    <Pin className="size-3.5 text-muted" /> {t('links.pin')}
                  </>
                )}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={onDelete} className="text-danger">
                <Trash2 className="size-3.5" /> {t('links.delete')}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    </div>
  )
}

/** Stage 6: the dock's link shelf — categories on the left, cards on the right. */
export function LinkBoard() {
  const dispatch = useAppDispatch()
  const { t } = useT()
  const links = useAppSelector(selectLinks)
  const categories = useAppSelector(selectLinkCategories)
  const seededAt = useAppSelector(selectLinksSeededAt)
  const loaded = useAppSelector((state) => state.entities.loaded)
  const query = useAppSelector(selectSearchQuery)

  const [filter, setFilter] = useState<Filter>('all')
  const [editing, setEditing] = useState<WebLink | null>(null)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [categoryOpen, setCategoryOpen] = useState(false)
  const [editingCategory, setEditingCategory] = useState<LinkCategory | null>(null)

  // First run: lay down the starter catalog once (the reducer is a no-op after).
  useEffect(() => {
    if (!loaded || seededAt) return
    const stamp = new Date().toISOString()
    const seedCategories: LinkCategory[] = SEED_CATEGORIES.map((category, index) => ({
      id: seedCategoryId(category.key),
      title: category.title,
      color: category.color,
      order: index,
      createdAt: stamp,
      updatedAt: stamp,
      deletedAt: null,
    }))
    const seedLinks: WebLink[] = SEED_LINKS.map((link, index) => {
      const url = normalizeUrl(link.url)
      const category = SEED_CATEGORIES.findIndex((item) => item.key === link.categoryKey)
      return {
        id: seedLinkId(link.categoryKey, index),
        categoryId: seedCategoryId(link.categoryKey),
        title: link.title,
        url,
        notes: link.notes ?? '',
        accessMode: 'mcp-proxy' as const,
        pinned: false,
        order: category * 100 + index,
        createdAt: stamp,
        updatedAt: stamp,
        deletedAt: null,
      }
    })
    dispatch(entitiesActions.linksSeeded({ categories: seedCategories, links: seedLinks }))
  }, [loaded, seededAt, dispatch])

  const categoryById = useMemo(
    () => new Map(categories.map((category) => [category.id, category])),
    [categories],
  )

  const visible = useMemo(
    () =>
      links.filter((link) => {
        if (filter === 'none' && link.categoryId) return false
        if (filter !== 'all' && filter !== 'none' && link.categoryId !== filter) return false
        return matchesLink(link, link.categoryId ? (categoryById.get(link.categoryId)?.title ?? '') : '', query)
      }),
    [links, filter, query, categoryById],
  )

  const counts = useMemo(() => {
    const map = new Map<string, number>()
    let uncategorized = 0
    for (const link of links) {
      if (link.categoryId && categoryById.has(link.categoryId)) {
        map.set(link.categoryId, (map.get(link.categoryId) ?? 0) + 1)
      } else {
        uncategorized += 1
      }
    }
    return { map, uncategorized }
  }, [links, categoryById])

  const open = (link: WebLink) => {
    const url = normalizeUrl(link.url)
    if (!url) return
    openInWindow(`link-${link.id}`, url, link.title)
  }

  const addCategory = () => {
    setEditingCategory(null)
    setCategoryOpen(true)
  }

  const startCreate = () => {
    setEditing(null)
    setDialogOpen(true)
  }

  const startEdit = (link: WebLink) => {
    setEditing(link)
    setDialogOpen(true)
  }

  const navItems = [
    { id: 'all' as const, label: t('links.all'), count: links.length },
    ...categories.map((category) => ({
      id: category.id,
      label: category.title,
      count: counts.map.get(category.id) ?? 0,
      color: category.color,
      category,
    })),
    ...(counts.uncategorized > 0
      ? [{ id: 'none' as const, label: t('links.uncategorized'), count: counts.uncategorized }]
      : []),
  ]

  return (
    <div className="flex min-h-0 flex-1">
      <nav className="flex w-[186px] shrink-0 flex-col gap-px overflow-y-auto border-r border-line px-2 py-2.5">
        <p className="px-2 pb-1.5 text-[10.5px] font-semibold uppercase tracking-[0.07em] text-muted">
          {t('links.categories')}
        </p>
        {navItems.map((item) => {
          const active = filter === item.id
          const category = 'category' in item ? item.category : null
          return (
            <div key={item.id} className="group/row relative">
              <button
                type="button"
                onClick={() => setFilter(item.id)}
                className={cn(
                  'flex h-7 w-full items-center gap-1.5 rounded-md px-2 pr-7 text-[12px] transition-colors',
                  active ? 'bg-accent-soft font-medium text-accent' : 'text-soft hover:bg-hover',
                )}
              >
                {category ? (
                  <span
                    className="size-2 shrink-0 rounded-full"
                    style={{ backgroundColor: category.color }}
                  />
                ) : (
                  <Link2 className="size-3.5 shrink-0 opacity-60" />
                )}
                <span className="min-w-0 flex-1 truncate text-left">{item.label}</span>
                <span
                  className={cn(
                    'text-[10.5px] tabular-nums group-hover/row:hidden',
                    active ? 'text-accent/70' : 'text-muted/70',
                  )}
                >
                  {item.count}
                </span>
              </button>
              {category ? (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      title={t('links.more')}
                      className="absolute right-1 top-1/2 hidden size-5 -translate-y-1/2 items-center justify-center rounded text-muted hover:bg-hover hover:text-fg group-hover/row:flex"
                    >
                      <MoreHorizontal className="size-3.5" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="w-[168px]">
                    <DropdownMenuItem
                      onSelect={() => {
                        setEditingCategory(category)
                        setCategoryOpen(true)
                      }}
                    >
                      <Pencil className="size-3.5 text-muted" /> {t('links.renameCategory')}
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      className="text-danger"
                      onSelect={() => {
                        dispatch(entitiesActions.linkCategoryDeleted(category.id))
                        if (filter === category.id) setFilter('all')
                        dispatch(
                          uiActions.showToast({
                            message: t('links.categoryDeleted', { title: category.title }),
                          }),
                        )
                      }}
                    >
                      <Trash2 className="size-3.5" /> {t('links.deleteCategory')}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : null}
            </div>
          )
        })}

        <button
          type="button"
          onClick={addCategory}
          className="mt-1 flex h-7 items-center gap-1.5 rounded-md px-2 text-[11.5px] text-muted transition-colors hover:bg-hover hover:text-fg"
        >
          <Plus className="size-3.5" />
          {t('links.newCategory')}
        </button>

        <button
          type="button"
          onClick={startCreate}
          className="mt-1 flex h-7 items-center gap-1.5 rounded-md px-2 text-[11.5px] text-muted transition-colors hover:bg-hover hover:text-fg"
        >
          <Plus className="size-3.5" />
          {t('links.add')}
        </button>
      </nav>

      <section className="flex min-w-0 flex-1 flex-col">
        <div className="flex h-[42px] shrink-0 items-center gap-2 border-b border-line px-4">
          <Link2 className="size-3.5 shrink-0 text-accent" />
          <p className="min-w-0 flex-1 truncate text-[11.5px] text-muted">
            {t('links.summary', { n: visible.length, total: links.length })}
            {query ? ` · ${t('links.searching', { q: query })}` : ''}
          </p>
          <Button
            variant="secondary"
            size="sm"
            className="h-7 gap-1 px-2.5 text-[11.5px]"
            onClick={startCreate}
          >
            <Plus className="size-3.5" />
            {t('links.add')}
          </Button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-24 pt-3" data-route-scroll="main">
          {visible.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-6 pb-10 pt-24 text-center">
              <div className="mb-4 flex size-14 items-center justify-center rounded-2xl bg-hover/80 text-muted">
                <Search className="size-6" />
              </div>
              <div className="text-[15px] font-semibold tracking-tight">
                {query ? t('empty.search.title', { q: query }) : t('links.empty.title')}
              </div>
              <p className="mt-1 max-w-[300px] text-[12.5px] leading-relaxed text-muted">
                {query ? t('empty.search.body') : t('links.empty.body')}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(196px,1fr))] gap-2">
              <AnimatePresence initial={false}>
                {visible.map((link, index) => (
                  <motion.div
                    key={link.id}
                    layout="position"
                    initial={{ opacity: 0, y: 5 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.16, delay: Math.min(index * 0.006, 0.1) }}
                  >
                    <LinkTile
                      link={link}
                      category={link.categoryId ? categoryById.get(link.categoryId) : undefined}
                      onOpen={() => open(link)}
                      onOpenExternal={() => openExternal(link.url)}
                      onEdit={() => startEdit(link)}
                      onTogglePin={() =>
                        dispatch(entitiesActions.linkUpdated({ id: link.id, patch: { pinned: !link.pinned } }))
                      }
                      onDelete={() => dispatch(entitiesActions.linkDeleted(link.id))}
                    />
                  </motion.div>
                ))}
              </AnimatePresence>
            </div>
          )}
        </div>
      </section>

      <LinkDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        editing={editing}
        defaultCategoryId={filter === 'all' || filter === 'none' ? null : filter}
      />
      <LinkCategoryDialog
        open={categoryOpen}
        onOpenChange={(next) => {
          setCategoryOpen(next)
          if (!next) setEditingCategory(null)
        }}
        editing={editingCategory}
      />
    </div>
  )
}
