import { Square } from 'lucide-react'
import { cn } from '@/lib/utils'
import { CHAT_EFFORTS } from '@/shared/chatModel'
import type { AgentModel, ChatEffort, ChatModelOverride } from '@/shared/types'
import { useT } from '@/i18n'
import { ModelPicker } from '../modelPicker/ModelPicker'
import { Button } from '../ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select'
import type { ChatSendMode } from './useChatThread'

/** Radix Select 不接受空字符串，用一个显式哨兵表示「默认」。 */
const DEFAULT_CHOICE = '__default__'

/** P1 — model / effort overrides, queue-vs-steer toggle and Stop. */
export function ChatComposerSettings({
  models,
  override,
  onOverrideChange,
  thinking,
  onStop,
  sendMode,
  onSendModeChange,
  canSteer,
}: {
  models: AgentModel[]
  override: ChatModelOverride
  onOverrideChange: (next: ChatModelOverride) => void
  thinking: boolean
  onStop: () => void
  sendMode: ChatSendMode
  onSendModeChange: (mode: ChatSendMode) => void
  canSteer: boolean
}) {
  const { t } = useT()
  const effortLabel: Record<ChatEffort, string> = {
    low: t('chat.effort.low'),
    medium: t('chat.effort.medium'),
    high: t('chat.effort.high'),
  }
  const overridden = Boolean(override.modelId || override.effort)
  // Stage 61 — manifest capabilities: a model may limit efforts or not reason.
  const activeModel = override.modelId
    ? (models.find((model) => model.id === override.modelId) ?? null)
    : null
  const effortDisabled = activeModel?.supportsReasoning === false
  const allowedEfforts = activeModel?.efforts?.length ? activeModel.efforts : CHAT_EFFORTS

  return (
    <div className="mt-1.5 flex items-center gap-1.5 px-1">
      <ModelPicker
        models={models}
        value={override.modelId ?? null}
        onChange={(modelId) => {
          const nextModel = modelId ? (models.find((model) => model.id === modelId) ?? null) : null
          const nextEffort =
            nextModel?.supportsReasoning === false
              ? null
              : nextModel?.efforts && override.effort && !nextModel.efforts.includes(override.effort)
                ? null
                : override.effort
          onOverrideChange({ ...override, modelId, effort: nextEffort })
        }}
        allowDefault
        defaultLabel={t('chat.modelDefault')}
        triggerTitle={t('chat.modelOverride')}
        triggerClassName="h-6 w-[148px] border-line/70 px-2 text-[11px]"
      />
      <Select
        value={override.effort ?? DEFAULT_CHOICE}
        disabled={effortDisabled}
        onValueChange={(value) =>
          onOverrideChange({
            ...override,
            effort: CHAT_EFFORTS.find((effort) => effort === value) ?? null,
          })
        }
      >
        <SelectTrigger
          className="h-6 w-[112px] border-line/70 px-2 text-[11px] disabled:opacity-45"
          title={effortDisabled ? t('chat.effortUnsupported') : t('chat.effortOverride')}
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={DEFAULT_CHOICE}>{t('chat.effort.default')}</SelectItem>
          {CHAT_EFFORTS.map((effort) => (
            <SelectItem
              key={effort}
              value={effort}
              disabled={!allowedEfforts.includes(effort)}
            >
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
      {thinking && canSteer ? (
        <div
          className="flex items-center rounded-md border border-line/70 p-0.5"
          title={t('chat.steerHint')}
        >
          {(['queue', 'steer'] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => onSendModeChange(mode)}
              className={cn(
                'rounded px-1.5 py-0.5 text-[10px] transition-colors',
                sendMode === mode ? 'bg-accent-soft text-accent' : 'text-muted hover:text-fg',
              )}
            >
              {t(mode === 'queue' ? 'chat.queueMode' : 'chat.steerMode')}
            </button>
          ))}
        </div>
      ) : null}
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
  )
}
