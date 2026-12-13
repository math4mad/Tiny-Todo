import { Loader2, Play, SlidersHorizontal } from 'lucide-react'
import type { MessageKey, TranslateFn } from '@/i18n'
import {
  isCustomRoomPreset,
  roomPresetPlan,
  roomPresetRequiredArtifacts,
} from '@/lib/roomPresets'
import type { RoomPresetState } from '@/shared/types'
import { Button } from '../ui/button'

/**
 * P1-2 — 房间模板条。
 *
 * 只展示「模板声明了什么」以及触发一次顺序执行；执行本身是
 * `room:summon` 的循环，不在这里做任何调度或状态持久化。
 */
export function RoomPresetBar({
  preset,
  running,
  progress,
  canRun,
  t,
  onCustomize,
  onRun,
}: {
  preset: RoomPresetState
  running: boolean
  progress: { step: number; total: number } | null
  canRun: boolean
  t: TranslateFn
  onCustomize: () => void
  onRun: () => void
}) {
  const plan = roomPresetPlan(preset)
  const required = new Set(roomPresetRequiredArtifacts(preset))
  const custom = isCustomRoomPreset(preset)
  const name = custom
    ? t('rooms.presetCustom')
    : t(`rooms.preset.${preset.presetId}.name` as MessageKey)

  return (
    <div className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-b border-line px-4 py-1.5">
      <span className="text-[10px] uppercase tracking-wide text-muted">{t('rooms.presetLabel')}</span>
      <span className={custom ? 'text-[11.5px] text-muted' : 'text-[11.5px] font-medium'}>{name}</span>
      <span className="text-[10.5px] text-muted">
        {t('rooms.presetSeats', { n: plan.seats })} ·{' '}
        {t(`rooms.presetFlow.${plan.flow}` as MessageKey)} ·{' '}
        {t(plan.review ? 'rooms.presetReviewOn' : 'rooms.presetReviewOff')} ·{' '}
        {t('rooms.presetStepCount', { n: plan.steps.length })}
      </span>

      {plan.artifacts.length ? (
        <span className="flex items-center gap-1">
          <span className="text-[10px] text-muted">{t('rooms.presetArtifacts')}</span>
          {plan.artifacts.map((artifact) => (
            <span
              key={artifact}
              className={
                required.has(artifact)
                  ? 'rounded bg-hover px-1 py-px text-[10px] text-fg'
                  : 'rounded px-1 py-px text-[10px] text-muted'
              }
            >
              {t(`rooms.artifact.${artifact}` as MessageKey)}
              {required.has(artifact) ? ' *' : ''}
            </span>
          ))}
        </span>
      ) : null}

      <div className="ml-auto flex items-center gap-1.5">
        {running && progress ? (
          <span className="flex items-center gap-1 text-[10.5px] text-muted">
            <Loader2 className="size-3 animate-spin" />
            {t('rooms.presetRunProgress', { step: progress.step, total: progress.total })}
          </span>
        ) : null}
        {custom ? null : (
          <Button size="sm" variant="ghost" disabled={running} onClick={onCustomize}>
            <SlidersHorizontal className="size-3" />
            {t('rooms.presetCustomize')}
          </Button>
        )}
        <Button size="sm" variant="secondary" disabled={!canRun || running} onClick={onRun}>
          <Play className="size-3" />
          {t('rooms.presetRun')}
        </Button>
      </div>
    </div>
  )
}
