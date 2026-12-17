import { useEffect, useState } from 'react'
import { Plus, RefreshCw } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useT } from '@/i18n'
import { isDesktop } from '@/lib/bridge'
import {
  peerInfo,
  runPeerSync,
  setPeer,
  type PeerSettings,
  type PeerSyncMode,
} from '@/lib/peerSync'
import { Button } from '../ui/button'
import { Input } from '../ui/input'
import { CopyButton, SettingsSection } from './shared'

export function SyncSettings() {
  const { locale, t } = useT()
  const [settings, setSettings] = useState<PeerSettings | null>(null)
  const [busy, setBusy] = useState<PeerSyncMode | null>(null)

  useEffect(() => {
    if (!isDesktop) return
    let live = true
    void peerInfo().then((info) => {
      if (live) setSettings(info)
    })
    return () => {
      live = false
    }
  }, [])

  if (!isDesktop) {
    return (
      <SettingsSection titleKey="settings.peerSync" hintKey="settings.peerSyncHint" scope="device">
        <p className="rounded-xl border border-line bg-hover/40 p-3 text-caption text-muted">
          {t('settings.browserPreviewDesc')}
        </p>
      </SettingsSection>
    )
  }

  const patch = async (
    next: Partial<Pick<PeerSettings, 'peers' | 'auto' | 'intervalMinutes'>>,
  ) => {
    setSettings({ ...(settings ?? ({} as PeerSettings)), ...next })
    try {
      setSettings(await setPeer(next))
    } catch {
      // keep what the user typed; the next read reconciles
    }
  }

  const run = async (mode: PeerSyncMode) => {
    setBusy(mode)
    try {
      await runPeerSync(mode)
      setSettings(await peerInfo())
    } finally {
      setBusy(null)
    }
  }

  const last = settings?.lastResult ?? null
  const lastAt = settings?.lastAt ?? last?.at ?? null

  return (
    <SettingsSection titleKey="settings.peerSync" hintKey="settings.peerSyncHint" scope="device">
      <div className="space-y-1.5 rounded-xl border border-line bg-hover/40 p-3">
        <div className="flex items-center gap-1.5 rounded-lg border border-line bg-panel px-2 py-1">
          <span className="text-caption uppercase tracking-wide text-muted">
            {t('settings.peerThisDevice')}
          </span>
          <code className="min-w-0 flex-1 truncate text-caption" title={settings?.deviceUrl}>
            {settings?.deviceUrl || t('settings.peerOffline')}
          </code>
          {settings?.deviceUrl ? (
            <CopyButton value={settings.deviceUrl} label={t('settings.mcpCopy')} />
          ) : null}
        </div>
        <div className="flex items-center gap-1.5 rounded-lg border border-line bg-panel px-2 py-1">
          <span className="text-caption uppercase tracking-wide text-muted">
            {t('settings.mcpToken')}
          </span>
          <code className="min-w-0 flex-1 truncate text-caption text-muted">
            {'•'.repeat(12)}
            {settings?.deviceToken.slice(-4) ?? ''}
          </code>
          {settings?.deviceToken ? (
            <CopyButton value={settings.deviceToken} label={t('settings.mcpCopy')} />
          ) : null}
        </div>

        <div className="space-y-1.5 pt-1">
          <div className="text-caption uppercase tracking-wide text-muted">{t('settings.peers')}</div>
          {(settings?.peers ?? []).map((peer) => (
            <div key={peer.id} className="space-y-1 rounded-lg border border-line bg-panel px-2 py-1.5">
              <div className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={peer.enabled}
                  onChange={(event) =>
                    void patch({
                      peers: (settings?.peers ?? []).map((item) =>
                        item.id === peer.id ? { ...item, enabled: event.target.checked } : item,
                      ),
                    })
                  }
                  title={t('settings.peerEnabled')}
                />
                <Input
                  value={peer.url}
                  placeholder="http://mini.tailnet.ts.net:7318"
                  onChange={(event) =>
                    void patch({
                      peers: (settings?.peers ?? []).map((item) =>
                        item.id === peer.id ? { ...item, url: event.target.value } : item,
                      ),
                    })
                  }
                  className="h-7 font-mono text-caption"
                />
                <button
                  type="button"
                  title={t('settings.peerRemove')}
                  onClick={() =>
                    void patch({ peers: (settings?.peers ?? []).filter((item) => item.id !== peer.id) })
                  }
                  className="rounded p-1 text-muted transition-colors hover:bg-hover hover:text-danger"
                >
                  ×
                </button>
              </div>
              <Input
                type="password"
                value={peer.token}
                placeholder={t('settings.peerTokenPlaceholder')}
                onChange={(event) =>
                  void patch({
                    peers: (settings?.peers ?? []).map((item) =>
                      item.id === peer.id ? { ...item, token: event.target.value } : item,
                    ),
                  })
                }
                className="h-7 font-mono text-caption"
              />
              {peer.lastResult ? (
                <div
                  className={cn('text-caption', peer.lastResult.ok ? 'text-muted' : 'text-danger')}
                >
                  {peer.lastResult.message}
                </div>
              ) : null}
            </div>
          ))}
          <Button
            variant="secondary"
            size="sm"
            onClick={() =>
              void patch({
                peers: [
                  ...(settings?.peers ?? []),
                  {
                    id: `peer_${Date.now().toString(36)}`,
                    url: '',
                    token: '',
                    enabled: true,
                    lastAt: null,
                    lastResult: null,
                  },
                ],
              })
            }
          >
            <Plus className="size-3.5" /> {t('settings.peerAdd')}
          </Button>
        </div>

        <div className="flex items-center gap-2 pt-1">
          <label className="flex items-center gap-1.5 text-caption text-muted">
            <input
              type="checkbox"
              checked={settings?.auto ?? false}
              onChange={(event) => void patch({ auto: event.target.checked })}
            />
            {t('settings.peerAuto')}
          </label>
          <input
            type="number"
            min={1}
            max={180}
            value={settings?.intervalMinutes ?? 15}
            onChange={(event) => void patch({ intervalMinutes: Number(event.target.value) })}
            className="h-7 w-14 rounded-md border border-line bg-panel px-1.5 text-caption tabular-nums outline-none focus:border-accent/60"
          />
          <span className="text-caption text-muted">{t('settings.peerMinutes')}</span>
        </div>

        <div className="flex items-center gap-1.5 pt-1">
          <Button variant="secondary" size="sm" onClick={() => void run('both')} disabled={busy !== null}>
            <RefreshCw className={cn('size-3.5', busy === 'both' && 'animate-spin')} />
            {t('settings.peerSyncNow')}
          </Button>
          <Button variant="ghost" size="sm" onClick={() => void run('pull')} disabled={busy !== null}>
            {t('settings.peerPull')}
          </Button>
          <Button variant="ghost" size="sm" onClick={() => void run('push')} disabled={busy !== null}>
            {t('settings.peerPush')}
          </Button>
          <span className="ml-auto text-caption text-muted">
            {lastAt
              ? new Date(lastAt).toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' })
              : t('settings.peerNever')}
          </span>
        </div>

        {last ? (
          <div className={cn('text-caption', last.ok ? 'text-muted' : 'text-danger')}>
            {last.message}
          </div>
        ) : null}
      </div>
    </SettingsSection>
  )
}
