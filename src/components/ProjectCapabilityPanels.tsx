/**
 * P1-4 — 项目页的「能力」面板：Skills（按项目挂载）与 MCP（全局）。
 *
 * 只读展示：技能不能在这里挂载 / 卸载，MCP 也不能在这里编辑；写操作仍然走
 * MCP 工具或设置页，面板只回答「现在有什么、从哪来、在不在运行」。
 *
 * 从 `ProjectDocPanels.tsx` 拆出来，让那个文件回到尺寸预算内（见
 * `scripts/check-size.mjs`）。
 */
import { useEffect, useMemo, useState } from 'react'
import { Sparkles } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { uiActions } from '@/store/uiSlice'
import { selectMcpServers, selectSkillLinksForProject } from '@/store/selectors'
import { type SkillCatalog } from '@/shared/skills'
import { projectMcpRows, projectSkillSummary } from '@/shared/capabilities'
import { call, isDesktop } from '@/lib/bridge'
import { currentSkillCatalog, loadSkillCatalog } from '@/lib/skillCatalog'
import { useT } from '@/i18n'
import { Missing, PageShell, Panel } from './ProjectDocPanels'

/** 面板顶部的小标题：一行说明 + 计数，读起来像清单而不是一堆卡片。 */
function CapabilityHead({
  title,
  counts,
  hint,
}: {
  title: string
  counts: string
  hint?: string
}) {
  return (
    <div className="mb-2 flex items-baseline gap-2 border-b border-line/60 pb-1.5">
      <span className="text-[12.5px] font-medium text-fg/90">{title}</span>
      <span className="text-[10.5px] text-muted/70">{counts}</span>
      {hint ? (
        <span className="min-w-0 flex-1 truncate text-right text-[10px] text-muted/50" title={hint}>
          {hint}
        </span>
      ) : null}
    </div>
  )
}

/**
 * P1-4 — 本项目的 Skills：已挂载的带来源，未挂载的也列出来但只读。
 *
 * 数据只有两个来源：`SkillLink`（挂载关系，属于项目）与 SKILL-ROUTE 目录
 * （磁盘扫描结果，属于这台机器）。和 `list_skills` 用的是同一批数据，所以
 * 面板里数出来的条数与 MCP 工具返回的一致。
 */
export function ProjectSkillsPanel({ projectId }: { projectId: string }) {
  const dispatch = useAppDispatch()
  const { t } = useT()
  const skillLinks = useAppSelector((state) => selectSkillLinksForProject(state, projectId))
  const [catalog, setCatalog] = useState<SkillCatalog>(() => currentSkillCatalog())
  const [showAvailable, setShowAvailable] = useState(false)

  useEffect(() => {
    let disposed = false
    void loadSkillCatalog().then((next) => {
      if (!disposed) setCatalog(next)
    })
    return () => {
      disposed = true
    }
  }, [])

  const summary = useMemo(
    () => projectSkillSummary(catalog, skillLinks, projectId),
    [catalog, skillLinks, projectId],
  )
  const open = (skillId: string) => {
    dispatch(uiActions.selectSkill(skillId))
    dispatch(uiActions.setView({ kind: 'skills' }))
  }
  const sourceHint = summary.origin
    ? `${t(summary.origin === 'bundled' ? 'cap.origin.bundled' : 'cap.origin.live')}${
        summary.degraded ? ` · ${t('cap.degraded')}` : ''
      }`
    : undefined
  const preview = showAvailable ? summary.available : summary.available.slice(0, 6)

  return (
    <PageShell>
      <Panel>
        <CapabilityHead
          title={t('cap.skills.title')}
          counts={t('cap.skills.counts', {
            mounted: summary.mounted.length,
            available: summary.available.length,
          })}
          hint={sourceHint}
        />
        {summary.mounted.length ? (
          <ul className="space-y-0.5">
            {summary.mounted.map((skill) => (
              <li key={skill.id}>
                <button
                  type="button"
                  onClick={() => open(skill.id)}
                  className="flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left transition-colors hover:bg-hover"
                >
                  <Sparkles className="size-3 shrink-0 text-accent/70" />
                  <span className="min-w-0 shrink truncate text-[12px] text-fg/90">{skill.name}</span>
                  {skill.categoryLabel ? (
                    <span className="shrink-0 text-[10.5px] text-muted/60">{skill.categoryLabel}</span>
                  ) : null}
                  <span
                    className="min-w-0 flex-1 truncate text-right font-mono text-[10px] text-muted/45"
                    title={`${skill.rootId}/${skill.relDir}`}
                  >
                    {skill.rootId}/{skill.relDir}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <Missing note="overview.noSkills" />
        )}

        {summary.available.length ? (
          <div className="mt-2 border-t border-line/50 pt-2">
            <div className="flex items-center gap-2">
              <span className="text-[11px] text-muted/75">{t('cap.skills.availableTitle')}</span>
              <span className="text-[10.5px] text-muted/50">{summary.available.length}</span>
              <div className="flex-1" />
              {summary.available.length > 6 ? (
                <button
                  type="button"
                  onClick={() => setShowAvailable((value) => !value)}
                  className="rounded px-1.5 py-0.5 text-[10.5px] text-muted transition-colors hover:bg-hover hover:text-fg"
                >
                  {showAvailable ? t('cap.collapse') : t('cap.showAll')}
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => dispatch(uiActions.setView({ kind: 'skills' }))}
                className="rounded px-1.5 py-0.5 text-[10.5px] text-accent/80 transition-colors hover:bg-hover hover:text-accent"
              >
                {t('cap.skills.browse')}
              </button>
            </div>
            <ul className="mt-1 space-y-0.5">
              {preview.map((skill) => (
                <li key={skill.id} className="flex items-center gap-2 px-1.5 py-0.5">
                  <span className="size-1 shrink-0 rounded-full bg-muted/35" />
                  <span className="min-w-0 shrink truncate text-[11.5px] text-fg/75">{skill.name}</span>
                  <span className="shrink-0 text-[10px] text-muted/45">{skill.categoryLabel}</span>
                  <span
                    className="min-w-0 flex-1 truncate text-right font-mono text-[10px] text-muted/35"
                    title={`${skill.rootId}/${skill.relDir}`}
                  >
                    {skill.rootId}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        <p className="mt-2 text-[10px] text-muted/45">{t('cap.readOnly')}</p>
      </Panel>
    </PageShell>
  )
}

/** 本机 Todo MCP 的运行状态；网页端读不到，就不显示这一行。 */
interface LocalMcpStatus {
  running: boolean
  calls: number
  error: string | null
}

/**
 * P1-4 — MCP 服务器清单（全局）+ 本机服务状态。
 *
 * MCP 是全局配置，项目页只负责如实展示「这台机器上能用的有哪些、启用没启用」，
 * 所以标题写清「全局」，避免误以为可以按项目挂载。
 */
export function ProjectMcpPanel() {
  const { t } = useT()
  const mcpServers = useAppSelector(selectMcpServers)
  const [status, setStatus] = useState<LocalMcpStatus | null>(null)

  useEffect(() => {
    if (!isDesktop) return
    let disposed = false
    void call<LocalMcpStatus>('mcpStatus').then(
      (next) => {
        if (!disposed && next) setStatus({ running: next.running, calls: next.calls, error: next.error })
      },
      () => undefined,
    )
    return () => {
      disposed = true
    }
  }, [])

  const rows = useMemo(() => projectMcpRows(mcpServers), [mcpServers])

  return (
    <PageShell>
      <Panel>
        <CapabilityHead
          title={t('cap.mcp.title')}
          counts={t('cap.mcp.counts', {
            on: rows.filter((row) => row.enabled).length,
            total: rows.length,
          })}
          hint={t('cap.mcp.global')}
        />
        {rows.length ? (
          <ul className="space-y-1">
            {rows.map((server) => (
              <li key={server.id} className="flex items-baseline gap-2">
                <span
                  className={cn(
                    'size-1.5 shrink-0 translate-y-[-1px] rounded-full',
                    server.enabled ? 'bg-success' : 'bg-muted/40',
                  )}
                />
                <span className="shrink-0 text-[12px] text-fg/90">{server.name}</span>
                <span
                  className={cn(
                    'shrink-0 rounded-full border px-1.5 text-[10px] leading-[15px]',
                    server.origin === 'builtin'
                      ? 'border-accent/30 text-accent/80'
                      : 'border-line text-muted/70',
                  )}
                >
                  {t(server.origin === 'builtin' ? 'cap.mcp.builtin' : 'cap.mcp.custom')}
                </span>
                <span className="shrink-0 rounded-full border border-line px-1.5 text-[10px] leading-[15px] text-muted/70">
                  {server.transport}
                </span>
                <span
                  className="min-w-0 flex-1 truncate font-mono text-[10.5px] text-muted/60"
                  title={server.endpoint}
                >
                  {server.endpoint}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <Missing note="overview.noMcp" />
        )}
        {status ? (
          <div className="mt-2 flex items-center gap-2 border-t border-line/50 pt-2 text-[10.5px] text-muted/60">
            <span
              className={cn('size-1.5 rounded-full', status.running ? 'bg-success' : 'bg-muted/40')}
            />
            <span>
              {t('cap.mcp.local', { state: t(status.running ? 'cap.mcp.running' : 'cap.mcp.stopped') })}
            </span>
            <span className="text-muted/40">·</span>
            <span>{t('cap.mcp.calls', { n: status.calls })}</span>
            {status.error ? (
              <span className="min-w-0 flex-1 truncate text-danger/80" title={status.error}>
                {status.error}
              </span>
            ) : null}
          </div>
        ) : null}
        <p className="mt-2 text-[10px] text-muted/45">{t('cap.readOnly')}</p>
      </Panel>
    </PageShell>
  )
}
