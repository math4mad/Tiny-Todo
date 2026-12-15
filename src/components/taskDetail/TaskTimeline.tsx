import { useEffect, useState } from 'react'
import { History } from 'lucide-react'
import { cn } from '@/lib/utils'
import { SECTION_LABEL } from '@/lib/styles'
import { useT, type MessageKey } from '@/i18n'
import { call, isDesktop } from '@/lib/bridge'
import { formatDateTime } from '@/shared/dates'
import type { Task } from '@/shared/types'

/** 与 backend/db.ts 的 AuditEntry 对齐。 */
interface AuditEntry {
  at: string
  action: string
  source: string | null
  target: string | null
  detail: string | null
  result: string | null
}

const ACTION_LABELS: Record<string, MessageKey> = {
  'task.create': 'settings.auditActionTaskCreate',
  'task.dispatch': 'settings.auditActionTaskDispatch',
  'task.run': 'settings.auditActionTaskRun',
  'task.verify': 'settings.auditActionTaskVerify',
  'task.submit': 'settings.auditActionTaskSubmit',
  'task.accept': 'settings.auditActionTaskAccept',
  'task.reject': 'settings.auditActionTaskReject',
  'task.reopen': 'settings.auditActionTaskReopen',
  'task.restore': 'settings.auditActionTaskRestore',
  'task.delete': 'settings.auditActionTaskDelete',
}

const SOURCE_LABELS: Record<string, MessageKey> = {
  ui: 'settings.auditSource.ui',
  mcp: 'settings.auditSource.mcp',
  peer: 'settings.auditSource.peer',
  system: 'settings.auditSource.system',
}

/**
 * Stage 55 — 卡片时间线。
 *
 * 数据来自后端审计表按 target 过滤：谁（source）、何时（at）、做了什么（action）
 * 以及依据（detail 里的命令数 / 测试数 / diff 计数等元数据）。
 * 事件由保存时的 library diff 推断，不依赖每个动作单独埋点。
 */
export function TaskTimeline({ task }: { task: Task }) {
  const { t, lang } = useT()
  const [entries, setEntries] = useState<AuditEntry[]>([])

  useEffect(() => {
    if (!isDesktop) return
    let cancelled = false
    // 页面保存有防抖：卡片更新后稍等一拍再取，最新事件才会出现在时间线里
    const timer = setTimeout(() => {
      void call<AuditEntry[]>('audit:task', { taskId: task.id })
        .then((next) => {
          if (!cancelled) setEntries([...(next ?? [])].reverse())
        })
        .catch(() => {
          if (!cancelled) setEntries([])
        })
    }, 450)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [task.id, task.updatedAt])

  if (!isDesktop) return null

  return (
    <div className="mt-5 border-t border-line pt-4">
      <div className="flex items-center justify-between">
        <div className={SECTION_LABEL}>{t('timeline.title')}</div>
        <History className="size-3.5 text-muted/60" />
      </div>
      {entries.length === 0 ? (
        <p className="mt-2 text-[11px] leading-relaxed text-muted/75">{t('timeline.empty')}</p>
      ) : (
        <ol className="mt-2">
          {entries.map((entry, index) => {
            const failed = Boolean(entry.result && entry.result !== 'ok')
            return (
              <li key={`${entry.at}-${entry.action}-${index}`} className="relative flex gap-2 pb-2 last:pb-0">
                <span
                  className={cn(
                    'mt-[5px] size-1.5 shrink-0 rounded-full',
                    failed ? 'bg-danger' : 'bg-accent/70',
                  )}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11.5px] font-medium text-fg">
                      {t(ACTION_LABELS[entry.action] ?? 'settings.auditUnknown')}
                    </span>
                    <span className="rounded bg-hover px-1 py-px text-[9.5px] text-muted">
                      {t(SOURCE_LABELS[entry.source ?? ''] ?? 'settings.auditSource.system')}
                    </span>
                    {failed ? (
                      <span className="rounded bg-danger/15 px-1 py-px text-[9.5px] text-danger">
                        {t('settings.auditFailed')}
                      </span>
                    ) : null}
                  </div>
                  {entry.detail ? (
                    <div className="mt-0.5 truncate font-mono text-[10.5px] text-muted" title={entry.detail}>
                      {entry.detail}
                    </div>
                  ) : null}
                </div>
                <time
                  className="shrink-0 pt-0.5 text-[10px] tabular-nums text-muted"
                  dateTime={entry.at}
                >
                  {formatDateTime(entry.at, lang)}
                </time>
              </li>
            )
          })}
        </ol>
      )}
    </div>
  )
}
