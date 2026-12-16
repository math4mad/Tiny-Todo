import { Search } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { Billing } from '@/shared/types'
import { useT } from '@/i18n'
import { Input } from '../ui/input'

/** T3Code P0-3 — show the search box once a list is long enough to need it. */
export const MODEL_FILTER_THRESHOLD = 8

export function ModelFilter({
  billing,
  onBillingChange,
  query,
  onQueryChange,
  showSearch,
}: {
  billing: Billing | 'all'
  onBillingChange: (value: Billing | 'all') => void
  query: string
  onQueryChange: (value: string) => void
  showSearch: boolean
}) {
  const { t } = useT()
  return (
    <>
      <div className="flex h-7 items-center rounded-md border border-line bg-panel p-0.5">
        {(['all', 'free', 'paid'] as const).map((option) => (
          <button
            key={option}
            type="button"
            onClick={() => onBillingChange(option)}
            className={cn(
              'h-6 whitespace-nowrap rounded px-2 text-[11.5px] transition-colors',
              billing === option ? 'bg-accent-soft text-accent' : 'text-muted hover:text-fg',
            )}
          >
            {t(`agents.models.${option}`)}
          </button>
        ))}
      </div>
      {showSearch ? (
        <div className="relative w-44">
          <Search className="pointer-events-none absolute left-2 top-1/2 size-3 -translate-y-1/2 text-muted" />
          <Input
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
            placeholder={t('agents.models.filterPlaceholder')}
            spellCheck={false}
            className="h-7 pl-7 text-[11.5px]"
          />
        </div>
      ) : null}
    </>
  )
}
