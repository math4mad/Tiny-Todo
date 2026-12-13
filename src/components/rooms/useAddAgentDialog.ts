import { useState, type FormEvent } from 'react'
import { useAppDispatch } from '@/store/hooks'
import { uiActions } from '@/store/uiSlice'
import { addRoomAgent } from '@/lib/bridge'
import { refreshFromServer } from '@/lib/sync'
import { useT } from '@/i18n'

export function useAddAgentDialog({
  roomId,
  toastError,
}: {
  roomId: string
  toastError: (error: unknown) => void
}) {
  const dispatch = useAppDispatch()
  const { t } = useT()
  const [agentDialogOpen, setAgentDialogOpen] = useState(false)
  const [agentName, setAgentName] = useState('')
  const [agentUrl, setAgentUrl] = useState('')
  const [agentDescription, setAgentDescription] = useState('')
  const [agentAgentId, setAgentAgentId] = useState('')
  const [agentSkill, setAgentSkill] = useState('')
  const [agentTimeout, setAgentTimeout] = useState('30000')
  const [addingAgent, setAddingAgent] = useState(false)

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

  return {
    agentDialogOpen,
    setAgentDialogOpen,
    agentName,
    setAgentName,
    agentUrl,
    setAgentUrl,
    agentDescription,
    setAgentDescription,
    agentAgentId,
    setAgentAgentId,
    agentSkill,
    setAgentSkill,
    agentTimeout,
    setAgentTimeout,
    addingAgent,
    openAgentDialog,
    handleAddAgent,
  }
}
