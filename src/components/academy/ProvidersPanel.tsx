import { useState } from 'react'
import { KeyRound, ListTree } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { entitiesActions } from '@/store/librarySlice'
import { selectProviderRows } from '@/store/selectors'
import { providerVisual } from '@/lib/providerVisual'
import { useT } from '@/i18n'
import type { AgentProvider } from '@/shared/types'
import { KeyStorageDialog } from './KeyStorageDialog'
import { ProviderKeyDialog } from './ProviderKeyDialog'
import { ProviderWizard } from './ProviderWizard'
import { Empty, RowActions, SectionAdd, type KeyStatus } from './shared'

export function ProvidersPanel({
  keyMap,
  loading,
  onKeysChanged,
}: {
  keyMap: Map<string, KeyStatus>
  loading: boolean
  onKeysChanged: () => void
}) {
  const dispatch = useAppDispatch()
  const { t } = useT()
  const rows = useAppSelector(selectProviderRows)
  const [editing, setEditing] = useState<string | null>(null)
  const [keyFor, setKeyFor] = useState<AgentProvider | null>(null)
  const [storageOpen, setStorageOpen] = useState(false)
  const editingProvider = rows.find((row) => row.provider.id === editing)?.provider ?? null

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <SectionAdd label={t('agents.providers.add')} onClick={() => setEditing('new')} />
        <button
          type="button"
          onClick={() => setStorageOpen(true)}
          className="inline-flex h-7 items-center gap-1 rounded-md px-1.5 text-[11.5px] text-muted transition-colors hover:bg-hover hover:text-fg"
        >
          <ListTree className="size-3.5" />
          {t('agents.keys.locations')}
        </button>
      </div>
      {rows.length === 0 ? <Empty text={t('agents.providers.empty')} /> : null}
      {rows.map(({ provider, models, free, paid }) => {
        const status = keyMap.get(provider.id)
        const needsKey = provider.apiKeyRequired !== false
        const present = needsKey && Boolean(status?.present)
        const instanceName = provider.displayName?.trim() ?? ''
        const visual = providerVisual({ ...provider, name: instanceName || provider.name })
        const keyState = !needsKey ? 'notNeeded' : present ? 'set' : 'missing'
        const sameEndpoint = rows.filter((row) => row.provider.baseURL === provider.baseURL)
        const instanceBadge =
          instanceName ||
          (sameEndpoint.length > 1
            ? `#${sameEndpoint.findIndex((row) => row.provider.id === provider.id) + 1}`
            : null)
        return (
          <div
            key={provider.id}
            className="group flex items-center gap-2.5 rounded-xl border border-line bg-panel/60 px-2.5 py-1.5"
          >
            <span
              aria-hidden
              className="flex size-7 shrink-0 items-center justify-center rounded-lg text-[11px] font-semibold text-white shadow-sm"
              style={{ backgroundColor: visual.color }}
            >
              {visual.initial}
            </span>
            <div className="min-w-0 flex-1 leading-tight">
              <div className="flex items-center gap-1.5">
                <span className="truncate text-[12.5px] font-medium" title={provider.name}>
                  {provider.name}
                </span>
                {instanceBadge ? (
                  <span
                    title={t('agents.providers.instanceHint')}
                    className={cn(
                      'max-w-[120px] shrink-0 truncate rounded-full px-1.5 text-[10px] leading-[15px]',
                      instanceName
                        ? 'bg-accent-soft text-accent'
                        : 'border border-line text-muted',
                    )}
                  >
                    {instanceBadge}
                  </span>
                ) : null}
                {provider.builtin ? (
                  <span className="shrink-0 rounded-full border border-line px-1.5 text-[10px] leading-[15px] text-muted">
                    {t('agents.builtin')}
                  </span>
                ) : null}
                <span className="shrink-0 text-[10.5px] text-muted/70">
                  {t('agents.models.count', { n: models.length })} · {free} {t('agents.free')} · {paid}{' '}
                  {t('agents.paid')}
                </span>
              </div>
              <div className="truncate font-mono text-[10.5px] text-muted/80" title={provider.baseURL}>
                {provider.baseURL}
              </div>
            </div>

            <button
              type="button"
              onClick={() => setKeyFor(provider)}
              title={
                !needsKey
                  ? t('agents.providers.noKeyNeeded')
                  : status?.matchedEnv
                    ? `${status.matchedEnv} · ${status.sourceKind === 'keychain' ? t('agents.keys.keychain') : status.sourceKind === 'process' ? t('agents.keys.processEnv') : (status.source ?? t('agents.keys.file'))}`
                    : t('agents.keys.missing')
              }
              className={cn(
                'inline-flex h-6 shrink-0 items-center gap-1 rounded-full px-2 text-[10.5px] transition-colors',
                keyState === 'set'
                  ? 'bg-[#30d158]/12 text-[#1f9d47] hover:bg-[#30d158]/20 dark:text-[#4ade80]'
                  : keyState === 'missing'
                    ? 'bg-danger/10 text-danger hover:bg-danger/15'
                    : 'bg-hover text-muted hover:bg-hover/80 hover:text-fg',
              )}
            >
              <KeyRound className="size-3" />
              {loading && !status
                ? '…'
                : keyState === 'set'
                  ? t('agents.providers.keySet')
                  : keyState === 'missing'
                    ? t('agents.providers.keyMissing')
                    : t('agents.providers.noKeyNeeded')}
            </button>
            {needsKey ? (
              <span className="hidden shrink-0 font-mono text-[10px] text-muted/60 sm:inline">
                {status?.matchedEnv ?? provider.apiKeyEnv}
              </span>
            ) : null}

            <RowActions
              onEdit={() => setEditing(provider.id)}
              onDelete={() => dispatch(entitiesActions.providerDeleted(provider.id))}
            />
          </div>
        )
      })}

      {editing ? (
        <ProviderWizard
          key={editing}
          provider={editingProvider}
          onClose={() => setEditing(null)}
        />
      ) : null}

      {keyFor ? (
        <ProviderKeyDialog
          key={keyFor.id}
          provider={keyFor}
          status={keyMap.get(keyFor.id) ?? null}
          onClose={() => setKeyFor(null)}
          onChanged={onKeysChanged}
        />
      ) : null}

      {storageOpen ? <KeyStorageDialog onClose={() => setStorageOpen(false)} /> : null}
    </div>
  )
}
