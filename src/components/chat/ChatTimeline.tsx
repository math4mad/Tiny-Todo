import { CircleCheck, CircleAlert, Loader2, ShieldQuestion } from 'lucide-react'
import type { ChatTimelineItem } from '@/shared/types'
import { useT } from '@/i18n'

/** P1 — collapsed tool / approval timeline persisted on a seat reply. */
export function ChatTimeline({ items }: { items: ChatTimelineItem[] | undefined }) {
  const { t } = useT()
  if (!items || items.length === 0) return null
  return (
    <details
      data-chat-timeline
      className="mt-1.5 max-w-[85%] rounded-md border border-line/70 bg-panel/60 px-2 py-1 text-[10.5px] text-muted"
    >
      <summary className="cursor-pointer select-none font-medium text-soft">
        {t('chat.timelineSummary', { n: items.length })}
      </summary>
      <ul className="mt-1 space-y-1">
        {items.map((item, index) =>
          item.kind === 'tool' ? (
            <li key={`tool-${index}`} className="flex items-start gap-1.5">
              {item.status === 'start' ? (
                <Loader2 className="mt-[1px] size-3 shrink-0 animate-spin text-accent" />
              ) : item.status === 'error' ? (
                <CircleAlert className="mt-[1px] size-3 shrink-0 text-danger" />
              ) : (
                <CircleCheck className="mt-[1px] size-3 shrink-0 text-[#30d158]" />
              )}
              <span className="min-w-0 break-words">
                <span className="font-mono text-soft">{item.name}</span>
                {item.summary ? <span className="text-muted"> · {item.summary}</span> : null}
              </span>
            </li>
          ) : (
            <li key={`permission-${index}`} className="flex items-start gap-1.5">
              <ShieldQuestion className="mt-[1px] size-3 shrink-0 text-warning" />
              <span className="min-w-0 break-words">
                <span className="text-soft">{item.title}</span>
                {item.message ? <span className="text-muted"> · {item.message}</span> : null}
                {item.decision ? (
                  <span className="ml-1 font-medium text-fg">
                    ({item.decision === 'allow' ? t('chat.seatAllow') : t('chat.seatDeny')})
                  </span>
                ) : (
                  <span className="ml-1 text-warning">({t('chat.permissionPending')})</span>
                )}
              </span>
            </li>
          ),
        )}
      </ul>
    </details>
  )
}
