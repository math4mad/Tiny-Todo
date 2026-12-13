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
  createRoom,
  createRoomTopic,
  importChatRoom,
  isDesktop,
  postRoomMessage,
  removeRoomAgent,
  resolveRoomTopic,
  summonChatRoomAgent,
  summonRoomAgents,
  updateRoomPreset,
} from '@/lib/bridge'
import { refreshFromServer } from '@/lib/sync'
import { roomPresetAssignments, roomPresetPlan, roomPresetSeatCount } from '@/lib/roomPresets'
import { useT } from '@/i18n'
import type { ChatRoomAgentInfo, RoomPresetId } from '@/shared/types'

export const MAX_AGENTS = 4

export function useRooms() {
  const dispatch = useAppDispatch()
  const { lang, t } = useT()
  const rooms = useAppSelector(selectRooms)
  const agents = useAppSelector(selectAgents)
  const enabledAgents = agents.filter((agent) => agent.enabled)
  // P1-7 — 当前房间住在 store 里，命令面板与这里共用同一个选择。
  const requestedRoomId = useAppSelector((state) => state.ui.roomId)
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
  const [newRoomOpen, setNewRoomOpen] = useState(false)
  const [roomTitle, setRoomTitle] = useState('')
  const [roomPresetId, setRoomPresetId] = useState<RoomPresetId | null>('delegate')
  const [creatingRoom, setCreatingRoom] = useState(false)
  const [presetRunning, setPresetRunning] = useState(false)
  const [presetProgress, setPresetProgress] = useState<{ step: number; total: number } | null>(null)

  const selectedRoom = rooms.find((room) => room.id === requestedRoomId) ?? rooms[0] ?? null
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

  function openNewRoom() {
    setRoomTitle('')
    setRoomPresetId('delegate')
    setNewRoomOpen(true)
  }

  async function handleCreateRoom(event: FormEvent) {
    event.preventDefault()
    const next = roomTitle.trim()
    if (!next || creatingRoom) return
    setCreatingRoom(true)
    try {
      const result = await createRoom({ title: next, presetId: roomPresetId })
      await refreshFromServer()
      dispatch(uiActions.selectRoom(result.room.id))
      setSelectedTopicId(null)
      setDraft('')
      setSelectedAgentIds([])
      setNewRoomOpen(false)
      dispatch(uiActions.showToast({ message: t('rooms.roomCreated', { title: result.room.title }) }))
    } catch (error) {
      toastError(error)
    } finally {
      setCreatingRoom(false)
    }
  }

  /** 一键转自定义：模板能力原样固化，之后目录演化不再影响这个房间。 */
  async function handleCustomizePreset() {
    if (!selectedRoom || presetRunning) return
    try {
      await updateRoomPreset({ roomId: selectedRoom.id, presetId: null })
      await refreshFromServer()
      dispatch(uiActions.showToast({ message: t('rooms.presetCustomized') }))
    } catch (error) {
      toastError(error)
    }
  }

  /**
   * 按模板顺序执行：并行步骤一次召唤多个，串行步骤逐个召唤。
   * 后一步能读到前一步刚写入黑板的帖子，因此不需要额外的状态传递。
   */
  async function handleRunPreset() {
    if (!selectedRoom || !topic || presetRunning || posting || summoning) return
    const required = roomPresetSeatCount(selectedRoom.preset)
    const pool = selectedAgentIds.length
      ? selectedAgentIds
      : enabledAgents.slice(0, required).map((agent) => agent.id)
    if (pool.length === 0) {
      dispatch(uiActions.showToast({ message: t('rooms.presetNoAgents') }))
      return
    }
    // 半套执行会留下一个看起来「跑完了」的房间，所以池子不够时整轮拒绝。
    const assignments = roomPresetAssignments(selectedRoom.preset, pool)
    const totalSteps = roomPresetPlan(selectedRoom.preset).steps.length
    if (assignments.length < totalSteps) {
      dispatch(uiActions.showToast({ message: t('rooms.presetNeedsAgents', { n: required }) }))
      return
    }

    setPresetRunning(true)
    let posted = 0
    try {
      for (let index = 0; index < assignments.length; index += 1) {
        setPresetProgress({ step: index + 1, total: assignments.length })
        const result = await summonRoomAgents({
          topicId: topic.id,
          agentIds: assignments[index].agentIds,
          instruction: assignments[index].step.instruction || undefined,
        })
        posted += result.posts.length
        await refreshFromServer()
      }
      dispatch(uiActions.showToast({ message: t('rooms.presetRunDone', { n: posted }) }))
    } catch (error) {
      toastError(error)
    } finally {
      setPresetRunning(false)
      setPresetProgress(null)
    }
  }

  function openNewTopic() {
    setTitle('')
    setBody('')
    setKind('note')
    setNewTopicOpen(true)
  }

  function handleSelectRoom(nextRoomId: string) {
    dispatch(uiActions.selectRoom(nextRoomId))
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
      if (result.topic.roomId !== roomId) dispatch(uiActions.selectRoom(result.topic.roomId))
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
    busy: posting || summoning || presetRunning,
    importing,
    handleImport,
    newRoomOpen,
    setNewRoomOpen,
    roomTitle,
    setRoomTitle,
    roomPresetId,
    setRoomPresetId,
    creatingRoom,
    openNewRoom,
    handleCreateRoom,
    presetRunning,
    presetProgress,
    handleCustomizePreset,
    handleRunPreset,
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
