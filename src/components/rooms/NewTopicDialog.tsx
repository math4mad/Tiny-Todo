import { Loader2 } from 'lucide-react'
import type { FormEvent } from 'react'
import type { TranslateFn } from '@/i18n'
import { Button } from '../ui/button'
import { Dialog, DialogContent } from '../ui/dialog'
import { Input, Textarea } from '../ui/input'

export function NewTopicDialog({
  open,
  onOpenChange,
  title,
  body,
  kind,
  creating,
  t,
  onTitleChange,
  onBodyChange,
  onKindChange,
  onSubmit,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  body: string
  kind: 'note' | 'request'
  creating: boolean
  t: TranslateFn
  onTitleChange: (value: string) => void
  onBodyChange: (value: string) => void
  onKindChange: (kind: 'note' | 'request') => void
  onSubmit: (event: FormEvent) => Promise<void>
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={t('rooms.newTopic')} className="w-[min(92vw,460px)]">
        <form className="space-y-3 px-5 pb-5 pt-2" onSubmit={(event) => void onSubmit(event)}>
          <div className="space-y-1">
            <span className="text-[11px] text-muted">{t('rooms.topicTitle')}</span>
            <Input
              autoFocus
              value={title}
              onChange={(event) => onTitleChange(event.target.value)}
              className="h-9 text-sm"
            />
          </div>
          <div className="space-y-1">
            <span className="text-[11px] text-muted">{t('rooms.topicKind')}</span>
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                size="sm"
                variant={kind === 'note' ? 'default' : 'secondary'}
                onClick={() => onKindChange('note')}
              >
                {t('rooms.kindNote')}
              </Button>
              <Button
                type="button"
                size="sm"
                variant={kind === 'request' ? 'default' : 'secondary'}
                onClick={() => onKindChange('request')}
              >
                {t('rooms.kindRequest')}
              </Button>
            </div>
          </div>
          <div className="space-y-1">
            <span className="text-[11px] text-muted">{t('rooms.topicBody')}</span>
            <Textarea
              rows={4}
              value={body}
              onChange={(event) => onBodyChange(event.target.value)}
            />
          </div>
          <div className="flex items-center justify-end gap-2 pt-1">
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              {t('rooms.cancel')}
            </Button>
            <Button type="submit" disabled={!title.trim() || creating}>
              {creating ? <Loader2 className="size-3.5 animate-spin" /> : null}
              {t('rooms.create')}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
