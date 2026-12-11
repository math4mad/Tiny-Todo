/**
 * Phase 2 — rooms imported from ChatRoom-4-Agent.
 *
 * Two columns: rooms + their topics on the left, the selected topic's posts on
 * the right. Humans can publish topics, reply, resolve/reopen and summon the
 * enabled agents; agents answer through the backend and land as posts.
 */
import { useEffect, useState, type FormEvent } from 'react'
import {
  CheckCircle2,
  Circle,
  Download,
  Globe,
  Loader2,
  MessageSquare,
  MessagesSquare,
  Plus,
  RotateCcw,
  Send,
  Sparkles,
  X,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { uiActions } from '@/store/uiSlice'
import {
  selectAgents,
  selectRoomAgentCards,
  selectRoomPosts,
  selectRoomTopics,
  selectRooms,
} from '@/store/selectors'
import {
  addRoomAgent,
  chatRoomAgents,
  chatRoomStatus,
  configureChatRoom,
  createRoomTopic,
  importChatRoom,
  isDesktop,
  postRoomMessage,
  refreshChatRoom,
  removeRoomAgent,
  resolveRoomTopic,
  startChatRoom,
  stopChatRoom,
  summonChatRoomAgent,
  summonRoomAgents,
} from '@/lib/bridge'
import { refreshFromServer } from '@/lib/sync'
import { formatDateTime } from '@/shared/dates'
import type { Lang, TranslateFn } from '@/i18n'
import { useT } from '@/i18n'
import type { ChatRoomAgentInfo, ChatRoomStatus, RoomPost, RoomTopic } from '@/shared/types'
import { Button } from './ui/button'
import { Dialog, DialogContent } from './ui/dialog'
import { Input, Textarea } from './ui/input'

const MAX_AGENTS = 4

function TopicRow({
  topic,
  active,
  lang,
  t,
  onSelect,
}: {
  topic: RoomTopic
  active: boolean
  lang: Lang
  t: TranslateFn
  onSelect: () => void
}) {
  const posts = useAppSelector((state) => selectRoomPosts(state, topic.id))
  const replies = Math.max(0, posts.length - 1)
  const resolved = topic.status === 'resolved'
  const request = topic.kind === 'request'

  return (
    <button
      type="button"
      onClick={onSelect}
      className={cn(
        'w-full rounded-lg border px-2.5 py-2 text-left transition-colors',
        active ? 'border-accent/30 bg-accent-soft' : 'border-transparent hover:bg-hover',
      )}
    >
      <div className="flex items-center gap-1.5">
        <span
          className={cn(
            'shrink-0 rounded px-1 py-0.5 text-[9.5px] font-semibold',
            request ? 'bg-danger/10 text-danger' : 'bg-accent-soft text-accent',
          )}
        >
          {request ? t('rooms.request') : t('rooms.note')}
        </span>
        <span className="min-w-0 flex-1 truncate text-[12px] font-medium">
          {topic.title || t('rooms.untitled')}
        </span>
        {resolved ? (
          <CheckCircle2 className="size-3.5 shrink-0 text-success" />
        ) : (
          <Circle className="size-3 shrink-0 text-muted/50" />
        )}
      </div>
      <div className="mt-1 flex items-center gap-1.5 text-[10px] text-muted">
        <span className={resolved ? 'text-success' : undefined}>
          {resolved ? t('rooms.resolved') : t('rooms.open')}
        </span>
        <span className="text-muted/40">·</span>
        <span>{t('rooms.replies', { n: replies })}</span>
        <span className="ml-auto shrink-0 tabular-nums text-muted/70">
          {formatDateTime(topic.updatedAt, lang)}
        </span>
      </div>
    </button>
  )
}

function PostRow({ post, lang, t }: { post: RoomPost; lang: Lang; t: TranslateFn }) {
  const mine = post.role === 'human'
  const failed = Boolean(post.error)
  const roleLabel =
    post.role === 'human'
      ? t('rooms.role.human')
      : post.role === 'agent'
        ? t('rooms.role.agent')
        : t('rooms.role.system')

  return (
    <div className={cn('flex', mine ? 'justify-end' : 'justify-start')}>
      <div
        className={cn(
          'min-w-0 max-w-[86%] rounded-xl border px-3 py-2',
          failed
            ? 'border-danger/30 bg-danger/5'
            : mine
              ? 'border-accent/20 bg-accent-soft'
              : 'border-line bg-panel',
        )}
      >
        <div
          className={cn(
            'flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[10px] text-muted',
            mine && 'justify-end',
          )}
        >
          <span className="font-semibold text-soft">{post.authorName || roleLabel}</span>
          <span
            className={cn(
              'rounded px-1 py-0.5 text-[9px] font-semibold uppercase tracking-wide',
              failed ? 'bg-danger/10 text-danger' : mine ? 'bg-accent/15 text-accent' : 'bg-hover text-muted',
            )}
          >
            {roleLabel}
          </span>
          {post.model ? (
            <span className="max-w-[180px] truncate font-mono text-[9.5px] text-muted/80" title={post.model}>
              {post.model}
            </span>
          ) : null}
          {post.provider ? <span className="text-[9.5px] text-muted/80">{post.provider}</span> : null}
          {post.via ? (
            <span className="text-[9.5px] uppercase tracking-wide text-muted/70">
              {post.via === 'surrogate' ? t('rooms.viaSurrogate') : post.via}
            </span>
          ) : null}
          {post.billing ? <span className="text-[9.5px] text-muted/70">{post.billing}</span> : null}
          {typeof post.durationMs === 'number' ? (
            <span className="text-[9.5px] tabular-nums text-muted/70">
              {(post.durationMs / 1000).toFixed(1)}s
            </span>
          ) : null}
          <span className="text-[9.5px] text-muted/70">{formatDateTime(post.createdAt, lang)}</span>
        </div>
        <p className="mt-1 whitespace-pre-wrap break-words text-[12.5px] leading-[1.55] text-fg">
          {post.body}
        </p>
        {failed && post.error ? <p className="mt-1 text-[10.5px] text-danger">{post.error}</p> : null}
      </div>
    </div>
  )
}

export function RoomsView() {
  const dispatch = useAppDispatch()
  const { lang, t } = useT()
  const rooms = useAppSelector(selectRooms)
  const agents = useAppSelector(selectAgents)
  const enabledAgents = agents.filter((agent) => agent.enabled)
  const [selectedRoomId, setSelectedRoomId] = useState<string | null>(null)
  const [selectedTopicId, setSelectedTopicId] = useState<string | null>(null)
  const [importing, setImporting] = useState(false)
  const [newTopicOpen, setNewTopicOpen] = useState(false)
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [kind, setKind] = useState<'note' | 'request'>('note')
  const [creating, setCreating] = useState(false)
  const [draft, setDraft] = useState('')
  const [posting, setPosting] = useState(false)
  const [resolving, setResolving] = useState(false)
  const [summoning, setSummoning] = useState(false)
  const [selectedAgentIds, setSelectedAgentIds] = useState<string[]>([])
  const [agentDialogOpen, setAgentDialogOpen] = useState(false)
  const [agentName, setAgentName] = useState('')
  const [agentUrl, setAgentUrl] = useState('')
  const [agentDescription, setAgentDescription] = useState('')
  const [agentAgentId, setAgentAgentId] = useState('')
  const [agentSkill, setAgentSkill] = useState('')
  const [agentTimeout, setAgentTimeout] = useState('30000')
  const [addingAgent, setAddingAgent] = useState(false)
  const [service, setService] = useState<ChatRoomStatus | null>(null)
  const [serviceBusy, setServiceBusy] = useState(false)
  const [liveAgents, setLiveAgents] = useState<ChatRoomAgentInfo[]>([])
  const [agentBusyId, setAgentBusyId] = useState('')

  const selectedRoom = rooms.find((room) => room.id === selectedRoomId) ?? rooms[0] ?? null
  const roomId = selectedRoom?.id ?? ''
  const topics = useAppSelector((state) => (roomId ? selectRoomTopics(state, roomId) : []))
  const roomAgentCards = useAppSelector((state) =>
    roomId ? selectRoomAgentCards(state, roomId) : [],
  )

  // Derive the first topic when the current selection is gone (async hydration,
  // import, or a room switch); the state only changes on a user click.
  const topic = topics.find((item) => item.id === selectedTopicId) ?? topics[0] ?? null
  const posts = useAppSelector((state) => (topic ? selectRoomPosts(state, topic.id) : []))

  // Stage 23 — the A2A service this page talks to. Desktop only: the browser
  // build has no backend to spawn or stop anything.
  useEffect(() => {
    if (!isDesktop) return
    let alive = true
    void chatRoomStatus()
      .then((next) => {
        if (alive) setService(next)
      })
      .catch(() => {})
    const timer = setInterval(() => {
      void refreshChatRoom()
        .then((next) => {
          if (alive && next) setService(next)
        })
        .catch(() => {})
    }, 10_000)
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [])

  // Stage 25 — the live ChatRoom roster; only meaningful while the service
  // answers. The probe and the state write both live in the effect, so nothing
  // is scheduled from the render pass.
  useEffect(() => {
    if (service?.state !== 'running') {
      void (async () => setLiveAgents([]))()
      return
    }
    let live = true
    void (async () => {
      try {
        const next = await chatRoomAgents()
        if (live) setLiveAgents(next)
      } catch {
        if (live) setLiveAgents([])
      }
    })()
    return () => {
      live = false
    }
  }, [service?.state])

  function toastError(error: unknown) {
    dispatch(
      uiActions.showToast({
        message: t('rooms.sendFailed', {
          error: error instanceof Error ? error.message : String(error),
        }),
      }),
    )
  }

  async function handleImport() {
    if (!isDesktop || importing) return
    setImporting(true)
    try {
      const result = await importChatRoom()
      await refreshFromServer()
      dispatch(
        uiActions.showToast({
          message: t('rooms.imported', {
            topics: result.imported.topics,
            posts: result.imported.posts,
          }),
        }),
      )
    } catch (error) {
      dispatch(
        uiActions.showToast({
          message: t('rooms.importFailed', {
            error: error instanceof Error ? error.message : String(error),
          }),
        }),
      )
    } finally {
      setImporting(false)
    }
  }

  function openNewTopic() {
    setTitle('')
    setBody('')
    setKind('note')
    setNewTopicOpen(true)
  }

  async function handleCreate(event: FormEvent) {
    event.preventDefault()
    const next = title.trim()
    if (!selectedRoom || !next || creating) return
    setCreating(true)
    try {
      const result = await createRoomTopic({
        roomId: selectedRoom.id,
        title: next,
        kind,
        body: body.trim() || undefined,
      })
      await refreshFromServer()
      setSelectedRoomId(result.topic.roomId)
      setSelectedTopicId(result.topic.id)
      setDraft('')
      setSelectedAgentIds([])
      setNewTopicOpen(false)
      dispatch(uiActions.showToast({ message: t('rooms.created') }))
    } catch (error) {
      toastError(error)
    } finally {
      setCreating(false)
    }
  }

  async function handlePost() {
    const next = draft.trim()
    if (!topic || !next || posting || summoning) return
    setPosting(true)
    try {
      await postRoomMessage({ topicId: topic.id, body: next })
      setDraft('')
      await refreshFromServer()
    } catch (error) {
      toastError(error)
    } finally {
      setPosting(false)
    }
  }

  async function handleResolve() {
    if (!topic || resolving) return
    setResolving(true)
    try {
      await resolveRoomTopic({ topicId: topic.id, resolved: topic.status !== 'resolved' })
      await refreshFromServer()
    } catch (error) {
      toastError(error)
    } finally {
      setResolving(false)
    }
  }

  async function handleSummon() {
    if (!topic || selectedAgentIds.length === 0 || summoning || posting) return
    setSummoning(true)
    try {
      const result = await summonRoomAgents({ topicId: topic.id, agentIds: selectedAgentIds })
      await refreshFromServer()
      dispatch(uiActions.showToast({ message: t('rooms.summoned', { n: result.posts.length }) }))
    } catch (error) {
      toastError(error)
    } finally {
      setSummoning(false)
    }
  }

  async function handleSummonAgent(agent: ChatRoomAgentInfo) {
    if (!topic || agentBusyId) return
    setAgentBusyId(agent.id)
    try {
      const result = await summonChatRoomAgent({
        topicId: topic.id,
        agentId: agent.id,
        agentName: agent.name,
      })
      await refreshFromServer()
      dispatch(uiActions.showToast({ message: t('rooms.summoned', { n: result.posts.length }) }))
    } catch (error) {
      toastError(error)
    } finally {
      setAgentBusyId('')
    }
  }

  function toggleAgent(agentId: string) {
    setSelectedAgentIds((current) => {
      if (current.includes(agentId)) return current.filter((id) => id !== agentId)
      if (current.length >= MAX_AGENTS) return current
      return [...current, agentId]
    })
  }

  async function handleServiceToggle() {
    if (!isDesktop || serviceBusy) return
    setServiceBusy(true)
    try {
      const next = service?.state === 'running' ? await stopChatRoom() : await startChatRoom()
      if (next) setService(next)
      if (next?.error) dispatch(uiActions.showToast({ message: next.error }))
    } catch (error) {
      toastError(error)
    } finally {
      setServiceBusy(false)
    }
  }

  async function handleServiceAuto() {
    if (!isDesktop || serviceBusy) return
    setServiceBusy(true)
    try {
      const next = await configureChatRoom({ autoStart: !(service?.autoStart ?? true) })
      if (next) setService(next)
    } catch (error) {
      toastError(error)
    } finally {
      setServiceBusy(false)
    }
  }

  function openAgentDialog() {
    setAgentName('')
    setAgentUrl('')
    setAgentDescription('')
    setAgentAgentId('')
    setAgentSkill('')
    setAgentTimeout('30000')
    setAgentDialogOpen(true)
  }

  async function handleAddAgent(event: FormEvent) {
    event.preventDefault()
    if (!roomId || addingAgent) return
    const name = agentName.trim()
    const url = agentUrl.trim()
    if (!name || !url || !/^https?:\/\//i.test(url)) {
      dispatch(uiActions.showToast({ message: t('rooms.agentInvalidUrl') }))
      return
    }
    const timeout = Number(agentTimeout)
    setAddingAgent(true)
    try {
      await addRoomAgent({
        roomId,
        name,
        url,
        description: agentDescription.trim() || undefined,
        agentId: agentAgentId.trim() || undefined,
        skillId: agentSkill.trim() || undefined,
        timeoutMs:
          agentTimeout.trim() && Number.isFinite(timeout) && timeout > 0
            ? Math.round(timeout)
            : undefined,
      })
      await refreshFromServer()
      setAgentDialogOpen(false)
      dispatch(uiActions.showToast({ message: t('rooms.agentAdded') }))
    } catch (error) {
      toastError(error)
    } finally {
      setAddingAgent(false)
    }
  }

  async function handleRemoveAgent(cardId: string) {
    if (posting || summoning) return
    try {
      await removeRoomAgent({ id: cardId })
      setSelectedAgentIds((current) => current.filter((id) => id !== cardId))
      await refreshFromServer()
      dispatch(uiActions.showToast({ message: t('rooms.agentRemoved') }))
    } catch (error) {
      toastError(error)
    }
  }

  const importTitle = isDesktop ? t('rooms.import') : t('rooms.desktopOnly')
  const busy = posting || summoning
  const agentUrlInvalid = agentUrl.trim().length > 0 && !/^https?:\/\//i.test(agentUrl.trim())
  const serviceRunning = service?.state === 'running'
  const serviceLabel = !service
    ? t('rooms.chatroomChecking')
    : service.state === 'running'
      ? t('rooms.chatroomRunning')
      : service.state === 'starting'
        ? t('rooms.chatroomStarting')
        : service.state === 'error'
          ? t('rooms.chatroomError')
          : t('rooms.chatroomStopped')

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-bg">
      <div className="flex shrink-0 items-center gap-3 border-b border-line px-6 py-3">
        <div className="min-w-0">
          <h2 className="text-[15px] font-semibold tracking-[-0.02em]">{t('rooms.title')}</h2>
          <p className="truncate text-[11px] text-muted">{t('rooms.subtitle')}</p>
        </div>
        <div className="ml-auto flex items-center gap-2">
          {isDesktop ? (
            <div
              className="flex items-center gap-1.5 rounded-full border border-line px-2 py-1"
              title={
                service
                  ? [service.url, service.pid ? `pid ${service.pid}` : '', service.managed ? t('rooms.chatroomManaged') : '']
                      .filter(Boolean)
                      .join(' · ')
                  : undefined
              }
            >
              <span
                className={cn(
                  'size-1.5 shrink-0 rounded-full',
                  serviceRunning
                    ? 'bg-accent'
                    : service?.state === 'error'
                      ? 'bg-danger'
                      : 'bg-muted/40',
                )}
              />
              <span className="whitespace-nowrap text-[10.5px] text-muted">{serviceLabel}</span>
              <button
                type="button"
                disabled={serviceBusy || service?.state === 'starting'}
                onClick={() => void handleServiceToggle()}
                className="rounded px-1 text-[10.5px] font-medium text-accent transition-colors hover:bg-hover disabled:opacity-40"
              >
                {serviceBusy ? (
                  <Loader2 className="size-3 animate-spin" />
                ) : serviceRunning ? (
                  t('rooms.chatroomStop')
                ) : (
                  t('rooms.chatroomStart')
                )}
              </button>
              <button
                type="button"
                disabled={serviceBusy}
                onClick={() => void handleServiceAuto()}
                title={t('rooms.chatroomAutoHint')}
                className={cn(
                  'rounded px-1 text-[10.5px] transition-colors hover:bg-hover disabled:opacity-40',
                  service?.autoStart ?? true ? 'text-accent' : 'text-muted/70',
                )}
              >
                {t('rooms.chatroomAuto')}
              </button>
            </div>
          ) : null}
          <Button size="sm" variant="secondary" disabled={!selectedRoom} onClick={openNewTopic}>
            <Plus className="size-3.5" />
            {t('rooms.newTopic')}
          </Button>
          <Button
            size="sm"
            disabled={!isDesktop || importing}
            onClick={() => void handleImport()}
            title={importTitle}
          >
            {importing ? <Loader2 className="size-3.5 animate-spin" /> : <Download className="size-3.5" />}
            {importing ? t('rooms.importing') : t('rooms.import')}
          </Button>
        </div>
      </div>

      {isDesktop && service?.error && service.state !== 'running' ? (
        <div
          className={cn(
            'shrink-0 border-b border-line px-6 py-1.5 text-[11px]',
            service.state === 'error' ? 'bg-danger/5 text-danger' : 'bg-hover/40 text-muted',
          )}
        >
          {service.error}
        </div>
      ) : null}

      {rooms.length === 0 ? (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 px-6 text-center">
          <MessagesSquare className="size-8 text-muted/50" />
          <p className="text-[13px] font-medium">{t('rooms.empty')}</p>
          <p className="max-w-sm text-[12px] leading-relaxed text-muted">{t('rooms.emptyHint')}</p>
          <Button
            className="mt-1"
            size="sm"
            disabled={!isDesktop || importing}
            onClick={() => void handleImport()}
            title={importTitle}
          >
            {importing ? <Loader2 className="size-3.5 animate-spin" /> : <Download className="size-3.5" />}
            {importing ? t('rooms.importing') : t('rooms.import')}
          </Button>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1">
          <aside className="flex w-[280px] shrink-0 flex-col border-r border-line">
            <div className="shrink-0 border-b border-line px-3 py-2.5">
              <div className="flex items-center justify-between px-1 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-muted">
                <span>{t('rooms.rooms')}</span>
                <span className="tabular-nums text-muted/70">{rooms.length}</span>
              </div>
              <div className="max-h-44 space-y-0.5 overflow-y-auto">
                {rooms.map((room) => {
                  const active = room.id === selectedRoom?.id
                  return (
                    <button
                      key={room.id}
                      type="button"
                      onClick={() => {
                        setSelectedRoomId(room.id)
                        setSelectedTopicId(null)
                        setDraft('')
                        setSelectedAgentIds([])
                      }}
                      className={cn(
                        'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[12px] transition-colors',
                        active
                          ? 'bg-accent-soft font-medium text-accent'
                          : 'text-soft hover:bg-hover hover:text-fg',
                      )}
                      title={room.source || undefined}
                    >
                      <MessagesSquare className="size-3.5 shrink-0 opacity-80" />
                      <span className="min-w-0 flex-1 truncate">{room.title || t('rooms.untitled')}</span>
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="flex min-h-0 flex-1 flex-col">
              <div className="flex shrink-0 items-center justify-between px-4 pb-1.5 pt-2.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-muted">
                <span>{t('rooms.topics')}</span>
                <span className="tabular-nums text-muted/70">{topics.length}</span>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
                {topics.length === 0 ? (
                  <p className="px-2 py-6 text-center text-[11px] leading-relaxed text-muted">
                    {t('rooms.noTopics')}
                  </p>
                ) : (
                  <div className="space-y-0.5">
                    {topics.map((item) => (
                      <TopicRow
                        key={item.id}
                        topic={item}
                        active={item.id === topic?.id}
                        lang={lang}
                        t={t}
                        onSelect={() => {
                          setSelectedTopicId(item.id)
                          setDraft('')
                          setSelectedAgentIds([])
                        }}
                      />
                    ))}
                  </div>
                )}
              </div>
            </div>
          </aside>

          <section className="flex min-h-0 min-w-0 flex-1 flex-col">
            {topic ? (
              <>
                <header className="shrink-0 border-b border-line px-6 py-4">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={cn(
                        'rounded px-1.5 py-0.5 text-[10px] font-semibold',
                        topic.kind === 'request'
                          ? 'bg-danger/10 text-danger'
                          : 'bg-accent-soft text-accent',
                      )}
                    >
                      {topic.kind === 'request' ? t('rooms.request') : t('rooms.note')}
                    </span>
                    <span
                      className={cn(
                        'rounded px-1.5 py-0.5 text-[10px] font-semibold',
                        topic.status === 'resolved'
                          ? 'bg-success/10 text-success'
                          : 'bg-hover text-muted',
                      )}
                    >
                      {topic.status === 'resolved' ? t('rooms.resolved') : t('rooms.open')}
                    </span>
                    {topic.tags.map((tag) => (
                      <span
                        key={tag}
                        className="rounded-full bg-hover px-1.5 py-0.5 text-[10px] text-muted"
                      >
                        #{tag}
                      </span>
                    ))}
                    <Button
                      size="sm"
                      variant="ghost"
                      className="ml-auto"
                      disabled={resolving || summoning}
                      onClick={() => void handleResolve()}
                    >
                      {resolving ? (
                        <Loader2 className="size-3.5 animate-spin" />
                      ) : topic.status === 'resolved' ? (
                        <RotateCcw className="size-3.5" />
                      ) : (
                        <CheckCircle2 className="size-3.5" />
                      )}
                      {topic.status === 'resolved' ? t('rooms.reopen') : t('rooms.resolve')}
                    </Button>
                  </div>
                  <h3 className="mt-2 text-[19px] font-semibold leading-tight tracking-[-0.02em]">
                    {topic.title || t('rooms.untitled')}
                  </h3>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-muted">
                    <span>
                      {t('rooms.createdBy', {
                        name: topic.createdBy || t('rooms.role.system'),
                      })}
                    </span>
                    <span className="text-muted/40">·</span>
                    <span>{t('rooms.updatedAt', { date: formatDateTime(topic.updatedAt, lang) })}</span>
                    <span className="text-muted/40">·</span>
                    <span>{t('rooms.posts', { n: posts.length })}</span>
                  </div>
                </header>

                <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
                  {posts.length === 0 ? (
                    <div className="flex h-full flex-col items-center justify-center gap-1.5 text-center">
                      <MessageSquare className="size-5 text-muted/50" />
                      <p className="text-[11px] text-muted">{t('rooms.noPosts')}</p>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {posts.map((post) => (
                        <PostRow key={post.id} post={post} lang={lang} t={t} />
                      ))}
                    </div>
                  )}
                </div>

                <div className="shrink-0 border-t border-line px-6 py-3">
                  <div className="mb-2 flex flex-wrap items-center gap-1.5">
                    <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-muted">
                      {t('rooms.selectAgents')}
                    </span>
                    {enabledAgents.length === 0 && roomAgentCards.length === 0 ? (
                      <span className="text-[10px] text-muted/70">{t('rooms.noAgents')}</span>
                    ) : null}
                    {enabledAgents.map((agent) => {
                      const active = selectedAgentIds.includes(agent.id)
                      const atLimit = !active && selectedAgentIds.length >= MAX_AGENTS
                      return (
                        <button
                          key={agent.id}
                          type="button"
                          onClick={() => toggleAgent(agent.id)}
                          disabled={busy || atLimit}
                          className={cn(
                            'rounded-full border px-2 py-0.5 text-[10.5px] transition-colors disabled:opacity-40',
                            active
                              ? 'border-accent/40 bg-accent-soft text-accent'
                              : 'border-line text-soft hover:bg-hover',
                          )}
                        >
                          {agent.name || agent.id}
                        </button>
                      )
                    })}
                    {roomAgentCards.map((card) => {
                      const active = selectedAgentIds.includes(card.id)
                      const atLimit = !active && selectedAgentIds.length >= MAX_AGENTS
                      return (
                        <span
                          key={card.id}
                          className={cn(
                            'inline-flex items-center gap-0.5 rounded-full border pl-2 pr-1 py-0.5 text-[10.5px] transition-colors',
                            active
                              ? 'border-accent/40 bg-accent-soft text-accent'
                              : 'border-line text-soft',
                          )}
                        >
                          <button
                            type="button"
                            onClick={() => toggleAgent(card.id)}
                            disabled={busy || atLimit}
                            title={
                              [
                                card.url,
                                card.agentId ? `agent: ${card.agentId}` : '',
                                card.description,
                              ]
                                .filter(Boolean)
                                .join(' — ') || undefined
                            }
                            className="inline-flex min-w-0 items-center gap-1 disabled:opacity-40"
                          >
                            <Globe className="size-3 shrink-0 opacity-80" />
                            <span className="max-w-[160px] truncate">{card.name || card.id}</span>
                            <span className="rounded bg-hover px-1 text-[8.5px] font-semibold uppercase tracking-wide text-muted">
                              {t('rooms.surrogate')}
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleRemoveAgent(card.id)}
                            disabled={busy}
                            title={t('rooms.agentRemove')}
                            className="rounded-full p-0.5 text-muted transition-colors hover:bg-hover hover:text-danger disabled:opacity-40"
                          >
                            <X className="size-2.5" />
                          </button>
                        </span>
                      )
                    })}
                    <button
                      type="button"
                      onClick={openAgentDialog}
                      disabled={!roomId || busy}
                      title={t('rooms.agentHint')}
                      className="inline-flex items-center gap-1 rounded-full border border-dashed border-line px-2 py-0.5 text-[10.5px] text-muted transition-colors hover:bg-hover hover:text-fg disabled:opacity-40"
                    >
                      <Plus className="size-3" />
                      {t('rooms.addAgent')}
                    </button>
                    <span className="ml-auto text-[10px] text-muted/70">
                      {t('rooms.maxAgents', { n: MAX_AGENTS })}
                    </span>
                  </div>

                  <div className="rounded-lg border border-line bg-panel px-2.5 py-2 transition-colors focus-within:border-accent/40">
                    <textarea
                      rows={2}
                      value={draft}
                      disabled={summoning}
                      onChange={(event) => setDraft(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                          event.preventDefault()
                          void handlePost()
                        }
                      }}
                      placeholder={t('rooms.replyPlaceholder')}
                      className="w-full resize-none bg-transparent text-[12.5px] leading-[1.55] text-fg outline-none placeholder:text-muted/70 disabled:opacity-60"
                    />
                    <div className="mt-1.5 flex items-center gap-2">
                      <span className="min-w-0 flex-1 truncate text-[10px] text-muted/70">
                        {t('rooms.summonHint')}
                      </span>
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={selectedAgentIds.length === 0 || busy}
                        onClick={() => void handleSummon()}
                      >
                        {summoning ? (
                          <Loader2 className="size-3.5 animate-spin" />
                        ) : (
                          <Sparkles className="size-3.5" />
                        )}
                        {summoning ? t('rooms.summoning') : t('rooms.summon')}
                      </Button>
                      <Button
                        size="sm"
                        disabled={!draft.trim() || busy}
                        onClick={() => void handlePost()}
                        title={t('rooms.send')}
                      >
                        {posting ? <Loader2 className="size-3.5 animate-spin" /> : <Send className="size-3.5" />}
                        {posting ? t('rooms.posting') : t('rooms.post')}
                      </Button>
                    </div>
                  </div>
                </div>
              </>
            ) : (
              <div className="flex h-full flex-col items-center justify-center gap-1.5 px-6 text-center">
                <MessagesSquare className="size-6 text-muted/50" />
                <p className="text-[12px] font-medium">{t('rooms.noTopics')}</p>
                <p className="max-w-xs text-[11px] leading-relaxed text-muted">{t('rooms.emptyHint')}</p>
              </div>
            )}
          </section>

          <aside className="flex w-[218px] shrink-0 flex-col border-l border-line">
            <div className="shrink-0 border-b border-line px-3 py-2.5">
              <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-[0.08em] text-muted">
                <span>{t('rooms.agentRail')}</span>
                <span className="tabular-nums text-muted/70">{liveAgents.length}</span>
              </div>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
              {!serviceRunning ? (
                <p className="px-1 py-4 text-[11px] leading-relaxed text-muted">
                  {t('rooms.agentRailOffline')}
                </p>
              ) : liveAgents.length === 0 ? (
                <p className="px-1 py-4 text-[11px] text-muted">{t('rooms.agentRailEmpty')}</p>
              ) : (
                <div className="space-y-1">
                  {liveAgents.map((agent) => (
                    <div
                      key={agent.id}
                      className={cn(
                        'rounded-lg border border-line/70 px-2 py-1.5',
                        !agent.enabled && 'opacity-50',
                      )}
                    >
                      <div className="flex items-center gap-1.5">
                        <span
                          className={cn(
                            'size-1.5 shrink-0 rounded-full',
                            agent.enabled ? 'bg-success' : 'bg-muted/40',
                          )}
                        />
                        <span className="min-w-0 flex-1 truncate text-[12px] font-medium">
                          {agent.name}
                        </span>
                        <span
                          className={cn(
                            'rounded px-1 text-[9px] font-semibold uppercase tracking-wide',
                            agent.billing === 'paid'
                              ? 'bg-danger/10 text-danger'
                              : 'bg-hover text-muted',
                          )}
                        >
                          {agent.billing}
                        </span>
                      </div>
                      <div className="mt-0.5 truncate text-[10px] text-muted" title={agent.model}>
                        {agent.provider}
                        {agent.model ? ` · ${agent.model}` : ''}
                      </div>
                      <button
                        type="button"
                        disabled={!topic || !agent.enabled || Boolean(agentBusyId)}
                        onClick={() => void handleSummonAgent(agent)}
                        title={agent.description || undefined}
                        className="mt-1 w-full rounded border border-line px-1.5 py-0.5 text-[10.5px] text-soft transition-colors hover:bg-hover hover:text-fg disabled:opacity-40"
                      >
                        {agentBusyId === agent.id ? t('rooms.summoningShort') : t('rooms.summonAgent')}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </aside>
        </div>
      )}

      <Dialog open={newTopicOpen} onOpenChange={setNewTopicOpen}>
        <DialogContent title={t('rooms.newTopic')} className="w-[min(92vw,460px)]">
          <form className="space-y-3 px-5 pb-5 pt-2" onSubmit={(event) => void handleCreate(event)}>
            <div className="space-y-1">
              <span className="text-[11px] text-muted">{t('rooms.topicTitle')}</span>
              <Input
                autoFocus
                value={title}
                onChange={(event) => setTitle(event.target.value)}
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
                  onClick={() => setKind('note')}
                >
                  {t('rooms.kindNote')}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={kind === 'request' ? 'default' : 'secondary'}
                  onClick={() => setKind('request')}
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
                onChange={(event) => setBody(event.target.value)}
              />
            </div>
            <div className="flex items-center justify-end gap-2 pt-1">
              <Button type="button" variant="ghost" onClick={() => setNewTopicOpen(false)}>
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

      <Dialog open={agentDialogOpen} onOpenChange={setAgentDialogOpen}>
        <DialogContent
          title={t('rooms.addAgent')}
          description={t('rooms.agentHint')}
          className="w-[min(92vw,460px)]"
        >
          <form className="space-y-3 px-5 pb-5 pt-2" onSubmit={(event) => void handleAddAgent(event)}>
            <div className="space-y-1">
              <span className="text-[11px] text-muted">{t('rooms.agentName')}</span>
              <Input
                autoFocus
                value={agentName}
                onChange={(event) => setAgentName(event.target.value)}
                className="h-9 text-sm"
              />
            </div>
            <div className="space-y-1">
              <span className="text-[11px] text-muted">{t('rooms.agentUrl')}</span>
              <Input
                value={agentUrl}
                onChange={(event) => setAgentUrl(event.target.value)}
                placeholder="https://…"
                className="h-9 text-sm"
              />
              {agentUrlInvalid ? (
                <p className="text-[10.5px] text-danger">{t('rooms.agentInvalidUrl')}</p>
              ) : null}
            </div>
            <div className="space-y-1">
              <span className="text-[11px] text-muted">{t('rooms.agentDescription')}</span>
              <Textarea
                rows={2}
                value={agentDescription}
                onChange={(event) => setAgentDescription(event.target.value)}
              />
            </div>
            <div className="space-y-1">
              <span className="text-[11px] text-muted">{t('rooms.agentRemoteId')}</span>
              <Input
                value={agentAgentId}
                onChange={(event) => setAgentAgentId(event.target.value)}
                placeholder={t('rooms.agentRemoteIdHint')}
                className="h-9 text-sm"
              />
            </div>
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1 space-y-1">
                <span className="text-[11px] text-muted">{t('rooms.agentSkill')}</span>
                <Input
                  value={agentSkill}
                  onChange={(event) => setAgentSkill(event.target.value)}
                  className="h-9 text-sm"
                />
              </div>
              <div className="w-28 shrink-0 space-y-1">
                <span className="text-[11px] text-muted">{t('rooms.agentTimeout')}</span>
                <Input
                  type="number"
                  min={1}
                  value={agentTimeout}
                  onChange={(event) => setAgentTimeout(event.target.value)}
                  className="h-9 text-sm"
                />
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-1">
              <Button type="button" variant="ghost" onClick={() => setAgentDialogOpen(false)}>
                {t('rooms.cancel')}
              </Button>
              <Button
                type="submit"
                disabled={!agentName.trim() || !agentUrl.trim() || agentUrlInvalid || addingAgent}
              >
                {addingAgent ? <Loader2 className="size-3.5 animate-spin" /> : null}
                {t('rooms.agentAdd')}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
