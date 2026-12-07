import * as React from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { Flag } from 'lucide-react'
import { cn } from '@/lib/utils'
import { PRIORITY_COLORS, type Priority, type Tag } from '@/shared/types'
import { useT } from '@/i18n'

export function TodoCheckbox({
  checked,
  priority = 0,
  onToggle,
  className,
}: {
  checked: boolean
  priority?: Priority
  onToggle: () => void
  className?: string
}) {
  const { t } = useT()
  const ringColor = !checked && priority > 0 ? PRIORITY_COLORS[priority] : undefined
  return (
    <button
      type="button"
      aria-label={checked ? t('task.incomplete') : t('task.complete')}
      aria-checked={checked}
      role="checkbox"
      onClick={(event) => {
        event.stopPropagation()
        onToggle()
      }}
      style={ringColor ? { borderColor: ringColor } : undefined}
      className={cn(
        'relative mt-[1px] flex size-[20px] shrink-0 items-center justify-center rounded-full border-[1.5px] transition-[border-color,background-color,transform,box-shadow] duration-200 active:scale-90',
        checked
          ? 'border-accent bg-accent shadow-[0_1px_3px_color-mix(in_oklab,var(--accent)_35%,transparent)]'
          : 'border-[color-mix(in_oklab,var(--fg)_22%,transparent)] bg-transparent hover:border-accent hover:bg-accent-soft',
        className,
      )}
    >
      <AnimatePresence initial={false}>
        {checked ? (
          <motion.svg
            key="check"
            viewBox="0 0 18 18"
            className="size-[14px] text-accent-fg"
            initial={{ opacity: 0, scale: 0.6 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.6 }}
            transition={{ type: 'spring', stiffness: 600, damping: 28 }}
          >
            <motion.path
              d="M4.2 9.4 7.3 12.4 13.8 5.9"
              fill="none"
              stroke="currentColor"
              strokeWidth={2.2}
              strokeLinecap="round"
              strokeLinejoin="round"
              initial={{ pathLength: 0 }}
              animate={{ pathLength: 1 }}
              transition={{ duration: 0.18, ease: 'easeOut' }}
            />
          </motion.svg>
        ) : null}
      </AnimatePresence>
    </button>
  )
}

export function PriorityFlag({
  value,
  className,
  size = 13,
}: {
  value: Priority
  className?: string
  size?: number
}) {
  if (value === 0) return null
  return (
    <Flag
      className={cn('shrink-0', className)}
      size={size}
      strokeWidth={2.4}
      style={{ color: PRIORITY_COLORS[value], fill: PRIORITY_COLORS[value] }}
    />
  )
}

export function TagChip({ tag, onRemove }: { tag: Tag; onRemove?: () => void }) {
  const { t } = useT()
  return (
    <span
      className="group/tag inline-flex h-[20px] items-center gap-1 rounded-md px-1.5 text-[11px] font-medium"
      style={{ backgroundColor: `${tag.color}18`, color: tag.color }}
    >
      <span className="size-1.5 rounded-full" style={{ backgroundColor: tag.color }} />
      {tag.title}
      {onRemove ? (
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation()
            onRemove()
          }}
          className="ml-0.5 opacity-0 transition-opacity group-hover/tag:opacity-70 hover:opacity-100"
          aria-label={t('task.removeTag', { tag: tag.title })}
        >
          ×
        </button>
      ) : null}
    </span>
  )
}

export function Kbd({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <kbd
      className={cn(
        'inline-flex h-[17px] min-w-[17px] items-center justify-center rounded-[4px] border border-line bg-panel px-1 font-sans text-[10px] font-medium text-muted',
        className,
      )}
    >
      {children}
    </kbd>
  )
}

export function ProgressRing({
  done,
  total,
  size = 16,
}: {
  done: number
  total: number
  size?: number
}) {
  const radius = (size - 3) / 2
  const circumference = 2 * Math.PI * radius
  const pct = total === 0 ? 0 : done / total
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="shrink-0">
      <circle
        cx={size / 2}
        cy={size / 2}
        r={radius}
        fill="none"
        stroke="currentColor"
        strokeOpacity={0.18}
        strokeWidth={2.4}
      />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={radius}
        fill="none"
        stroke="currentColor"
        strokeWidth={2.4}
        strokeLinecap="round"
        strokeDasharray={circumference}
        strokeDashoffset={circumference * (1 - pct)}
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
        style={{ transition: 'stroke-dashoffset 240ms ease' }}
      />
    </svg>
  )
}
