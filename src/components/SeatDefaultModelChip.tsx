import { useEffect, useState } from 'react'
import { Layers } from 'lucide-react'
import { loadModelDefaults } from '@/lib/modelDefaults'
import {
  BUILTIN_DEFAULT_MODEL_ID,
  resolveDefaultModel,
  type ModelDefaults,
} from '@/shared/modelSelection'
import type { AgentModel } from '@/shared/types'
import { useT, type MessageKey } from '@/i18n'

/** Stage 61 — read-only chip showing the default model in effect for a project. */
export function SeatDefaultModelChip({
  projectId,
  models,
}: {
  projectId: string
  models: AgentModel[]
}) {
  const { t } = useT()
  const [defaults, setDefaults] = useState<ModelDefaults | null>(null)

  useEffect(() => {
    let live = true
    const load = () => {
      void loadModelDefaults().then((next) => {
        if (live) setDefaults(next)
      })
    }
    load()
    const onChange = () => load()
    window.addEventListener('todo:model-defaults', onChange)
    return () => {
      live = false
      window.removeEventListener('todo:model-defaults', onChange)
    }
  }, [projectId])

  if (!defaults) return null
  const resolved = resolveDefaultModel({
    projectOverride: defaults.projects[projectId] ?? null,
    hostDefault: defaults.host,
    builtIn: BUILTIN_DEFAULT_MODEL_ID,
  })
  if (!resolved.modelId) return null
  const model = models.find((item) => item.id === resolved.modelId)
  return (
    <span
      title={t('settings.defaultModelSeatHint')}
      className="inline-flex items-center gap-1 rounded-full border border-line px-1.5 py-[3px] text-[10.5px] text-muted"
    >
      <Layers className="size-2.5" />
      <span className="max-w-[120px] truncate font-mono">{model?.label || resolved.modelId}</span>
      <span className="text-muted/65">
        {t(`settings.defaultModelSource.${resolved.source}` as MessageKey)}
      </span>
    </span>
  )
}
