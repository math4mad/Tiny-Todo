import { useRef, useState, type KeyboardEvent } from 'react'
import { ChevronDown } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { uiActions } from '@/store/uiSlice'
import { selectAgentProviders } from '@/store/selectors'
import type { PickerRow } from '@/lib/modelPicker'
import type { AgentModel } from '@/shared/types'
import { useT } from '@/i18n'
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover'
import { ModelPickerList } from './ModelPickerList'
import { useModelPicker } from './useModelPicker'

export interface ModelPickerProps {
  models: AgentModel[]
  /** null = follow default (when `allowDefault`) or nothing chosen yet */
  value: string | null
  onChange: (modelId: string | null) => void
  allowDefault?: boolean
  defaultLabel?: string
  placeholder?: string
  triggerClassName?: string
  triggerTitle?: string
  contentClassName?: string
}

/**
 * T3Code P0-2 — one model selector for the chat composer and the agent dialog.
 *
 * Search by label / model id / provider name, favourites first, provider
 * groups, keyboard ↑↓ Enter Esc. Favourites and hidden ids are device-level
 * store state, toggled straight from the list.
 */
export function ModelPicker({
  models,
  value,
  onChange,
  allowDefault = false,
  defaultLabel,
  placeholder,
  triggerClassName,
  triggerTitle,
  contentClassName,
}: ModelPickerProps) {
  const { t } = useT()
  const dispatch = useAppDispatch()
  const providers = useAppSelector(selectAgentProviders)
  const favorites = useAppSelector((state) => state.ui.favoriteModelIds)
  const hidden = useAppSelector((state) => state.ui.hiddenModelIds)
  const [open, setOpen] = useState(false)
  const contentRef = useRef<HTMLDivElement | null>(null)
  const picker = useModelPicker({ models, providers, favorites, hidden, allowDefault })

  const selected = value ? (models.find((model) => model.id === value) ?? null) : null
  const label = selected
    ? selected.label || selected.providerModelId
    : allowDefault
      ? (defaultLabel ?? t('picker.default'))
      : (placeholder ?? t('picker.pick'))

  const handleOpen = (next: boolean) => {
    setOpen(next)
    if (!next) return
    picker.setQuery('')
    picker.setShowHidden(false)
    picker.setActiveKey(value ?? (allowDefault ? '__default__' : null))
  }

  const choose = (key: string, row: PickerRow | null) => {
    picker.setActiveKey(key)
    onChange(row ? row.model.id : null)
    setOpen(false)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      picker.move(1)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      picker.move(-1)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      if (picker.active) choose(picker.active.key, picker.active.row)
    } else if (event.key === 'Escape') {
      event.preventDefault()
      setOpen(false)
    }
  }

  return (
    <Popover open={open} onOpenChange={handleOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          title={triggerTitle}
          className={cn(
            'inline-flex h-7 min-w-0 items-center gap-1.5 rounded-md border border-line bg-panel px-2 text-left text-fg transition-colors hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/25 data-[state=open]:border-accent/50',
            triggerClassName,
          )}
        >
          <span className="min-w-0 flex-1 truncate">{label}</span>
          {selected ? (
            <span
              className={cn(
                'size-1.5 shrink-0 rounded-full',
                selected.billing === 'free' ? 'bg-[#30d158]' : 'bg-[#ff9f0a]',
              )}
            />
          ) : null}
          <ChevronDown className="size-3 shrink-0 text-muted" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        sideOffset={4}
        className={cn('w-[min(92vw,360px)] p-0', contentClassName)}
        onOpenAutoFocus={(event) => {
          // Focus the search field, not the popover surface.
          event.preventDefault()
          contentRef.current?.querySelector('input')?.focus()
        }}
      >
        <div ref={contentRef} onKeyDown={onKeyDown}>
          <ModelPickerList
            query={picker.query}
            onQueryChange={picker.setQuery}
            sections={picker.sections}
            activeKey={picker.activeKey}
            onHover={picker.setActiveKey}
            onPick={choose}
            currentId={value}
            allowDefault={allowDefault}
            defaultLabel={defaultLabel ?? t('picker.default')}
            hasQuery={picker.hasQuery}
            showHidden={picker.showHidden}
            hiddenCount={picker.hiddenCount}
            onToggleShowHidden={() => picker.setShowHidden(!picker.showHidden)}
            onToggleFavorite={(modelId) => dispatch(uiActions.toggleFavoriteModel(modelId))}
            onToggleHidden={(modelId) => dispatch(uiActions.toggleHiddenModel(modelId))}
          />
        </div>
      </PopoverContent>
    </Popover>
  )
}
