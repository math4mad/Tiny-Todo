import { useEffect, useState } from 'react'
import { Check, Layers, RotateCcw } from 'lucide-react'
import { useAppSelector } from '@/store/hooks'
import { selectAgentModels, selectProjects } from '@/store/selectors'
import { loadModelDefaults, saveModelDefaults } from '@/lib/modelDefaults'
import {
  applyModelDefaultsPatch,
  BUILTIN_DEFAULT_MODEL_ID,
  resolveDefaultModel,
  type ModelDefaults,
  type ModelDefaultsPatch,
} from '@/shared/modelSelection'
import { useT, type MessageKey } from '@/i18n'
import { Button } from '../ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover'
import { ModelPicker } from '../modelPicker/ModelPicker'
import { SettingsSection } from './shared'
import type { AgentModel } from '@/shared/types'

type Translate = ReturnType<typeof useT>['t']
type Source = ReturnType<typeof resolveDefaultModel>['source']

const SOURCE_KEY: Record<Source, MessageKey> = {
  project: 'settings.defaultModelSource.project',
  host: 'settings.defaultModelSource.host',
  builtIn: 'settings.defaultModelSource.builtIn',
  none: 'settings.defaultModelSource.none',
}

function modelLabel(models: AgentModel[], id: string | null): string {
  if (!id) return '—'
  return models.find((model) => model.id === id)?.label || id
}

function LayerRow({
  label,
  value,
  active,
  t,
}: {
  label: string
  value: string
  active: boolean
  t: Translate
}) {
  return (
    <li className="flex items-center gap-2 rounded-md px-2 py-1.5">
      <span
        className={
          active
            ? 'flex size-3.5 shrink-0 items-center justify-center rounded-full bg-accent text-accent-fg'
            : 'size-3.5 shrink-0 rounded-full border border-line'
        }
      >
        {active ? <Check className="size-2.5" /> : null}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[10px] uppercase tracking-wide text-muted/70">{label}</span>
        <span className="block truncate font-mono text-[10.5px] text-fg" title={value}>
          {value}
        </span>
      </span>
      {active ? (
        <span className="shrink-0 text-[9.5px] text-accent">{t('settings.defaultModelActive')}</span>
      ) : null}
    </li>
  )
}

function LayersPopover({
  projectTitle,
  override,
  host,
  resolved,
  models,
  onReset,
}: {
  projectTitle: string
  override: string | null
  host: string | null
  resolved: ReturnType<typeof resolveDefaultModel>
  models: AgentModel[]
  onReset: () => void
}) {
  const { t } = useT()
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          className="shrink-0 text-muted"
          title={t('settings.defaultModelLayers')}
          aria-label={`${t('settings.defaultModelLayers')} · ${projectTitle}`}
        >
          <Layers className="size-3.5" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" sideOffset={6} className="w-80 space-y-2">
        <div className="text-[11.5px] font-semibold">{projectTitle}</div>
        <ol className="space-y-0.5 rounded-lg border border-line bg-hover/40 p-0.5">
          <LayerRow
            label={t('settings.defaultModelProjectLayer')}
            value={override ? modelLabel(models, override) : t('settings.defaultModelInherit')}
            active={resolved.source === 'project'}
            t={t}
          />
          <LayerRow
            label={t('settings.defaultModelHostLayer')}
            value={host ? modelLabel(models, host) : t('settings.defaultModelInherit')}
            active={resolved.source === 'host'}
            t={t}
          />
          <LayerRow
            label={t('settings.defaultModelBuiltInLayer')}
            value={modelLabel(models, BUILTIN_DEFAULT_MODEL_ID)}
            active={resolved.source === 'builtIn'}
            t={t}
          />
        </ol>
        <div className="rounded-lg bg-accent-soft px-2.5 py-1.5 text-[10.5px] leading-relaxed text-accent">
          {t('settings.defaultModelEffective', {
            model: modelLabel(models, resolved.modelId),
            source: t(SOURCE_KEY[resolved.source]),
          })}
        </div>
        <div className="flex items-center justify-between gap-2">
          <p className="text-[10px] leading-relaxed text-muted/80">
            {t('settings.defaultModelResetHint')}
          </p>
          <Button variant="ghost" size="sm" onClick={onReset} disabled={!override}>
            <RotateCcw className="size-3" />
            {t('settings.defaultModelReset')}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  )
}

/**
 * Stage 61 — default model: a host-wide default plus per-project overrides.
 * Host preferences live in the app store (not the synced library); the
 * resolution chain is project override → host default → built-in default.
 */
export function DefaultModelSettings() {
  const { t } = useT()
  const projects = useAppSelector(selectProjects)
  const models = useAppSelector(selectAgentModels)
  const [defaults, setDefaults] = useState<ModelDefaults | null>(null)

  useEffect(() => {
    let live = true
    void loadModelDefaults().then((next) => {
      if (live) setDefaults(next)
    })
    return () => {
      live = false
    }
  }, [])

  const update = (patch: ModelDefaultsPatch) => {
    setDefaults((current) => (current ? applyModelDefaultsPatch(current, patch) : current))
    void saveModelDefaults(patch).then((next) => setDefaults(next))
  }

  if (!defaults) {
    return (
      <SettingsSection
        titleKey="settings.defaultModel"
        hintKey="settings.defaultModelHint"
        scope="host"
      >
        <p className="text-[11px] text-muted">{t('settings.defaultModelLoading')}</p>
      </SettingsSection>
    )
  }

  const hostResolved = resolveDefaultModel({
    hostDefault: defaults.host,
    builtIn: BUILTIN_DEFAULT_MODEL_ID,
  })

  return (
    <SettingsSection
      titleKey="settings.defaultModel"
      hintKey="settings.defaultModelHint"
      scope="host"
    >
      <div className="space-y-2 rounded-xl border border-line bg-hover/40 p-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="min-w-0 flex-1">
            <div className="text-[12px] font-medium">{t('settings.defaultModelHost')}</div>
            <div className="text-[10.5px] text-muted/80">{t('settings.defaultModelHostHint')}</div>
          </div>
          <div className="w-[min(100%,220px)] shrink-0">
            <ModelPicker
              models={models}
              value={defaults.host}
              onChange={(modelId) => update({ host: modelId })}
              allowDefault
              defaultLabel={t('settings.defaultModelBuiltIn')}
              triggerClassName="h-7 w-full text-[12px]"
            />
          </div>
          {defaults.host ? (
            <Button
              variant="ghost"
              size="icon-sm"
              className="shrink-0 text-muted"
              title={t('settings.defaultModelResetHost')}
              aria-label={t('settings.defaultModelResetHost')}
              onClick={() => update({ host: null })}
            >
              <RotateCcw className="size-3.5" />
            </Button>
          ) : null}
        </div>
        <div className="flex items-center gap-1.5 text-[10px] text-muted/70">
          <span>{t('settings.defaultModelEffectiveShort')}</span>
          <span className="truncate font-mono text-[10px] text-muted">
            {modelLabel(models, hostResolved.modelId)}
          </span>
          <span className="rounded-full bg-hover px-1.5 text-[9.5px]">
            {t(SOURCE_KEY[hostResolved.source])}
          </span>
        </div>
      </div>

      {projects.length === 0 ? (
        <p className="text-[11px] leading-relaxed text-muted/80">
          {t('settings.defaultModelNoProjects')}
        </p>
      ) : (
        <div className="space-y-1">
          {projects.map((project) => {
            const override = defaults.projects[project.id] ?? null
            const resolved = resolveDefaultModel({
              projectOverride: override,
              hostDefault: defaults.host,
              builtIn: BUILTIN_DEFAULT_MODEL_ID,
            })
            return (
              <div
                key={project.id}
                className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-panel/60 px-2.5 py-1.5"
              >
                <span className="min-w-0 flex-1 truncate text-[12px]" title={project.title}>
                  {project.title}
                </span>
                <span
                  className={
                    resolved.source === 'project'
                      ? 'shrink-0 rounded-full bg-accent-soft px-1.5 py-[1px] text-[9.5px] text-accent'
                      : 'shrink-0 rounded-full bg-hover px-1.5 py-[1px] text-[9.5px] text-muted'
                  }
                  title={modelLabel(models, resolved.modelId)}
                >
                  {t(SOURCE_KEY[resolved.source])}
                </span>
                <div className="w-[168px] shrink-0">
                  <ModelPicker
                    models={models}
                    value={override}
                    onChange={(modelId) => update({ projectId: project.id, modelId })}
                    allowDefault
                    defaultLabel={t('settings.defaultModelInherit')}
                    triggerClassName="h-7 w-full text-[11.5px]"
                  />
                </div>
                <LayersPopover
                  projectTitle={project.title}
                  override={override}
                  host={defaults.host}
                  resolved={resolved}
                  models={models}
                  onReset={() => update({ projectId: project.id, modelId: null })}
                />
              </div>
            )
          })}
        </div>
      )}
      <p className="text-[10.5px] leading-relaxed text-muted/75">
        {t('settings.defaultModelFootnote')}
      </p>
    </SettingsSection>
  )
}
