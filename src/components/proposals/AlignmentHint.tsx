import { CircleAlert, CircleCheck } from 'lucide-react'
import type { AlignmentPresence } from '@/shared/alignment'
import { useT } from '@/i18n'

/**
 * Stage ① soft readiness hint: shows whether the three pinned alignment memos
 * exist using memo summaries (titles / pinned), never the memo body.
 */
export function AlignmentHint({ presence }: { presence: AlignmentPresence }) {
  const { t } = useT()
  if (presence.ready) {
    return (
      <span
        title={t('proposal.alignmentReady')}
        className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[#30d158]/25 bg-[#30d158]/10 px-1.5 py-px text-caption text-[#2aa84a]"
      >
        <CircleCheck className="size-3" />
        {t('proposal.alignmentReadyShort')}
      </span>
    )
  }
  const items = presence.missing.join(' / ')
  return (
    <span
      title={t('proposal.alignmentMissing', { items })}
      className="inline-flex shrink-0 items-center gap-1 rounded-md border border-line-strong bg-hover/50 px-1.5 py-px text-caption text-muted"
    >
      <CircleAlert className="size-3" />
      {t('proposal.alignmentMissingShort', { items })}
    </span>
  )
}
