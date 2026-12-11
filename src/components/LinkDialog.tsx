import { useState } from 'react'
import { Check } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { entitiesActions } from '@/store/librarySlice'
import { uiActions } from '@/store/uiSlice'
import { selectLinkCategories } from '@/store/selectors'
import type { LinkAccessMode, WebLink } from '@/shared/types'
import { LINK_ACCESS_MODES } from '@/shared/types'
import { makeLink, normalizeUrl, titleForUrl } from '@/lib/links'
import { useT } from '@/i18n'
import { Button } from './ui/button'
import { Dialog, DialogContent } from './ui/dialog'
import { Input, Textarea } from './ui/input'

/**
 * Add / edit one link. The URL is normalized on save (a bare `example.com`
 * becomes `https://example.com`), and a missing title is derived from it, so
 * pasting a URL and hitting Enter is enough.
 */
export function LinkDialog({
  open,
  onOpenChange,
  editing,
  defaultCategoryId,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  editing: WebLink | null
  defaultCategoryId: string | null
}) {
  const dispatch = useAppDispatch()
  const { t } = useT()
  const categories = useAppSelector(selectLinkCategories)

  const [url, setUrl] = useState('')
  const [title, setTitle] = useState('')
  const [notes, setNotes] = useState('')
  const [categoryId, setCategoryId] = useState<string>('none')
  const [accessMode, setAccessMode] = useState<LinkAccessMode>('mcp-proxy')
  const [valid, setValid] = useState(true)

  // Seed on open (and when the dialog is pointed at another link). Keyed form
  // of the effect pattern: a store update mid-edit must not wipe the fields,
  // and no setState runs at the end of a render pass.
  const [seededFor, setSeededFor] = useState<string | null>(null)
  const seedKey = open ? `link:${editing?.id ?? 'new'}` : null
  if (seedKey !== seededFor) {
    setSeededFor(seedKey)
    if (seedKey) {
      setUrl(editing?.url ?? '')
      setTitle(editing?.title ?? '')
      setNotes(editing?.notes ?? '')
      setCategoryId(editing?.categoryId ?? defaultCategoryId ?? 'none')
      setAccessMode(editing?.accessMode ?? 'mcp-proxy')
      setValid(true)
    }
  }

  const save = () => {
    const normalized = normalizeUrl(url)
    if (!normalized) {
      setValid(false)
      return
    }
    const patch = {
      url: normalized,
      title: title.trim() || titleForUrl(normalized),
      notes: notes.trim(),
      categoryId: categoryId === 'none' ? null : categoryId,
      accessMode,
    }
    if (editing) {
      dispatch(entitiesActions.linkUpdated({ id: editing.id, patch }))
      dispatch(uiActions.showToast({ message: t('links.saved', { title: patch.title }) }))
    } else {
      dispatch(entitiesActions.linkCreated(makeLink(patch)))
      dispatch(uiActions.showToast({ message: t('links.added', { title: patch.title }) }))
    }
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={editing ? t('links.editTitle') : t('links.addTitle')}
        className="w-[min(92vw,440px)]"
      >
        <div className="space-y-3.5 px-5 pb-5 pt-2">
          <div className="space-y-1.5">
            <div className="text-[11px] font-medium uppercase tracking-wide text-muted">
              {t('links.url')}
            </div>
            <Input
              autoFocus
              value={url}
              placeholder="https://react.dev/learn"
              onChange={(event) => {
                setUrl(event.target.value)
                setValid(true)
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter') save()
              }}
              className={cn('h-9 font-mono text-[12.5px]', !valid && 'border-danger/60')}
            />
            {!valid ? (
              <p className="text-[11px] text-danger">{t('links.invalidUrl')}</p>
            ) : (
              <p className="text-[10.5px] text-muted/80">{t('links.urlHint')}</p>
            )}
          </div>

          <div className="space-y-1.5">
            <div className="text-[11px] font-medium uppercase tracking-wide text-muted">
              {t('links.name')}
            </div>
            <Input
              value={title}
              placeholder={t('links.namePlaceholder')}
              onChange={(event) => setTitle(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') save()
              }}
              className="h-8 text-[13px]"
            />
          </div>

          <div className="space-y-1.5">
            <div className="text-[11px] font-medium uppercase tracking-wide text-muted">
              {t('links.category')}
            </div>
            <div className="max-h-[124px] space-y-px overflow-y-auto rounded-lg border border-line bg-panel p-1">
              {[{ id: 'none', title: t('links.uncategorized'), color: '#8e8e93' }, ...categories].map(
                (item) => {
                  const selected = categoryId === item.id
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setCategoryId(item.id)}
                      aria-pressed={selected}
                      className={cn(
                        'flex h-7 w-full items-center gap-2 rounded-md px-2 text-left text-[12.5px] transition-colors',
                        selected ? 'bg-accent-soft font-medium text-accent' : 'text-soft hover:bg-hover',
                      )}
                    >
                      <span
                        className="size-2 shrink-0 rounded-full"
                        style={{ backgroundColor: item.color }}
                      />
                      <span className="min-w-0 flex-1 truncate">{item.title}</span>
                      {selected ? <Check className="size-3.5 shrink-0" /> : null}
                    </button>
                  )
                },
              )}
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="text-[11px] font-medium uppercase tracking-wide text-muted">
              {t('links.agentAccess')}
            </div>
            <div className="grid grid-cols-3 gap-1">
              {LINK_ACCESS_MODES.map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setAccessMode(mode)}
                  aria-pressed={accessMode === mode}
                  className={cn(
                    'rounded-md border px-1.5 py-1 text-[11px] transition-colors',
                    accessMode === mode
                      ? 'border-accent/60 bg-accent-soft font-medium text-accent'
                      : 'border-line text-soft hover:bg-hover',
                  )}
                >
                  {t(`links.access.${mode}`)}
                </button>
              ))}
            </div>
            <p className="text-[10.5px] leading-relaxed text-muted/80">
              {t(`links.accessHint.${accessMode}`)}
            </p>
          </div>

          <div className="space-y-1.5">
            <div className="text-[11px] font-medium uppercase tracking-wide text-muted">
              {t('links.notes')}
            </div>
            <Textarea
              value={notes}
              placeholder={t('links.notesPlaceholder')}
              onChange={(event) => setNotes(event.target.value)}
              rows={2}
              className="resize-none text-[12.5px]"
            />
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <Button variant="ghost" onClick={() => onOpenChange(false)}>
              {t('common.cancel')}
            </Button>
            <Button onClick={save} disabled={!url.trim()}>
              {editing ? t('common.save') : t('common.add')}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
