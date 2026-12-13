import { useState } from 'react'
import { BellRing, BellOff } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { uiActions } from '@/store/uiSlice'
import { useT } from '@/i18n'
import {
  NOTIFICATION_KINDS,
  inQuietHours,
  type NotificationKind,
} from '@/shared/notifications'
import { SettingsSection } from './shared'

/** 开关：一个按钮，而不是 checkbox —— 与设置里其它二选一保持一致。 */
function Toggle({
  on,
  label,
  onChange,
}: {
  on: boolean
  label: string
  onChange: (next: boolean) => void
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={() => onChange(!on)}
      className={cn(
        'relative h-[18px] w-[30px] shrink-0 rounded-full border transition-colors',
        on ? 'border-accent/50 bg-accent' : 'border-line bg-hover',
      )}
    >
      <span
        className={cn(
          'absolute top-[2px] size-[12px] rounded-full bg-panel transition-all',
          on ? 'left-[15px]' : 'left-[2px]',
        )}
      />
    </button>
  )
}

function KindRow({
  kind,
  on,
}: {
  kind: NotificationKind
  on: boolean
}) {
  const dispatch = useAppDispatch()
  const { t } = useT()
  return (
    <div className="flex items-center gap-2.5 rounded-lg border border-line bg-hover/30 px-2.5 py-2">
      <div className="min-w-0 flex-1">
        <div className="text-[12px] font-medium">{t(`settings.notify.${kind}` as const)}</div>
        <p className="mt-0.5 text-[10.5px] leading-relaxed text-muted">
          {t(`settings.notify.${kind}Hint` as const)}
        </p>
      </div>
      <Toggle
        on={on}
        label={t(`settings.notify.${kind}` as const)}
        onChange={(next) => dispatch(uiActions.setNotificationKind({ kind, on: next }))}
      />
    </div>
  )
}

function ClockField({
  label,
  value,
  onChange,
}: {
  label: string
  value: string
  onChange: (next: string) => void
}) {
  return (
    <label className="flex items-center gap-1.5 text-[10.5px] text-muted">
      {label}
      <input
        type="time"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="h-7 rounded-md border border-line bg-panel px-1.5 text-[11.5px] text-fg tabular-nums outline-none focus:border-accent/50"
      />
    </label>
  )
}

/** P1-6 — 三类通知各自开关 + 免打扰时段 + 隐藏详情。 */
export function NotificationSettings() {
  const dispatch = useAppDispatch()
  const { t } = useT()
  const prefs = useAppSelector((state) => state.ui.notifications)
  // 读取一次即可：面板打开期间“是否处于免打扰”不需要跟着秒针跳。
  const [now] = useState(() => new Date())
  const quietNow = inQuietHours(prefs.quiet, now)

  return (
    <div className="space-y-5">
      <SettingsSection
        titleKey="settings.notifyKinds"
        hintKey="settings.notifyKindsHint"
        scope="device"
      >
        <div className="space-y-1.5">
          {NOTIFICATION_KINDS.map((kind) => (
            <KindRow key={kind} kind={kind} on={prefs.kinds[kind]} />
          ))}
        </div>
      </SettingsSection>

      <SettingsSection titleKey="settings.quietHours" hintKey="settings.quietHoursHint" scope="device">
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-hover/30 px-2.5 py-2">
          {prefs.quiet.enabled ? (
            <BellOff className="size-3.5 shrink-0 text-accent" />
          ) : (
            <BellRing className="size-3.5 shrink-0 text-muted" />
          )}
          <div className="min-w-0 flex-1">
            <div className="text-[12px] font-medium">
              {prefs.quiet.enabled ? t('settings.quietOn') : t('settings.quietOff')}
            </div>
            {prefs.quiet.enabled && quietNow ? (
              <p className="mt-0.5 text-[10.5px] text-accent/90">{t('settings.quietNow')}</p>
            ) : null}
          </div>
          <ClockField
            label={t('settings.quietFrom')}
            value={prefs.quiet.start}
            onChange={(start) => dispatch(uiActions.setQuietHours({ start }))}
          />
          <ClockField
            label={t('settings.quietTo')}
            value={prefs.quiet.end}
            onChange={(end) => dispatch(uiActions.setQuietHours({ end }))}
          />
          <Toggle
            on={prefs.quiet.enabled}
            label={t('settings.quietHours')}
            onChange={(enabled) => dispatch(uiActions.setQuietHours({ enabled }))}
          />
        </div>
      </SettingsSection>

      <SettingsSection
        titleKey="settings.hideDetails"
        hintKey="settings.hideDetailsHint"
        scope="device"
      >
        <div className="flex items-center gap-2.5 rounded-lg border border-line bg-hover/30 px-2.5 py-2">
          <div className="min-w-0 flex-1 text-[12px]">
            {prefs.hideDetails ? t('settings.hideDetailsOn') : t('settings.hideDetailsOff')}
          </div>
          <Toggle
            on={prefs.hideDetails}
            label={t('settings.hideDetails')}
            onChange={(next) => dispatch(uiActions.setHideNotificationDetails(next))}
          />
        </div>
      </SettingsSection>
    </div>
  )
}
