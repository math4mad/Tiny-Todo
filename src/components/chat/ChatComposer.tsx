import { useMemo, useState, type KeyboardEvent } from 'react'
import { Bot, Square } from 'lucide-react'
import { cn } from '@/lib/utils'
import { CHAT_EFFORTS } from '@/shared/chatModel'
import type { AgentModel, AgentProfile, ChatEffort, ChatModelOverride } from '@/shared/types'
import { useT } from '@/i18n'
import { Button } from '../ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select'
import {
  PromptInput,
  PromptInputBody,
  PromptInputButton,
  PromptInputFooter,
  PromptInputHeader,
  PromptInputSubmit,
  PromptInputTextarea,
  PromptInputTools,
  type PromptInputMessage,
} from '../ai-elements/prompt-input'

export interface ChatComposerProps {
  draft: string
  onDraftChange: (value: string) => void
  onSend: () => void
  thinking: boolean
  agents: AgentProfile[]
  selectedAgentIds: string[]
  onToggleAgent: (id: string) => void
  onSelectAuto: () => void
  /** P1-3 — 本线程可选的模型，以及当前的覆盖（空 = 跟随默认）。 */
  models: AgentModel[]
  override: ChatModelOverride
  onOverrideChange: (next: ChatModelOverride) => void
  onStop: () => void
}

/** Radix Select 不接受空字符串，用一个显式哨兵表示「默认」。 */
const DEFAULT_CHOICE = '__default__'

/**
 * The chat composer, built on the AI Elements `PromptInput` API.
 *
 * Stage 32: the textarea, the Enter-to-send rule, the growing height and the
 * send button now come from `ai-elements/prompt-input`; what stays local is the
 * part that is ours — the `@` mention menu (built-in agents) and the agent chips
 * that decide who answers when the draft has no mention.
 */
export function ChatComposer({
  draft,
  onDraftChange,
  onSend,
  thinking,
  agents,
  selectedAgentIds,
  onToggleAgent,
  onSelectAuto,
  models,
  override,
  onOverrideChange,
  onStop,
}: ChatComposerProps) {
  const { t } = useT()
  const effortLabel: Record<ChatEffort, string> = {
    low: t('chat.effort.low'),
    medium: t('chat.effort.medium'),
    high: t('chat.effort.high'),
  }
  const overridden = Boolean(override.modelId || override.effort)
  const [mention, setMention] = useState<{ query: string; start: number; end: number } | null>(null)
  const [activeIndex, setActiveIndex] = useState(0)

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

  const applyMention = (name: string) => {
    if (!mention) return
    const next = `${draft.slice(0, mention.start)}@${name} ${draft.slice(mention.end)}`
    onDraftChange(next)
    setMention(null)
    setActiveIndex(0)
  }

  const submit = ({ text }: PromptInputMessage) => {
    if (!text.trim() || thinking) return
    onSend()
    setMention(null)
  }

  /** `@` menu keys run first; `preventDefault()` keeps PromptInput from sending. */
  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (!mention) return
    if (event.key === 'Escape') {
      event.preventDefault()
      setMention(null)
      return
    }
    if (mentionOptions.length === 0) return
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setActiveIndex((previous) => (previous + 1) % mentionOptions.length)
      return
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActiveIndex((previous) => (previous - 1 + mentionOptions.length) % mentionOptions.length)
      return
    }
    if ((event.key === 'Enter' || event.key === 'Tab') && mentionOptions[activeIndex]) {
      event.preventDefault()
      applyMention(mentionOptions[activeIndex].name)
    }
  }

  const trackMention = (value: string, caret: number) => {
    const match = /(?:^|\s)@([^\s@]*)$/.exec(value.slice(0, caret))
    setMention(match ? { query: match[1], start: caret - match[1].length - 1, end: caret } : null)
    setActiveIndex(0)
  }

  return (
    <PromptInput
      className="mt-2"
      value={draft}
      onValueChange={(value) => {
        onDraftChange(value)
        trackMention(value, value.length)
      }}
      onSubmit={submit}
      status={thinking ? 'streaming' : 'ready'}
    >
      {mention && mentionOptions.length > 0 ? (
        <PromptInputHeader className="relative">
          <div className="absolute bottom-1 left-0 z-20 max-h-56 w-56 overflow-y-auto rounded-lg border border-line bg-panel py-1 shadow-[0_10px_30px_hsl(var(--shadow-color)/0.18)]">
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
        </PromptInputHeader>
      ) : null}

      <PromptInputBody>
        <PromptInputTextarea
          placeholder={t('chat.placeholder')}
          onKeyDown={handleKeyDown}
        />
        <PromptInputSubmit
          className="absolute bottom-1 right-1"
          title={t('chat.send')}
          disabled={thinking || !draft.trim()}
        />
      </PromptInputBody>

      <PromptInputFooter>
        <PromptInputTools className="mt-1.5">
          <PromptInputButton
            active={selectedAgentIds.length === 0}
            onClick={onSelectAuto}
          >
            <Bot className="size-3" /> {t('chat.autoAgents')}
          </PromptInputButton>
          {agents.map((agent) => (
            <PromptInputButton
              key={agent.id}
              active={selectedAgentIds.includes(agent.id)}
              onClick={() => onToggleAgent(agent.id)}
            >
              {agent.name}
            </PromptInputButton>
          ))}
        </PromptInputTools>
        <div className="mt-1.5 flex items-center gap-1.5 px-1">
          <Select
            value={override.modelId ?? DEFAULT_CHOICE}
            onValueChange={(value) =>
              onOverrideChange({
                ...override,
                modelId: value === DEFAULT_CHOICE ? null : value,
              })
            }
          >
            <SelectTrigger
              className="h-6 w-[148px] border-line/70 px-2 text-[11px]"
              title={t('chat.modelOverride')}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={DEFAULT_CHOICE}>{t('chat.modelDefault')}</SelectItem>
              {models.map((model) => (
                <SelectItem key={model.id} value={model.id}>
                  {model.label || model.providerModelId}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select
            value={override.effort ?? DEFAULT_CHOICE}
            onValueChange={(value) =>
              onOverrideChange({
                ...override,
                effort: CHAT_EFFORTS.find((effort) => effort === value) ?? null,
              })
            }
          >
            <SelectTrigger
              className="h-6 w-[112px] border-line/70 px-2 text-[11px]"
              title={t('chat.effortOverride')}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={DEFAULT_CHOICE}>{t('chat.effort.default')}</SelectItem>
              {CHAT_EFFORTS.map((effort) => (
                <SelectItem key={effort} value={effort}>
                  {effortLabel[effort]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {overridden ? (
            <button
              type="button"
              onClick={() => onOverrideChange({ modelId: null, effort: null })}
              className="rounded px-1.5 py-0.5 text-[10px] text-muted transition-colors hover:bg-hover hover:text-fg"
            >
              {t('chat.overrideReset')}
            </button>
          ) : null}
          <div className="flex-1" />
          {thinking ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-6 gap-1 px-2 text-[11px] text-muted hover:text-fg"
              onClick={onStop}
            >
              <Square className="size-3" /> {t('chat.stop')}
            </Button>
          ) : null}
        </div>
        <div className="mt-1 px-1 text-[10px] text-muted/70">{t('chat.mentionHint')}</div>
      </PromptInputFooter>
    </PromptInput>
  )
}
