import { useState } from 'react'
import { Check } from 'lucide-react'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { store } from '@/store'
import { entitiesActions } from '@/store/librarySlice'
import { selectAreas, selectProjectById, selectAreaById, selectTagById } from '@/store/selectors'
import { makeArea, makeProject, makeTag } from '@/lib/tasks'
import { PROJECT_COLORS } from '@/shared/types'
import { SUSPEND_WINDOWS, normalizeSuspendDays } from '@/shared/suspend'
import { projectUri, slugify } from '@/shared/uri'
import { Button } from './ui/button'
import { Dialog, DialogContent } from './ui/dialog'
import { Input } from './ui/input'
import { cn } from '@/lib/utils'
import { useT, type MessageKey } from '@/i18n'

export type LibraryItemKind = 'project' | 'area' | 'tag'

const LABELS: Record<LibraryItemKind, { create: MessageKey; edit: MessageKey; placeholder: MessageKey }> = {
  project: { create: 'dialog.newProject', edit: 'dialog.editProject', placeholder: 'dialog.projectName' },
  area: { create: 'dialog.newArea', edit: 'dialog.editArea', placeholder: 'dialog.areaName' },
  tag: { create: 'dialog.newTag', edit: 'dialog.editTag', placeholder: 'dialog.tagName' },
}

export function LibraryItemDialog({
  open,
  onOpenChange,
  kind,
  editingId = null,
  defaultAreaId = null,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  kind: LibraryItemKind
  editingId?: string | null
  defaultAreaId?: string | null
}) {
  const dispatch = useAppDispatch()
  const { t } = useT()
  const areas = useAppSelector(selectAreas)
  const project = useAppSelector((state) => selectProjectById(state, kind === 'project' ? editingId : null))
  const area = useAppSelector((state) => selectAreaById(state, kind === 'area' ? editingId : null))
  const tag = useAppSelector((state) => selectTagById(state, kind === 'tag' ? editingId : null))
  const existing = kind === 'project' ? project : kind === 'area' ? area : tag

  const [title, setTitle] = useState('')
  const [key, setKey] = useState('')
  const [color, setColor] = useState<string>(PROJECT_COLORS[0])
  const [areaId, setAreaId] = useState<string>('none')
  const [suspendAfterDays, setSuspendAfterDays] = useState<number | null>(null)

  // A random default colour per mount, so a new project does not always look
  // the same (and so the render below stays pure).
  const [randomColor] = useState(
    () => PROJECT_COLORS[Math.floor(Math.random() * PROJECT_COLORS.length)],
  )

  // Seed the form when the dialog opens (or switches to another item). Done as
  // a render-time adjustment keyed by the open session, not in an effect: the
  // entity is read from the store here rather than from render scope, so a
  // store update mid-edit — a sync merge, or the `updatedAt` touched by any
  // edit — must not re-seed the fields the user is still filling in.
  const [seededFor, setSeededFor] = useState<string | null>(null)
  const seedKey = open ? `${kind}:${editingId ?? 'new'}` : null
  if (seedKey !== seededFor) {
    setSeededFor(seedKey)
    if (seedKey) {
      const state = store.getState()
      if (kind === 'project') {
        const project = selectProjectById(state, editingId)
        setTitle(project?.title ?? '')
        setKey(project?.key ?? '')
        setColor(project?.color ?? randomColor)
        setAreaId(project?.areaId ?? defaultAreaId ?? 'none')
        setSuspendAfterDays(normalizeSuspendDays(project?.suspendAfterDays))
      } else {
        const item = kind === 'area' ? selectAreaById(state, editingId) : selectTagById(state, editingId)
        setTitle(item?.title ?? '')
        setKey('')
        setColor(item?.color ?? randomColor)
        setAreaId('none')
      }
    }
  }

  const save = () => {
    const name = title.trim()
    if (!name) return
    if (existing) {
      if (kind === 'project') {
        dispatch(
          entitiesActions.projectUpdated({
            id: existing.id,
            patch: {
              title: name,
              key: slugify(key || name, project?.key ?? ''),
              color,
              areaId: areaId === 'none' ? null : areaId,
              suspendAfterDays,
            },
          }),
        )
      } else if (kind === 'area') {
        dispatch(entitiesActions.areaUpdated({ id: existing.id, patch: { title: name, color } }))
      } else {
        dispatch(entitiesActions.tagUpdated({ id: existing.id, patch: { title: name, color } }))
      }
    } else if (kind === 'project') {
      dispatch(
        entitiesActions.projectCreated(
          makeProject({
            title: name,
            key: slugify(key || name),
            color,
            areaId: areaId === 'none' ? null : areaId,
            suspendAfterDays,
          }),
        ),
      )
    } else if (kind === 'area') {
      dispatch(entitiesActions.areaCreated(makeArea({ title: name, color })))
    } else {
      dispatch(entitiesActions.tagCreated(makeTag({ title: name, color })))
    }
    onOpenChange(false)
  }

  const labels = LABELS[kind]

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={existing ? t(labels.edit) : t(labels.create)} className="w-[min(92vw,400px)]">
        <div className="space-y-4 px-5 pb-5 pt-2">
          <Input
            autoFocus
            value={title}
            placeholder={t(labels.placeholder)}
            onChange={(event) => setTitle(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') save()
            }}
            className="h-9 text-sm"
          />

          {kind === 'project' && areas.length > 0 ? (
            <div className="space-y-1.5">
              <div className="text-[11px] font-medium uppercase tracking-wide text-muted">{t('dialog.area')}</div>
              {/* Inline list instead of a portalled Select: a popper inside the
                  modal dialog swallows its own clicks, so the choice never landed. */}
              <div className="max-h-[132px] space-y-px overflow-y-auto rounded-lg border border-line bg-panel p-1">
                {[{ id: 'none', title: t('dialog.noArea'), color: '#8e8e93' }, ...areas].map((item) => {
                  const selected = areaId === item.id
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setAreaId(item.id)}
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
                })}
              </div>
            </div>
          ) : null}

          {kind === 'project' ? (
            <div className="space-y-1.5">
              <div className="text-[11px] font-medium uppercase tracking-wide text-muted">
                {t('dialog.linkKey')}
              </div>
              <Input
                value={key}
                placeholder={slugify(title) || t('dialog.linkKeyPlaceholder')}
                onChange={(event) => setKey(event.target.value)}
                className="h-8 font-mono text-[12px]"
              />
              <p className="text-[10.5px] leading-relaxed text-muted/80">
                {t('dialog.linkKeyHint', {
                  uri: projectUri({
                    id: existing?.id ?? '',
                    key: slugify(key || title) || t('dialog.linkKeyPlaceholder'),
                  }),
                })}
              </p>
            </div>
          ) : null}

          {kind === 'project' ? (
            <div className="space-y-1.5">
              <div className="text-[11px] font-medium uppercase tracking-wide text-muted">
                {t('dialog.suspendAfter')}
              </div>
              <div className="flex flex-wrap gap-1">
                {[
                  { days: null as number | null, label: t('dialog.suspendNever') },
                  ...SUSPEND_WINDOWS.map((days) => ({
                    days: days as number | null,
                    label:
                      days === 7
                        ? t('dialog.suspendWeek')
                        : days === 14
                          ? t('dialog.suspendTwoWeeks')
                          : t('dialog.suspendMonth'),
                  })),
                ].map((option) => {
                  const selected = suspendAfterDays === option.days
                  return (
                    <button
                      key={String(option.days)}
                      type="button"
                      onClick={() => setSuspendAfterDays(option.days)}
                      aria-pressed={selected}
                      className={cn(
                        'h-7 rounded-md border px-2 text-[12px] transition-colors',
                        selected
                          ? 'border-accent/40 bg-accent-soft font-medium text-accent'
                          : 'border-line text-soft hover:bg-hover',
                      )}
                    >
                      {option.label}
                    </button>
                  )
                })}
              </div>
            </div>
          ) : null}

          <div className="space-y-1.5">
            <div className="text-[11px] font-medium uppercase tracking-wide text-muted">{t('dialog.color')}</div>
            <div className="flex gap-2">
              {PROJECT_COLORS.map((swatch) => (
                <button
                  key={swatch}
                  type="button"
                  aria-label={`${t('dialog.color')} ${swatch}`}
                  onClick={() => setColor(swatch)}
                  className={cn(
                    'size-6 rounded-full ring-offset-2 ring-offset-panel transition-transform hover:scale-110',
                    color === swatch ? 'ring-2 ring-fg/50' : '',
                  )}
                  style={{ backgroundColor: swatch }}
                />
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <Button variant="ghost" onClick={() => onOpenChange(false)}>
              {t('common.cancel')}
            </Button>
            <Button onClick={save} disabled={!title.trim()}>
              {existing ? t('common.save') : t('common.create')}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
