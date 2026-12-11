import { useEffect, useState } from 'react'
import type { CodeFile, CodeTree } from '@/shared/code'
import { call, isDesktop } from '@/lib/bridge'
import { fetchProjectFile, fetchProjectFiles } from '@/lib/projectApi'
import type { RepoRef } from '@/hooks/useProjectDocs'

/** Read a repo's file tree; a failure is data (shown by the page), not a throw. */
async function readTree(ref: RepoRef): Promise<CodeTree> {
  try {
    return isDesktop
      ? await call<CodeTree>('project:files', { repo: ref })
      : await fetchProjectFiles(ref)
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
      root: '',
      entries: [],
      truncated: false,
    }
  }
}

async function readFile(ref: RepoRef, rel: string): Promise<CodeFile> {
  try {
    return isDesktop
      ? await call<CodeFile>('project:file', { repo: ref, rel })
      : await fetchProjectFile(ref, rel)
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
      rel,
      text: '',
      bytes: 0,
      truncated: false,
      binary: false,
      language: 'text',
    }
  }
}

/**
 * Stage 42 — the project folder for the code view.
 *
 * Two reads: the tree once per repo, then one file per click. Both run inside
 * their effect (async step, cancellation guarded) instead of from a callback the
 * effect calls, so nothing writes state during the render pass.
 */
export function useProjectCode(repo: RepoRef | null) {
  const key = repo ? `${repo.kind}:${repo.target}` : ''
  const [tree, setTree] = useState<{ key: string; value: CodeTree } | null>(null)
  const [file, setFile] = useState<{ key: string; rel: string; value: CodeFile } | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [reloadAt, setReloadAt] = useState(0)

  useEffect(() => {
    if (!repo) return
    let live = true
    void readTree(repo).then((value) => {
      if (live) setTree({ key: `${repo.kind}:${repo.target}`, value })
    })
    return () => {
      live = false
    }
  }, [repo, reloadAt])

  // Selecting another file (or reloading) refetches that file; the tree is kept.
  useEffect(() => {
    if (!repo || !selected) return
    let live = true
    void readFile(repo, selected).then((value) => {
      if (live) setFile({ key: `${repo.kind}:${repo.target}`, rel: selected, value })
    })
    return () => {
      live = false
    }
  }, [repo, selected, reloadAt])

  const treeValue = tree && tree.key === key ? tree.value : null
  const fileValue = file && file.key === key && file.rel === selected ? file.value : null
  const loadingTree = Boolean(key) && !treeValue
  const loadingFile = Boolean(selected) && !fileValue

  return {
    tree: treeValue,
    file: fileValue,
    selected,
    select: setSelected,
    loadingTree,
    loadingFile,
    reload: () => setReloadAt((value) => value + 1),
  }
}
