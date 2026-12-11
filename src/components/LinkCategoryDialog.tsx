import { useState } from 'react'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { entitiesActions } from '@/store/librarySlice'
import { uiActions } from '@/store/uiSlice'
import { selectLinkCategories } from '@/store/selectors'
import { PROJECT_COLORS, type LinkCategory } from '@/shared/types'
import { makeLinkCategory } from '@/lib/links'
import { useT } from '@/i18n'
import { Button } from './ui/button'
import { Dialog, DialogContent } from './ui/dialog'
import { Input } from './ui/input'

/** Create, rename or delete a link category (Stage 6). */
export function LinkCategoryDialog({
  open,
  onOpenChange,
  editing,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  editing: LinkCategory | null
}) {
  const dispatch = useAppDispatch()
  const { t } = useT()
  const categories = useAppSelector(selectLinkCategories)
  const [title, setTitle] = useState('')

  // Seed on open (keyed adjustment, not an effect).
  const [seededFor, setSeededFor] = useState<string | null>(null)
  const seedKey = open ? `linkcat:${editing?.id ?? 'new'}` : null
  if (seedKey !== seededFor) {
    setSeededFor(seedKey)
    if (seedKey) setTitle(editing?.title ?? '')
  }

  const save = () => {
    const name = title.trim()
    if (!name) return
    if (editing) {
      dispatch(entitiesActions.linkCategoryUpdated({ id: editing.id, patch: { title: name } }))
      dispatch(uiActions.showToast({ message: t('links.categoryRenamed', { title: name }) }))
    } else {
      dispatch(
        entitiesActions.linkCategoryCreated(
          makeLinkCategory({ title: name, color: PROJECT_COLORS[categories.length % PROJECT_COLORS.length] }),
        ),
      )
    }
    onOpenChange(false)
  }

  const remove = () => {
    if (!editing) return
    dispatch(entitiesActions.linkCategoryDeleted(editing.id))
    dispatch(uiActions.showToast({ message: t('links.categoryDeleted', { title: editing.title }) }))
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={editing ? t('links.renameCategory') : t('links.newCategory')}
        className="w-[min(92vw,400px)]"
      >
        <div className="space-y-3 px-5 pb-5 pt-2">
          <Input
            autoFocus
            value={title}
            placeholder={t('links.categoryName')}
            onChange={(event) => setTitle(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') save()
            }}
            className="h-9 text-sm"
          />
          {editing ? (
            <p className="text-[10.5px] leading-relaxed text-muted/80">
              {t('links.categoryDeleteHint')}
            </p>
          ) : null}
          <div className="flex items-center justify-end gap-2 pt-1">
            {editing ? (
              <Button variant="ghost" className="mr-auto text-danger" onClick={remove}>
                {t('links.deleteCategory')}
              </Button>
            ) : null}
            <Button variant="ghost" onClick={() => onOpenChange(false)}>
              {t('common.cancel')}
            </Button>
            <Button onClick={save} disabled={!title.trim()}>
              {editing ? t('common.save') : t('common.add')}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
