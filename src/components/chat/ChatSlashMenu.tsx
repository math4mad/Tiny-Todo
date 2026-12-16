import { Command } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useT, type MessageKey } from '@/i18n'
import type { ChatSlashCommandId } from '@/shared/chatCommands'

const LABEL: Record<ChatSlashCommandId, MessageKey> = {
  summary: 'chat.slash.summary',
  next: 'chat.slash.next',
  risks: 'chat.slash.risks',
}

const DESC: Record<ChatSlashCommandId, MessageKey> = {
  summary: 'chat.slash.summaryDesc',
  next: 'chat.slash.nextDesc',
  risks: 'chat.slash.risksDesc',
}

/** P1 — slash command picker above the composer. */
export function ChatSlashMenu({
  commands,
  activeIndex,
  onPick,
  onHover,
}: {
  commands: ChatSlashCommandId[]
  activeIndex: number
  onPick: (id: ChatSlashCommandId) => void
  onHover?: (index: number) => void
}) {
  const { t } = useT()
  return (
    <div
      data-chat-slash-menu
      className="absolute bottom-1 left-0 z-20 w-72 overflow-hidden rounded-lg border border-line bg-panel py-1 shadow-[0_10px_30px_hsl(var(--shadow-color)/0.18)]"
    >
      {commands.map((id, index) => (
        <button
          key={id}
          type="button"
          onMouseDown={(event) => {
            event.preventDefault()
            onPick(id)
          }}
          onMouseEnter={() => onHover?.(index)}
          className={cn(
            'flex w-full items-center gap-2 px-2.5 py-1.5 text-left transition-colors',
            index === activeIndex ? 'bg-hover text-fg' : 'text-soft hover:bg-hover',
          )}
        >
          <Command className="size-3.5 shrink-0 text-muted" />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[12px] font-medium">
              /{id} · {t(LABEL[id])}
            </span>
            <span className="block truncate text-[10px] text-muted">{t(DESC[id])}</span>
          </span>
        </button>
      ))}
    </div>
  )
}
