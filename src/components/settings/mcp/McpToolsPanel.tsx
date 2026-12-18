import { useState } from 'react'
import { ChevronDown, ChevronRight, RotateCcw } from 'lucide-react'
import { useT } from '@/i18n'
import { isDesktop } from '@/lib/bridge'
import { cn } from '@/lib/utils'
import {
  effectiveToolDescription,
  isToolEnabled,
  MCP_TOOL_DESCRIPTION_MAX,
  summarizeToolPolicy,
  type McpToolAccess,
  type McpToolPolicy,
  type McpToolPolicySnapshot,
  type McpToolSnapshotEntry,
} from '@/shared/mcpTools'
import { Button } from '../../ui/button'
import { SettingsSection } from '../shared'
import { useMcpToolPolicy } from './useMcpToolPolicy'

const ACCESS_STYLE: Record<McpToolAccess, string> = {
  read: 'bg-[#30d158]/12 text-[#30d158]',
  write: 'bg-accent-soft text-accent',
  destructive: 'bg-[#ff453a]/12 text-[#ff453a]',
}

const EMPTY_DRAFT: McpToolPolicy = { families: {}, tools: {}, descriptions: {} }

function ToolRow({
  tool,
  draft,
  onToggle,
  onDescription,
  onResetDescription,
}: {
  tool: McpToolSnapshotEntry
  draft: McpToolPolicy
  onToggle: (name: string, enabled: boolean) => void
  onDescription: (name: string, value: string) => void
  onResetDescription: (name: string) => void
}) {
  const { t } = useT()
  const enabled = isToolEnabled(tool.name, draft)
  const override = draft.descriptions[tool.name] ?? ''
  const effective = effectiveToolDescription(tool.name, tool.defaultDescription, draft)
  const inputId = `mcp-tool-desc-${tool.name}`
  return (
    <div className="space-y-1.5 rounded-md border border-line/70 bg-hover/30 p-2">
      <div className="flex items-center gap-2">
        {tool.canDisable ? (
          <input
            type="checkbox"
            checked={enabled}
            onChange={(event) => onToggle(tool.name, event.target.checked)}
            aria-label={t('settings.mcpToolsToggleTool', { name: tool.name })}
            className="size-3.5 accent-[var(--accent)]"
          />
        ) : null}
        <code className="min-w-0 flex-1 truncate text-caption font-medium">{tool.name}</code>
        <span
          className={cn(
            'shrink-0 rounded-full px-1.5 py-[1px] text-caption',
            ACCESS_STYLE[tool.access],
          )}
        >
          {t(`settings.mcpAccess.${tool.access}`)}
        </span>
      </div>
      <label htmlFor={inputId} className="block text-caption text-muted">
        {t('settings.mcpToolsDescription')}
      </label>
      <textarea
        id={inputId}
        rows={2}
        maxLength={MCP_TOOL_DESCRIPTION_MAX}
        value={override}
        placeholder={t('settings.mcpToolsDescriptionPlaceholder')}
        onChange={(event) => onDescription(tool.name, event.target.value)}
        className="w-full resize-y rounded-lg border border-line bg-panel px-2 py-1 text-caption outline-none focus:border-accent"
      />
      <div className="flex items-center gap-2">
        <span className="line-clamp-1 min-w-0 flex-1 text-caption text-muted">
          {override.trim()
            ? effective
            : t('settings.mcpToolsDefault', { text: tool.defaultDescription })}
        </span>
        {override.trim() ? (
          <button
            type="button"
            onClick={() => onResetDescription(tool.name)}
            className="shrink-0 text-caption text-accent hover:underline"
          >
            {t('settings.mcpToolsResetDescription')}
          </button>
        ) : null}
        <span className="shrink-0 text-caption text-muted">
          {override.length}/{MCP_TOOL_DESCRIPTION_MAX}
        </span>
      </div>
    </div>
  )
}

export function McpToolsPanel() {
  const { t } = useT()
  const { snapshot, saving, error, save } = useMcpToolPolicy()
  const [draft, setDraft] = useState<McpToolPolicy | null>(null)
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})

  if (!isDesktop) return null
  const data: McpToolPolicySnapshot | null = snapshot
  if (!data) {
    return (
      <SettingsSection titleKey="settings.mcpTools" hintKey="settings.mcpToolsHint" scope="host">
        <p className="text-caption text-muted">{t('settings.mcpToolsLoading')}</p>
      </SettingsSection>
    )
  }

  const active = draft ?? data.policy
  const counts = summarizeToolPolicy(active)
  const dirty = JSON.stringify(active) !== JSON.stringify(data.policy)

  const setFamily = (id: keyof McpToolPolicy['families'], enabled: boolean) =>
    setDraft((current) => {
      const base = current ?? data.policy
      return { ...base, families: { ...base.families, [id]: enabled } }
    })

  const setTool = (name: string, enabled: boolean) =>
    setDraft((current) => {
      const base = current ?? data.policy
      return { ...base, tools: { ...base.tools, [name]: enabled } }
    })

  const setDescription = (name: string, value: string) =>
    setDraft((current) => {
      const base = current ?? data.policy
      const descriptions = { ...base.descriptions }
      if (value.length > 0) descriptions[name] = value.slice(0, MCP_TOOL_DESCRIPTION_MAX)
      else delete descriptions[name]
      return { ...base, descriptions }
    })

  const resetDescription = (name: string) =>
    setDraft((current) => {
      const base = current ?? data.policy
      const descriptions = { ...base.descriptions }
      delete descriptions[name]
      return { ...base, descriptions }
    })

  const resetAll = async () => {
    const next = await save(EMPTY_DRAFT)
    setDraft(next ? null : EMPTY_DRAFT)
  }

  const submit = async () => {
    const next = await save(active)
    if (next) setDraft(null)
  }

  const renderTool = (tool: McpToolSnapshotEntry) => (
    <ToolRow
      key={tool.name}
      tool={tool}
      draft={active}
      onToggle={setTool}
      onDescription={setDescription}
      onResetDescription={resetDescription}
    />
  )

  return (
    <SettingsSection titleKey="settings.mcpTools" hintKey="settings.mcpToolsHint" scope="host">
      <div className="space-y-3 rounded-xl border border-line bg-hover/40 p-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-ui font-medium">
            {t('settings.mcpToolsCount', { enabled: counts.enabled, total: counts.total })}
          </span>
          <div className="ml-auto flex items-center gap-1.5">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => void resetAll()}
              disabled={saving}
            >
              <RotateCcw className="size-3.5" />
              {t('settings.mcpToolsResetAll')}
            </Button>
            <Button variant="secondary" size="sm" onClick={() => void submit()} disabled={!dirty || saving}>
              {saving ? t('settings.mcpToolsSaving') : t('settings.mcpToolsSave')}
            </Button>
          </div>
        </div>
        <p className="text-caption leading-relaxed text-muted">{t('settings.mcpToolsEffective')}</p>
        {error ? (
          <p className="text-caption text-[#ff453a]">
            {t('settings.mcpToolsError', { error })}
          </p>
        ) : null}

        <div className="space-y-1.5">
          {data.families.map((family) => {
            const familyOn = active.families[family.id] ?? true
            const enabledCount = family.tools.filter((tool) => isToolEnabled(tool.name, active)).length
            const open = Boolean(expanded[family.id])
            const label = t(`settings.mcpFamily.${family.id}`)
            return (
              <div key={family.id} className="rounded-lg border border-line bg-panel">
                <div className="flex items-center gap-2 px-2.5 py-2">
                  <button
                    type="button"
                    onClick={() => setExpanded((prev) => ({ ...prev, [family.id]: !open }))}
                    aria-expanded={open}
                    aria-label={label}
                    className="rounded p-0.5 text-muted hover:bg-hover hover:text-fg"
                  >
                    {open ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
                  </button>
                  <span className="min-w-0 flex-1 truncate text-meta font-medium">{label}</span>
                  <span className="text-caption text-muted">
                    {enabledCount}/{family.tools.length}
                  </span>
                  <input
                    type="checkbox"
                    checked={familyOn}
                    onChange={(event) => setFamily(family.id, event.target.checked)}
                    aria-label={t('settings.mcpToolsToggleFamily', { name: label })}
                    className="size-3.5 accent-[var(--accent)]"
                  />
                </div>
                {open ? (
                  <div className="space-y-2 border-t border-line px-2.5 py-2">
                    {family.tools.map(renderTool)}
                  </div>
                ) : null}
              </div>
            )
          })}
        </div>

        {data.metaTools.length > 0 ? (
          <div className="space-y-2 rounded-lg border border-line bg-panel px-2.5 py-2">
            <div className="text-caption font-medium uppercase tracking-[0.06em] text-muted">
              {t('settings.mcpToolsAlwaysOn')}
            </div>
            {data.metaTools.map(renderTool)}
          </div>
        ) : null}
      </div>
    </SettingsSection>
  )
}
