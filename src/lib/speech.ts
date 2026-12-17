/**
 * P2-2 — on-device speech helpers.
 *
 * TTS uses TinyJS `tiny.app.say / voices / stopSpeaking`; STT uses the
 * webview's `webkitSpeechRecognition` when available (declared in
 * tinyjs.json permissions), otherwise the panel tells the user to use system
 * dictation. Every failure is swallowed: text input is always the fallback.
 */
import { isDesktop } from './bridge'
import { pickVoice, plainSpeechText, speechLangTag } from '@/shared/voice'
import type { Lang } from '@/i18n/translations'

interface VoiceLike {
  id: string
  name: string
  lang: string
  quality: string
}

interface TinyAppSpeech {
  say(text: string, opts?: { voice?: string; rate?: number }): Promise<boolean>
  voices(): Promise<VoiceLike[]>
  stopSpeaking(): boolean
}

function speechApp(): TinyAppSpeech | null {
  if (!isDesktop) return null
  const app = (tiny as unknown as { app?: Partial<TinyAppSpeech> }).app
  if (!app || typeof app.say !== 'function') return null
  return app as TinyAppSpeech
}

export function speechVoiceSupported(): boolean {
  return Boolean(speechApp())
}

let voicesPromise: Promise<VoiceLike[]> | null = null
let speaking = false

function loadVoices(app: TinyAppSpeech): Promise<VoiceLike[]> {
  if (!voicesPromise) {
    voicesPromise = Promise.resolve()
      .then(() => app.voices())
      .catch(() => {
        voicesPromise = null
        return [] as VoiceLike[]
      })
  }
  return voicesPromise
}

/** Speak a reply with the system voice. Resolves false on any unsupported / failed path. */
export async function speakAssistantReply(text: string, lang: Lang): Promise<boolean> {
  const app = speechApp()
  if (!app) return false
  const plain = plainSpeechText(text)
  if (!plain) return false
  try {
    const voices = await loadVoices(app)
    const voice = pickVoice(voices, lang)
    speaking = true
    try {
      return await app.say(plain, {
        voice: voice?.id ?? speechLangTag(lang),
        rate: 0.5,
      })
    } finally {
      speaking = false
    }
  } catch {
    speaking = false
    return false
  }
}

/** Stop any TTS playback started by the assistant (or elsewhere in the app). */
export function stopAssistantSpeech(): void {
  const app = speechApp()
  if (!app) return
  try {
    app.stopSpeaking()
  } catch {
    // ignore
  }
  speaking = false
}

export function isAssistantSpeaking(): boolean {
  return speaking
}

/* ── STT (webkitSpeechRecognition) ─────────────────────────────────────── */

interface SpeechRecognitionAlternativeLike {
  transcript: string
}
interface SpeechRecognitionResultLike {
  isFinal: boolean
  0: SpeechRecognitionAlternativeLike
}
interface SpeechRecognitionEventLike {
  resultIndex: number
  results: ArrayLike<SpeechRecognitionResultLike>
}
interface SpeechRecognitionLike {
  lang: string
  continuous: boolean
  interimResults: boolean
  onresult: ((event: SpeechRecognitionEventLike) => void) | null
  onerror: ((event: { error?: string }) => void) | null
  onend: (() => void) | null
  start(): void
  stop(): void
  abort(): void
}
type SpeechRecognitionCtor = new () => SpeechRecognitionLike

function recognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null
  const scope = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor
    webkitSpeechRecognition?: SpeechRecognitionCtor
  }
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition ?? null
}

export function speechRecognitionSupported(): boolean {
  return Boolean(recognitionCtor())
}

export interface DictationHandlers {
  onInterim?: (text: string) => void
  onFinal: (text: string) => void
  onError: (code: string) => void
  onEnd?: () => void
}

/** Start one-shot dictation; returns a stop function, or null when unsupported. */
export function startDictation(lang: Lang, handlers: DictationHandlers): (() => void) | null {
  const Ctor = recognitionCtor()
  if (!Ctor) return null
  let recognition: SpeechRecognitionLike
  try {
    recognition = new Ctor()
  } catch {
    return null
  }
  let finalText = ''
  let done = false
  recognition.lang = speechLangTag(lang)
  recognition.continuous = false
  recognition.interimResults = true
  recognition.onresult = (event) => {
    let interim = ''
    for (let index = event.resultIndex; index < event.results.length; index += 1) {
      const result = event.results[index]
      if (!result) continue
      const text = result[0]?.transcript ?? ''
      if (result.isFinal) finalText += text
      else interim += text
    }
    if (interim && handlers.onInterim) handlers.onInterim((finalText + interim).trim())
    if (finalText.trim()) {
      const value = finalText.trim()
      if (!done) {
        done = true
        handlers.onFinal(value)
      }
    }
  }
  recognition.onerror = (event) => {
    if (done) return
    done = true
    handlers.onError(event.error ?? 'unknown')
  }
  recognition.onend = () => {
    if (handlers.onEnd) handlers.onEnd()
    if (!done && finalText.trim()) {
      done = true
      handlers.onFinal(finalText.trim())
    }
  }
  try {
    recognition.start()
  } catch {
    return null
  }
  return () => {
    try {
      recognition.stop()
    } catch {
      // already stopped
    }
  }
}
