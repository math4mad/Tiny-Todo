import { Bot, FileText, Folder, Lightbulb, Plus, Square } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useT } from '@/i18n'
import type { MentionKind } from '@/lib/mentions'
import type { MentionCreateOption, MentionOption } from '@/hooks/useMentionMenu'
import type { MentionGroup } from '@/lib/mentions'

const KIND_ICON: Record<MentionKind, typeof Square> = {
  task: Square,
  proposal: Lightbulb,
  memo: FileText,
  project: Folder,
  agent: Bot,
}

function MentionRow({
  option,
  active,
  onPick,
  onHover,
}: {
  option: MentionOption
  active: boolean
  onPick: (option: MentionOption) => void
  onHover?: () => void
}) {
  const { t } = useT()
  const Icon = option.kind === 'create' ? Plus : KIND_ICON[option.kind]
  const title = option.kind === 'create' ? t('mention.create', { query: option.title }) : option.title
  return (
    <button
      type="button"
      onMouseDown={(event) => {
        event.preventDefault()
        onPick(option)
      }}
      onMouseEnter={onHover}
      className={cn(
        'flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-[12px] transition-colors',
        active ? 'bg-hover text-fg' : 'text-soft hover:bg-hover',
      )}
    >
      <Icon className="size-3.5 shrink-0 text-muted" />
      <span className="min-w-0 flex-1 truncate">{title}</span>
      {option.kind !== 'create' && option.subtitle ? (
        <span className="max-w-[45%] shrink-0 truncate text-[10px] text-muted">
          {option.subtitle}
        </span>
      ) : null}
    </button>
  )
}

/**
 * The single mention panel used by chat, task notes and the memo editor.
 * Position comes from the caller's `className`; the look stays identical
 * everywhere (and matches the original chat-only mention popup).
 */
export function MentionMenu({
  groups,
  create,
  activeIndex,
  onPick,
  onHover,
  className,
}: {
  groups: MentionGroup[]
  create: MentionCreateOption | null
  activeIndex: number
  onPick: (option: MentionOption) => void
  onHover?: (index: number) => void
  className?: string
}) {
  const { t } = useT()
  let index = -1
  return (
    <div
      className={cn(
        'absolute bottom-1 left-0 z-20 max-h-64 w-72 overflow-y-auto rounded-lg border border-line bg-panel py-1 shadow-[0_10px_30px_hsl(var(--shadow-color)/0.18)]',
        className,
      )}
    >
      {groups.map((group) => (
        <div key={group.kind}>
          <div className="px-2.5 pb-0.5 pt-1.5 text-[10px] font-semibold uppercase tracking-wide text-muted/70">
            {t(`mention.group.${group.kind}`)}
          </div>
          {group.items.map((item) => {
            index += 1
            const current = index
            return (
              <MentionRow
                key={item.key}
                option={item}
                active={current === activeIndex}
                onPick={onPick}
                onHover={() => onHover?.(current)}
              />
            )
          })}
        </div>
      ))}
      {create
        ? (() => {
            index += 1
            const current = index
            return (
              <MentionRow
                option={create}
                active={current === activeIndex}
                onPick={onPick}
                onHover={() => onHover?.(current)}
              />
            )
          })()
        : null}
    </div>
  )
}
