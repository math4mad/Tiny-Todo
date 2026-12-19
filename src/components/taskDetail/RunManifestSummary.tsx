// Stage 80 — M3 auto-captured run manifest summary (metadata only).
import { formatDateTime } from '@/shared/dates'
import type { RunManifest } from '@/shared/types'
import { useT, type MessageKey } from '@/i18n'

function shortSha(value: string | null): string {
  if (!value) return '—'
  return value.length > 10 ? value.slice(0, 7) : value
}

function boolText(value: boolean | null, yes: string, no: string, unknown: string): string {
  if (value === null) return unknown
  return value ? yes : no
}

export function RunManifestSummary({ manifest }: { manifest: RunManifest }) {
  const { t, lang } = useT()
  const range = `${shortSha(manifest.startSha)} → ${shortSha(manifest.endSha)}`
  const dirty = `${boolText(
    manifest.dirtyBefore,
    t('review.manifest.dirtyYes'),
    t('review.manifest.dirtyNo'),
    '—',
  )} / ${boolText(
    manifest.dirtyAfter,
    t('review.manifest.dirtyYes'),
    t('review.manifest.dirtyNo'),
    '—',
  )}`
  const env = [manifest.env.node, manifest.env.pi, manifest.env.app].filter(Boolean)
  const tools = manifest.toolCalls
    .slice(0, 4)
    .map((tool) => `${tool.name}×${tool.total}`)
    .join(' · ')

  return (
    <div
      className="mt-1 rounded-md border border-line/60 bg-panel/45 px-2 py-1.5 text-caption text-muted"
      data-run-manifest
    >
      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
        <span className="font-medium text-soft">{t('review.manifest.title')}</span>
        <span>{t('review.manifest.captured', { date: formatDateTime(manifest.capturedAt, lang) })}</span>
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5">
        <span className="font-mono">
          {t('review.manifest.range', { range })}
          {manifest.branch ? ` · ${t('review.manifest.branch', { branch: manifest.branch })}` : ''}
        </span>
        <span>{t('review.manifest.dirty', { value: dirty })}</span>
        {env.length > 0 ? (
          <span>
            {t('review.manifest.env', {
              node: manifest.env.node || '—',
              pi: manifest.env.pi || '—',
              app: manifest.env.app || '—',
            })}
          </span>
        ) : null}
        {manifest.dependencyDigest ? (
          <span className="font-mono">
            {t('review.manifest.deps', { digest: manifest.dependencyDigest })}
          </span>
        ) : null}
        {tools ? <span>{t('review.manifest.tools', { summary: tools })}</span> : null}
      </div>
      {manifest.cwd ? (
        <div className="mt-0.5 truncate font-mono text-caption text-muted" title={manifest.cwd}>
          {manifest.cwd}
        </div>
      ) : null}
      {manifest.workspace ? (
        <div
          className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-caption text-muted"
          data-run-workspace={manifest.workspace.cleanup}
        >
          <span className="font-medium text-soft">
            {t(`review.manifest.workspaceMode.${manifest.workspace.mode}` as MessageKey)}
            {manifest.workspace.branch ? ` · ${manifest.workspace.branch}` : ''}
          </span>
          <span>
            {t(`review.manifest.workspaceCleanup.${manifest.workspace.cleanup}` as MessageKey)}
          </span>
          {manifest.workspace.autoCommitted ? (
            <span>{t('review.manifest.workspaceAutoCommitted')}</span>
          ) : null}
          {manifest.workspace.mainDirtyBefore ? (
            <span>{t('review.manifest.workspaceMainDirty')}</span>
          ) : null}
          <span className="truncate font-mono" title={manifest.workspace.path}>
            {t('review.manifest.workspacePath', { path: manifest.workspace.path })}
          </span>
        </div>
      ) : null}
    </div>
  )
}
