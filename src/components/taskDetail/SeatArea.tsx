import { SECTION_LABEL } from '@/lib/styles'
import type { Task } from '@/shared/types'
import { useT } from '@/i18n'
import { ChatThread } from '../chat/ChatThread'
import { SeatBar } from '../SeatBar'

/**
 * Stage 31 — the seats this project can hand the to-do to, and the to-do's
 * chat thread with them.
 */
export function SeatArea({ task }: { task: Task }) {
  const { t } = useT()
  return (
    <div className="mt-5 border-t border-line pt-4">
      <div className="mb-2 flex items-center gap-2">
        <div className={SECTION_LABEL}>{t('seat.title')}</div>
        <SeatBar projectId={task.projectId} compact />
      </div>
      <ChatThread scope={{ kind: 'task', taskId: task.id, projectId: task.projectId }} />
    </div>
  )
}
