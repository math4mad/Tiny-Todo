import { lazy, Suspense, useMemo, useState } from 'react'
import {
  ChevronRight,
  ClipboardCopy,
  FileCode2,
  FileText,
  FolderOpen,
  Loader2,
  RefreshCw,
  TriangleAlert,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { uiActions } from '@/store/uiSlice'
import { selectProjectById } from '@/store/selectors'
import type { RepoRef } from '@/hooks/useProjectDocs'
import { STALE_BACKEND, useProjectCode } from '@/hooks/useProjectCode'
import { useT } from '@/i18n'
import { Button } from './ui/button'
import { EmptyState } from './ui/EmptyState'

/** CodeMirror only loads when a file is open — the tree is cheap. */
const CodePane = lazy(() => import('./code/CodePane'))

/** `1.2 KB` / `3.4 MB` for a file size. */
function sizeLabel(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

/** How deep a root-relative path sits, for the tree's indentation. */
function depthOf(rel: string): number {
  return rel.split('/').length - 1
}

/**
 * Pixels per level. The chevron (12) + gap (4) + folder icon (14) + gap (6) put
 * a folder's label 42px in, so a child's icon must start at least that far into
 * the row or it reads as a sibling of its parent — that is exactly the "the md
 * files are not inside the folder" report. 22 puts depth 1 at 6+22+16 = 44px.
 */
const INDENT = 22

/**
 * Stage 42 — a read-only look at the project folder.
 *
 * The workflow this closes: an executor (seat or agent) changes files, the card
 * comes back for review, and the review happens here instead of a terminal.
 * Editing stays out of scope on purpose — the file tree and one file at a time,
 * both bounded by the backend.
 */
export function CodeView({ projectId }: { projectId: string }) {
  const dispatch = useAppDispatch()
  const { t } = useT()
  const project = useAppSelector((state) => selectProjectById(state, projectId))
  const repo: RepoRef | null = project?.repo?.kind === 'local' ? project.repo : null
  const { tree, file, selected, select, loadingTree, loadingFile, reload } = useProjectCode(repo)
  // A folder starts closed: the tree opens on the project's own rows and a
  // folder shows its files right under itself when you open it.
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})

  const files = useMemo(() => (tree?.entries ?? []).filter((entry) => entry.kind === 'file'), [tree])
  // A row is hidden unless every ancestor folder is open.
  const rows = useMemo(() => {
    const entries = tree?.entries ?? []
    return entries.filter((entry) => {
      const parts = entry.rel.split('/')
      for (let index = 1; index < parts.length; index += 1) {
        const ancestor = parts.slice(0, index).join('/')
        if (!expanded[ancestor]) return false
      }
      return true
    })
  }, [tree, expanded])

  const lineCount = file?.ok && !file.binary ? file.text.split('\n').length : 0

  const copyPath = () => {
    if (!file?.rel) return
    void navigator.clipboard.writeText(file.rel)
    dispatch(uiActions.showToast({ message: t('code.pathCopied', { path: file.rel }) }))
  }

  if (!repo) {
    return (
      <div className="min-h-0 flex-1 overflow-y-auto" data-route-scroll="main">
        <EmptyState
          icon={FolderOpen}
          title={t('code.noRepoTitle')}
          body={t('code.noRepo')}
          action={{
            label: t('code.openGitTab'),
            onClick: () => dispatch(uiActions.setProjectTab({ projectId, tab: 'git' })),
          }}
        />
      </div>
    )
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center gap-2 border-b border-line/60 px-4 py-2">
        <FileCode2 className="size-4 shrink-0 text-muted/70" />
        <span className="truncate font-mono text-[11.5px] text-muted">{repo.target}</span>
        <span className="ml-auto shrink-0 text-[11px] text-muted/70">
          {t('code.entries', { n: files.length })}
        </span>
        <Button
          variant="ghost"
          size="icon-sm"
          className="shrink-0 text-muted"
          onClick={() => reload()}
          title={t('code.refresh')}
        >
          {loadingTree ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
        </Button>
      </div>

      <div className="flex min-h-0 flex-1">
        <div className="w-[248px] shrink-0 overflow-y-auto border-r border-line/60 px-1.5 py-2 [scrollbar-width:thin]">
          {tree && !tree.ok ? (
            <p className={cn('px-2 py-1 text-[11.5px]', tree.error === STALE_BACKEND ? 'text-warning' : 'text-danger')}>
              {tree.error === STALE_BACKEND ? t('code.staleBackend') : tree.error}
            </p>
          ) : null}
          {loadingTree ? (
            <p className="px-2 py-1 text-[11.5px] text-muted">{t('code.loading')}</p>
          ) : null}
          {!loadingTree && tree?.ok && rows.length === 0 ? (
            <EmptyState
              compact
              icon={FolderOpen}
              title={t('code.emptyTree.title')}
              body={t('code.emptyTree.body')}
              action={{ label: t('code.refresh'), icon: RefreshCw, onClick: () => reload() }}
            />
          ) : null}
          {rows.map((entry) => {
            const depth = depthOf(entry.rel)
            if (entry.kind === 'dir') {
              const isOpen = Boolean(expanded[entry.rel])
              return (
                <button
                  key={entry.rel}
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => setExpanded((state) => ({ ...state, [entry.rel]: !isOpen }))}
                  className="flex h-[24px] w-full items-center gap-1 rounded-sm pr-1.5 text-left text-[12px] text-soft transition-colors hover:bg-hover hover:text-fg"
                  style={{ paddingLeft: 6 + depth * INDENT }}
                >
                  <ChevronRight
                    className={cn('size-3 shrink-0 transition-transform', isOpen && 'rotate-90')}
                  />
                  <FolderOpen className="size-3.5 shrink-0 text-muted/70" />
                  <span className="truncate">{entry.name}</span>
                </button>
              )
            }
            const active = entry.rel === selected
            return (
              <button
                key={entry.rel}
                type="button"
                onClick={() => select(entry.rel)}
                title={entry.rel}
                className={cn(
                  'flex h-[24px] w-full items-center gap-1.5 rounded-sm pr-1.5 text-left text-[12px] transition-colors',
                  active ? 'bg-accent-soft font-medium text-accent' : 'text-soft hover:bg-hover hover:text-fg',
                )}
                style={{ paddingLeft: 6 + depth * INDENT + 16 }}
              >
                <FileText className="size-3.5 shrink-0 opacity-60" />
                <span className="truncate">{entry.name}</span>
              </button>
            )
          })}
          {tree?.truncated ? (
            <p className="px-2 py-1 text-[10.5px] text-muted/70">…</p>
          ) : null}
        </div>

        <div className="min-w-0 flex-1 overflow-auto">
          {!selected || (!file && !loadingFile) ? (
            // Nothing selected, or a selection that produced no answer at all:
            // never leave the pane silently empty, and offer the next step.
            <EmptyState
              compact
              className="py-10"
              icon={FileText}
              title={t('code.noSelection.title')}
              body={t('code.selectFile')}
              action={
                files.length > 0
                  ? { label: t('code.openFirst'), icon: FileText, onClick: () => select(files[0].rel) }
                  : { label: t('code.refresh'), icon: RefreshCw, onClick: () => reload() }
              }
            />
          ) : loadingFile || !file ? (
            <p className="px-4 py-3 text-[12px] text-muted">{t('code.loading')}</p>
          ) : !file.ok ? (
            <div className="flex items-start gap-2 px-4 py-3">
              <TriangleAlert
                className={cn('mt-0.5 size-4 shrink-0', file.error === STALE_BACKEND ? 'text-warning' : 'text-danger')}
              />
              <p className={cn('text-[12px]', file.error === STALE_BACKEND ? 'text-warning' : 'text-danger')}>
                {file.error === STALE_BACKEND ? t('code.staleBackend') : file.error}
              </p>
            </div>
          ) : (
            <>
              <div className="sticky top-0 z-10 flex items-center gap-2 border-b border-line/60 bg-bg/90 px-4 py-1.5 backdrop-blur">
                <span className="truncate font-mono text-[11.5px]">{file.rel}</span>
                <span className="shrink-0 rounded bg-hover px-1.5 text-[10px] uppercase text-muted">
                  {file.language}
                </span>
                <span className="ml-auto shrink-0 text-[11px] text-muted/70">
                  {sizeLabel(file.bytes)}
                  {lineCount ? ` · ${t('code.lines', { n: lineCount })}` : ''}
                </span>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="shrink-0 text-muted"
                  onClick={copyPath}
                  title={t('code.copyPath')}
                >
                  <ClipboardCopy className="size-3.5" />
                </Button>
              </div>

              {file.binary ? (
                <p className="px-4 py-3 text-[12px] text-muted">{t('code.binary')}</p>
              ) : file.bytes === 0 ? (
                <p className="px-4 py-3 text-[12px] text-muted">{t('code.emptyFile')}</p>
              ) : (
                <Suspense
                  fallback={<p className="px-4 py-3 text-[12px] text-muted">{t('code.loading')}</p>}
                >
                  <CodePane
                    text={file.text}
                    language={file.language}
                    className="min-h-[240px] [&_.cm-editor]:h-full"
                  />
                </Suspense>
              )}
              {file.truncated ? (
                <p className="px-4 py-2 text-[11px] text-muted/70">
                  {t('code.truncated', { n: Math.round(file.bytes / 1024) })}
                </p>
              ) : null}
            </>
          )}
        </div>
      </div>
    </div>
  )
}
