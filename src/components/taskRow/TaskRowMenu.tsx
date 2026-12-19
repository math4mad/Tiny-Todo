import * as ContextMenu from '@radix-ui/react-context-menu'
import {
  Check,
  CheckCircle2,
  Circle,
  Copy,
  Link2,
  MoreHorizontal,
  Pin,
  PinOff,
  RotateCcw,
  Send,
  Sparkles,
  Trash2,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { ICON_BTN, MENU_ITEM, MENU_ITEM_DANGER } from '@/lib/styles'
import { useT } from '@/i18n'
import { canHandInForReview } from '@/shared/review'
import type { Task } from '@/shared/types'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu'
import type { TaskRowActions } from './useTaskRowActions'

/** Right-click menu items: the same actions as the hover dropdown plus the full set. */
export function TaskRowContextMenuItems({
  task,
  actions,
}: {
  task: Task
  actions: TaskRowActions
}) {
  const { t } = useT()

  return (
    <>
      {actions.canStartAutopilot ? (
        <ContextMenu.Item className={MENU_ITEM} onSelect={actions.startAutopilot}>
          <Sparkles className="size-3.5 text-muted" />{' '}
          {t('task.startAutopilot', { executor: actions.autopilotExecutor })}
        </ContextMenu.Item>
      ) : null}
      <ContextMenu.Item className={MENU_ITEM} onSelect={actions.toggleComplete}>
        {actions.done ? (
          <Circle className="size-3.5 text-muted" />
        ) : (
          <CheckCircle2 className="size-3.5 text-muted" />
        )}
        {actions.done ? t('task.incomplete') : t('task.complete')}
      </ContextMenu.Item>
      <ContextMenu.Item className={MENU_ITEM} onSelect={actions.togglePin}>
        {task.pinned ? (
          <PinOff className="size-3.5 text-muted" />
        ) : (
          <Pin className="size-3.5 text-muted" />
        )}
        {task.pinned ? t('task.unpin') : t('task.pin')}
      </ContextMenu.Item>
      {task.reviewAt ? (
        <>
          <ContextMenu.Item className={MENU_ITEM} onSelect={actions.acceptReview}>
            <Check className="size-3.5 text-muted" /> {t('task.reviewAccept')}
          </ContextMenu.Item>
          <ContextMenu.Item className={MENU_ITEM} onSelect={actions.select}>
            <RotateCcw className="size-3.5 text-muted" /> {t('task.reviewBack')}
          </ContextMenu.Item>
        </>
      ) : canHandInForReview(task) ? (
        <ContextMenu.Item className={MENU_ITEM} onSelect={actions.requestReview}>
          <CheckCircle2 className="size-3.5 text-muted" /> {t('task.requestReview')}
        </ContextMenu.Item>
      ) : null}
      {task.status === 'open' ? (
        <ContextMenu.Item className={MENU_ITEM} onSelect={actions.sendToPi}>
          <Send className="size-3.5 text-muted" /> {t('task.sendToPi')}
        </ContextMenu.Item>
      ) : null}
      <ContextMenu.Separator className="-mx-1 my-1 h-px bg-line" />
      <ContextMenu.Item className={MENU_ITEM} onSelect={actions.scheduleToday}>
        {t('task.scheduleToday')}
      </ContextMenu.Item>
      <ContextMenu.Item className={MENU_ITEM} onSelect={actions.scheduleTomorrow}>
        {t('task.scheduleTomorrow')}
      </ContextMenu.Item>
      <ContextMenu.Item className={MENU_ITEM} onSelect={actions.scheduleSomeday}>
        {t('task.moveSomeday')}
      </ContextMenu.Item>
      <ContextMenu.Item className={MENU_ITEM} onSelect={actions.clearSchedule}>
        {t('task.clearSchedule')}
      </ContextMenu.Item>
      <ContextMenu.Separator className="-mx-1 my-1 h-px bg-line" />
      <ContextMenu.Item className={MENU_ITEM} onSelect={actions.copyMarkdownLink}>
        <Link2 className="size-3.5" /> {t('task.copyLinkMarkdown')}
      </ContextMenu.Item>
      <ContextMenu.Item className={MENU_ITEM} onSelect={actions.copyUri}>
        <Copy className="size-3.5" /> {t('task.copyLink')}
      </ContextMenu.Item>
      <ContextMenu.Separator className="-mx-1 my-1 h-px bg-line" />
      <ContextMenu.Item className={MENU_ITEM_DANGER} onSelect={actions.remove}>
        <Trash2 className="size-3.5" /> {t('task.delete')}
      </ContextMenu.Item>
    </>
  )
}

/** Hover actions dropdown on the right edge of a task row. */
export function TaskRowActionsMenu({
  task,
  actions,
}: {
  task: Task
  actions: TaskRowActions
}) {
  const { t } = useT()

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className={cn(ICON_BTN, 'hover:bg-active')}
          aria-label={t('task.actions')}
          onClick={(event) => event.stopPropagation()}
        >
          <MoreHorizontal className="size-3.5" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={actions.toggleComplete}>
          {actions.done ? t('task.incomplete') : t('task.complete')}
        </DropdownMenuItem>
        {task.status === 'open' ? (
          <DropdownMenuItem onSelect={actions.sendToPi}>{t('task.sendToPi')}</DropdownMenuItem>
        ) : null}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={actions.scheduleToday}>
          {t('task.scheduleToday')}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={actions.scheduleTomorrow}>
          {t('task.scheduleTomorrow')}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={actions.scheduleSomeday}>
          {t('task.moveSomeday')}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={actions.clearSchedule}>
          {t('task.clearSchedule')}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem className="text-danger" onSelect={actions.remove}>
          {t('task.delete')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
