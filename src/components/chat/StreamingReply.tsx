import type { Dispatch, SetStateAction } from 'react'
import { cn } from '@/lib/utils'
import { Button } from '../ui/button'
import { respondSeat } from '@/lib/seatChat'
import { useT } from '@/i18n'
import type { StreamingReplyState } from './useSeatStream'

export function StreamingReply({
  streaming,
  setStreaming,
}: {
  streaming: StreamingReplyState
  setStreaming: Dispatch<SetStateAction<StreamingReplyState | null>>
}) {
  const { t } = useT()

  return (
    <div className="flex items-start gap-2 px-1 py-2">
      <span className="mt-[3px] size-1.5 shrink-0 animate-pulse rounded-full bg-accent" />
      <div className="min-w-0 flex-1">
        <div className="mb-1 text-[10.5px] font-mono text-muted/80">{streaming.seat}</div>
        {streaming.tools.length > 0 ? (
          <div className="mb-1 flex flex-wrap gap-1">
            {streaming.tools.map((tool, index) => (
              <span
                key={`${tool.name}-${index}`}
                className={cn(
                  'rounded border px-1.5 py-[1px] font-mono text-[10px]',
                  tool.status === 'error'
                    ? 'border-danger/40 text-danger'
                    : tool.status === 'end'
                      ? 'border-line text-muted'
                      : 'border-accent/40 text-accent',
                )}
              >
                {tool.name}
              </span>
            ))}
          </div>
        ) : null}
        {streaming.permission ? (
          <div className="mb-2 rounded-lg border border-warning/50 bg-warning/10 px-2.5 py-2">
            <div className="text-[12px] font-medium">{streaming.permission.title}</div>
            {streaming.permission.message ? (
              <pre className="mt-1 max-h-24 overflow-auto whitespace-pre-wrap break-words font-mono text-[10.5px] text-muted">
                {streaming.permission.message}
              </pre>
            ) : null}
            <div className="mt-2 flex items-center gap-1.5">
              <Button
                size="sm"
                onClick={() => {
                  void respondSeat(streaming.threadKey, streaming.permission!.requestId, true)
                  setStreaming((state) => (state ? { ...state, permission: null } : state))
                }}
              >
                {t('chat.seatAllow')}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  void respondSeat(streaming.threadKey, streaming.permission!.requestId, false)
                  setStreaming((state) => (state ? { ...state, permission: null } : state))
                }}
              >
                {t('chat.seatDeny')}
              </Button>
            </div>
          </div>
        ) : null}
        <div className="whitespace-pre-wrap break-words text-[13px] leading-[1.55] text-fg/90">
          {streaming.text || t('chat.seatThinking', { name: streaming.seat })}
          <span className="ml-0.5 inline-block h-[13px] w-[6px] animate-pulse bg-accent/70 align-[-2px]" />
        </div>
      </div>
    </div>
  )
}
