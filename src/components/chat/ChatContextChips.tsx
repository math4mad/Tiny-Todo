import { FolderKanban, ListTodo, NotebookPen, Waypoints, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { uiActions } from '@/store/uiSlice'
import { selectMemos, selectProjects, selectProposals, selectTasks } from '@/store/selectors'
import {
  chatContextLabel,
  chatContextRefKey,
  chatContextUri,
  type ChatContextSources,
} from '@/shared/chatContext'
import type { ChatContextKind, ChatContextRef } from '@/shared/types'
import { navigateTodoLink } from '@/lib/todoLinks'
import { useT } from '@/i18n'

const ICONS: Record<ChatContextKind, typeof ListTodo> = {
  task: ListTodo,
  proposal: Waypoints,
  memo: NotebookPen,
  project: FolderKanban,
}

/**
 * P0 — context reference chips shared by the composer and message bubbles.
 * Clicking opens the referenced task/proposal/memo/project through the app's
 * normal `tiny-todo://` router; the optional X removes a chip from a draft.
 */
export function ChatContextChips({
  refs,
  onRemove,
  align = 'start',
  className,
}: {
  refs: readonly ChatContextRef[] | undefined
  onRemove?: (ref: ChatContextRef) => void
  align?: 'start' | 'end'
  className?: string
}) {
  const dispatch = useAppDispatch()
  const { t } = useT()
  const tasks = useAppSelector(selectTasks)
  const memos = useAppSelector(selectMemos)
  const projects = useAppSelector(selectProjects)
  const proposals = useAppSelector(selectProposals)
  if (!refs || refs.length === 0) return null
  const lookup: ChatContextSources = { tasks, memos, projects, proposals }
  const open = (ref: ChatContextRef) => {
    const uri = chatContextUri(ref, lookup)
    if (!uri) {
      dispatch(
        uiActions.showToast({
          message: t('chat.contextUnavailable', { label: chatContextLabel(ref, lookup) }),
        }),
      )
      return
    }
    navigateTodoLink(uri, { dispatch, projects, memos, tasks, proposals })
  }
  return (
    <div
      className={cn(
        'flex min-w-0 flex-wrap items-center gap-1',
        align === 'end' && 'justify-end',
        className,
      )}
    >
      {refs.map((ref) => {
        const Icon = ICONS[ref.kind]
        const label = chatContextLabel(ref, lookup)
        const uri = chatContextUri(ref, lookup)
        return (
          <span
            key={chatContextRefKey(ref)}
            data-chat-context-chip={ref.kind}
            className="inline-flex max-w-full items-center gap-0.5 rounded-full border border-accent/25 bg-accent-soft/80 pl-1.5 pr-0.5 text-[10.5px] leading-[18px] text-accent"
          >
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation()
                open(ref)
              }}
              title={uri ?? label}
              className="flex min-w-0 max-w-[190px] items-center gap-1 rounded-full text-left transition-colors hover:text-fg"
            >
              <Icon className="size-2.5 shrink-0" />
              <span className="truncate font-medium">{label}</span>
            </button>
            {onRemove ? (
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation()
                  onRemove(ref)
                }}
                title={t('chat.removeContext')}
                aria-label={t('chat.removeContext')}
                className="grid size-[18px] shrink-0 place-items-center rounded-full text-accent/70 transition-colors hover:bg-accent/15 hover:text-fg"
              >
                <X className="size-2.5" />
              </button>
            ) : null}
          </span>
        )
      })}
    </div>
  )
}
