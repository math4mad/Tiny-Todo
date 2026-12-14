/**
 * Memo editor toolbar (Nib-1 split): the format buttons and the Write / Split /
 * Preview switch. Presentational only — the edits themselves are in
 * `useMemoTools`, the layout stays in MemoEditor.
 */
import {
  ArrowUpDown,
  Bold,
  Code2,
  Columns2,
  Eye,
  Heading2,
  Italic,
  Link2,
  List,
  ListChecks,
  ListOrdered,
  Minus,
  PenLine,
  Quote,
  SquarePen,
  Strikethrough,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { useT } from '@/i18n'
import type { MemoTools } from './useMemoTools'

export type Mode = 'write' | 'split' | 'preview'

function ToolButton({
  label,
  onClick,
  children,
}: {
  label: string
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      aria-label={label}
      className="flex size-7 items-center justify-center rounded-md text-muted transition-colors hover:bg-hover hover:text-fg"
    >
      {children}
    </button>
  )
}

export function MemoToolbar({
  tools,
  mode,
  onMode,
  editablePreview,
  onToggleEditablePreview,
  syncScroll,
  onToggleSyncScroll,
}: {
  tools: MemoTools
  mode: Mode
  onMode: (mode: Mode) => void
  editablePreview: boolean
  onToggleEditablePreview: () => void
  syncScroll: boolean
  onToggleSyncScroll: () => void
}) {
  const { t } = useT()
  const { wrap, prefix, insert } = tools

  return (
    <div className="flex shrink-0 items-center gap-1 border-b border-line bg-panel/40 px-3 py-1.5">
      <ToolButton label={t('memo.bold')} onClick={() => wrap('**', '**', 'bold')}>
        <Bold className="size-3.5" />
      </ToolButton>
      <ToolButton label={t('memo.italic')} onClick={() => wrap('*', '*', 'italic')}>
        <Italic className="size-3.5" />
      </ToolButton>
      <ToolButton label={t('memo.strike')} onClick={() => wrap('~~', '~~', 'strike')}>
        <Strikethrough className="size-3.5" />
      </ToolButton>
      <span className="mx-1 h-4 w-px bg-line" />
      <ToolButton label={t('memo.heading')} onClick={() => prefix(() => '## ')}>
        <Heading2 className="size-3.5" />
      </ToolButton>
      <ToolButton label={t('memo.list')} onClick={() => prefix(() => '- ')}>
        <List className="size-3.5" />
      </ToolButton>
      <ToolButton
        label={t('memo.ordered')}
        onClick={() => prefix((index) => `${index + 1}. `, (line) => /^\d+\.\s/.test(line))}
      >
        <ListOrdered className="size-3.5" />
      </ToolButton>
      <ToolButton label={t('memo.task')} onClick={() => prefix(() => '- [ ] ')}>
        <ListChecks className="size-3.5" />
      </ToolButton>
      <span className="mx-1 h-4 w-px bg-line" />
      <ToolButton label={t('memo.code')} onClick={() => wrap('`', '`', 'code')}>
        <Code2 className="size-3.5" />
      </ToolButton>
      <ToolButton label={t('memo.quote')} onClick={() => prefix(() => '> ')}>
        <Quote className="size-3.5" />
      </ToolButton>
      <ToolButton label={t('memo.link')} onClick={() => wrap('[', '](https://)', 'link')}>
        <Link2 className="size-3.5" />
      </ToolButton>
      <ToolButton label={t('memo.rule')} onClick={() => insert('\n---\n')}>
        <Minus className="size-3.5" />
      </ToolButton>

      <span className="ml-auto" />
      <button
        type="button"
        onClick={onToggleEditablePreview}
        aria-pressed={editablePreview}
        title={t('memo.editablePreview')}
        aria-label={t('memo.editablePreview')}
        className={cn(
          'flex h-6 items-center gap-1 rounded-md px-1.5 text-[10.5px] font-medium transition-colors',
          editablePreview ? 'bg-accent-soft text-accent' : 'text-muted hover:bg-hover hover:text-fg',
        )}
      >
        <SquarePen className="size-3" />
        <span className="hidden xl:inline">{t('memo.editablePreview')}</span>
      </button>

      <button
        type="button"
        onClick={onToggleSyncScroll}
        aria-pressed={syncScroll}
        title={t('memo.syncScroll')}
        aria-label={t('memo.syncScroll')}
        className={cn(
          'flex h-6 items-center gap-1 rounded-md px-1.5 text-[10.5px] font-medium transition-colors',
          syncScroll ? 'bg-accent-soft text-accent' : 'text-muted hover:bg-hover hover:text-fg',
        )}
      >
        <ArrowUpDown className="size-3" />
        <span className="hidden xl:inline">{t('memo.syncScroll')}</span>
      </button>

      <div className="flex items-center gap-0.5 rounded-lg border border-line bg-panel p-0.5">
        {[
          { key: 'write' as Mode, icon: PenLine, label: t('memo.write') },
          { key: 'split' as Mode, icon: Columns2, label: t('memo.split') },
          { key: 'preview' as Mode, icon: Eye, label: t('memo.preview') },
        ].map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => onMode(item.key)}
            title={item.label}
            aria-label={item.label}
            aria-pressed={mode === item.key}
            className={cn(
              'flex h-6 items-center gap-1 rounded-md px-1.5 text-[10.5px] font-medium transition-colors',
              mode === item.key ? 'bg-accent-soft text-accent' : 'text-muted hover:bg-hover hover:text-fg',
            )}
          >
            <item.icon className="size-3" />
            <span className="hidden lg:inline">{item.label}</span>
          </button>
        ))}
      </div>
    </div>
  )
}
