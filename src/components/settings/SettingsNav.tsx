import { useEffect, useMemo, useRef, useState } from 'react'
import { Search } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useT } from '@/i18n'
import { Kbd } from '../bits'
import {
  SETTINGS_GROUPS,
  SETTINGS_SECTIONS,
  type SettingsSectionDef,
  type SettingsSectionId,
} from './registry'
import { searchSettings } from './settingsSearch'

function NavItem({
  section,
  selected,
  onSelect,
}: {
  section: SettingsSectionDef
  selected: boolean
  onSelect: () => void
}) {
  const { t } = useT()
  const Icon = section.icon
  return (
    <button
      type="button"
      aria-current={selected ? 'page' : undefined}
      onClick={onSelect}
      className={cn(
        'flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[12px] transition-colors',
        selected ? 'bg-accent-soft font-medium text-accent' : 'text-soft hover:bg-hover hover:text-fg',
      )}
    >
      <Icon className="size-3.5 shrink-0" />
      <span className="min-w-0 flex-1 truncate">{t(section.labelKey)}</span>
    </button>
  )
}

/**
 * T3Code P0-4 — grouped settings sidebar with an inline search box.
 *
 * `/` or Cmd/Ctrl+F focuses the search; typing filters sections by label and
 * keywords; Enter jumps to the first hit. Clearing the query goes back to the
 * four groups.
 */
export function SettingsNav({
  active,
  onSelect,
}: {
  active: SettingsSectionId
  onSelect: (id: SettingsSectionId, fromSearch: boolean) => void
}) {
  const { t } = useT()
  const [query, setQuery] = useState('')
  const inputRef = useRef<HTMLInputElement | null>(null)
  const trimmed = query.trim()
  const results = useMemo(
    () => (trimmed ? searchSettings(trimmed, SETTINGS_SECTIONS, t) : []),
    [trimmed, t],
  )

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'f') {
        event.preventDefault()
        inputRef.current?.focus()
        inputRef.current?.select()
        return
      }
      if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey) return
      const target = event.target as HTMLElement | null
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return
      }
      event.preventDefault()
      inputRef.current?.focus()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  const pick = (id: SettingsSectionId, fromSearch: boolean) => {
    onSelect(id, fromSearch)
    if (fromSearch) setQuery('')
  }

  return (
    <nav aria-label={t('settings.title')} className="flex w-48 shrink-0 flex-col border-r border-line">
      <div className="border-b border-line p-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2 top-1/2 size-3 -translate-y-1/2 text-muted" />
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                if (!query) return
                event.preventDefault()
                event.stopPropagation()
                setQuery('')
                return
              }
              if (event.key === 'Enter' && results[0]) pick(results[0].id, true)
            }}
            placeholder={t('settings.searchPlaceholder')}
            spellCheck={false}
            className="h-7 w-full min-w-0 rounded-md border border-line bg-panel pl-7 pr-6 text-[11.5px] text-fg outline-none transition-colors placeholder:text-muted/80 focus:border-accent/60 focus:ring-2 focus:ring-accent/15"
          />
          <Kbd className="pointer-events-none absolute right-1.5 top-1/2 -translate-y-1/2">/</Kbd>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {trimmed ? (
          results.length > 0 ? (
            <div className="space-y-0.5">
              {results.map((section) => (
                <NavItem
                  key={section.id}
                  section={section}
                  selected={active === section.id}
                  onSelect={() => pick(section.id, true)}
                />
              ))}
            </div>
          ) : (
            <p className="px-2 py-3 text-[11.5px] leading-relaxed text-muted/80">
              {t('settings.searchEmpty')}
            </p>
          )
        ) : (
          <div className="space-y-2.5">
            {SETTINGS_GROUPS.map((group) => {
              const sections = SETTINGS_SECTIONS.filter((section) => section.group === group.id)
              if (sections.length === 0) return null
              return (
                <div key={group.id} className="space-y-0.5">
                  <div className="px-2 pb-0.5 text-[10px] font-semibold uppercase tracking-[0.07em] text-muted/60">
                    {t(group.labelKey)}
                  </div>
                  {sections.map((section) => (
                    <NavItem
                      key={section.id}
                      section={section}
                      selected={active === section.id}
                      onSelect={() => pick(section.id, false)}
                    />
                  ))}
                </div>
              )
            })}
          </div>
        )}
      </div>
    </nav>
  )
}
