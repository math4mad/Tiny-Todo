import { useEffect, useRef, useState } from 'react'
import { Mic, Square, Volume2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useT } from '@/i18n'
import { useAppDispatch } from '@/store/hooks'
import { uiActions } from '@/store/uiSlice'
import type { Lang } from '@/i18n/translations'
import {
  speakAssistantReply,
  speechRecognitionSupported,
  speechVoiceSupported,
  startDictation,
  stopAssistantSpeech,
} from '@/lib/speech'

async function requestMicPermission(): Promise<boolean> {
  const app = (globalThis as unknown as {
    tiny?: { app?: { permissions?: { request?: (name: string) => Promise<string> } } }
  }).tiny?.app
  if (!app?.permissions?.request) return true
  try {
    const status = await app.permissions.request('microphone')
    return status !== 'denied' && status !== 'unsupported'
  } catch {
    return false
  }
}

/** P2-2 — one-shot dictation into the assistant input; degrades to typing. */
export function AssistantMicButton({
  lang,
  disabled,
  onText,
}: {
  lang: Lang
  disabled?: boolean
  onText: (text: string) => void
}) {
  const { t } = useT()
  const dispatch = useAppDispatch()
  const [listening, setListening] = useState(false)
  const stopRef = useRef<(() => void) | null>(null)

  useEffect(
    () => () => {
      stopRef.current?.()
      stopRef.current = null
    },
    [],
  )

  const toast = (message: string) => dispatch(uiActions.showToast({ message }))

  const start = async () => {
    if (stopRef.current) {
      stopRef.current()
      stopRef.current = null
      setListening(false)
      return
    }
    if (!speechRecognitionSupported()) {
      toast(t('assistant.sttUnavailable'))
      return
    }
    const permitted = await requestMicPermission()
    if (!permitted) {
      toast(t('assistant.sttDenied'))
      return
    }
    const stop = startDictation(lang, {
      onInterim: (text) => onText(text),
      onFinal: (text) => {
        onText(text)
        stopRef.current = null
        setListening(false)
      },
      onError: (code) => {
        stopRef.current = null
        setListening(false)
        if (code === 'not-allowed' || code === 'service-not-allowed') {
          toast(t('assistant.sttDenied'))
        } else if (code !== 'aborted' && code !== 'no-speech') {
          toast(t('assistant.sttFailed'))
        }
      },
      onEnd: () => {
        stopRef.current = null
        setListening(false)
      },
    })
    if (!stop) {
      toast(t('assistant.sttUnavailable'))
      return
    }
    stopRef.current = stop
    setListening(true)
  }

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => void start()}
      title={listening ? t('assistant.listening') : t('assistant.dictate')}
      aria-label={listening ? t('assistant.listening') : t('assistant.dictate')}
      className={cn(
        'grid size-6 shrink-0 place-items-center rounded-md transition-colors disabled:opacity-40',
        listening
          ? 'bg-danger/15 text-danger'
          : 'text-muted hover:bg-hover hover:text-fg',
      )}
    >
      <Mic className={cn('size-3', listening && 'animate-pulse')} />
    </button>
  )
}

/** P2-2 — optional manual read-aloud / stop for the current reply. */
export function AssistantSpeakButton({
  text,
  lang,
  disabled,
}: {
  text: string
  lang: Lang
  disabled?: boolean
}) {
  const { t } = useT()
  const dispatch = useAppDispatch()
  const [speaking, setSpeaking] = useState(false)

  useEffect(
    () => () => {
      stopAssistantSpeech()
    },
    [],
  )

  const toggle = async () => {
    if (speaking) {
      stopAssistantSpeech()
      setSpeaking(false)
      return
    }
    if (!speechVoiceSupported()) {
      dispatch(uiActions.showToast({ message: t('assistant.voiceUnavailable') }))
      return
    }
    setSpeaking(true)
    const ok = await speakAssistantReply(text, lang)
    setSpeaking(false)
    if (!ok) dispatch(uiActions.showToast({ message: t('assistant.voiceUnavailable') }))
  }

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => void toggle()}
      title={speaking ? t('assistant.stopReading') : t('assistant.readAloud')}
      aria-label={speaking ? t('assistant.stopReading') : t('assistant.readAloud')}
      className={cn(
        'grid size-5 place-items-center rounded-md transition-colors disabled:opacity-40',
        speaking
          ? 'bg-accent-soft text-accent'
          : 'text-muted hover:bg-hover hover:text-fg',
      )}
    >
      {speaking ? <Square className="size-2.5" /> : <Volume2 className="size-3" />}
    </button>
  )
}
