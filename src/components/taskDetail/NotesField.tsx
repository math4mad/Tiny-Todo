import { useEffect, useMemo, useRef, useState } from 'react'
import { Eye, PenLine } from 'lucide-react'
import { cn } from '@/lib/utils'
import { SECTION_LABEL } from '@/lib/styles'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import {
  selectMemos,
  selectProjects,
  selectProposals,
  selectTasks,
} from '@/store/selectors'
import type { Task } from '@/shared/types'
import { markdown } from '@/lib/markdown'
import { useMarkdownSettings } from '@/lib/markdown/features'
import { navigateTodoLink } from '@/lib/todoLinks'
import { useEntityResolver } from '@/lib/entityRefs'
import { useMentionMenu } from '@/hooks/useMentionMenu'
import { useCreateTask } from '@/hooks/useCreateTask'
import { openExternal } from '@/lib/bridge'
import { useT } from '@/i18n'
import { MentionMenu } from '../mention/MentionMenu'
import { Textarea } from '../ui/input'

type Mode = 'write' | 'preview'

const MODE_KEY = 'todo.notes.mode'

function readMode(): Mode {
  if (typeof localStorage === 'undefined') return 'write'
  const saved = localStorage.getItem(MODE_KEY)
  return saved === 'preview' ? 'preview' : 'write'
}

/**
 * Task NOTES — a small markdown editor with Write / Preview toggle.
 *
 * Notes are shorter than memos, so there's no split mode and no toolbars.
 * Plain `tiny-todo://…` URIs and markdown `[label](tiny-todo://…)` links
 * both resolve through `navigateTodoLink`; `https://…` links go through
 * `openExternal`, same as MemoEditor's preview pane.
 */
export function NotesField({
  task,
  onChange,
}: {
  task: Task
  onChange: (notes: string) => void
}) {
  const dispatch = useAppDispatch()
  const { t } = useT()
  const projects = useAppSelector(selectProjects)
  const memos = useAppSelector(selectMemos)
  const proposals = useAppSelector(selectProposals)
  const tasks = useAppSelector(selectTasks)
  const [mode, setMode] = useState<Mode>(readMode)
  const [draft, setDraft] = useState(task.notes)
  const dirty = useRef(false)
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)
  const createTask = useCreateTask()
  // The timer and the unmount flush run after the render that scheduled them,
  // so they read the latest draft/onChange from here instead of closing over
  // stale props (the parent passes a fresh onChange on every render).
  const latest = useRef({ draft: task.notes, onChange })

  useEffect(() => {
    latest.current.onChange = onChange
  }, [onChange])

  useEffect(() => {
    localStorage.setItem(MODE_KEY, mode)
  }, [mode])

  // Adopt notes that changed underneath us (an agent, or another Mac), but
  // never clobber what the user is typing right now. The TaskDetail pane keys
  // this field by task id, so a different to-do always starts from its notes.
  useEffect(() => {
    if (dirty.current) return
    setDraft(task.notes)
  }, [task.notes])

  // Debounced save — 300ms is enough; notes are small.
  useEffect(() => {
    if (!dirty.current) return
    const timer = setTimeout(() => {
      dirty.current = false
      latest.current.onChange(latest.current.draft)
    }, 300)
    return () => clearTimeout(timer)
  }, [draft])

  // Flush on unmount so closing the detail panel never drops the last keystroke.
  useEffect(
    () => () => {
      if (!dirty.current) return
      dirty.current = false
      latest.current.onChange(latest.current.draft)
    },
    [],
  )

  const applyDraft = (next: string) => {
    latest.current.draft = next
    dirty.current = true
    setDraft(next)
  }

  const { menu, track, handleKeyDown, pick, setActiveIndex } = useMentionMenu({
    value: draft,
    onChange: applyDraft,
    textareaRef,
    onCreateTask: (query) =>
      createTask(query, task.projectId ? { projectId: task.projectId } : {}),
  })

  const { features } = useMarkdownSettings()
  const resolveRef = useEntityResolver()
  const previewHtml = useMemo(
    () => markdown.render(draft, { features, resolveRef, missingRefLabel: t('ref.missing') }),
    [draft, features, resolveRef, t],
  )

  const onPreviewClick = (event: React.MouseEvent<HTMLDivElement>) => {
    const anchor = (event.target as HTMLElement).closest('a')
    if (!anchor) return
    event.preventDefault()
    const href = anchor.getAttribute('href')
    if (!href) return
    // Stage 48 — a todo link opens inside the app; only real URLs leave it.
    if (navigateTodoLink(href, { dispatch, projects, memos, tasks, proposals })) return
    openExternal(href)
  }

  return (
    <div>
      <div className="mb-1.5 flex items-center gap-2">
        <span className={SECTION_LABEL}>{t('detail.notes')}</span>
        <div className="ml-auto flex items-center gap-0.5 rounded-md border border-line bg-panel/60 p-0.5">
          <button
            type="button"
            onClick={() => setMode('write')}
            title={t('notes.write')}
            aria-label={t('notes.write')}
            aria-pressed={mode === 'write'}
            className={cn(
              'flex h-[22px] items-center gap-1 rounded px-1.5 text-[10.5px] font-medium transition-colors',
              mode === 'write' ? 'bg-accent-soft text-accent' : 'text-muted hover:bg-hover hover:text-fg',
            )}
          >
            <PenLine className="size-3" />
          </button>
          <button
            type="button"
            onClick={() => setMode('preview')}
            title={t('notes.preview')}
            aria-label={t('notes.preview')}
            aria-pressed={mode === 'preview'}
            className={cn(
              'flex h-[22px] items-center gap-1 rounded px-1.5 text-[10.5px] font-medium transition-colors',
              mode === 'preview' ? 'bg-accent-soft text-accent' : 'text-muted hover:bg-hover hover:text-fg',
            )}
          >
            <Eye className="size-3" />
          </button>
        </div>
      </div>

      {mode === 'write' ? (
        <div className="relative">
          {menu ? (
            <MentionMenu
              groups={menu.groups}
              create={menu.create}
              activeIndex={menu.activeIndex}
              onPick={pick}
              onHover={setActiveIndex}
              className="bottom-full left-0 mb-1.5"
            />
          ) : null}
          <Textarea
            ref={textareaRef}
            value={draft}
            onChange={(event) => {
              applyDraft(event.target.value)
              track(event.target.value, event.target.selectionStart)
            }}
            onKeyDown={handleKeyDown}
            placeholder={t('detail.notesPlaceholder')}
            rows={4}
            className="rounded-md border-transparent bg-hover/45 px-3 py-2.5 text-[13px] leading-[1.65] shadow-none focus:border-accent/25 focus:bg-panel focus:ring-[3px] focus:ring-accent/[0.08]"
          />
        </div>
      ) : (
        draft.trim() ? (
          <div
            onClick={onPreviewClick}
            className="rounded-md border border-line/50 bg-panel/40 px-3 py-2.5 text-[13px]"
          >
            <div className="memo-prose" dangerouslySetInnerHTML={{ __html: previewHtml }} />
          </div>
        ) : (
          <div className="rounded-md border border-line/30 bg-hover/25 px-3 py-2.5 text-[12.5px] text-muted/60">
            {t('detail.notesPlaceholder')}
          </div>
        )
      )}
    </div>
  )
}
