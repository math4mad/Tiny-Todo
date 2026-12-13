import { useState, type FormEvent } from 'react'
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
  createRoomTopic,
  importChatRoom,
  isDesktop,
  postRoomMessage,
  removeRoomAgent,
  resolveRoomTopic,
  summonChatRoomAgent,
  summonRoomAgents,
} from '@/lib/bridge'
import { refreshFromServer } from '@/lib/sync'
import { useT } from '@/i18n'
import type { ChatRoomAgentInfo } from '@/shared/types'

export const MAX_AGENTS = 4

export function useRooms() {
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

  function handleSelectRoom(nextRoomId: string) {
    setSelectedRoomId(nextRoomId)
    setSelectedTopicId(null)
    setDraft('')
    setSelectedAgentIds([])
  }

  function handleSelectTopic(nextTopicId: string) {
    setSelectedTopicId(nextTopicId)
    setDraft('')
    setSelectedAgentIds([])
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

  return {
    t,
    lang,
    rooms,
    enabledAgents,
    selectedRoom,
    roomId,
    topics,
    roomAgentCards,
    topic,
    posts,
    busy: posting || summoning,
    importing,
    handleImport,
    openNewTopic,
    newTopicOpen,
    setNewTopicOpen,
    title,
    setTitle,
    body,
    setBody,
    kind,
    setKind,
    creating,
    handleCreate,
    handleSelectRoom,
    handleSelectTopic,
    draft,
    setDraft,
    posting,
    resolving,
    summoning,
    handlePost,
    handleResolve,
    handleSummon,
    selectedAgentIds,
    toggleAgent,
    handleRemoveAgent,
    agentBusyId,
    handleSummonAgent,
    toastError,
  }
}
