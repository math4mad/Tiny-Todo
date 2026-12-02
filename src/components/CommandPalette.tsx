import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Archive,
  ArrowRight,
  BookOpen,
  CalendarDays,
  CornerDownLeft,
  Inbox,
  Layers,
  Plus,
  Search,
  Sun,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { uiActions, type View } from '@/store/uiSlice'
import { selectProjects, selectTags, selectTasks } from '@/store/selectors'
import { useCreateTask } from '@/hooks/useCreateTask'
import { Dialog, DialogContent } from './ui/dialog'
import { Kbd } from './bits'

interface Item {
  id: string
  label: string
  hint?: string
  icon: typeof Inbox
  section: string
  run: () => void
}

export function CommandPalette() {
  const dispatch = useAppDispatch()
  const createTask = useCreateTask()
  const open = useAppSelector((state) => state.ui.paletteOpen)
  const projects = useAppSelector(selectProjects)
  const tags = useAppSelector(selectTags)
  const tasks = useAppSelector(selectTasks)
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState(0)
  const listRef = useRef<HTMLDivElement>(null)

  const close = () => {
    dispatch(uiActions.setPaletteOpen(false))
    setQuery('')
    setIndex(0)
  }

  const go = (view: View) => {
    dispatch(uiActions.setView(view))
    close()
  }

  const items = useMemo<Item[]>(() => {
    const needle = query.trim().toLowerCase()
    const match = (text: string) => !needle || text.toLowerCase().includes(needle)

    const lists: Item[] = [
      { id: 'inbox', label: 'Inbox', icon: Inbox, section: 'Lists', run: () => go({ kind: 'inbox' }) },
      { id: 'today', label: 'Today', icon: Sun, section: 'Lists', run: () => go({ kind: 'today' }) },
      { id: 'upcoming', label: 'Upcoming', icon: CalendarDays, section: 'Lists', run: () => go({ kind: 'upcoming' }) },
      { id: 'anytime', label: 'Anytime', icon: Layers, section: 'Lists', run: () => go({ kind: 'anytime' }) },
      { id: 'someday', label: 'Someday', icon: Archive, section: 'Lists', run: () => go({ kind: 'someday' }) },
      { id: 'logbook', label: 'Logbook', icon: BookOpen, section: 'Lists', run: () => go({ kind: 'logbook' }) },
    ].filter((item) => match(item.label))

    const projectItems: Item[] = projects
      .filter((project) => match(project.title))
      .slice(0, 6)
      .map((project) => ({
        id: `project-${project.id}`,
        label: project.title,
        hint: 'Project',
        icon: Layers,
        section: 'Projects',
        run: () => go({ kind: 'project', id: project.id }),
      }))

    const taskItems: Item[] = needle
      ? tasks
          .filter((task) => task.status === 'open' && match(task.title))
          .slice(0, 8)
          .map((task) => ({
            id: `task-${task.id}`,
            label: task.title,
            hint: task.when === 'someday' ? 'Someday' : task.when ? task.when : 'To-do',
            icon: task.projectId ? Layers : Inbox,
            section: 'To-dos',
            run: () => {
              const project = projects.find((item) => item.id === task.projectId)
              if (project) dispatch(uiActions.setView({ kind: 'project', id: project.id }))
              else if (task.when === 'someday') dispatch(uiActions.setView({ kind: 'someday' }))
              else if (task.when) dispatch(uiActions.setView({ kind: 'today' }))
              else dispatch(uiActions.setView({ kind: 'inbox' }))
              dispatch(uiActions.selectTask(task.id))
              dispatch(uiActions.setDetailOpen(true))
              close()
            },
          }))
      : []

    const tagItems: Item[] = needle
      ? tags
          .filter((tag) => match(tag.title))
          .slice(0, 4)
          .map((tag) => ({
            id: `tag-${tag.id}`,
            label: `#${tag.title}`,
            hint: 'Tag',
            icon: Layers,
            section: 'Tags',
            run: () => go({ kind: 'tag', id: tag.id }),
          }))
      : []

    const createItems: Item[] = needle
      ? [
          {
            id: 'create',
            label: `Create “${query.trim()}”`,
            hint: '⏎',
            icon: Plus,
            section: 'Actions',
            run: () => {
              const task = createTask(query.trim())
              dispatch(uiActions.selectTask(task.id))
              dispatch(uiActions.setDetailOpen(true))
              close()
            },
          },
        ]
      : []

    return [...createItems, ...lists, ...projectItems, ...taskItems, ...tagItems]
  }, [query, projects, tags, tasks])

  useEffect(() => {
    setIndex(0)
  }, [query])

  useEffect(() => {
    if (!open) setQuery('')
  }, [open])

  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>(`[data-index="${index}"]`)
    el?.scrollIntoView({ block: 'nearest' })
  }, [index])

  let lastSection = ''

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) close()
        else dispatch(uiActions.setPaletteOpen(true))
      }}
    >
      <DialogContent showClose={false} description="Command palette" className="w-[min(94vw,580px)]">
        <div className="flex items-center gap-2 border-b border-line px-4 py-3">
          <Search className="size-4 shrink-0 text-muted" />
          <input
            autoFocus
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown') {
                event.preventDefault()
                setIndex((current) => Math.min(current + 1, items.length - 1))
              } else if (event.key === 'ArrowUp') {
                event.preventDefault()
                setIndex((current) => Math.max(current - 1, 0))
              } else if (event.key === 'Enter') {
                event.preventDefault()
                items[index]?.run()
              }
            }}
            placeholder="Search to-dos, projects, lists…"
            className="h-6 min-w-0 flex-1 bg-transparent text-[14px] outline-none placeholder:text-muted/70"
          />
          <Kbd>esc</Kbd>
        </div>

        <div ref={listRef} className="max-h-[380px] overflow-y-auto p-1.5">
          {items.length === 0 ? (
            <div className="px-3 py-8 text-center text-[12.5px] text-muted">Nothing found.</div>
          ) : null}
          {items.map((item, itemIndex) => {
            const Icon = item.icon
            const showSection = item.section !== lastSection
            lastSection = item.section
            return (
              <div key={item.id}>
                {showSection ? (
                  <div className="px-2 pb-1 pt-2 text-[10.5px] font-semibold uppercase tracking-[0.07em] text-muted/80">
                    {item.section}
                  </div>
                ) : null}
                <button
                  type="button"
                  data-index={itemIndex}
                  onMouseEnter={() => setIndex(itemIndex)}
                  onClick={item.run}
                  className={cn(
                    'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] transition-colors',
                    itemIndex === index ? 'bg-accent-soft text-fg' : 'text-soft hover:bg-hover',
                  )}
                >
                  <Icon className={cn('size-4 shrink-0', itemIndex === index ? 'text-accent' : 'text-muted')} />
                  <span className="min-w-0 flex-1 truncate">{item.label}</span>
                  {item.hint ? <span className="text-[10.5px] text-muted">{item.hint}</span> : null}
                  {itemIndex === index ? (
                    <CornerDownLeft className="size-3 text-muted" />
                  ) : (
                    <ArrowRight className="size-3 text-transparent" />
                  )}
                </button>
              </div>
            )
          })}
        </div>
      </DialogContent>
    </Dialog>
  )
}
