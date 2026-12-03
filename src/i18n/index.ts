import { useCallback, useMemo } from 'react'
import { useAppSelector } from '@/store/hooks'
import { selectLanguage } from '@/store/selectors'
import {
  intlLocale,
  translate,
  translatePlural,
  type Lang,
  type MessageKey,
  type Vars,
} from './translations'

export * from './translations'

export type TranslateFn = (key: MessageKey, vars?: Vars) => string
export type TranslatePluralFn = (key: string, n: number, vars?: Vars) => string

export interface Translator {
  lang: Lang
  locale: string
  t: TranslateFn
  tn: TranslatePluralFn
}

export function useT(): Translator {
  const lang = useAppSelector(selectLanguage)
  const t = useCallback<TranslateFn>((key, vars) => translate(lang, key, vars), [lang])
  const tn = useCallback<TranslatePluralFn>(
    (key, n, vars) => translatePlural(lang, key, n, vars),
    [lang],
  )
  return useMemo(() => ({ lang, locale: intlLocale(lang), t, tn }), [lang, t, tn])
}
