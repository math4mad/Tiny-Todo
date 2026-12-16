import { useState } from 'react'
import type { AgentProvider } from '@/shared/types'
import { useAppDispatch } from '@/store/hooks'
import { uiActions } from '@/store/uiSlice'
import { call } from '@/lib/bridge'
import { useT } from '@/i18n'
import { Button } from '../ui/button'
import { Dialog, DialogContent } from '../ui/dialog'
import { Input } from '../ui/input'
import type { KeyStatus } from './shared'

interface KeySaveResult {
  ok: boolean
  storage: 'keychain' | 'file'
  path: string | null
  error?: string
}

const ERROR_KEYS = {
  INVALID_ENV_NAME: 'agents.keys.err.INVALID_ENV_NAME',
  INVALID_KEY_VALUE: 'agents.keys.err.INVALID_KEY_VALUE',
  WRITE_FAILED: 'agents.keys.err.WRITE_FAILED',
} as const

function errorKey(code: string | undefined) {
  const known = code as keyof typeof ERROR_KEYS | undefined
  return known && known in ERROR_KEYS ? ERROR_KEYS[known] : ERROR_KEYS.WRITE_FAILED
}

/**
 * Stage 58 — set or remove one provider key.
 *
 * The value is posted once and never read back: the row only knows whether a
 * key exists and where the backend found it. Saving prefers the OS keychain, so
 * a packaged app needs no `.env` beside it.
 */
export function ProviderKeyDialog({
  provider,
  status,
  onClose,
  onChanged,
}: {
  provider: AgentProvider
  status: KeyStatus | null
  onClose: () => void
  onChanged: () => void
}) {
  const { t } = useT()
  const dispatch = useAppDispatch()
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const source = status?.matchedEnv
    ? status.sourceKind === 'keychain'
      ? t('agents.keys.keychain')
      : status.sourceKind === 'process'
        ? t('agents.keys.processEnv')
        : (status.source ?? t('agents.keys.file'))
    : t('agents.keys.missing')

  const save = async () => {
    const value = draft.trim()
    if (!value || busy) return
    setBusy(true)
    setError(null)
    try {
      const result = await call<KeySaveResult>('agents:key:set', {
        envName: provider.apiKeyEnv,
        value,
      })
      if (!result.ok) {
        setError(t(errorKey(result.error)))
        return
      }
      dispatch(
        uiActions.showToast({
          message:
            result.storage === 'keychain'
              ? t('agents.keys.savedKeychain')
              : t('agents.keys.savedFile', { path: result.path ?? '' }),
        }),
      )
      onChanged()
      onClose()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusy(false)
    }
  }

  const remove = async () => {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      const result = await call<{ keychain: boolean; file: boolean }>('agents:key:clear', {
        envName: provider.apiKeyEnv,
      })
      dispatch(
        uiActions.showToast({
          message:
            result.keychain || result.file
              ? t('agents.keys.removed')
              : t('agents.keys.nothingToRemove'),
        }),
      )
      onChanged()
      onClose()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => (!open ? onClose() : undefined)}>
      <DialogContent title={t('agents.keys.title')} description={provider.name}>
        <div className="space-y-2.5 px-5 pb-5 pt-2">
          <div className="space-y-1 rounded-lg border border-line bg-hover/40 px-2.5 py-2 text-[11px]">
            <div className="flex items-baseline justify-between gap-3">
              <span className="shrink-0 text-muted">{t('agents.keys.envVar')}</span>
              <span className="truncate font-mono text-[10.5px]">{provider.apiKeyEnv}</span>
            </div>
            <div className="flex items-baseline justify-between gap-3">
              <span className="shrink-0 text-muted">{t('agents.keys.source')}</span>
              <span className="truncate text-right font-mono text-[10.5px] text-muted" title={source}>
                {source}
              </span>
            </div>
          </div>

          <Input
            type="password"
            autoFocus
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') void save()
            }}
            placeholder={t('agents.keys.placeholder')}
            spellCheck={false}
            autoComplete="off"
            className="h-8 font-mono text-[12px]"
          />
          <p className="text-[10.5px] leading-relaxed text-muted/80">{t('agents.keys.hint')}</p>
          {error ? <p className="text-[10.5px] leading-relaxed text-danger">{error}</p> : null}

          <div className="flex items-center justify-between gap-1 pt-1">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => void remove()}
              disabled={busy || !status?.managed}
              className="text-muted hover:text-danger"
            >
              {t('agents.keys.remove')}
            </Button>
            <div className="flex gap-1">
              <Button variant="ghost" size="sm" onClick={onClose}>
                {t('common.cancel')}
              </Button>
              <Button size="sm" onClick={() => void save()} disabled={busy || !draft.trim()}>
                {busy ? t('agents.keys.saving') : t('common.save')}
              </Button>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
