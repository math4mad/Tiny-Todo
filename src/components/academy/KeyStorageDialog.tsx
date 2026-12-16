import { useEffect, useState } from 'react'
import { Check, FolderOpen, KeyRound, Minus } from 'lucide-react'
import { call } from '@/lib/bridge'
import { useT } from '@/i18n'
import { Button } from '../ui/button'
import { Dialog, DialogContent } from '../ui/dialog'

interface StorageFile {
  path: string
  kind: 'project' | 'data' | 'config'
  writable: boolean
  exists: boolean
}

interface StorageReport {
  files: StorageFile[]
  keychain: string[]
  keychainAvailable: boolean
}

const KIND_KEYS = {
  project: 'agents.keys.kindProject',
  data: 'agents.keys.kindData',
  config: 'agents.keys.kindConfig',
} as const

/**
 * Stage 58 — "where does a key come from?".
 *
 * A packaged app has no repo `.env`, so this list is the map: the keychain, the
 * per-app data file, and the user's config files. It is also the answer to
 * "I edited a key and nothing changed" — later entries win.
 */
export function KeyStorageDialog({ onClose }: { onClose: () => void }) {
  const { t } = useT()
  const [report, setReport] = useState<StorageReport | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let live = true
    void call<StorageReport>('agents:env:storage')
      .then((next) => {
        if (live) setReport(next)
      })
      .catch(() => {
        if (live) setFailed(true)
      })
    return () => {
      live = false
    }
  }, [])

  return (
    <Dialog open onOpenChange={(open) => (!open ? onClose() : undefined)}>
      <DialogContent
        title={t('agents.keys.locationsTitle')}
        description={t('agents.keys.locationsHint')}
        className="w-[min(94vw,600px)]"
      >
        <div className="space-y-2.5 px-5 pb-5 pt-2">
          <div className="rounded-lg border border-line">
            <div className="flex items-center gap-1.5 border-b border-line px-2.5 py-1.5 text-[11px] font-medium">
              <KeyRound className="size-3 text-accent" />
              {t('agents.keys.keychain')}
              <span className="ml-auto font-mono text-[10px] font-normal text-muted">
                {report ? t('agents.keys.keychainCount', { n: report.keychain.length }) : '…'}
              </span>
            </div>
            <div className="flex flex-wrap gap-1 px-2.5 py-2">
              {report && report.keychain.length > 0 ? (
                report.keychain.map((name) => (
                  <span
                    key={name}
                    className="rounded-full border border-line bg-panel/70 px-1.5 py-0.5 font-mono text-[10px] text-muted"
                  >
                    {name}
                  </span>
                ))
              ) : (
                <span className="text-[10.5px] text-muted/70">
                  {report ? t('agents.keys.keychainEmpty') : '…'}
                </span>
              )}
            </div>
          </div>

          <div className="rounded-lg border border-line">
            <div className="border-b border-line px-2.5 py-1.5 text-[11px] font-medium">
              {t('agents.keys.files')}
            </div>
            <ul className="divide-y divide-line/60">
              {(report?.files ?? []).map((file) => (
                <li key={file.path} className="flex items-center gap-2 px-2.5 py-1.5">
                  <span className="w-16 shrink-0 text-[10px] uppercase tracking-[0.06em] text-muted/70">
                    {t(KIND_KEYS[file.kind])}
                  </span>
                  <span
                    className="min-w-0 flex-1 truncate font-mono text-[10.5px] text-muted"
                    title={file.path}
                  >
                    {file.path}
                  </span>
                  <span
                    className={
                      file.exists
                        ? 'inline-flex shrink-0 items-center gap-0.5 text-[10px] text-[#1f9d47] dark:text-[#4ade80]'
                        : 'inline-flex shrink-0 items-center gap-0.5 text-[10px] text-muted/60'
                    }
                  >
                    {file.exists ? <Check className="size-3" /> : <Minus className="size-3" />}
                    {file.exists ? t('agents.keys.found') : t('agents.keys.notFound')}
                  </span>
                </li>
              ))}
              {failed ? (
                <li className="px-2.5 py-2 text-[10.5px] text-danger">
                  {t('agents.keys.storageFailed')}
                </li>
              ) : null}
            </ul>
          </div>

          <p className="text-[10.5px] leading-relaxed text-muted/80">{t('agents.keys.orderHint')}</p>

          <div className="flex items-center justify-between gap-1 pt-1">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => void call('agents:env:reveal')}
              className="text-muted hover:text-fg"
            >
              <FolderOpen className="size-3.5" />
              {t('agents.keys.reveal')}
            </Button>
            <Button size="sm" onClick={onClose}>
              {t('common.close')}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
