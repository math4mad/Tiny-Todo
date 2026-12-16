import { Check, Eye, EyeOff, Search, Star } from 'lucide-react'
import { cn } from '@/lib/utils'
import { formatContextWindow, type PickerRow, type PickerSection } from '@/lib/modelPicker'
import { providerVisual } from '@/lib/providerVisual'
import { useT } from '@/i18n'
import { Input } from '../ui/input'

export interface ModelPickerListProps {
  query: string
  onQueryChange: (value: string) => void
  sections: PickerSection[]
  activeKey: string | null
  onHover: (key: string) => void
  onPick: (optionKey: string, row: PickerRow | null) => void
  currentId: string | null
  allowDefault: boolean
  defaultLabel: string
  hasQuery: boolean
  showHidden: boolean
  hiddenCount: number
  onToggleShowHidden: () => void
  onToggleFavorite: (modelId: string) => void
  onToggleHidden: (modelId: string) => void
}

function optionClass(active: boolean): string {
  return cn(
    'flex w-full items-center gap-1.5 rounded-lg px-2 py-1 text-left transition-colors',
    active ? 'bg-accent-soft text-fg' : 'hover:bg-hover',
  )
}

/**
 * T3Code P0-2 — the picker list itself: search field, favourites section,
 * provider groups, and the "follow default" row when the caller allows it.
 */
export function ModelPickerList({
  query,
  onQueryChange,
  sections,
  activeKey,
  onHover,
  onPick,
  currentId,
  allowDefault,
  defaultLabel,
  hasQuery,
  showHidden,
  hiddenCount,
  onToggleShowHidden,
  onToggleFavorite,
  onToggleHidden,
}: ModelPickerListProps) {
  const { t } = useT()
  const showDefault = allowDefault && !hasQuery
  const empty = sections.length === 0 && !showDefault

  return (
    <div>
      <div className="relative border-b border-line p-1.5">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 size-3 -translate-y-1/2 text-muted" />
        <Input
          autoFocus
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
          placeholder={t('picker.placeholder')}
          spellCheck={false}
          className="h-7 pl-7 text-[11.5px]"
        />
      </div>

      <div className="max-h-[min(56vh,340px)] overflow-y-auto p-1">
        {showDefault ? (
          <button
            type="button"
            role="option"
            aria-selected={currentId === null}
            onMouseEnter={() => onHover('__default__')}
            onClick={() => onPick('__default__', null)}
            className={optionClass(activeKey === '__default__')}
          >
            <span className="flex size-3.5 shrink-0 items-center justify-center">
              {currentId === null ? <Check className="size-3 text-accent" /> : null}
            </span>
            <span className="min-w-0 flex-1 truncate text-[12px]">{defaultLabel}</span>
          </button>
        ) : null}

        {sections.map((section) => {
          const visual = section.provider ? providerVisual(section.provider) : null
          return (
            <div key={section.id} className="mt-1 first:mt-0">
              <div className="flex items-center gap-1.5 px-2 pb-0.5 pt-1.5 text-[10px] font-semibold uppercase tracking-[0.07em] text-muted/70">
                {section.kind === 'favorites' ? (
                  <Star className="size-2.5 shrink-0 fill-current text-[#ff9f0a]" />
                ) : visual ? (
                  <span
                    aria-hidden
                    className="flex size-3.5 shrink-0 items-center justify-center rounded text-[8px] font-semibold leading-none text-white"
                    style={{ backgroundColor: visual.color }}
                  >
                    {visual.initial}
                  </span>
                ) : null}
                <span className="min-w-0 flex-1 truncate">
                  {section.kind === 'favorites'
                    ? t('picker.favorites')
                    : (section.provider?.name ?? t('picker.other'))}
                </span>
                <span className="shrink-0 font-normal tabular-nums normal-case tracking-normal text-muted/60">
                  {section.rows.length}
                </span>
              </div>

              {section.rows.map((row) => {
                const { model } = row
                const active = activeKey === model.id
                const context = formatContextWindow(model.contextWindow)
                const label = model.label || model.providerModelId
                return (
                  <div
                    key={model.id}
                    role="option"
                    aria-selected={currentId === model.id}
                    onMouseEnter={() => onHover(model.id)}
                    onClick={() => onPick(model.id, row)}
                    className={cn(optionClass(active), 'group/row cursor-pointer', row.hidden && 'opacity-55')}
                  >
                    <span
                      className={cn(
                        'flex size-3.5 shrink-0 items-center justify-center',
                        currentId !== model.id && 'opacity-0',
                      )}
                    >
                      <Check className="size-3 text-accent" />
                    </span>
                    <span
                      className={cn(
                        'size-[7px] shrink-0 rounded-full',
                        model.billing === 'free' ? 'bg-[#30d158]' : 'bg-[#ff9f0a]',
                      )}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[12px] leading-tight">{label}</span>
                      <span className="flex items-center gap-1 truncate font-mono text-[10px] leading-tight text-muted/70">
                        <span className="truncate">{model.providerModelId}</span>
                        {context ? <span className="shrink-0">· {context}</span> : null}
                      </span>
                    </span>
                    <button
                      type="button"
                      aria-label={row.favorite ? t('picker.unfavorite') : t('picker.favorite')}
                      title={row.favorite ? t('picker.unfavorite') : t('picker.favorite')}
                      onClick={(event) => {
                        event.stopPropagation()
                        onToggleFavorite(model.id)
                      }}
                      className={cn(
                        'flex size-5 shrink-0 items-center justify-center rounded transition-colors',
                        row.favorite
                          ? 'text-[#ff9f0a] hover:bg-hover'
                          : 'text-muted/35 opacity-0 hover:bg-hover hover:text-muted focus-visible:opacity-100 group-hover/row:opacity-100',
                      )}
                    >
                      <Star className={cn('size-3', row.favorite && 'fill-current')} />
                    </button>
                    <button
                      type="button"
                      aria-label={row.hidden ? t('picker.unhide') : t('picker.hide')}
                      title={row.hidden ? t('picker.unhide') : t('picker.hide')}
                      onClick={(event) => {
                        event.stopPropagation()
                        onToggleHidden(model.id)
                      }}
                      className={cn(
                        'flex size-5 shrink-0 items-center justify-center rounded transition-colors hover:bg-hover',
                        row.hidden
                          ? 'text-muted hover:text-fg'
                          : 'text-muted/35 opacity-0 hover:text-muted focus-visible:opacity-100 group-hover/row:opacity-100',
                      )}
                    >
                      {row.hidden ? <Eye className="size-3" /> : <EyeOff className="size-3" />}
                    </button>
                  </div>
                )
              })}
            </div>
          )
        })}

        {empty ? (
          <p className="px-2.5 py-3 text-[11.5px] leading-relaxed text-muted/80">
            {hasQuery ? t('picker.noResults') : t('picker.noModels')}
          </p>
        ) : null}
      </div>

      {hiddenCount > 0 ? (
        <div className="border-t border-line px-2 py-1">
          <button
            type="button"
            onClick={onToggleShowHidden}
            className="w-full rounded px-1 py-0.5 text-left text-[10.5px] text-muted transition-colors hover:bg-hover hover:text-fg"
          >
            {showHidden ? t('picker.hideHidden') : t('picker.showHidden', { n: hiddenCount })}
          </button>
        </div>
      ) : null}
    </div>
  )
}
