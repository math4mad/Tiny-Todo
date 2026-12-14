import { useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { ArrowLeft, Check, Copy, Link2, Pin, PinOff, Trash2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { entitiesActions } from '@/store/librarySlice'
import { uiActions } from '@/store/uiSlice'
import {
  selectMemoById,
  selectMemos,
  selectProjectById,
  selectProjects,
  selectTaskById,
  selectTasks,
} from '@/store/selectors'
import type { Memo } from '@/shared/types'
import { formatDateTime } from '@/shared/dates'
import { memoExcerpt } from '@/shared/library'
import { memoUri } from '@/shared/uri'
import { navigateTodoLink } from '@/lib/todoLinks'
import { ensureMemoBody } from '@/lib/memoBodies'
import { memoToHtml } from '@/lib/export'
import { openExternal } from '@/lib/bridge'
import { useMarkdownSettings } from '@/lib/markdown/features'
import { useT } from '@/i18n'
import { Button } from './ui/button'
import { MemoToolbar, type Mode } from './memo/MemoToolbar'
import { MemoPreview } from './memo/MemoPreview'
import { useMemoSelection } from './memo/useMemoSelection'
import { useScrollAnchor } from './memo/useScrollAnchor'
import { useMemoTools } from './memo/useMemoTools'

const MODE_KEY = 'todo.memo.mode'
const EDITABLE_KEY = 'todo.memo.editablePreview'
const SYNC_KEY = 'todo.memo.syncScroll'

function readEditable(): boolean {
  if (typeof localStorage === 'undefined') return true
  return localStorage.getItem(EDITABLE_KEY) !== '0'
}

function readSync(): boolean {
  if (typeof localStorage === 'undefined') return true
  return localStorage.getItem(SYNC_KEY) !== '0'
}

function readMode(): Mode {
  if (typeof localStorage === 'undefined') return 'split'
  const saved = localStorage.getItem(MODE_KEY)
  return saved === 'write' || saved === 'preview' || saved === 'split' ? saved : 'split'
}

function countUnits(value: string): number {
  if (!value.trim()) return 0
  if (/[\u3400-\u9fff]/.test(value)) return value.replace(/\s/g, '').length
  return value.trim().split(/\s+/).length
}

function MemoEditorInner({ memo }: { memo: Memo }) {
  const dispatch = useAppDispatch()
  const { t, tn, lang } = useT()
  const task = useAppSelector((state) => selectTaskById(state, memo.taskId))
  const project = useAppSelector((state) => selectProjectById(state, task?.projectId ?? null))
  // Stage 48 — a todo link inside the preview navigates here, not in a browser.
  const projects = useAppSelector(selectProjects)
  const memos = useAppSelector(selectMemos)
  const tasks = useAppSelector(selectTasks)

  const [title, setTitle] = useState(memo.title)
  const [body, setBody] = useState(memo.bodyLoaded ? memo.body : '')
  // Stage 50 — the library carries a summary; the markdown is fetched on open.
  // `fetchedAt` is the `updatedAt` we fetched, so a *later* remote edit (which
  // arrives as a fresh summary) is fetched again instead of leaving stale text.
  const [fetchedAt, setFetchedAt] = useState(memo.bodyLoaded ? memo.updatedAt : '')
  const loaded = memo.bodyLoaded || fetchedAt === memo.updatedAt
  const [mode, setMode] = useState<Mode>(readMode)
  const [editablePreview, setEditablePreview] = useState(readEditable)
  const [syncScroll, setSyncScroll] = useState(readSync)
  const [saving, setSaving] = useState(false)
  const dirty = useRef(false)
  const latest = useRef({ title, body })
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const previewScrollRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    latest.current = { title, body }
  }, [title, body])

  // A remote write (agent, another Mac) lands as a new updatedAt: adopt it
  // unless the user is mid-keystroke here.
  useEffect(() => {
    if (dirty.current) return
    setTitle(memo.title)
    // A summary row has no markdown to adopt: keep the draft, and the body the
    // `memo:get` below is about to bring in.
    if (memo.bodyLoaded) setBody(memo.body)
  }, [memo.updatedAt, memo.title, memo.body, memo.bodyLoaded])

  useEffect(() => {
    if (memo.bodyLoaded || fetchedAt === memo.updatedAt) return
    const stamp = memo.updatedAt
    let cancelled = false
    void ensureMemoBody(memo.id).then(() => {
      if (!cancelled) setFetchedAt(stamp)
    })
    return () => {
      cancelled = true
    }
  }, [fetchedAt, memo.id, memo.bodyLoaded, memo.updatedAt])

  // Debounced autosave. Markdown is large, so 400ms keeps the sync queue calm.
  useEffect(() => {
    if (!dirty.current) return
    setSaving(true)
    const timer = setTimeout(() => {
      dispatch(
        entitiesActions.memoUpdated({
          id: memo.id,
          // Stage 50 — the editor has the real markdown, so say so: the page
          // sends full bodies to the backend only for the memos it opened.
          patch: { title, body, bodyLoaded: true, excerpt: memoExcerpt(body) },
        }),
      )
      dirty.current = false
      setSaving(false)
    }, 400)
    return () => clearTimeout(timer)
  }, [title, body, dispatch, memo.id])

  // Flush on unmount so closing the editor never drops the last keystrokes.
  useEffect(
    () => () => {
      if (!dirty.current) return
      dirty.current = false
      dispatch(
        entitiesActions.memoUpdated({
          id: memo.id,
          patch: {
            ...latest.current,
            bodyLoaded: true,
            excerpt: memoExcerpt(latest.current.body),
          },
        }),
      )
    },
    [dispatch, memo.id],
  )

  useEffect(() => {
    localStorage.setItem(MODE_KEY, mode)
  }, [mode])

  useEffect(() => {
    localStorage.setItem(EDITABLE_KEY, editablePreview ? '1' : '0')
  }, [editablePreview])

  useEffect(() => {
    localStorage.setItem(SYNC_KEY, syncScroll ? '1' : '0')
  }, [syncScroll])

  const edit = (mutate: (value: string) => string, select?: [number, number]) => {
    // Nothing to edit before the markdown arrives — a toolbar click would
    // otherwise stamp this memo as “body loaded” with an empty body.
    if (!loaded) return
    dirty.current = true
    setBody(mutate(body))
    if (select && textareaRef.current) {
      const element = textareaRef.current
      requestAnimationFrame(() => {
        element.focus()
        element.setSelectionRange(select[0], select[1])
      })
    }
  }

  const tools = useMemoTools({
    body,
    edit,
    textareaRef,
    onCycleMode: () =>
      setMode((current) => (current === 'write' ? 'split' : current === 'split' ? 'preview' : 'write')),
  })

  // One renderer for preview and export (Nib-1): `memoToHtml` is what a
  // downloaded .html contains, title included.
  const { features } = useMarkdownSettings()
  const preview = useMemo(() => memoToHtml({ title, body }, { features }), [title, body, features])
  const selection = useMemoSelection({ body, textareaRef })
  useScrollAnchor({
    enabled: syncScroll && mode === 'split',
    body,
    blocks: selection.blocks,
    textareaRef,
    previewRef: previewScrollRef,
  })

  /** Stage 48 — a todo link opens inside the app; only real URLs leave it. */
  const onPreviewClick = (event: React.MouseEvent<HTMLDivElement>) => {
    const anchor = (event.target as HTMLElement).closest('a')
    if (!anchor) return
    event.preventDefault()
    const href = anchor.getAttribute('href')
    if (!href) return
    if (navigateTodoLink(href, { dispatch, projects, memos, tasks })) return
    openExternal(href)
  }

  const goToTask = () => {
    if (task && !task.deletedAt) {
      if (task.projectId) dispatch(uiActions.setView({ kind: 'project', id: task.projectId }))
      dispatch(uiActions.selectTask(task.id))
      dispatch(uiActions.setDetailOpen(true))
    }
    dispatch(uiActions.closeMemo())
  }

  const remove = () => {
    dispatch(entitiesActions.memoDeleted(memo.id))
    dispatch(uiActions.closeMemo())
    dispatch(uiActions.showToast({ message: t('memo.deleted'), memoId: memo.id }))
  }

  const copyLink = async () => {
    const uri = memoUri(memo.id)
    try {
      await navigator.clipboard.writeText(uri)
      dispatch(uiActions.showToast({ message: t('memo.linkCopied', { uri }) }))
    } catch {
      dispatch(uiActions.showToast({ message: uri }))
    }
  }

  /**
   * Stage 48 — the memo, as a link someone can paste into a chat or a doc: the
   * visible text is the title, the target is the memo. Clicking it here jumps
   * in-app (see the preview handler above).
   */
  const copyMarkdownLink = async () => {
    const label = (title.trim() || body.trim().split('\n')[0] || memo.id).replace(/\]/g, '\\]')
    const text = `[${label}](${memoUri(memo.id)})`
    try {
      await navigator.clipboard.writeText(text)
      dispatch(uiActions.showToast({ message: t('memo.linkCopied', { uri: text }) }))
    } catch {
      dispatch(uiActions.showToast({ message: text }))
    }
  }

  const togglePin = () => {
    dispatch(entitiesActions.memoUpdated({ id: memo.id, patch: { pinned: !memo.pinned } }))
  }

  const updated = formatDateTime(memo.updatedAt, lang)
  const shown = mode === 'write' ? 'write' : mode === 'preview' ? 'preview' : 'split'

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 8 }}
      transition={{ duration: 0.2, ease: [0.25, 0.1, 0.25, 1] }}
      className="flex min-h-0 min-w-0 flex-1 flex-col bg-bg"
    >
      <div className="flex h-[54px] shrink-0 items-center gap-2 border-b border-line px-3">
        <Button variant="ghost" size="sm" className="text-soft" onClick={goToTask} title={t('memo.backToTask')}>
          <ArrowLeft className="size-4" />
          <span className="max-w-[220px] truncate">{task ? task.title : t('memo.memos')}</span>
        </Button>
        {task && project ? (
          <span className="hidden items-center gap-1.5 text-[11px] text-muted sm:flex">
            <span className="size-1.5 rounded-full" style={{ backgroundColor: project.color }} />
            {project.title}
          </span>
        ) : task ? null : (
          <span className="text-[11px] text-muted">{t('memo.detached')}</span>
        )}

        <div className="ml-auto flex items-center gap-1">
          <span className="mr-1 flex items-center gap-1 text-[10.5px] text-muted">
            {saving ? (
              <>
                <span className="size-1.5 animate-pulse rounded-full bg-accent" />
                {t('memo.saving')}
              </>
            ) : (
              <>
                <Check className="size-3 text-accent" />
                {t('memo.saved')}
              </>
            )}
          </span>
          <Button
            variant="ghost"
            size="icon-sm"
            className={cn('text-muted', memo.pinned && 'text-accent')}
            onClick={togglePin}
            title={memo.pinned ? t('memo.unpin') : t('memo.pin')}
          >
            {memo.pinned ? <PinOff className="size-3.5" /> : <Pin className="size-3.5" />}
          </Button>
          <Button variant="ghost" size="icon-sm" className="text-muted" onClick={copyMarkdownLink} title={t('memo.copyLinkMarkdown')}>
            <Link2 className="size-3.5" />
          </Button>
          <Button variant="ghost" size="icon-sm" className="text-muted" onClick={copyLink} title={t('memo.copyLink')}>
            <Copy className="size-3.5" />
          </Button>
          <Button variant="ghost" size="icon-sm" className="text-muted" onClick={remove} title={t('memo.delete')}>
            <Trash2 className="size-3.5" />
          </Button>
          <Button variant="ghost" size="sm" className="text-soft" onClick={goToTask} title={t('memo.openTask')}>
            {t('memo.openTask')}
          </Button>
        </div>
      </div>

      <MemoToolbar
        tools={tools}
        mode={mode}
        onMode={setMode}
        editablePreview={editablePreview}
        onToggleEditablePreview={() => setEditablePreview((value) => !value)}
        syncScroll={syncScroll}
        onToggleSyncScroll={() => setSyncScroll((value) => !value)}
      />

      <div className="min-h-0 flex-1 overflow-hidden">
        {loaded ? (
          <div className={cn('grid h-full min-h-0', shown === 'split' ? 'grid-cols-2' : 'grid-cols-1')}>
            {shown !== 'preview' ? (
              <div className="flex min-h-0 min-w-0 flex-col border-r border-line">
                <input
                  value={title}
                  onChange={(event) => {
                    dirty.current = true
                    setTitle(event.target.value)
                  }}
                  placeholder={t('memo.titlePlaceholder')}
                  className="shrink-0 border-b border-line/60 bg-transparent px-6 pb-2 pt-5 text-[19px] font-semibold tracking-[-0.01em] outline-none placeholder:text-muted/50"
                />
                <textarea
                  ref={textareaRef}
                  value={body}
                  onChange={(event) => {
                    dirty.current = true
                    setBody(event.target.value)
                  }}
                  onKeyDown={tools.onKeyDown}
                  onSelect={selection.onSourceSelect}
                  placeholder={t('memo.placeholder')}
                  spellCheck
                  className="min-h-0 flex-1 resize-none bg-transparent px-6 py-4 text-[13.5px] leading-[1.85] text-fg outline-none placeholder:text-muted/50"
                />
              </div>
            ) : null}

            {shown !== 'write' ? (
              <div ref={previewScrollRef} className="min-h-0 min-w-0 overflow-y-auto px-7 py-5" onClick={onPreviewClick}>
                {body.trim() || title.trim() ? (
                  <MemoPreview
                    html={preview}
                    body={body}
                    editable={editablePreview}
                    hits={selection.hits}
                    onMarkdown={(next) => edit(() => next)}
                    onLink={onPreviewClick}
                    onSelect={selection.onRenderedSelect}
                  />
                ) : (
                  <div className="text-[13px] text-muted/70">{t('memo.noContent')}</div>
                )}
              </div>
            ) : null}
          </div>
        ) : (
          <div className="flex h-full items-center justify-center text-[12px] text-muted">
            {t('memo.loading')}
          </div>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-3 border-t border-line bg-panel/40 px-4 py-1.5 text-[10.5px] text-muted">
        <span>{t('memo.hint')}</span>
        <span className="ml-auto">{t('memo.updated', { date: updated })}</span>
        <span className="tabular-nums">{tn('memo.words', countUnits(body))}</span>
      </div>
    </motion.div>
  )
}

export function MemoEditor() {
  const memoId = useAppSelector((state) => state.ui.memoId)
  const memo = useAppSelector((state) => selectMemoById(state, memoId))

  return (
    <AnimatePresence mode="wait" initial={false}>
      {memo && !memo.deletedAt ? <MemoEditorInner key={memo.id} memo={memo} /> : null}
    </AnimatePresence>
  )
}
