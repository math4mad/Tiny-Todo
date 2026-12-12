/**
 * Stage 50 — memo bodies are loaded on demand.
 *
 * `load` hands the page summaries (title, excerpt, `bodyLoaded: false`): the
 * markdown stays in SQLite and is fetched here the moment a memo is opened.
 * That is what keeps a 200 KB memo collection from being re-read, re-sent and
 * re-rendered on every save.
 */
import { store } from '@/store'
import { entitiesActions } from '@/store/librarySlice'
import { selectMemoById } from '@/store/selectors'
import type { Memo } from '@/shared/types'
import { call, isDesktop } from './bridge'

interface MemoResult {
  memo: Memo
}

/**
 * The memo's markdown, cached in the entity store after the first fetch.
 * Returns `''` when the memo is gone or the backend cannot answer.
 */
export async function ensureMemoBody(id: string): Promise<string> {
  const memo = selectMemoById(store.getState(), id)
  if (!memo) return ''
  if (memo.bodyLoaded) return memo.body
  // The browser build reads whole bodies out of its own store: only the
  // desktop bridge knows the `memo:get` call.
  if (!isDesktop) return memo.body
  try {
    const result = await call<MemoResult | null>('memo:get', { id })
    if (!result?.memo) return ''
    const { body, excerpt } = result.memo
    store.dispatch(entitiesActions.memoBodyLoaded({ id, body, excerpt }))
    return body
  } catch {
    return ''
  }
}
