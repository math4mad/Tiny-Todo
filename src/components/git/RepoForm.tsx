import { useState } from 'react'
import { motion } from 'motion/react'
import { FolderOpen, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAppDispatch } from '@/store/hooks'
import { entitiesActions } from '@/store/librarySlice'
import type { RepoKind, RepoRef } from '@/shared/types'
import { isDesktop } from '@/lib/bridge'
import { useT } from '@/i18n'
import { Button } from '../ui/button'
import { Input } from '../ui/input'

/**
 * The connect / change form. Mounted with a `key` per repo, so its fields are
 * simply initialised from the stored `repo` instead of being re-synced by an
 * effect every time the project or a sync changes it.
 */
export function RepoForm({
  repo,
  projectId,
  onCancel,
  onSaved,
  onDisconnected,
}: {
  repo: RepoRef | null
  projectId: string
  onCancel: (() => void) | null
  onSaved: () => void
  onDisconnected: () => void
}) {
  const dispatch = useAppDispatch()
  const { t } = useT()
  const [kind, setKind] = useState<RepoKind>(repo?.kind ?? 'local')
  const [target, setTarget] = useState(repo?.target ?? '')

  const save = () => {
    const value = target.trim()
    if (!value || !projectId) return
    dispatch(entitiesActions.projectUpdated({ id: projectId, patch: { repo: { kind, target: value } } }))
    onSaved()
  }

  const disconnect = () => {
    if (!projectId) return
    dispatch(entitiesActions.projectUpdated({ id: projectId, patch: { repo: null } }))
    onDisconnected()
  }

  const pickFolder = async () => {
    if (!isDesktop) return
    try {
      const folder = await tiny.dialog.pickFolder()
      if (folder) setTarget(folder)
    } catch {
      // cancelled, or no dialog available — the field stays editable
    }
  }

  return (
    <motion.div
      initial={{ height: 0, opacity: 0 }}
      animate={{ height: 'auto', opacity: 1 }}
      transition={{ duration: 0.16 }}
      className="overflow-hidden"
    >
      <div className="space-y-1.5 border-t border-line/70 p-2.5">
        <div className="flex items-center gap-1">
          <div className="flex h-7 shrink-0 items-center rounded-md border border-line bg-panel p-0.5">
            {(['local', 'remote'] as RepoKind[]).map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => setKind(option)}
                className={cn(
                  'h-6 whitespace-nowrap rounded px-2 text-meta transition-colors',
                  kind === option ? 'bg-accent-soft text-accent' : 'text-muted hover:text-fg',
                )}
              >
                {t(option === 'local' ? 'git.local' : 'git.remote')}
              </button>
            ))}
          </div>
          <Input
            value={target}
            onChange={(event) => setTarget(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') save()
              if (event.key === 'Escape') onCancel?.()
            }}
            spellCheck={false}
            placeholder={t(kind === 'local' ? 'git.localPlaceholder' : 'git.remotePlaceholder')}
            className="h-7 font-mono text-meta"
          />
          {kind === 'local' ? (
            <Button variant="secondary" size="icon-sm" title={t('git.browse')} onClick={() => void pickFolder()}>
              <FolderOpen className="size-3.5" />
            </Button>
          ) : null}
        </div>
        <div className="flex items-center gap-1">
          <p className="min-w-0 flex-1 truncate text-caption text-muted">{t('git.hint')}</p>
          {repo ? (
            <Button variant="danger" size="sm" onClick={disconnect}>
              <X className="size-3" />
              {t('git.disconnect')}
            </Button>
          ) : null}
          {onCancel ? (
            <Button variant="ghost" size="sm" onClick={onCancel}>
              {t('common.cancel')}
            </Button>
          ) : null}
          <Button size="sm" onClick={save} disabled={!target.trim()}>
            {t('common.save')}
          </Button>
        </div>
      </div>
    </motion.div>
  )
}
