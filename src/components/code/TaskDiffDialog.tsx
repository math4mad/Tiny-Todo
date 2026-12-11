import { lazy, Suspense, useEffect, useState } from 'react'
import { FileText, Loader2, TriangleAlert } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAppSelector } from '@/store/hooks'
import { selectProjectById } from '@/store/selectors'
import type { GitCommitDetail } from '@/shared/git'
import type { CodeDiff } from '@/shared/code'
import { languageOfPath } from '@/shared/code'
import { call, isDesktop } from '@/lib/bridge'
import { fetchProjectCommit, fetchProjectFileDiff } from '@/lib/projectApi'
import { useT } from '@/i18n'
import { Dialog, DialogContent } from '../ui/dialog'

/** The diff itself is CodeMirror — loaded only when a file is picked. */
const CodeDiffPane = lazy(() => import('./CodeDiffPane'))

const STATUS_TONE: Record<string, string> = {
  added: 'text-success',
  modified: 'text-warning',
  deleted: 'text-danger',
  renamed: 'text-info',
  unknown: 'text-muted',
}
const STATUS_LETTER: Record<string, string> = {
  added: 'A',
  modified: 'M',
  deleted: 'D',
  renamed: 'R',
  unknown: '?',
}

/**
 * Stage 42 — "what did this card change?"
 *
 * The card records the commit its executor landed, so the review is one click
 * away from the task itself: the commit's file list on the left, the selected
 * file's before/after diff on the right. Reading a commit needs git, which only
 * the desktop backend has.
 */
export function TaskDiffDialog({
  taskId,
  commit,
  projectId,
  open,
  onOpenChange,
}: {
  taskId: string
  commit: string
  projectId: string | null
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const { t } = useT()
  const project = useAppSelector((state) => selectProjectById(state, projectId))
  const repo = project?.repo ?? null
  const hash = commit.trim()

  const [detail, setDetail] = useState<GitCommitDetail | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [diff, setDiff] = useState<CodeDiff | null>(null)
  const [loadingDiff, setLoadingDiff] = useState(false)

  // One commit per opening: fetch it, then default to the widest change.
  useEffect(() => {
    if (!open || !repo || !hash) return
    let live = true
    void (async () => {
      try {
        const next = isDesktop
          ? await call<GitCommitDetail>('git:commit', { repo, hash })
          : await fetchProjectCommit(repo, hash)
        if (!live) return
        setDetail(next)
        const first = [...next.files].sort(
          (a, b) => b.additions + b.deletions - (a.additions + a.deletions),
        )[0]
        setSelected(first?.path ?? null)
      } catch (error) {
        if (live) {
          setDetail({
            ok: false,
            error: error instanceof Error ? error.message : String(error),
            files: [],
            additions: 0,
            deletions: 0,
          })
        }
      }
    })()
    return () => {
      live = false
    }
  }, [open, repo, hash])

  // The selected file's two versions.
  useEffect(() => {
    if (!open || !repo || !hash || !selected) return
    let live = true
    void (async () => {
      setLoadingDiff(true)
      try {
        const next = isDesktop
          ? await call<CodeDiff>('project:fileDiff', { repo, rel: selected, hash })
          : await fetchProjectFileDiff(repo, selected, hash)
        if (live) setDiff(next)
      } catch (error) {
        if (live) {
          setDiff({
            ok: false,
            error: error instanceof Error ? error.message : String(error),
            rel: selected,
            hash,
            before: null,
            after: null,
            truncated: false,
          })
        }
      } finally {
        if (live) setLoadingDiff(false)
      }
    })()
    return () => {
      live = false
    }
  }, [open, repo, hash, selected])

  const loading = open && Boolean(hash) && Boolean(repo) && !detail
  const side = (value: CodeDiff['before']) => value?.text ?? ''

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showClose
        className="flex h-[76vh] w-[min(94vw,1040px)] flex-col overflow-hidden p-0"
        aria-describedby={undefined}
      >
        {/* room for the dialog's own close button */}
        <div className="flex h-[46px] shrink-0 items-center gap-2 border-b border-line pl-4 pr-12">
          <span className="text-[11px] font-semibold uppercase tracking-[0.07em] text-muted">
            {t('diff.title')}
          </span>
          <span className="truncate font-mono text-[11.5px] text-muted/80">{hash || '—'}</span>
          {detail?.ok ? (
            <span className="ml-auto shrink-0 text-[11px] text-muted/70">
              {t('diff.files', { n: detail.files.length })} ·{' '}
              <span className="text-success">+{detail.additions}</span>{' '}
              <span className="text-danger">−{detail.deletions}</span>
            </span>
          ) : null}
        </div>

        {!hash ? (
          <p className="px-5 py-6 text-[12px] leading-relaxed text-muted">{t('diff.noCommit')}</p>
        ) : !repo ? (
          <p className="px-5 py-6 text-[12px] leading-relaxed text-muted">{t('diff.noRepo')}</p>
        ) : loading ? (
          <p className="flex items-center gap-2 px-5 py-6 text-[12px] text-muted">
            <Loader2 className="size-3.5 animate-spin" /> {t('diff.loading')}
          </p>
        ) : detail && !detail.ok ? (
          <div className="flex items-start gap-2 px-5 py-6">
            <TriangleAlert className="mt-0.5 size-4 shrink-0 text-danger" />
            <p className="text-[12px] text-danger">
              {detail.error === 'DESKTOP_ONLY' ? t('diff.needDesktop') : (detail.error ?? '?')}
            </p>
          </div>
        ) : (
          <div className="flex min-h-0 flex-1">
            <div className="w-[262px] shrink-0 overflow-y-auto border-r border-line/60 py-1.5">
              {(detail?.files ?? []).map((file) => {
                const active = file.path === selected
                return (
                  <button
                    key={file.path}
                    type="button"
                    onClick={() => setSelected(file.path)}
                    title={file.path}
                    className={cn(
                      'flex h-[26px] w-full items-center gap-1.5 px-2.5 text-left text-[12px] transition-colors',
                      active ? 'bg-accent-soft font-medium text-accent' : 'text-soft hover:bg-hover hover:text-fg',
                    )}
                  >
                    <span className={cn('w-3 shrink-0 text-center font-mono text-[10.5px]', STATUS_TONE[file.status])}>
                      {STATUS_LETTER[file.status]}
                    </span>
                    <FileText className="size-3.5 shrink-0 opacity-60" />
                    <span className="truncate">{file.path}</span>
                    <span className="ml-auto shrink-0 font-mono text-[10px] text-muted/70">
                      {file.binary ? 'bin' : `+${file.additions} −${file.deletions}`}
                    </span>
                  </button>
                )
              })}
            </div>

            <div className="min-w-0 flex-1 overflow-hidden">
              {!selected ? (
                <p className="px-4 py-3 text-[12px] text-muted">{t('diff.pickFile')}</p>
              ) : loadingDiff || !diff ? (
                <p className="px-4 py-3 text-[12px] text-muted">{t('diff.loading')}</p>
              ) : !diff.ok ? (
                <div className="flex items-start gap-2 px-4 py-3">
                  <TriangleAlert className="mt-0.5 size-4 shrink-0 text-danger" />
                  <p className="text-[12px] text-danger">{diff.error}</p>
                </div>
              ) : diff.before?.binary || diff.after?.binary ? (
                <p className="px-4 py-3 text-[12px] text-muted">{t('diff.binary')}</p>
              ) : (
                <div className="flex h-full min-h-0 flex-col">
                  <Suspense
                    fallback={<p className="px-4 py-3 text-[12px] text-muted">{t('diff.loading')}</p>}
                  >
                    <CodeDiffPane
                      before={side(diff.before)}
                      after={side(diff.after)}
                      language={languageOfPath(diff.rel)}
                      missingBefore={!diff.before}
                      missingAfter={!diff.after}
                    />
                  </Suspense>
                  {diff.truncated ? (
                    <p className="shrink-0 px-4 py-1.5 text-[11px] text-muted/70">
                      {t('code.truncated', {
                        n: Math.round(((diff.after?.bytes ?? diff.before?.bytes) || 0) / 1024),
                      })}
                    </p>
                  ) : null}
                </div>
              )}
            </div>
          </div>
        )}
        <span className="sr-only">{taskId}</span>
      </DialogContent>
    </Dialog>
  )
}
