import { useState } from 'react'
import { KeyRound } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { entitiesActions } from '@/store/librarySlice'
import { selectProviderRows } from '@/store/selectors'
import { makeAgentProvider } from '@/lib/agents'
import { useT } from '@/i18n'
import { Input } from '../ui/input'
import {
  Empty,
  Field,
  FormDialog,
  RowActions,
  SectionAdd,
  Toggle,
  type KeyStatus,
} from './shared'

export function ProvidersPanel({ keyMap, loading }: { keyMap: Map<string, KeyStatus>; loading: boolean }) {
  const dispatch = useAppDispatch()
  const { t } = useT()
  const rows = useAppSelector(selectProviderRows)
  const [editing, setEditing] = useState<string | null>(null)
  const editingProvider = rows.find((row) => row.provider.id === editing)?.provider ?? null

  return (
    <div className="space-y-1.5">
      <SectionAdd label={t('agents.providers.add')} onClick={() => setEditing('new')} />
      {rows.length === 0 ? <Empty text={t('agents.providers.empty')} /> : null}
      {rows.map(({ provider, models, free, paid }) => {
        const status = keyMap.get(provider.id)
        const present = status?.present ?? false
        return (
          <div
            key={provider.id}
            className="group flex items-center gap-2 rounded-xl border border-line bg-panel/60 px-2.5 py-2"
          >
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span className="truncate text-[12.5px] font-medium">{provider.name}</span>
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
              <div className="flex items-center gap-1.5 truncate font-mono text-[10.5px] text-muted/80">
                {provider.baseURL}
              </div>
            </div>

            <span
              title={status?.matchedEnv ?? provider.apiKeyEnv}
              className={cn(
                'inline-flex h-6 shrink-0 items-center gap-1 rounded-full px-2 text-[10.5px]',
                present
                  ? 'bg-[#30d158]/12 text-[#1f9d47] dark:text-[#4ade80]'
                  : 'bg-danger/10 text-danger',
              )}
            >
              <KeyRound className="size-3" />
              {loading && !status
                ? '…'
                : present
                  ? t('agents.providers.keySet')
                  : t('agents.providers.keyMissing')}
            </span>
            <span className="hidden shrink-0 font-mono text-[10px] text-muted/60 sm:inline">
              {status?.matchedEnv ?? provider.apiKeyEnv}
            </span>

            <RowActions
              onEdit={() => setEditing(provider.id)}
              onDelete={() => dispatch(entitiesActions.providerDeleted(provider.id))}
            />
          </div>
        )
      })}

      {editing ? (
        <ProviderDialog
          key={editing}
          provider={editingProvider}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </div>
  )
}

function ProviderDialog({
  provider,
  onClose,
}: {
  provider: ReturnType<typeof selectProviderRows>[number]['provider'] | null
  onClose: () => void
}) {
  const dispatch = useAppDispatch()
  const { t } = useT()
  const [name, setName] = useState(provider?.name ?? '')
  const [baseURL, setBaseURL] = useState(provider?.baseURL ?? 'https://api.example.com/v1')
  const [apiKeyEnv, setApiKeyEnv] = useState(provider?.apiKeyEnv ?? '')
  const [apiKeyRequired, setApiKeyRequired] = useState(provider?.apiKeyRequired ?? true)

  const save = () => {
    if (!name.trim()) return
    if (provider) {
      dispatch(
        entitiesActions.providerUpdated({
          id: provider.id,
          patch: {
            name: name.trim(),
            baseURL: baseURL.trim(),
            apiKeyEnv: apiKeyEnv.trim() || undefined,
            apiKeyRequired,
          },
        }),
      )
    } else {
      dispatch(
        entitiesActions.providerCreated(
          makeAgentProvider({
            name: name.trim(),
            baseURL: baseURL.trim(),
            apiKeyEnv: apiKeyEnv.trim(),
            apiKeyRequired,
          }),
        ),
      )
    }
    onClose()
  }

  return (
    <FormDialog
      title={t(provider ? 'agents.providers.edit' : 'agents.providers.add')}
      onClose={onClose}
      onSave={save}
      canSave={Boolean(name.trim())}
    >
      <Field label={t('agents.form.name')}>
        <Input value={name} onChange={(event) => setName(event.target.value)} autoFocus className="h-7" />
      </Field>
      <Field label={t('agents.form.baseUrl')}>
        <Input
          value={baseURL}
          onChange={(event) => setBaseURL(event.target.value)}
          spellCheck={false}
          className="h-7 font-mono text-[12px]"
        />
      </Field>
      <Field label={t('agents.form.keyEnv')} hint={t('agents.form.keyEnvHint')}>
        <Input
          value={apiKeyEnv}
          onChange={(event) => setApiKeyEnv(event.target.value)}
          placeholder={`${name.toUpperCase().replace(/[^A-Z0-9]+/g, '_')}_API_KEY`}
          spellCheck={false}
          className="h-7 font-mono text-[12px]"
        />
      </Field>
      <Toggle
        checked={apiKeyRequired}
        onChange={setApiKeyRequired}
        label={t('agents.form.keyRequired')}
      />
    </FormDialog>
  )
}
