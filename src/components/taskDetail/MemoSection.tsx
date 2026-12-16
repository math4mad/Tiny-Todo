import { Copy, Link2, MessageSquare, NotebookPen, Pin, Plus } from 'lucide-react'
import { cn } from '@/lib/utils'
import { ICON_BTN, SECTION_LABEL } from '@/lib/styles'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { entitiesActions } from '@/store/librarySlice'
import { uiActions } from '@/store/uiSlice'
import { selectMemosForTask } from '@/store/selectors'
import { type Memo, type Task } from '@/shared/types'
import { formatDateTime } from '@/shared/dates'
import { memoUri } from '@/shared/uri'
import { memoChatContextRef } from '@/shared/chatContext'
import { useReferenceToChat } from '@/hooks/useChatContextActions'
import { makeMemo } from '@/lib/tasks'
import { useT } from '@/i18n'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu'

export function MemoSection({ task }: { task: Task }) {
  const dispatch = useAppDispatch()
  const { t, tn, lang } = useT()
  const referenceChat = useReferenceToChat()
  const memos = useAppSelector((state) => selectMemosForTask(state, task.id))

  const create = () => {
    const memo = makeMemo({ taskId: task.id })
    dispatch(entitiesActions.memoCreated(memo))
    dispatch(uiActions.openMemo(memo.id))
  }

  /**
   * Stage 48 — the memo as a pasteable link, same two shapes as a to-do card:
   * markdown `[title](tiny-todo://memos/…)` for chat and docs, bare URI for
   * agents. Available without opening the memo, since a card is often read
   * just to hand the memo to someone else.
   */
  const copyLink = async (memo: Memo, asMarkdown: boolean) => {
    const uri = memoUri(memo.id)
    // Stage 50 — the row only carries the excerpt, which is enough for a label.
    const label = (memo.title.trim() || memo.excerpt.trim().slice(0, 80) || memo.id).replace(
      /\]/g,
      '\\]',
    )
    const text = asMarkdown ? `[${label}](${uri})` : uri
    try {
      await navigator.clipboard.writeText(text)
      dispatch(uiActions.showToast({ message: t('memo.linkCopied', { uri: text }) }))
    } catch {
      dispatch(uiActions.showToast({ message: text }))
    }
  }

  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <div className={cn('flex items-center gap-2', SECTION_LABEL)}>
          {t('memo.memos')}
          {memos.length > 0 ? (
            <span className="text-[10.5px] font-medium normal-case tracking-normal text-muted/80">
              {tn('memo.count', memos.length)}
            </span>
          ) : null}
        </div>
        <button
          type="button"
          onClick={create}
          className="flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium text-accent transition-colors hover:bg-accent-soft"
        >
          <Plus className="size-3" /> {t('memo.new')}
        </button>
      </div>

      {memos.length === 0 ? (
        <button
          type="button"
          onClick={create}
          className="flex w-full flex-col items-start gap-1 rounded-lg border border-dashed border-line px-3 py-2.5 text-left transition-colors hover:border-accent/40 hover:bg-accent-soft/40"
        >
          <span className="flex items-center gap-1.5 text-[12px] font-medium text-soft">
            <NotebookPen className="size-3.5 text-muted" /> {t('memo.empty')}
          </span>
          <span className="text-[11px] text-muted">{t('memo.emptyHint')}</span>
        </button>
      ) : (
        <div className="space-y-1">
          {memos.map((memo) => {
            const excerpt = memo.excerpt
            return (
              <div
                key={memo.id}
                className="group relative flex items-start rounded-lg border border-transparent transition-colors hover:border-line hover:bg-hover"
              >
                <button
                  type="button"
                  onClick={() => dispatch(uiActions.openMemo(memo.id))}
                  className="flex w-full min-w-0 items-start gap-2 px-2.5 py-2 text-left"
                >
                  <NotebookPen className="mt-[2px] size-3.5 shrink-0 text-muted/70 group-hover:text-accent" />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5">
                      <span className="truncate text-[12.5px] font-medium text-fg">
                        {memo.title.trim() || t('memo.untitled')}
                      </span>
                      {memo.pinned ? <Pin className="size-2.5 shrink-0 text-accent" /> : null}
                    </span>
                    <span className="mt-0.5 line-clamp-2 block text-[11.5px] leading-[1.45] text-muted">
                      {excerpt || t('memo.noContent')}
                    </span>
                    <span className="mt-0.5 block text-[10px] text-muted/70">
                      {formatDateTime(memo.updatedAt, lang)}
                    </span>
                  </span>
                </button>
                {/* Overlaid on the row's tail so the title keeps its full
                    width when the row isn't hovered. Stays visible while its
                    menu is open — the pointer has left the row by then. */}
                <div className="absolute right-1 top-1.5 flex items-center rounded-md bg-hover opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100 [&:has([data-state=open])]:opacity-100">
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <button
                        type="button"
                        className={ICON_BTN}
                        title={t('memo.copyLink')}
                        aria-label={t('memo.copyLink')}
                      >
                        <Link2 className="size-3.5" />
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onSelect={() => void copyLink(memo, true)}>
                        <Link2 className="size-3.5" /> {t('memo.copyLinkMarkdown')}
                      </DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => void copyLink(memo, false)}>
                        <Copy className="size-3.5" /> {t('memo.copyLink')}
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onSelect={() =>
                          referenceChat(memoChatContextRef(memo), { taskId: task.id })
                        }
                      >
                        <MessageSquare className="size-3.5" /> {t('memo.referenceChat')}
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
