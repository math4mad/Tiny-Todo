import { Loader2 } from 'lucide-react'
import type { FormEvent } from 'react'
import type { TranslateFn } from '@/i18n'
import { Button } from '../ui/button'
import { Dialog, DialogContent } from '../ui/dialog'
import { Input, Textarea } from '../ui/input'

export function AddAgentDialog({
  open,
  onOpenChange,
  name,
  url,
  description,
  agentId,
  skill,
  timeout,
  addingAgent,
  t,
  onNameChange,
  onUrlChange,
  onDescriptionChange,
  onAgentIdChange,
  onSkillChange,
  onTimeoutChange,
  onSubmit,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  name: string
  url: string
  description: string
  agentId: string
  skill: string
  timeout: string
  addingAgent: boolean
  t: TranslateFn
  onNameChange: (value: string) => void
  onUrlChange: (value: string) => void
  onDescriptionChange: (value: string) => void
  onAgentIdChange: (value: string) => void
  onSkillChange: (value: string) => void
  onTimeoutChange: (value: string) => void
  onSubmit: (event: FormEvent) => Promise<void>
}) {
  const urlInvalid = url.trim().length > 0 && !/^https?:\/\//i.test(url.trim())

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={t('rooms.addAgent')}
        description={t('rooms.agentHint')}
        className="w-[min(92vw,460px)]"
      >
        <form className="space-y-3 px-5 pb-5 pt-2" onSubmit={(event) => void onSubmit(event)}>
          <div className="space-y-1">
            <span className="text-[11px] text-muted">{t('rooms.agentName')}</span>
            <Input
              autoFocus
              value={name}
              onChange={(event) => onNameChange(event.target.value)}
              className="h-9 text-sm"
            />
          </div>
          <div className="space-y-1">
            <span className="text-[11px] text-muted">{t('rooms.agentUrl')}</span>
            <Input
              value={url}
              onChange={(event) => onUrlChange(event.target.value)}
              placeholder="https://…"
              className="h-9 text-sm"
            />
            {urlInvalid ? (
              <p className="text-[10.5px] text-danger">{t('rooms.agentInvalidUrl')}</p>
            ) : null}
          </div>
          <div className="space-y-1">
            <span className="text-[11px] text-muted">{t('rooms.agentDescription')}</span>
            <Textarea
              rows={2}
              value={description}
              onChange={(event) => onDescriptionChange(event.target.value)}
            />
          </div>
          <div className="space-y-1">
            <span className="text-[11px] text-muted">{t('rooms.agentRemoteId')}</span>
            <Input
              value={agentId}
              onChange={(event) => onAgentIdChange(event.target.value)}
              placeholder={t('rooms.agentRemoteIdHint')}
              className="h-9 text-sm"
            />
          </div>
          <div className="flex items-start gap-2">
            <div className="min-w-0 flex-1 space-y-1">
              <span className="text-[11px] text-muted">{t('rooms.agentSkill')}</span>
              <Input
                value={skill}
                onChange={(event) => onSkillChange(event.target.value)}
                className="h-9 text-sm"
              />
            </div>
            <div className="w-28 shrink-0 space-y-1">
              <span className="text-[11px] text-muted">{t('rooms.agentTimeout')}</span>
              <Input
                type="number"
                min={1}
                value={timeout}
                onChange={(event) => onTimeoutChange(event.target.value)}
                className="h-9 text-sm"
              />
            </div>
          </div>
          <div className="flex items-center justify-end gap-2 pt-1">
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              {t('rooms.cancel')}
            </Button>
            <Button
              type="submit"
              disabled={!name.trim() || !url.trim() || urlInvalid || addingAgent}
            >
              {addingAgent ? <Loader2 className="size-3.5 animate-spin" /> : null}
              {t('rooms.agentAdd')}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
