import { useEffect, useMemo, useState } from 'react'
import { FolderOpen, RefreshCw } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useT } from '@/i18n'
import { isDesktop } from '@/lib/bridge'
import {
  addRootFromPicker,
  adoptAllProjects,
  projectRoots,
  scanAndAdopt,
  setProjectRoots,
  writeProjectFile,
  type ScanSummary,
} from '@/lib/projectScan'
import { Button } from '../ui/button'
import { SettingsSection } from './shared'

export function ProjectSettings() {
  const { t } = useT()
  const [roots, setRoots] = useState<string[]>([])
  const [summary, setSummary] = useState<ScanSummary | null>(null)
  const [busy, setBusy] = useState<'scan' | 'adopt' | null>(null)
  const candidates = useMemo(
    () => (summary?.result?.folders ?? []).filter((folder) => !folder.hasFile && folder.hasGit),
    [summary],
  )

  useEffect(() => {
    if (!isDesktop) return
    let live = true
    void projectRoots().then((value) => {
      if (live) setRoots(value)
      if (live && value.length) void scanAndAdopt().then((next) => live && setSummary(next))
    })
    return () => {
      live = false
    }
  }, [])

  if (!isDesktop) return null

  const add = async () => {
    const picked = await addRootFromPicker()
    if (!picked) return
    setRoots(await projectRoots())
    setSummary(await scanAndAdopt())
  }

  const remove = async (root: string) => {
    setRoots(await setProjectRoots(roots.filter((item) => item !== root)))
  }

  const scan = async () => {
    setBusy('scan')
    try {
      setSummary(await scanAndAdopt())
    } finally {
      setBusy(null)
    }
  }

  const adopt = async () => {
    setBusy('adopt')
    try {
      await adoptAllProjects()
      setSummary(await scanAndAdopt())
    } finally {
      setBusy(null)
    }
  }

  const writeOne = async (path: string, key: string) => {
    await writeProjectFile(path, key)
    setSummary(await scanAndAdopt())
  }

  return (
    <SettingsSection
      titleKey="settings.projectFolders"
      hintKey="settings.projectFoldersHint"
      scope="host"
    >
      <div className="space-y-1">
        {roots.length === 0 ? (
          <p className="rounded-lg border border-line bg-hover/40 px-2.5 py-2 text-[11px] text-muted">
            {t('settings.projectFoldersEmpty')}
          </p>
        ) : (
          roots.map((root) => (
            <div
              key={root}
              className="flex items-center gap-2 rounded-lg border border-line bg-hover/40 px-2.5 py-1.5"
            >
              <FolderOpen className="size-3.5 shrink-0 text-muted" />
              <span className="min-w-0 flex-1 truncate font-mono text-[11px]" title={root}>
                {root.replace(/^\/Users\/[^/]+/, '~')}
              </span>
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={() => void remove(root)}
                title={t('settings.projectFoldersRemove')}
              >
                ×
              </Button>
            </div>
          ))
        )}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <Button variant="secondary" size="sm" onClick={() => void add()}>
          <FolderOpen className="size-3.5" />
          {t('settings.projectFoldersAdd')}
        </Button>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => void scan()}
          disabled={busy !== null || roots.length === 0}
        >
          <RefreshCw className={cn('size-3.5', busy === 'scan' && 'animate-spin')} />
          {t('settings.projectFoldersScan')}
        </Button>
        <Button variant="ghost" size="sm" onClick={() => void adopt()} disabled={busy !== null}>
          {t('settings.projectFoldersAdopt')}
        </Button>
      </div>

      {summary?.error ? (
        <p className="text-[10.5px] text-danger">{summary.error}</p>
      ) : summary ? (
        <p className="text-[10.5px] text-muted">
          {t('settings.projectFoldersResult', {
            visited: summary.result?.visited ?? 0,
            created: summary.created,
            updated: summary.updated,
          })}
          {summary.imported > 0 ? ` · ${t('settings.projectFoldersImported', { count: summary.imported })}` : ''}
        </p>
      ) : null}

      {candidates.length > 0 ? (
        <div className="space-y-1 rounded-lg border border-dashed border-line p-2">
          <div className="text-[10.5px] text-muted">
            {t('settings.projectFoldersCandidates')}
          </div>
          {candidates.slice(0, 6).map((folder) => (
            <div key={folder.path} className="flex items-center gap-2">
              <span
                className="min-w-0 flex-1 truncate font-mono text-[10.5px]"
                title={folder.path}
              >
                {folder.path.replace(/^\/Users\/[^/]+/, '~')}
              </span>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => void writeOne(folder.path, folder.key)}
              >
                {t('settings.projectFoldersWrite')}
              </Button>
            </div>
          ))}
          {candidates.length > 6 ? (
            <div className="text-[10px] text-muted/70">+{candidates.length - 6}</div>
          ) : null}
        </div>
      ) : null}
    </SettingsSection>
  )
}
