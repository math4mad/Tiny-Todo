import { Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { TranslateFn } from '@/i18n'
import type { ChatRoomStatus } from '@/shared/types'

export function ServiceChip({
  service,
  serviceBusy,
  running,
  t,
  onToggle,
  onAuto,
}: {
  service: ChatRoomStatus | null
  serviceBusy: boolean
  running: boolean
  t: TranslateFn
  onToggle: () => void
  onAuto: () => void
}) {
  const label = !service
    ? t('rooms.chatroomChecking')
    : service.state === 'running'
      ? t('rooms.chatroomRunning')
      : service.state === 'starting'
        ? t('rooms.chatroomStarting')
        : service.state === 'error'
          ? t('rooms.chatroomError')
          : t('rooms.chatroomStopped')

  return (
    <div
      className="flex items-center gap-1.5 rounded-full border border-line px-2 py-1"
      title={
        service
          ? [service.url, service.pid ? `pid ${service.pid}` : '', service.managed ? t('rooms.chatroomManaged') : '']
              .filter(Boolean)
              .join(' · ')
          : undefined
      }
    >
      <span
        className={cn(
          'size-1.5 shrink-0 rounded-full',
          running
            ? 'bg-accent'
            : service?.state === 'error'
              ? 'bg-danger'
              : 'bg-muted/40',
        )}
      />
      <span className="whitespace-nowrap text-[10.5px] text-muted">{label}</span>
      <button
        type="button"
        disabled={serviceBusy || service?.state === 'starting'}
        onClick={() => void onToggle()}
        className="rounded px-1 text-[10.5px] font-medium text-accent transition-colors hover:bg-hover disabled:opacity-40"
      >
        {serviceBusy ? (
          <Loader2 className="size-3 animate-spin" />
        ) : running ? (
          t('rooms.chatroomStop')
        ) : (
          t('rooms.chatroomStart')
        )}
      </button>
      <button
        type="button"
        disabled={serviceBusy}
        onClick={() => void onAuto()}
        title={t('rooms.chatroomAutoHint')}
        className={cn(
          'rounded px-1 text-[10.5px] transition-colors hover:bg-hover disabled:opacity-40',
          service?.autoStart ?? true ? 'text-accent' : 'text-muted/70',
        )}
      >
        {t('rooms.chatroomAuto')}
      </button>
    </div>
  )
}
