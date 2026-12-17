import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Archive,
  ArrowRight,
  BookOpen,
  CalendarDays,
  CornerDownLeft,
  Inbox,
  Layers,
  MessagesSquare,
  Plus,
  Search,
  Sparkles,
  Star,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { uiActions } from '@/store/uiSlice'
import {
  selectMemos,
  selectProjects,
  selectProposals,
  selectRooms,
  selectTags,
  selectTasks,
} from '@/store/selectors'
import { useCreateTask } from '@/hooks/useCreateTask'
import { focusQuickAdd } from '@/lib/quickAdd'
import { navigateTodoLink } from '@/lib/todoLinks'
import { buildTodoRouteUri, projectRef, tagUri, taskUri, viewUri } from '@/shared/uri'
import { useT } from '@/i18n'
import { formatDay } from '@/shared/dates'
import { shortcutLabel, shortcutOs } from '@/shared/shortcuts'
import { currentSkillCatalog } from '@/lib/skillCatalog'
import { SETTINGS_SECTIONS } from './settings/registry'
import { searchSettings } from './settings/settingsSearch'
import { Dialog, DialogContent } from './ui/dialog'
import { Kbd } from './bits'

interface Item {
  id: string
  label: string
  hint?: string
  /** 该动作有全局快捷键时，右侧显示组合键 */
  keys?: string
  icon: typeof Inbox
  section: string
  run: () => void
}

export function CommandPalette() {
  const dispatch = useAppDispatch()
  const { t, lang } = useT()
  const createTask = useCreateTask()
  const open = useAppSelector((state) => state.ui.paletteOpen)
  const projects = useAppSelector(selectProjects)
  const rooms = useAppSelector(selectRooms)
  const tags = useAppSelector(selectTags)
  const tasks = useAppSelector(selectTasks)
  const memos = useAppSelector(selectMemos)
  const proposals = useAppSelector(selectProposals)
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState(0)
  const listRef = useRef<HTMLDivElement>(null)
  const os = shortcutOs(typeof navigator === 'undefined' ? undefined : navigator.platform)

  const close = useCallback(() => {
    dispatch(uiActions.setPaletteOpen(false))
    setQuery('')
    setIndex(0)
  }, [dispatch])

  // Stage 60 — every palette jump builds a canonical URI and goes through the
  // same applyTodoRoute entry as external links and the hash.
  const go = useCallback(
    (uri: string) => {
      navigateTodoLink(uri, { dispatch, projects, memos, tasks, proposals })
      close()
    },
    [dispatch, projects, memos, tasks, proposals, close],
  )

  const items = useMemo<Item[]>(() => {
    const needle = query.trim().toLowerCase()
    const match = (text: string) => !needle || text.toLowerCase().includes(needle)

    const lists: Item[] = [
      { id: 'inbox', label: t('view.inbox'), icon: Inbox, section: t('palette.lists'), run: () => go(viewUri('inbox')) },
      { id: 'today', label: t('view.today'), icon: Star, section: t('palette.lists'), run: () => go(viewUri('today')) },
      { id: 'upcoming', label: t('view.upcoming'), icon: CalendarDays, section: t('palette.lists'), run: () => go(viewUri('upcoming')) },
      { id: 'anytime', label: t('view.anytime'), icon: Layers, section: t('palette.lists'), run: () => go(viewUri('anytime')) },
      { id: 'someday', label: t('view.someday'), icon: Archive, section: t('palette.lists'), run: () => go(viewUri('someday')) },
      { id: 'logbook', label: t('view.logbook'), icon: BookOpen, section: t('palette.lists'), run: () => go(viewUri('logbook')) },
      { id: 'skills', label: t('view.skills'), icon: Sparkles, section: t('palette.lists'), run: () => go(viewUri('skills')) },
    ].filter((item) => match(item.label))

    const projectItems: Item[] = projects
      .filter((project) => match(project.title))
      .slice(0, 6)
      .map((project) => ({
        id: `project-${project.id}`,
        label: project.title,
        hint: t('palette.projectHint'),
        icon: Layers,
        section: t('palette.projects'),
        run: () => go(buildTodoRouteUri({ kind: 'project', project: projectRef(project) })),
      }))

    const taskItems: Item[] = needle
      ? tasks
          .filter((task) => task.status === 'open' && match(task.title))
          .slice(0, 8)
          .map((task) => ({
            id: `task-${task.id}`,
            label: task.title,
            hint: task.when === 'someday' ? t('palette.somedayHint') : task.when ? formatDay(task.when, lang) : t('palette.todoHint'),
            icon: task.projectId ? Layers : Inbox,
            section: t('palette.todos'),
            run: () => {
              const project = projects.find((item) => item.id === task.projectId)
              if (!project) {
                // A loose to-do needs its smart list as the background first.
                if (task.when === 'someday') dispatch(uiActions.setView({ kind: 'someday' }))
                else if (task.when) dispatch(uiActions.setView({ kind: 'today' }))
                else dispatch(uiActions.setView({ kind: 'inbox' }))
              }
              go(taskUri(project ?? null, task.id))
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
            hint: t('palette.tagHint'),
            icon: Layers,
            section: t('palette.tags'),
            run: () => go(tagUri(tag.id)),
          }))
      : []

    const createItems: Item[] = needle
      ? [
          {
            id: 'create',
            label: t('palette.create', { query: query.trim() }),
            hint: '⏎',
            icon: Plus,
            section: t('palette.actions'),
            run: () => {
              const task = createTask(query.trim())
              dispatch(uiActions.selectTask(task.id))
              dispatch(uiActions.setDetailOpen(true))
              close()
            },
          },
        ]
      : []

    const roomItems: Item[] = needle
      ? rooms
          .filter((room) => match(room.title))
          .slice(0, 5)
          .map((room) => ({
            id: `room-${room.id}`,
            label: room.title,
            hint: t('palette.roomHint'),
            icon: MessagesSquare,
            section: t('palette.rooms'),
            run: () => {
              dispatch(uiActions.selectRoom(room.id))
              go(viewUri('rooms'))
            },
          }))
      : []

    // 设置分区也进面板：⌘K →「通知 / 快捷键」比在设置里翻侧栏快。
    const settingsItems: Item[] = needle
      ? searchSettings(query, SETTINGS_SECTIONS, t)
          .slice(0, 5)
          .map((section) => ({
            id: `settings-${section.id}`,
            label: t(section.labelKey),
            hint: t('palette.settingsHint'),
            icon: section.icon,
            section: t('palette.settings'),
            run: () => {
              dispatch(uiActions.openSettings(section.id))
              setQuery('')
              setIndex(0)
            },
          }))
      : []

    // 常驻动作：面板为空时也给一条「继续干活」的路，并标出它的快捷键。
    const actionItems: Item[] = match(t('palette.quickAdd'))
      ? [
          {
            id: 'quick-add',
            label: t('palette.quickAdd'),
            keys: shortcutLabel('quickAdd', os) ?? undefined,
            icon: Plus,
            section: t('palette.actions'),
            run: () => {
              close()
              focusQuickAdd()
            },
          },
        ]
      : []

    const assistantItems: Item[] = match(`${t('assistant.title')} ask assistant agent`)
      ? [
          {
            id: 'ask-assistant',
            label: t('assistant.title'),
            hint: t('assistant.inputPlaceholder'),
            keys: shortcutLabel('dockAgent', os) ?? undefined,
            icon: Sparkles,
            section: t('palette.actions'),
            run: () => {
              close()
              dispatch(uiActions.setAutopilotInputOpen(true))
            },
          },
        ]
      : []

    const skillItems: Item[] = needle
      ? currentSkillCatalog()
          .skills.filter((skill) => match(skill.name) || match(skill.description))
          .slice(0, 6)
          .map((skill) => ({
            id: `skill-${skill.id}`,
            label: skill.name,
            hint: t('palette.skillHint'),
            icon: Sparkles,
            section: t('palette.skills'),
            run: () => {
              dispatch(uiActions.setView({ kind: 'skills' }))
              dispatch(uiActions.selectSkill(skill.id))
              close()
            },
          }))
      : []

    return [
      ...createItems,
      ...actionItems,
      ...assistantItems,
      ...lists,
      ...projectItems,
      ...roomItems,
      ...taskItems,
      ...skillItems,
      ...tagItems,
      ...settingsItems,
    ]
  }, [query, projects, rooms, tags, tasks, t, lang, go, close, createTask, dispatch, os])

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
            onChange={(event) => {
              setQuery(event.target.value)
              // A new query means a new list; the old cursor is meaningless.
              setIndex(0)
            }}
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
            placeholder={t('palette.placeholder')}
            className="h-6 min-w-0 flex-1 bg-transparent text-[14px] outline-none placeholder:text-muted/70"
          />
          <Kbd>esc</Kbd>
        </div>

        <div ref={listRef} className="max-h-[380px] overflow-y-auto p-1.5">
          {items.length === 0 ? (
            <div className="px-3 py-8 text-center text-[12.5px] text-muted">{t('palette.nothing')}</div>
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
                  {item.keys ? <Kbd>{item.keys}</Kbd> : null}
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
