import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { ChevronDown, FolderTree, Loader2, RefreshCw, TriangleAlert } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { uiActions } from '@/store/uiSlice'
import { selectProjectById } from '@/store/selectors'
import type { FileNode, FileTreeResult } from '@/shared/files'
import { collectDirIds, emptyTree } from '@/shared/files'
import { repoLabel } from '@/shared/git'
import type { RepoRef } from '@/shared/types'
import { call, isDesktop } from '@/lib/bridge'
import { useT } from '@/i18n'
import { Button } from './ui/button'
import { FileTree } from './ui/file-tree'

function repoKey(repo: RepoRef | null): string {
  return repo ? `${repo.kind}:${repo.target}` : ''
}

/** `src` and everything under it start expanded; other folders stay folded. */
function initialExpanded(root: FileNode | undefined): Set<string> {
  const dirs = collectDirIds(root)
  const open = new Set<string>()
  for (const id of dirs) {
    const name = id.split('/').filter(Boolean).pop() ?? ''
    if (name === 'src') for (const nested of collectDirIds(findNode(root, id))) open.add(nested)
  }
  return open
}

function findNode(node: FileNode | undefined, path: string): FileNode | undefined {
  if (!node) return undefined
  if (node.path === path) return node
  for (const child of node.children ?? []) {
    const hit = findNode(child, path)
    if (hit) return hit
  }
  return undefined
}

/**
 * Stage 11 — the folder tree of a *project*, shown to the right of the git
 * graph. Only `Project` carries a `repo`, so the panel never appears elsewhere.
 * The tree comes from the backend (`fs:tree`); this file only draws it.
 */
export function FileTreePanel({ projectId }: { projectId: string }) {
  const dispatch = useAppDispatch()
  const { t } = useT()
  const project = useAppSelector((state) => selectProjectById(state, projectId))
  const repo = project?.repo ?? null

  const open = useAppSelector((state) => state.ui.projectPanels[projectId]?.files ?? false)
  const setOpen = (value: boolean) =>
    dispatch(uiActions.setProjectPanel({ projectId, panel: 'files', open: value }))

  const [loaded, setLoaded] = useState<{ key: string; tree: FileTreeResult } | null>(null)
  const [loading, setLoading] = useState(false)
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [selected, setSelected] = useState<string | null>(null)
  const request = useRef(0)

  const load = useCallback(
    async (ref: RepoRef) => {
      const ticket = ++request.current
      const key = repoKey(ref)
      if (!isDesktop) {
        setLoaded({ key, tree: emptyTree(ref, t('files.needDesktop')) })
        return
      }
      setLoading(true)
      try {
        const tree = await call<FileTreeResult>('fs:tree', { repo: ref })
        if (ticket === request.current) {
          setLoaded({ key, tree })
          setExpanded(initialExpanded(tree.root))
          setSelected(null)
        }
      } catch (error) {
        if (ticket === request.current) {
          setLoaded({
            key,
            tree: emptyTree(ref, error instanceof Error ? error.message : String(error)),
          })
        }
      } finally {
        if (ticket === request.current) setLoading(false)
      }
    },
    [t],
  )

  useEffect(() => {
    if (!open || !repo) return
    void load(repo)
  }, [open, repo, load])

  const tree = loaded && loaded.key === repoKey(repo) ? loaded.tree : null
  const root = tree?.ok ? tree.root : undefined
  const isEmpty = useMemo(
    () => Boolean(root) && (root!.children?.length ?? 0) === 0,
    [root],
  )

  const toggle = (path: string) =>
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(path)) next.delete(path)
      else next.add(path)
      return next
    })

  if (!project) return null

  return (
    <section className="mb-3 overflow-hidden rounded-xl border border-line/80 bg-panel/50">
      <header className="flex h-9 items-center gap-1.5 px-2.5">
        <FolderTree className="size-3.5 shrink-0 text-accent/80" />
        <span className="text-[11px] font-semibold uppercase tracking-[0.07em] text-muted">
          {t('files.title')}
        </span>

        {repo ? (
          <span className="min-w-0 truncate text-[12px] text-fg/90" title={repo.target}>
            {repoLabel(repo)}
          </span>
        ) : (
          <span className="truncate text-[12px] text-muted">{t('files.connect')}</span>
        )}

        <div className="ml-auto flex shrink-0 items-center gap-0.5">
          {repo ? (
            <>
              <Button
                variant="ghost"
                size="icon-sm"
                title={t('files.refresh')}
                onClick={() => void load(repo)}
                disabled={loading}
                className="text-muted hover:text-fg"
              >
                {loading ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                title={open ? t('common.dismiss') : t('files.showTree')}
                onClick={() => setOpen(!open)}
                className="text-muted hover:text-fg"
              >
                <ChevronDown className={cn('size-3.5 transition-transform', open && 'rotate-180')} />
              </Button>
            </>
          ) : null}
        </div>
      </header>

      <AnimatePresence initial={false}>
        {open && repo ? (
          <motion.div
            key="tree"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="overflow-hidden border-t border-line/70"
          >
            {tree && !tree.ok ? (
              <p className="flex items-start gap-1.5 px-2.5 py-2 text-[11.5px] leading-relaxed text-danger/90">
                <TriangleAlert className="mt-px size-3.5 shrink-0" />
                <span className="min-w-0 break-words">{tree.error}</span>
              </p>
            ) : !root ? (
              <p className="px-2.5 py-2 text-[11.5px] text-muted">{loading ? t('files.loading') : t('files.empty')}</p>
            ) : isEmpty ? (
              <p className="px-2.5 py-2 text-[11.5px] text-muted">{t('files.empty')}</p>
            ) : (
              <div
                role="tree"
                aria-label={t('files.title')}
                className="max-h-[330px] overflow-y-auto overflow-x-hidden p-1.5"
              >
                <FileTree
                  node={root}
                  expanded={expanded}
                  onToggle={toggle}
                  selected={selected}
                  onSelect={(node) => setSelected(node.path)}
                />
                {tree?.truncated ? (
                  <p className="mt-1 border-t border-line/60 px-1.5 pt-1 text-[10.5px] text-muted/70">
                    {t('files.truncated')}
                  </p>
                ) : null}
              </div>
            )}
          </motion.div>
        ) : null}
      </AnimatePresence>
    </section>
  )
}