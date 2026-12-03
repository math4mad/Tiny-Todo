import { useEffect, useState } from 'react'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { libraryActions } from '@/store/librarySlice'
import { selectAreas, selectProjectById, selectAreaById, selectTagById } from '@/store/selectors'
import { makeArea, makeProject, makeTag } from '@/lib/tasks'
import { PROJECT_COLORS } from '@/shared/types'
import { projectUri, slugify } from '@/shared/uri'
import { Button } from './ui/button'
import { Dialog, DialogContent } from './ui/dialog'
import { Input } from './ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select'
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

  useEffect(() => {
    if (!open) return
    setTitle(existing?.title ?? '')
    setKey(kind === 'project' ? (project?.key ?? '') : '')
    setColor(existing?.color ?? PROJECT_COLORS[Math.floor(Math.random() * PROJECT_COLORS.length)])
    setAreaId(kind === 'project' ? (project?.areaId ?? defaultAreaId ?? 'none') : 'none')
  }, [open, existing, defaultAreaId, kind, project])

  const save = () => {
    const name = title.trim()
    if (!name) return
    if (existing) {
      if (kind === 'project') {
        dispatch(
          libraryActions.projectUpdated({
            id: existing.id,
            patch: {
              title: name,
              key: slugify(key || name, project?.key ?? ''),
              color,
              areaId: areaId === 'none' ? null : areaId,
            },
          }),
        )
      } else if (kind === 'area') {
        dispatch(libraryActions.areaUpdated({ id: existing.id, patch: { title: name, color } }))
      } else {
        dispatch(libraryActions.tagUpdated({ id: existing.id, patch: { title: name, color } }))
      }
    } else if (kind === 'project') {
      dispatch(
        libraryActions.projectCreated(
          makeProject({ title: name, key: slugify(key || name), color, areaId: areaId === 'none' ? null : areaId }),
        ),
      )
    } else if (kind === 'area') {
      dispatch(libraryActions.areaCreated(makeArea({ title: name, color })))
    } else {
      dispatch(libraryActions.tagCreated(makeTag({ title: name, color })))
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
              <Select value={areaId} onValueChange={setAreaId}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">{t('dialog.noArea')}</SelectItem>
                  {areas.map((item) => (
                    <SelectItem key={item.id} value={item.id}>
                      {item.title}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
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
