import { useMemo, useState } from 'react'
import { RotateCw, Star } from 'lucide-react'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { entitiesActions } from '@/store/librarySlice'
import { uiActions } from '@/store/uiSlice'
import { manifestModels } from '@/lib/modelManifest'
import { selectAgentModelMap, selectAgentProviders, selectProviderRows } from '@/store/selectors'
import { type AgentModel, type Billing } from '@/shared/types'
import { useT } from '@/i18n'
import { MODEL_FILTER_THRESHOLD, ModelFilter } from './ModelFilter'
import { ModelDialog } from './ModelDialog'
import { ModelRow } from './ModelRow'
import { SectionAdd } from './shared'

/**
 * T3Code P0-3 — the model table: billing filter, quick search for long lists,
 * favourite / order / enable controls per row, and a model dialog with context
 * window.
 */
export function ModelsPanel() {
  const dispatch = useAppDispatch()
  const { t } = useT()
  const rows = useAppSelector(selectProviderRows)
  const modelMap = useAppSelector(selectAgentModelMap)
  const providers = useAppSelector(selectAgentProviders)
  const favoriteIds = useAppSelector((state) => state.ui.favoriteModelIds)
  const favoriteSet = useMemo(() => new Set(favoriteIds), [favoriteIds])
  const [billing, setBilling] = useState<Billing | 'all'>('all')
  const [query, setQuery] = useState('')
  const [editing, setEditing] = useState<string | null>(null)
  const editingModel = editing && editing !== 'new' ? (modelMap.get(editing) ?? null) : null

  const totalModels = rows.reduce((sum, row) => sum + row.models.length, 0)
  const needle = query.trim().toLowerCase()
  const visible = (models: AgentModel[]) =>
    models.filter(
      (model) =>
        (billing === 'all' || model.billing === billing) &&
        (!needle ||
          model.label.toLowerCase().includes(needle) ||
          model.providerModelId.toLowerCase().includes(needle)),
    )
  const matched = rows.some((row) => visible(row.models).length > 0)

  /** Swap a model with its sibling in the full provider list, then persist order. */
  const move = (providerId: string, modelId: string, delta: -1 | 1) => {
    const list = rows.find((row) => row.provider.id === providerId)?.models ?? []
    const index = list.findIndex((model) => model.id === modelId)
    const target = index + delta
    if (index < 0 || target < 0 || target >= list.length) return
    const next = [...list]
    ;[next[index], next[target]] = [next[target], next[index]]
    next.forEach((model, order) => {
      if (model.order !== order) {
        dispatch(entitiesActions.modelUpdated({ id: model.id, patch: { order } }))
      }
    })
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-1.5">
        <ModelFilter
          billing={billing}
          onBillingChange={setBilling}
          query={query}
          onQueryChange={setQuery}
          showSearch={totalModels > MODEL_FILTER_THRESHOLD}
        />
        <div className="ml-auto flex items-center gap-1">
          <button
            type="button"
            title={t('agents.models.refreshCatalog')}
            aria-label={t('agents.models.refreshCatalog')}
            onClick={() => {
              dispatch(entitiesActions.modelsManifestMerged(manifestModels()))
              dispatch(uiActions.showToast({ message: t('agents.models.catalogRefreshed') }))
            }}
            className="inline-flex h-7 items-center rounded-md px-1.5 text-muted transition-colors hover:bg-hover hover:text-fg"
          >
            <RotateCw className="size-3.5" />
          </button>
          <SectionAdd label={t('agents.models.add')} onClick={() => setEditing('new')} />
        </div>
      </div>

      {!matched ? <p className="px-1 py-3 text-[11.5px] text-muted/80">{t('agents.models.noMatch')}</p> : null}

      {rows.map(({ provider, models }) => {
        const shown = visible(models)
        if (shown.length === 0) return null
        const favorites = models.filter((model) => favoriteSet.has(model.id)).length
        return (
          <section key={provider.id} className="space-y-1">
            <h3 className="flex items-baseline gap-1.5 px-1 text-[10.5px] font-semibold uppercase tracking-[0.07em] text-muted/80">
              <span className="truncate">{provider.name}</span>
              <span className="shrink-0 font-normal normal-case tracking-normal text-muted/55">
                · {t('agents.models.count', { n: models.length })}
              </span>
              {favorites > 0 ? (
                <span className="inline-flex shrink-0 items-center gap-0.5 font-normal normal-case tracking-normal text-[#ff9f0a]">
                  <Star className="size-2.5 fill-current" />
                  {t('agents.models.favoriteCount', { n: favorites })}
                </span>
              ) : null}
            </h3>
            {shown.map((model) => {
              const fullIndex = models.findIndex((entry) => entry.id === model.id)
              return (
              <ModelRow
                key={model.id}
                model={model}
                favorite={favoriteSet.has(model.id)}
                canMoveUp={fullIndex > 0}
                canMoveDown={fullIndex >= 0 && fullIndex < models.length - 1}
                onToggleFavorite={() => dispatch(uiActions.toggleFavoriteModel(model.id))}
                onToggleEnabled={(enabled) =>
                  dispatch(entitiesActions.modelUpdated({ id: model.id, patch: { enabled } }))
                }
                onMove={(delta) => move(provider.id, model.id, delta)}
                onEdit={() => setEditing(model.id)}
                onDelete={() => dispatch(entitiesActions.modelDeleted(model.id))}
              />
              )
            })}
          </section>
        )
      })}

      {editing ? (
        <ModelDialog
          key={editing}
          model={editingModel}
          providers={providers}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </div>
  )
}
