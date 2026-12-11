import { cn } from '@/lib/utils'
import { SECTION_LABEL } from '@/lib/styles'
import type { Task } from '@/shared/types'
import { useT } from '@/i18n'
import { Textarea } from '../ui/input'

/** The free-form notes field (markdown is rendered elsewhere, this is the raw text). */
export function NotesField({
  task,
  onChange,
}: {
  task: Task
  onChange: (notes: string) => void
}) {
  const { t } = useT()
  return (
    <div>
      <div className={cn('mb-1.5', SECTION_LABEL)}>{t('detail.notes')}</div>
      <Textarea
        value={task.notes}
        onChange={(event) => onChange(event.target.value)}
        placeholder={t('detail.notesPlaceholder')}
        rows={4}
        className="rounded-md border-transparent bg-hover/45 px-3 py-2.5 text-[13px] leading-[1.65] shadow-none focus:border-accent/25 focus:bg-panel focus:ring-[3px] focus:ring-accent/[0.08]"
      />
    </div>
  )
}
