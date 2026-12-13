import { useEffect, useState } from 'react'
import { useAppDispatch } from '@/store/hooks'
import { uiActions } from '@/store/uiSlice'
import {
  chatRoomAgents,
  chatRoomStatus,
  configureChatRoom,
  isDesktop,
  refreshChatRoom,
  startChatRoom,
  stopChatRoom,
} from '@/lib/bridge'
import type { ChatRoomAgentInfo, ChatRoomStatus } from '@/shared/types'

export function useChatRoomService(toastError: (error: unknown) => void) {
  const dispatch = useAppDispatch()
  const [service, setService] = useState<ChatRoomStatus | null>(null)
  const [serviceBusy, setServiceBusy] = useState(false)
  const [liveAgents, setLiveAgents] = useState<ChatRoomAgentInfo[]>([])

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

  return {
    service,
    serviceBusy,
    liveAgents,
    running: service?.state === 'running',
    handleServiceToggle,
    handleServiceAuto,
  }
}
