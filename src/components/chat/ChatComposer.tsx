import { useEffect, useMemo, useRef, useState } from 'react'
import { Bot, Loader2, SendHorizontal } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { AgentProfile } from '@/shared/types'
import { useT } from '@/i18n'
import { Button } from '../ui/button'

export interface ChatComposerProps {
  draft: string
  onDraftChange: (value: string) => void
  onSend: () => void
  thinking: boolean
  agents: AgentProfile[]
  selectedAgentIds: string[]
  onToggleAgent: (id: string) => void
  onSelectAuto: () => void
}

const CHIP_BASE =
  'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-medium transition-colors'
const CHIP_ACTIVE = 'border-accent/30 bg-accent-soft text-accent'
const CHIP_IDLE = 'border-line bg-panel/60 text-soft hover:border-line-strong hover:bg-hover'

/** ~6 lines of the composer's 12.5px / 1.5 line height. */
const MAX_TEXTAREA_HEIGHT = 112

export function ChatComposer({
  draft,
  onDraftChange,
  onSend,
  thinking,
  agents,
  selectedAgentIds,
  onToggleAgent,
  onSelectAuto,
}: ChatComposerProps) {
  const { t } = useT()
  const [mention, setMention] = useState<{ query: string; start: number; end: number } | null>(null)
  const [activeIndex, setActiveIndex] = useState(0)
  const inputRef = useRef<HTMLTextAreaElement>(null)

  const mentionOptions = useMemo(() => {
    if (!mention) return []
    const query = mention.query.toLowerCase()
    return agents
      .filter(
        (agent) =>
          agent.name.toLowerCase().includes(query) || agent.id.toLowerCase().includes(query),
      )
      .slice(0, 6)
  }, [agents, mention])

  useEffect(() => {
    const element = inputRef.current
    if (!element) return
    element.style.height = 'auto'
    element.style.height = `${Math.min(element.scrollHeight, MAX_TEXTAREA_HEIGHT)}px`
    element.style.overflowY = element.scrollHeight > MAX_TEXTAREA_HEIGHT ? 'auto' : 'hidden'
  }, [draft])

  const applyMention = (name: string) => {
    if (!mention) return
    const next = `${draft.slice(0, mention.start)}@${name} ${draft.slice(mention.end)}`
    onDraftChange(next)
    setMention(null)
    setActiveIndex(0)
    requestAnimationFrame(() => {
      const element = inputRef.current
      if (!element) return
      element.focus()
      const caret = mention.start + name.length + 2
      element.setSelectionRange(caret, caret)
    })
  }

  const submit = () => {
    if (!draft.trim() || thinking) return
    onSend()
    setMention(null)
  }

  return (
    <div className="mt-2">
      <div className="mb-1.5 flex flex-wrap items-center gap-1">
        <button
          type="button"
          onClick={onSelectAuto}
          className={cn(
            CHIP_BASE,
            selectedAgentIds.length === 0 ? CHIP_ACTIVE : CHIP_IDLE,
          )}
        >
          <Bot className="size-3" /> {t('chat.autoAgents')}
        </button>
        {agents.map((agent) => {
          const active = selectedAgentIds.includes(agent.id)
          return (
            <button
              key={agent.id}
              type="button"
              onClick={() => onToggleAgent(agent.id)}
              className={cn(CHIP_BASE, active ? CHIP_ACTIVE : CHIP_IDLE)}
            >
              {agent.name}
            </button>
          )
        })}
      </div>

      <div className="relative flex items-end gap-1.5">
        {mention && mentionOptions.length > 0 ? (
          <div className="absolute bottom-full left-0 z-20 mb-1 w-56 overflow-y-auto rounded-lg border border-line bg-panel py-1 shadow-[0_10px_30px_hsl(var(--shadow-color)/0.18)]">
            {mentionOptions.map((agent, index) => (
              <button
                key={agent.id}
                type="button"
                onMouseDown={(event) => {
                  event.preventDefault()
                  applyMention(agent.name)
                }}
                className={cn(
                  'flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-[12px] transition-colors',
                  index === activeIndex ? 'bg-hover text-fg' : 'text-soft hover:bg-hover',
                )}
              >
                <Bot className="size-3.5 text-muted" />
                <span className="min-w-0 flex-1 truncate">{agent.name}</span>
                <span className="text-[10px] text-muted">{agent.role}</span>
              </button>
            ))}
          </div>
        ) : null}

        <div className="relative min-w-0 flex-1">
          <textarea
            ref={inputRef}
            value={draft}
            rows={1}
            onChange={(event) => {
              const value = event.target.value
              onDraftChange(value)
              const caret = event.target.selectionStart ?? value.length
              const match = /(?:^|\s)@([^\s@]*)$/.exec(value.slice(0, caret))
              setMention(
                match
                  ? { query: match[1], start: caret - match[1].length - 1, end: caret }
                  : null,
              )
              setActiveIndex(0)
            }}
            onKeyDown={(event) => {
              if (mention) {
                if (event.key === 'Escape') {
                  event.preventDefault()
                  setMention(null)
                  return
                }
                if (mentionOptions.length > 0 && event.key === 'ArrowDown') {
                  event.preventDefault()
                  setActiveIndex((previous) => (previous + 1) % mentionOptions.length)
                  return
                }
                if (mentionOptions.length > 0 && event.key === 'ArrowUp') {
                  event.preventDefault()
                  setActiveIndex(
                    (previous) => (previous - 1 + mentionOptions.length) % mentionOptions.length,
                  )
                  return
                }
                if (
                  (event.key === 'Enter' || event.key === 'Tab') &&
                  mentionOptions[activeIndex]
                ) {
                  event.preventDefault()
                  applyMention(mentionOptions[activeIndex].name)
                  return
                }
              }
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault()
                submit()
              }
            }}
            placeholder={t('chat.placeholder')}
            className="max-h-[112px] min-h-[36px] w-full resize-none rounded-md border border-transparent bg-hover/45 py-2 pl-2.5 pr-10 text-[12.5px] leading-[1.5] outline-none transition-colors placeholder:text-muted/60 focus:border-accent/25 focus:bg-panel"
          />
          <Button
            size="icon-sm"
            onClick={submit}
            disabled={!draft.trim() || thinking}
            title={t('chat.send')}
            className="absolute bottom-1 right-1"
          >
            {thinking ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <SendHorizontal className="size-3.5" />
            )}
          </Button>
        </div>
      </div>

      <div className="mt-1 px-1 text-[10px] text-muted/70">{t('chat.mentionHint')}</div>
    </div>
  )
}
