import { Loader2 } from 'lucide-react'
import type { FormEvent } from 'react'
import type { MessageKey, TranslateFn } from '@/i18n'
import { ROOM_PRESETS, roomPresetPlan } from '@/lib/roomPresets'
import { cn } from '@/lib/utils'
import type { RoomPresetId } from '@/shared/types'
import { Button } from '../ui/button'
import { Dialog, DialogContent } from '../ui/dialog'
import { Input } from '../ui/input'

/**
 * P1-2 — 新建房间时选一个协作模板。
 *
 * 五种模板 + 自定义；选中的模板只写进房间的 `preset` 字段，执行仍走
 * `room:summon`，所以这里不需要任何编排逻辑。
 */
export function NewRoomDialog({
  open,
  onOpenChange,
  title,
  presetId,
  creating,
  t,
  onTitleChange,
  onPresetChange,
  onSubmit,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  presetId: RoomPresetId | null
  creating: boolean
  t: TranslateFn
  onTitleChange: (value: string) => void
  onPresetChange: (value: RoomPresetId | null) => void
  onSubmit: (event: FormEvent) => Promise<void>
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={t('rooms.newRoom')} className="w-[min(92vw,520px)]">
        <form className="space-y-3 px-5 pb-5 pt-2" onSubmit={(event) => void onSubmit(event)}>
          <div className="space-y-1">
            <span className="text-[11px] text-muted">{t('rooms.roomTitle')}</span>
            <Input
              autoFocus
              value={title}
              onChange={(event) => onTitleChange(event.target.value)}
              placeholder={t('rooms.roomTitlePlaceholder')}
              className="h-9 text-sm"
            />
          </div>

          <div className="space-y-1.5">
            <span className="text-[11px] text-muted">{t('rooms.startFromPreset')}</span>
            <div className="grid max-h-[46vh] grid-cols-2 gap-1.5 overflow-y-auto pr-0.5">
              {ROOM_PRESETS.map((preset) => {
                const plan = roomPresetPlan({
                  presetId: preset.id,
                  seats: preset.seats,
                  flow: preset.flow,
                  review: preset.review,
                  artifacts: preset.artifacts.map((artifact) => artifact.id),
                })
                const active = presetId === preset.id
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => onPresetChange(preset.id)}
                    className={cn(
                      'rounded-md border px-2.5 py-2 text-left transition-colors',
                      active
                        ? 'border-accent bg-accent/10'
                        : 'border-line bg-panel hover:border-accent/40 hover:bg-hover/40',
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[12px] font-medium">
                        {t(`rooms.preset.${preset.id}.name` as MessageKey)}
                      </span>
                      <span className="text-[10px] text-muted">
                        {t('rooms.presetSeats', { n: plan.seats })}
                      </span>
                    </div>
                    <p className="mt-0.5 line-clamp-2 text-[10.5px] leading-snug text-muted">
                      {t(`rooms.preset.${preset.id}.hint` as MessageKey)}
                    </p>
                  </button>
                )
              })}
              <button
                type="button"
                onClick={() => onPresetChange(null)}
                className={cn(
                  'rounded-md border px-2.5 py-2 text-left transition-colors',
                  presetId === null
                    ? 'border-accent bg-accent/10'
                    : 'border-line bg-panel hover:border-accent/40 hover:bg-hover/40',
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] font-medium">{t('rooms.presetCustom')}</span>
                  <span className="text-[10px] text-muted">{t('rooms.presetSeats', { n: 1 })}</span>
                </div>
                <p className="mt-0.5 line-clamp-2 text-[10.5px] leading-snug text-muted">
                  {t('rooms.presetCustomHint')}
                </p>
              </button>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              {t('rooms.cancel')}
            </Button>
            <Button type="submit" disabled={!title.trim() || creating}>
              {creating ? <Loader2 className="size-3.5 animate-spin" /> : null}
              {t('rooms.create')}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
