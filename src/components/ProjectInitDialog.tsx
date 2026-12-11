import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, Check, Copy, FolderOpen, Loader2, Plus, Send } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { uiActions } from '@/store/uiSlice'
import { call, isDesktop } from '@/lib/bridge'
import { scanAndAdopt } from '@/lib/projectScan'
import type { InitPlan, InitInput } from '@/shared/projectInit'
import { useT } from '@/i18n'
import { Button } from './ui/button'
import { Dialog, DialogContent } from './ui/dialog'
import { Input } from './ui/input'

interface InitResult {
  ok: boolean
  path: string
  key: string
  created: string[]
  skipped: string[]
  gitInitialised: boolean
  error?: string
  prompt: string
  /** the project the backend adopted for this folder (null when it did not) */
  projectId?: string | null
}

const EMPTY: InitPlan | null = null

/**
 * Stage 33 — “add project” does the initialisation, not just a row.
 *
 * One dialog collects the folder, the name, a README and the language /
 * architecture note, shows exactly which files will be created (and which
 * conflicts exist), then writes them. What a human would otherwise paste into a
 * terminal is handed back as a prompt — copy it, or send it straight to a seat.
 */
export function ProjectInitDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const dispatch = useAppDispatch()
  const { t } = useT()
  const [path, setPath] = useState('')
  const [title, setTitle] = useState('')
  const [key, setKey] = useState('')
  const [readme, setReadme] = useState('')
  const [stack, setStack] = useState('')
  const [git, setGit] = useState(true)
  const [plan, setPlan] = useState<InitPlan | typeof EMPTY>(null)
  const [result, setResult] = useState<InitResult | null>(null)
  const [busy, setBusy] = useState(false)

  // Reset when the dialog opens: a render-time adjustment keyed by the open
  // transition, so no setState is scheduled from an effect.
  const [openedFor, setOpenedFor] = useState(false)
  if (open !== openedFor) {
    setOpenedFor(open)
    if (open) {
      setPath('')
      setTitle('')
      setKey('')
      setReadme('')
      setStack('')
      setGit(true)
      setPlan(null)
      setResult(null)
      setBusy(false)
    }
  }

  const input: InitInput = useMemo(
    () => ({ path, title, key, readme, stack, git }),
    [path, title, key, readme, stack, git],
  )

  // live plan: files + conflicts, debounced so typing does not spawn probes
  useEffect(() => {
    if (!open || !isDesktop || !input.path.trim()) return
    let live = true
    const timer = setTimeout(() => {
      void call<InitPlan>('project:initPlan', input)
        .then((next) => {
          if (live) setPlan(next)
        })
        .catch(() => {
          if (live) setPlan(null)
        })
    }, 250)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [open, input])

  // A plan is only shown for the folder currently typed in; clearing the path
  // hides it without a state write from the effect above.
  const shownPlan = open && input.path.trim() ? plan : null

  const pick = async () => {
    if (!isDesktop) return
    const picked = await tiny.dialog.pickFolder()
    if (!picked) return
    setPath(picked)
    if (!title.trim()) {
      const parts = picked.split('/').filter(Boolean)
      setTitle(parts[parts.length - 1] ?? '')
    }
  }

  const run = async () => {
    setBusy(true)
    try {
      const next = await call<InitResult>('project:init', input)
      setResult(next)
      if (next.ok) {
        // the folder now carries .ProjectTask/project.json → the scan adopts it
        await scanAndAdopt()
      }
    } catch (error) {
      setResult({
        ok: false,
        path,
        key,
        created: [],
        skipped: [],
        gitInitialised: false,
        error: error instanceof Error ? error.message : String(error),
        prompt: '',
      })
    } finally {
      setBusy(false)
    }
  }

  // the backend adopts the folder on success; fall back to a key lookup
  const adoptedId = useAppSelector((state) => {
    if (!result?.ok) return null
    if (result.projectId) return result.projectId
    return (
      Object.values(state.entities.projects.entities).find(
        (project) => project && !project.deletedAt && project.key === result.key,
      )?.id ?? null
    )
  })

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={t('init.title')}
        description={t('init.description')}
        className="flex max-h-[min(90vh,860px)] w-[min(94vw,760px)] flex-col"
      >
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 pb-5 pt-1">
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="space-y-1">
              <span className="text-[10.5px] uppercase tracking-wide text-muted">{t('init.path')}</span>
              <div className="flex gap-1.5">
                <Input
                  value={path}
                  onChange={(event) => setPath(event.target.value)}
                  placeholder="~/Programming/my-project"
                  className="h-8 font-mono text-[11.5px]"
                />
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => void pick()}
                  title={t('init.pickFolder')}
                  className="shrink-0"
                >
                  <FolderOpen className="size-3.5" />
                </Button>
              </div>
            </label>
            <label className="space-y-1">
              <span className="text-[10.5px] uppercase tracking-wide text-muted">{t('init.name')}</span>
              <Input
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder={t('init.namePlaceholder')}
                className="h-8 text-[12px]"
              />
            </label>
          </div>

          <label className="block space-y-1">
            <span className="text-[10.5px] uppercase tracking-wide text-muted">{t('init.key')}</span>
            <Input
              value={key}
              onChange={(event) => setKey(event.target.value)}
              placeholder={shownPlan?.key ?? t('init.keyPlaceholder')}
              className="h-8 font-mono text-[11.5px]"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-[10.5px] uppercase tracking-wide text-muted">{t('init.readme')}</span>
            <textarea
              value={readme}
              onChange={(event) => setReadme(event.target.value)}
              rows={4}
              placeholder={t('init.readmePlaceholder')}
              className="w-full resize-y rounded-md border border-line bg-panel px-2.5 py-2 text-[12px] leading-relaxed outline-none focus:border-accent/60"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-[10.5px] uppercase tracking-wide text-muted">{t('init.stack')}</span>
            <textarea
              value={stack}
              onChange={(event) => setStack(event.target.value)}
              rows={4}
              placeholder={t('init.stackPlaceholder')}
              className="w-full resize-y rounded-md border border-line bg-panel px-2.5 py-2 text-[12px] leading-relaxed outline-none focus:border-accent/60"
            />
            <span className="text-[10px] text-muted/70">{t('init.stackHint')}</span>
          </label>

          <label className="flex items-center gap-2 text-[12px] text-soft">
            <input type="checkbox" checked={git} onChange={(event) => setGit(event.target.checked)} />
            {t('init.git')}
          </label>

          {/* preview: what gets written, and what stands in the way */}
          {shownPlan ? (
            <div className="space-y-2 rounded-xl border border-line bg-hover/40 p-3">
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted">
                  {t('init.preview')}
                </span>
                <span className="font-mono text-[10.5px] text-muted/80">{shownPlan.path}</span>
                {shownPlan.isGitRepo ? (
                  <span className="rounded-full border border-line px-1.5 text-[10px] text-muted">
                    git
                  </span>
                ) : null}
              </div>
              <pre className="overflow-x-auto whitespace-pre font-mono text-[11px] leading-[1.6] text-soft">
                {[
                  `${shownPlan.title}/`,
                  ...shownPlan.files.map((file) => `├── ${file.rel}`),
                ].join('\n')}
              </pre>
              {shownPlan.conflicts.length > 0 ? (
                <ul className="space-y-1">
                  {shownPlan.conflicts.map((conflict) => (
                    <li
                      key={`${conflict.kind}-${conflict.message}`}
                      className={cn(
                        'flex items-start gap-1.5 text-[11px]',
                        conflict.severity === 'block' ? 'text-danger' : 'text-warning',
                      )}
                    >
                      <AlertTriangle className="mt-px size-3 shrink-0" />
                      <span className="min-w-0">{conflict.message}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="flex items-center gap-1.5 text-[11px] text-muted">
                  <Check className="size-3" /> {t('init.noConflicts')}
                </div>
              )}
            </div>
          ) : null}

          {result ? (
            <div
              className={cn(
                'space-y-2 rounded-xl border p-3',
                result.ok ? 'border-line bg-panel' : 'border-danger/40 bg-danger/5',
              )}
            >
              <div className="flex items-center gap-2 text-[12px] font-medium">
                {result.ok ? <Check className="size-3.5 text-success" /> : <AlertTriangle className="size-3.5 text-danger" />}
                {result.ok ? t('init.done', { n: result.created.length }) : result.error ?? t('init.failed')}
              </div>
              {result.ok ? (
                <>
                  <div className="flex flex-wrap gap-1 font-mono text-[10.5px] text-muted">
                    {result.created.map((rel) => (
                      <span key={rel} className="rounded border border-line px-1.5 py-[1px]">
                        {rel}
                      </span>
                    ))}
                  </div>
                  {result.skipped.length > 0 ? (
                    <div className="text-[10.5px] text-warning">
                      {t('init.skipped', { n: result.skipped.length })}
                    </div>
                  ) : null}
                  <div className="space-y-1">
                    <div className="text-[10.5px] uppercase tracking-wide text-muted">
                      {t('init.prompt')}
                    </div>
                    <pre className="max-h-40 overflow-auto whitespace-pre-wrap rounded-lg border border-line bg-app px-2 py-1.5 font-mono text-[10.5px] leading-relaxed text-soft">
                      {result.prompt}
                    </pre>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          void navigator.clipboard.writeText(result.prompt)
                          dispatch(uiActions.showToast({ message: t('init.promptCopied') }))
                        }}
                      >
                        <Copy className="size-3.5" /> {t('init.copyPrompt')}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={!adoptedId}
                        onClick={() => {
                          if (!adoptedId) return
                          dispatch(
                            uiActions.openProjectChat({
                              projectId: adoptedId,
                              text: `@pi ${result.prompt} `,
                            }),
                          )
                          onOpenChange(false)
                        }}
                      >
                        <Send className="size-3.5" /> {t('init.sendToSeat')}
                      </Button>
                    </div>
                  </div>
                </>
              ) : null}
            </div>
          ) : null}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-line px-5 py-3">
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {t('common.cancel')}
          </Button>
          <Button onClick={() => void run()} disabled={busy || !path.trim() || !shownPlan?.canInit}>
            {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />}
            {t('init.run')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
