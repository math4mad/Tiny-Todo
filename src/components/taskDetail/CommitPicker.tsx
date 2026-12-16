import { useEffect, useMemo, useState } from 'react'
import { GitCommitHorizontal, Loader2, RefreshCw } from 'lucide-react'
import { cn } from '@/lib/utils'
import { call, isDesktop } from '@/lib/bridge'
import { fetchProjectGraph } from '@/lib/projectApi'
import { commitAge } from '@/lib/gitGraph'
import type { GitCommit, GitGraph } from '@/shared/git'
import type { RepoRef } from '@/shared/types'
import { useT } from '@/i18n'
import { Button } from '../ui/button'
import { Input } from '../ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover'

/** 只展示最近这么多条，避免在弹层里渲染整段历史。 */
const PICKER_LIMIT = 40

async function readGraph(repo: RepoRef): Promise<GitGraph> {
  try {
    return isDesktop
      ? await call<GitGraph>('git:graph', { repo })
      : await fetchProjectGraph(repo)
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
      kind: repo.kind,
      target: repo.target,
      commits: [],
    }
  }
}

/**
 * 从项目 git 历史里挑一个 commit 回填到卡片的 `commit` 字段。
 *
 * 没回写 commit 的卡片之前看不到 diff；这里让它在项目仓库里直接选一条最近的
 * 提交，选中后写入 7 位短 sha（与 Git 树 / 关联任务时的写法一致）。
 */
export function CommitPicker({
  repo,
  onPick,
}: {
  repo: RepoRef
  onPick: (shortHash: string) => void
}) {
  const { t } = useT()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [reload, setReload] = useState(0)
  // 结果连同它对应的请求键一起存：键变了（换仓库 / 点刷新）自动回到加载态。
  const [loaded, setLoaded] = useState<{ key: string; graph: GitGraph } | null>(null)
  const key = `${repo.kind}:${repo.target}:${reload}`

  // 每次打开弹层刷新一次历史：新提交通常就在眼前。
  useEffect(() => {
    if (!open) return
    let live = true
    void readGraph(repo).then((next) => {
      if (live) setLoaded({ key, graph: next })
    })
    return () => {
      live = false
    }
  }, [open, repo, key])

  const graph = loaded?.key === key ? loaded.graph : null
  const loading = open && graph === null

  const commits = useMemo(() => {
    const all = (graph?.commits ?? []).slice(0, 160)
    const clean = query.trim().toLowerCase()
    const filtered = clean
      ? all.filter(
          (item) =>
            item.hash.toLowerCase().includes(clean) ||
            item.subject.toLowerCase().includes(clean) ||
            item.author.toLowerCase().includes(clean),
        )
      : all
    return filtered.slice(0, PICKER_LIMIT)
  }, [graph, query])

  const pick = (commit: GitCommit) => {
    onPick(commit.hash.slice(0, 7))
    setOpen(false)
    setQuery('')
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="secondary" size="sm" title={t('detail.pickCommit')}>
          <GitCommitHorizontal className="size-3.5" />
          {t('detail.pickCommit')}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[420px] p-2">
        <div className="flex items-center gap-1.5">
          <Input
            autoFocus
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t('detail.pickCommitSearch')}
            className="h-7 min-w-0 flex-1 text-[12px]"
          />
          <Button
            variant="ghost"
            size="icon-sm"
            className="text-muted"
            onClick={() => setReload((value) => value + 1)}
            title={t('detail.pickCommit')}
            aria-label={t('detail.pickCommit')}
          >
            <RefreshCw className={cn('size-3.5', loading && 'animate-spin')} />
          </Button>
        </div>
        <div className="mt-1.5 max-h-[280px] overflow-y-auto">
          {loading ? (
            <p className="flex items-center gap-1.5 px-1.5 py-2 text-[11.5px] text-muted">
              <Loader2 className="size-3 animate-spin" /> {t('detail.pickCommitLoading')}
            </p>
          ) : graph && !graph.ok ? (
            <p className="px-1.5 py-2 text-[11.5px] text-danger">
              {t('detail.pickCommitFailed')}
              {graph.error ? `: ${graph.error}` : ''}
            </p>
          ) : commits.length === 0 ? (
            <p className="px-1.5 py-2 text-[11.5px] text-muted">{t('detail.pickCommitEmpty')}</p>
          ) : (
            commits.map((commit) => {
              const refs = commit.refs.map((ref) => ref.name).join(', ')
              return (
                <button
                  key={commit.hash}
                  type="button"
                  onClick={() => pick(commit)}
                  title={refs ? `${commit.subject}\n${refs}` : commit.subject}
                  className="flex w-full items-center gap-2 rounded-md px-1.5 py-1.5 text-left text-[11.5px] transition-colors hover:bg-hover"
                >
                  <span className="shrink-0 font-mono text-[10.5px] text-accent">
                    {commit.hash.slice(0, 7)}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-soft">{commit.subject}</span>
                  <span className="shrink-0 text-[10px] text-muted/70">
                    {commit.author} · {commitAge(commit.time)}
                  </span>
                </button>
              )
            })
          )}
        </div>
      </PopoverContent>
    </Popover>
  )
}
