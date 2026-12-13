import { useState, type ReactNode } from 'react'
import { Check, Copy } from 'lucide-react'
import { useT, type MessageKey } from '@/i18n'
import { cn } from '@/lib/utils'
import { ScopeBadge } from './ScopeBadge'
import type { SettingScope } from './registry'

/** 分区包装：标题 + 一句说明 + 作用域徽标。 */
export function SettingsSection({
  titleKey,
  hintKey,
  scope,
  children,
  className,
  action,
}: {
  titleKey: MessageKey
  hintKey?: MessageKey
  scope: SettingScope
  children: ReactNode
  className?: string
  action?: ReactNode
}) {
  const { t } = useT()
  return (
    <section className={cn('space-y-2.5', className)}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <h3 className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted">
              {t(titleKey)}
            </h3>
            <ScopeBadge scope={scope} />
          </div>
          {hintKey ? (
            <p className="mt-1 text-[10.5px] leading-relaxed text-muted/80">{t(hintKey)}</p>
          ) : null}
        </div>
        {action}
      </div>
      {children}
    </section>
  )
}

/** 单个设置项的行内作用域标注，供混合分区使用。 */
export function SettingLabel({
  children,
  scope,
  className,
}: {
  children: ReactNode
  scope?: SettingScope
  className?: string
}) {
  return (
    <div className={cn('flex items-center gap-1.5', className)}>
      <span className="text-[10.5px] text-muted">{children}</span>
      {scope ? <ScopeBadge scope={scope} /> : null}
    </div>
  )
}

/** 复制按钮：MCP 与 Peer 面板共用。 */
export function CopyButton({ value, label }: { value: string; label: string }) {
  const { t } = useT()
  const [copied, setCopied] = useState(false)
  return (
    <button
      type="button"
      title={copied ? t('settings.mcpCopied') : label}
      onClick={() => {
        void navigator.clipboard.writeText(value).then(() => {
          setCopied(true)
          setTimeout(() => setCopied(false), 1400)
        })
      }}
      className="rounded p-1 text-muted transition-colors hover:bg-hover hover:text-fg"
    >
      {copied ? <Check className="size-3.5 text-[#30d158]" /> : <Copy className="size-3.5" />}
    </button>
  )
}
