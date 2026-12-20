import { useEffect, useState } from 'react'
import { RefreshCw, ScrollText } from 'lucide-react'
import { useT, type MessageKey } from '@/i18n'
import { call, isDesktop } from '@/lib/bridge'
import { cn } from '@/lib/utils'
import { Button } from '../ui/button'
import { SettingsSection } from './shared'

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
  'task.delete': 'settings.auditActionTaskDelete',
  'archive.clear': 'settings.auditActionArchiveClear',
  'project.delete': 'settings.auditActionProjectDelete',
  'area.delete': 'settings.auditActionAreaDelete',
  'tag.delete': 'settings.auditActionTagDelete',
  'proposal.delete': 'settings.auditActionProposalDelete',
  'memo.delete': 'settings.auditActionMemoDelete',
  'db.snapshot': 'settings.auditActionSnapshot',
  'db.restore': 'settings.auditActionRestore',
  'mcp.token.rotate': 'settings.auditActionTokenRotate',
  // Stage 55 — 卡片生命周期
  'task.create': 'settings.auditActionTaskCreate',
  'task.dispatch': 'settings.auditActionTaskDispatch',
  'task.run': 'settings.auditActionTaskRun',
  'task.verify': 'settings.auditActionTaskVerify',
  'task.submit': 'settings.auditActionTaskSubmit',
  'task.accept': 'settings.auditActionTaskAccept',
  'task.reject': 'settings.auditActionTaskReject',
  'task.reopen': 'settings.auditActionTaskReopen',
  'task.restore': 'settings.auditActionTaskRestore',
  'assistant.create_task': 'settings.auditActionAssistantCreateTask',
  'assistant.update_task': 'settings.auditActionAssistantUpdateTask',
  'assistant.complete_task': 'settings.auditActionAssistantCompleteTask',
  'assistant.create_memo': 'settings.auditActionAssistantCreateMemo',
  'assistant.open_uri': 'settings.auditActionAssistantOpenUri',
  'assistant.undo': 'settings.auditActionAssistantUndo',
  'assistant.handoff_send': 'settings.auditActionAssistantHandoffSend',
}

const SOURCE_LABELS: Record<string, MessageKey> = {
  ui: 'settings.auditSource.ui',
  mcp: 'settings.auditSource.mcp',
  peer: 'settings.auditSource.peer',
  system: 'settings.auditSource.system',
  assistant: 'settings.auditSource.assistant',
}

function formatAt(value: string, locale: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString(locale, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

/**
 * P0-3 — 破坏性操作审计（只读）。
 *
 * 后端在每次删除、恢复快照与轮换 token 时写一行 audit；这里只拉最近 50 条
 * 展示，不提供编辑或清除入口，避免日志本身变成新的破坏性操作。
 */
export function AuditSettings() {
  const { t, locale } = useT()
  const [entries, setEntries] = useState<AuditEntry[]>([])
  const [busy, setBusy] = useState(true)
  const [reloads, setReloads] = useState(0)

  useEffect(() => {
    if (!isDesktop) return
    let cancelled = false
    void call<AuditEntry[]>('audit:list')
      .then((next) => {
        if (!cancelled) setEntries(next ?? [])
      })
      .catch(() => {
        if (!cancelled) setEntries([])
      })
      .finally(() => {
        if (!cancelled) setBusy(false)
      })
    return () => {
      cancelled = true
    }
  }, [reloads])

  const refresh = () => {
    setBusy(true)
    setReloads((count) => count + 1)
  }

  if (!isDesktop) return null

  return (
    <SettingsSection
      titleKey="settings.destructiveActions"
      hintKey="settings.hintAudit"
      scope="host"
      action={
        <Button variant="ghost" size="sm" disabled={busy} onClick={refresh}>
          <RefreshCw className={cn('size-3.5', busy && 'animate-spin')} />
          {t('settings.auditRefresh')}
        </Button>
      }
    >
      <div className="rounded-xl border border-line bg-hover/40">
        {entries.length === 0 ? (
          <p className="px-3 py-3 text-caption text-muted">{t('settings.auditEmpty')}</p>
        ) : (
          <ul className="divide-y divide-line">
            {entries.map((entry, index) => (
              <li
                key={`${entry.at}-${entry.action}-${index}`}
                className="flex items-start gap-2 px-2.5 py-2"
              >
                <ScrollText className="mt-0.5 size-3.5 shrink-0 text-muted" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-meta font-medium">
                      {t(ACTION_LABELS[entry.action] ?? 'settings.auditUnknown')}
                    </span>
                    <span className="rounded bg-hover px-1 py-px text-caption text-muted">
                      {t(SOURCE_LABELS[entry.source ?? ''] ?? 'settings.auditSource.system')}
                    </span>
                    {entry.result && entry.result !== 'ok' ? (
                      <span className="rounded bg-[#ff453a]/15 px-1 py-px text-caption text-[#ff453a]">
                        {t('settings.auditFailed')}
                      </span>
                    ) : null}
                  </div>
                  <div
                    className="mt-0.5 truncate text-caption text-muted"
                    title={[entry.detail, entry.target].filter(Boolean).join(' · ')}
                  >
                    {entry.detail ?? t('settings.auditUnknown')}
                    {entry.detail && entry.target ? (
                      <span className="text-muted"> · {entry.target}</span>
                    ) : null}
                  </div>
                </div>
                <time
                  className="shrink-0 pt-0.5 text-caption tabular-nums text-muted"
                  dateTime={entry.at}
                >
                  {formatAt(entry.at, locale)}
                </time>
              </li>
            ))}
          </ul>
        )}
      </div>
    </SettingsSection>
  )
}
