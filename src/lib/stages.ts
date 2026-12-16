import type { KanbanStage } from '@/shared/types'
import type { MessageKey } from '@/i18n'

export const STAGE_LABEL: Record<KanbanStage, MessageKey> = {
  inbox: 'kanban.inbox',
  todo: 'kanban.todo',
  doing: 'kanban.doing',
  done: 'kanban.done',
}

/** Same tokens the board columns and the markdown reference dots use. */
export const STAGE_DOT: Record<KanbanStage, string> = {
  inbox: 'var(--muted)',
  todo: 'var(--info)',
  doing: 'var(--warning)',
  done: 'var(--success)',
}
