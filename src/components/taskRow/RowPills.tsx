import { useState } from 'react'
import { Check } from 'lucide-react'
import { cn } from '@/lib/utils'
import { POPOVER_ITEM } from '@/lib/styles'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { entitiesActions } from '@/store/librarySlice'
import { selectTags } from '@/store/selectors'
import type { KanbanStage, Tag, Task } from '@/shared/types'
import { STAGE_DOT, STAGE_LABEL } from '@/lib/stages'
import { useT } from '@/i18n'
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover'

const STAGES: KanbanStage[] = ['inbox', 'todo', 'doing', 'done']

function stop(event: React.MouseEvent) {
  // The row opens the detail on click; pills edit in place instead.
  event.stopPropagation()
}

/** Inline stage pill: click to move the card without opening its detail. */
export function StagePill({ task }: { task: Task }) {
  const dispatch = useAppDispatch()
  const { t } = useT()
  const [open, setOpen] = useState(false)
  const stage = task.stage

  const choose = (next: KanbanStage) => {
    if (next !== stage) dispatch(entitiesActions.taskStageChanged({ id: task.id, stage: next }))
    setOpen(false)
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          onClick={stop}
          className="inline-flex h-[20px] items-center gap-1 rounded-full px-1.5 text-[11px] font-medium transition-colors"
          style={{
            backgroundColor: `color-mix(in oklab, ${STAGE_DOT[stage]} 14%, transparent)`,
            color: STAGE_DOT[stage],
          }}
        >
          <span className="size-1.5 rounded-full" style={{ backgroundColor: STAGE_DOT[stage] }} />
          {t(STAGE_LABEL[stage])}
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[150px] p-1" onClick={stop}>
        {STAGES.map((option) => (
          <button
            key={option}
            type="button"
            onClick={() => choose(option)}
            className={cn(POPOVER_ITEM, 'justify-between')}
          >
            <span className="flex items-center gap-2">
              <span className="size-1.5 rounded-full" style={{ backgroundColor: STAGE_DOT[option] }} />
              {t(STAGE_LABEL[option])}
            </span>
            {option === stage ? <Check className="size-3.5 text-accent" /> : null}
          </button>
        ))}
      </PopoverContent>
    </Popover>
  )
}

/** Tag pill: click to toggle the card's tags in place. */
export function TagMenuPill({ task, tag }: { task: Task; tag: Tag }) {
  const dispatch = useAppDispatch()
  const { t } = useT()
  const tags = useAppSelector(selectTags)
  const [open, setOpen] = useState(false)

  const toggle = (tagId: string) => {
    const next = task.tagIds.includes(tagId)
      ? task.tagIds.filter((id) => id !== tagId)
      : [...task.tagIds, tagId]
    dispatch(entitiesActions.taskUpdated({ id: task.id, patch: { tagIds: next } }))
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          onClick={stop}
          className="inline-flex h-[20px] items-center gap-1 rounded-full px-1.5 text-[11px] font-medium transition-opacity hover:opacity-80"
          style={{ backgroundColor: `${tag.color}18`, color: tag.color }}
        >
          <span className="size-1.5 rounded-full" style={{ backgroundColor: tag.color }} />
          {tag.title}
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[190px] p-1" onClick={stop}>
        <div className="max-h-52 overflow-y-auto">
          {tags.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => toggle(item.id)}
              className={POPOVER_ITEM}
            >
              <span className="size-2 rounded-full" style={{ backgroundColor: item.color }} />
              {item.title}
              {task.tagIds.includes(item.id) ? (
                <Check className="ml-auto size-3.5 text-accent" />
              ) : null}
            </button>
          ))}
          {tags.length === 0 ? (
            <div className="px-2 py-2 text-[12px] text-muted">{t('detail.noTags')}</div>
          ) : null}
        </div>
      </PopoverContent>
    </Popover>
  )
}
