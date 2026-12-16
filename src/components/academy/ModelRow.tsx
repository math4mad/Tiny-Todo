import { ChevronDown, ChevronUp, Star } from 'lucide-react'
import { cn } from '@/lib/utils'
import { formatContextWindow } from '@/lib/modelPicker'
import type { AgentModel } from '@/shared/types'
import { useT } from '@/i18n'
import { Button } from '../ui/button'
import { RowActions } from './shared'

/**
 * T3Code P0-3 — one model row: billing dot + id, favourite star, order
 * arrows, enable switch, edit / delete. Move arrows keep working on the full
 * provider list even while the panel is filtered.
 */
export function ModelRow({
  model,
  favorite,
  canMoveUp,
  canMoveDown,
  onToggleFavorite,
  onToggleEnabled,
  onMove,
  onEdit,
  onDelete,
}: {
  model: AgentModel
  favorite: boolean
  canMoveUp: boolean
  canMoveDown: boolean
  onToggleFavorite: () => void
  onToggleEnabled: (enabled: boolean) => void
  onMove: (delta: -1 | 1) => void
  onEdit: () => void
  onDelete: () => void
}) {
  const { t } = useT()
  const context = formatContextWindow(model.contextWindow)
  return (
    <div
      className={cn(
        'group flex items-center gap-2 rounded-xl border border-line bg-panel/60 px-2.5 py-1.5',
        !model.enabled && 'opacity-60',
      )}
    >
      <span
        className={cn(
          'size-[7px] shrink-0 rounded-full',
          model.billing === 'free' ? 'bg-[#30d158]' : 'bg-[#ff9f0a]',
        )}
      />
      <div className="min-w-0 flex-1 leading-tight">
        <div className="truncate text-[12.5px]">{model.label}</div>
        <div className="flex items-center gap-1 truncate font-mono text-[10.5px] text-muted/80">
          <span className="truncate">{model.providerModelId}</span>
          {context ? <span className="shrink-0">· {context}</span> : null}
        </div>
      </div>
      <span
        className={cn(
          'shrink-0 rounded-full border px-1.5 text-[10px] leading-[15px]',
          model.billing === 'free'
            ? 'border-[#30d158]/40 text-[#1f9d47] dark:text-[#4ade80]'
            : 'border-[#ff9f0a]/40 text-[#b26a00] dark:text-[#ffb340]',
        )}
      >
        {t(model.billing === 'free' ? 'agents.free' : 'agents.paid')}
      </span>
      <button
        type="button"
        aria-label={favorite ? t('picker.unfavorite') : t('picker.favorite')}
        title={favorite ? t('picker.unfavorite') : t('picker.favorite')}
        aria-pressed={favorite}
        onClick={onToggleFavorite}
        className={cn(
          'flex size-5 shrink-0 items-center justify-center rounded transition-colors hover:bg-hover',
          favorite ? 'text-[#ff9f0a]' : 'text-muted/35 hover:text-muted',
        )}
      >
        <Star className={cn('size-3', favorite && 'fill-current')} />
      </button>
      <div className="flex shrink-0 items-center">
        <Button
          variant="ghost"
          size="icon-sm"
          disabled={!canMoveUp}
          onClick={() => onMove(-1)}
          title={t('agents.models.moveUp')}
          aria-label={t('agents.models.moveUp')}
          className="text-muted hover:text-fg disabled:opacity-25"
        >
          <ChevronUp className="size-3.5" />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          disabled={!canMoveDown}
          onClick={() => onMove(1)}
          title={t('agents.models.moveDown')}
          aria-label={t('agents.models.moveDown')}
          className="text-muted hover:text-fg disabled:opacity-25"
        >
          <ChevronDown className="size-3.5" />
        </Button>
      </div>
      <label className="flex shrink-0 cursor-pointer items-center gap-1 text-[10.5px] text-muted">
        <input
          type="checkbox"
          checked={model.enabled}
          onChange={(event) => onToggleEnabled(event.target.checked)}
          className="size-3 accent-[var(--accent)]"
        />
        {t('agents.models.enabled')}
      </label>
      <RowActions onEdit={onEdit} onDelete={onDelete} />
    </div>
  )
}
