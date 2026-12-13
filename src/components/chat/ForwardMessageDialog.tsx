import { useMemo, useState } from 'react'
import { FolderKanban, Loader2, MessagesSquare } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { entitiesActions } from '@/store/librarySlice'
import { uiActions } from '@/store/uiSlice'
import {
  selectProjects,
  selectRoomTopics,
  selectRooms,
} from '@/store/selectors'
import { makeChatMessage } from '@/lib/tasks'
import { createRoomTopic, postRoomMessage } from '@/lib/bridge'
import { refreshFromServer } from '@/lib/sync'
import { messageToMarkdown, type ForwardSource } from '@/lib/export'
import type { ChatMessage } from '@/shared/types'
import { useT } from '@/i18n'
import { Button } from '../ui/button'
import { Dialog, DialogContent } from '../ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select'

const NEW_TOPIC = 'new'

/** First line of the message, flattened and short enough for a topic title. */
function snippet(content: string): string {
  const line = content
    .replace(/[#>*`_~[\]]/g, '')
    .split('\n')
    .map((part) => part.trim())
    .find(Boolean)
  return (line ?? '').slice(0, 48)
}

/**
 * Forward a chat message to a project conversation or a ChatRoom topic.
 *
 * The copy is never anonymous: `messageToMarkdown` puts the source
 * project/to-do, sender, time and message link in a quote line, then the body
 * verbatim — so any attachment or `tiny-todo://` link inside the message keeps
 * pointing at where it came from.
 */
export function ForwardMessageDialog({
  message,
  source,
  onClose,
}: {
  message: ChatMessage
  source: ForwardSource
  onClose: () => void
}) {
  const dispatch = useAppDispatch()
  const { t, lang } = useT()
  const projects = useAppSelector(selectProjects)
  const rooms = useAppSelector(selectRooms)
  // Mounted only while open, so first-render defaults are the whole “reset”:
  // the message's own project is the likely target, rooms are the fallback.
  const [tab, setTab] = useState<'project' | 'room'>(projects.length > 0 ? 'project' : 'room')
  const [projectId, setProjectId] = useState(message.projectId ?? projects[0]?.id ?? '')
  const [roomId, setRoomId] = useState(rooms[0]?.id ?? '')
  const [topicId, setTopicId] = useState(NEW_TOPIC)
  const [busy, setBusy] = useState(false)

  const topics = useAppSelector((state) => (roomId ? selectRoomTopics(state, roomId) : []))

  const body = useMemo(() => messageToMarkdown(message, source, lang), [message, source, lang])
  const title = useMemo(() => {
    const text = snippet(message.content)
    return lang === 'zh' ? `转发：${text}` : `Forward: ${text}`
  }, [message.content, lang])

  const canSubmit = tab === 'project' ? Boolean(projectId) : Boolean(roomId)

  const submit = async () => {
    if (!canSubmit || busy) return
    setBusy(true)
    try {
      if (tab === 'project') {
        const project = projects.find((item) => item.id === projectId)
        dispatch(
          entitiesActions.chatMessageCreated(
            makeChatMessage({ projectId, taskId: null, content: body, sender: 'user' }),
          ),
        )
        dispatch(
          uiActions.showToast({
            message: t('forward.done.project', { name: project?.title ?? '' }),
          }),
        )
        onClose()
      } else {
        const room = rooms.find((item) => item.id === roomId)
        if (topicId === NEW_TOPIC) {
          await createRoomTopic({ roomId, title, kind: 'note', body })
        } else {
          await postRoomMessage({ topicId, body })
        }
        await refreshFromServer()
        dispatch(
          uiActions.showToast({
            message: t('forward.done.room', { name: room?.title ?? '' }),
          }),
        )
        onClose()
      }
    } catch (error) {
      dispatch(
        uiActions.showToast({
          message: t('forward.failed', {
            error: error instanceof Error ? error.message : String(error),
          }),
        }),
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
    >
      <DialogContent title={t('forward.title')} description={t('forward.hint')} className="w-[min(92vw,480px)]">
        <div className="space-y-3 px-5 pb-5 pt-1">
          <div className="rounded-lg border border-line bg-hover/30 px-3 py-2">
            <div className="flex items-center gap-1.5 text-[10.5px] text-muted">
              <span className="font-medium text-soft">{source.sender}</span>
              <span>·</span>
              <span>{t('forward.source')}</span>
              {source.projectTitle ? <span className="truncate">「{source.projectTitle}」</span> : null}
              {source.taskTitle ? <span className="truncate">「{source.taskTitle}」</span> : null}
            </div>
            <p className="mt-1 line-clamp-3 whitespace-pre-wrap break-words text-[12px] leading-[1.55] text-fg/90">
              {message.content}
            </p>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setTab('project')}
              className={cn(
                'flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg border text-[12px] transition-colors',
                tab === 'project'
                  ? 'border-accent/50 bg-accent-soft text-fg'
                  : 'border-line bg-panel text-muted hover:bg-hover hover:text-fg',
              )}
            >
              <FolderKanban className="size-3.5" />
              {t('forward.projectTab')}
            </button>
            <button
              type="button"
              onClick={() => setTab('room')}
              disabled={rooms.length === 0}
              className={cn(
                'flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg border text-[12px] transition-colors disabled:opacity-40',
                tab === 'room'
                  ? 'border-accent/50 bg-accent-soft text-fg'
                  : 'border-line bg-panel text-muted hover:bg-hover hover:text-fg',
              )}
            >
              <MessagesSquare className="size-3.5" />
              {t('forward.roomTab')}
            </button>
          </div>

          {tab === 'project' ? (
            <div className="space-y-1">
              <span className="text-[11px] text-muted">{t('forward.project')}</span>
              <Select value={projectId} onValueChange={setProjectId}>
                <SelectTrigger className="h-9 text-[13px]">
                  <SelectValue placeholder={t('forward.project')} />
                </SelectTrigger>
                <SelectContent>
                  {projects.map((project) => (
                    <SelectItem key={project.id} value={project.id}>
                      <span className="flex items-center gap-1.5">
                        <span
                          className="size-[7px] shrink-0 rounded-full"
                          style={{ backgroundColor: project.color }}
                        />
                        <span className="min-w-0 truncate">{project.title}</span>
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <span className="text-[11px] text-muted">{t('forward.room')}</span>
                <Select
                  value={roomId}
                  onValueChange={(next) => {
                    setRoomId(next)
                    setTopicId(NEW_TOPIC)
                  }}
                >
                  <SelectTrigger className="h-9 text-[13px]">
                    <SelectValue placeholder={t('forward.room')} />
                  </SelectTrigger>
                  <SelectContent>
                    {rooms.map((room) => (
                      <SelectItem key={room.id} value={room.id}>
                        {room.title}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <span className="text-[11px] text-muted">{t('forward.topic')}</span>
                <Select value={topicId} onValueChange={setTopicId}>
                  <SelectTrigger className="h-9 text-[13px]">
                    <SelectValue placeholder={t('forward.topic')} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NEW_TOPIC}>{t('forward.newTopic')}</SelectItem>
                    {topics.map((topic) => (
                      <SelectItem key={topic.id} value={topic.id}>
                        {topic.title}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <Button type="button" variant="ghost" onClick={onClose}>
              {t('rooms.cancel')}
            </Button>
            <Button type="button" onClick={() => void submit()} disabled={!canSubmit || busy}>
              {busy ? <Loader2 className="size-3.5 animate-spin" /> : null}
              {t('forward.confirm')}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
