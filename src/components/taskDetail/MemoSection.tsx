import { NotebookPen, Pin, Plus } from 'lucide-react'
import { cn } from '@/lib/utils'
import { SECTION_LABEL } from '@/lib/styles'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { entitiesActions } from '@/store/librarySlice'
import { uiActions } from '@/store/uiSlice'
import { selectMemosForTask } from '@/store/selectors'
import { type Task } from '@/shared/types'
import { formatDateTime } from '@/shared/dates'
import { makeMemo } from '@/lib/tasks'
import { markdown } from '@/lib/markdown'
import { useT } from '@/i18n'

export function MemoSection({ task }: { task: Task }) {
  const dispatch = useAppDispatch()
  const { t, tn, lang } = useT()
  const memos = useAppSelector((state) => selectMemosForTask(state, task.id))

  const create = () => {
    const memo = makeMemo({ taskId: task.id })
    dispatch(entitiesActions.memoCreated(memo))
    dispatch(uiActions.openMemo(memo.id))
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
            const excerpt = markdown.plain(memo.body, 88)
            return (
              <button
                key={memo.id}
                type="button"
                onClick={() => dispatch(uiActions.openMemo(memo.id))}
                className="group flex w-full items-start gap-2 rounded-lg border border-transparent px-2.5 py-2 text-left transition-colors hover:border-line hover:bg-hover"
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
            )
          })}
        </div>
      )}
    </div>
  )
}
