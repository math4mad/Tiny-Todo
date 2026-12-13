import { Pencil, Plus, Server, Trash2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useT } from '@/i18n'
import { Button } from '../ui/button'
import { Dialog, DialogContent } from '../ui/dialog'

/** Which providers have a key on this machine — never the key itself. */
export interface KeyStatus {
  id: string
  apiKeyEnv: string
  present: boolean
  matchedEnv: string | null
  source: string | null
}

export function Stat({
  icon: Icon,
  value,
  label,
  tone,
}: {
  icon: typeof Server
  value: number | string
  label: string
  tone?: 'free' | 'paid'
}) {
  return (
    <span className="inline-flex h-6 items-center gap-1 rounded-full border border-line bg-panel/70 px-2 text-[11px]">
      <Icon
        className={cn(
          'size-3',
          tone === 'free' ? 'text-[#30d158]' : tone === 'paid' ? 'text-[#ff9f0a]' : 'text-muted',
        )}
      />
      <span className="tabular-nums font-medium">{value}</span>
      <span className="text-muted">{label}</span>
    </span>
  )
}

export function SectionAdd({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex h-7 items-center gap-1 rounded-md px-1.5 text-[11.5px] text-muted transition-colors hover:bg-hover hover:text-fg"
    >
      <Plus className="size-3.5" />
      {label}
    </button>
  )
}

export function Empty({ text }: { text: string }) {
  return <p className="px-2.5 py-3 text-[11.5px] leading-relaxed text-muted/80">{text}</p>
}

export function RowActions({ onEdit, onDelete }: { onEdit: () => void; onDelete: (() => void) | null }) {
  return (
    <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
      <Button variant="ghost" size="icon-sm" onClick={onEdit} className="text-muted hover:text-fg">
        <Pencil className="size-3.5" />
      </Button>
      {onDelete ? (
        <Button variant="ghost" size="icon-sm" onClick={onDelete} className="text-muted hover:text-danger">
          <Trash2 className="size-3.5" />
        </Button>
      ) : null}
    </div>
  )
}

export function Field({
  label,
  hint,
  children,
}: {
  label: string
  hint?: string
  children: React.ReactNode
}) {
  return (
    <label className="block space-y-1">
      <span className="block text-[11px] font-medium text-muted">{label}</span>
      {children}
      {hint ? <span className="block text-[10.5px] leading-relaxed text-muted/70">{hint}</span> : null}
    </label>
  )
}

export function Toggle({
  checked,
  onChange,
  label,
}: {
  checked: boolean
  onChange: (value: boolean) => void
  label: string
}) {
  return (
    <label className="flex cursor-pointer items-center gap-1.5 text-[11.5px] text-muted">
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="size-3 accent-[var(--accent)]"
      />
      {label}
    </label>
  )
}

export function FormDialog({
  title,
  onClose,
  onSave,
  canSave,
  children,
}: {
  title: string
  onClose: () => void
  onSave: () => void
  canSave: boolean
  children: React.ReactNode
}) {
  const { t } = useT()
  return (
    <Dialog open onOpenChange={(open) => (!open ? onClose() : undefined)}>
      <DialogContent title={title} className="w-[min(92vw,520px)]">
        <div className="space-y-2.5 px-5 pb-5 pt-2">
          {children}
          <div className="flex justify-end gap-1 pt-1">
            <Button variant="ghost" size="sm" onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button size="sm" onClick={onSave} disabled={!canSave}>
              {t('common.save')}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

export function SelectGroupBlock({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="mt-1 first:mt-0">
      <div className="px-1.5 py-1 text-[10px] font-semibold uppercase tracking-[0.07em] text-muted/70">
        {label}
      </div>
      {children}
    </div>
  )
}
