/**
 * Stage 62 / Stage 63 — close route-backed overlays by going back in history
 * when possible, or by redirecting to a sensible parent route on a cold deep
 * link. Stage 63 routes Back through the shared browser history stack.
 */
import { useCallback } from 'react'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { routerActions } from '@/store/routerSlice'
import type { AppDispatch } from '@/store'
import {
  selectCanGoBack,
  selectCurrentRoute,
  selectMemoById,
  selectProjects,
  selectTaskById,
  selectTasks,
} from '@/store/selectors'
import { browserBack } from '@/lib/browserHistory'
import { backgroundRoute, fallbackMemoRoute, fallbackTaskRoute } from '@/lib/router'
import { withTodoRouteParams, withoutTodoRouteParam } from '@/shared/uri'

function popHistory(dispatch: AppDispatch, canGoBack: boolean): boolean {
  if (!canGoBack) return false
  if (!browserBack()) dispatch(routerActions.pop())
  return true
}

export function useCloseTaskDetail(): () => void {
  const dispatch = useAppDispatch()
  const canGoBack = useAppSelector(selectCanGoBack)
  const taskId = useAppSelector((state) => state.ui.selectedTaskId)
  const task = useAppSelector((state) => (taskId ? selectTaskById(state, taskId) : null))
  const projects = useAppSelector(selectProjects)
  const projectTabs = useAppSelector((state) => state.ui.projectTabs)
  const view = useAppSelector((state) => state.ui.view)
  const params = useAppSelector((state) => selectCurrentRoute(state).params)

  return useCallback(() => {
    if (popHistory(dispatch, canGoBack)) return
    if (task) {
      dispatch(
        routerActions.redirect(
          withTodoRouteParams(fallbackTaskRoute({ task, projects, projectTabs, view }), params),
        ),
      )
      return
    }
    // The task disappeared (deleted from another window / duplicate close):
    // replace the stale entry with the page underneath the overlay.
    dispatch(
      routerActions.redirect(
        withTodoRouteParams(backgroundRoute(view, projects, projectTabs), params),
      ),
    )
  }, [dispatch, canGoBack, task, projects, projectTabs, view, params])
}

export function useCloseMemo(): () => void {
  const dispatch = useAppDispatch()
  const canGoBack = useAppSelector(selectCanGoBack)
  const memoId = useAppSelector((state) => state.ui.memoId)
  const memo = useAppSelector((state) => (memoId ? selectMemoById(state, memoId) : null))
  const tasks = useAppSelector(selectTasks)
  const projects = useAppSelector(selectProjects)
  const projectTabs = useAppSelector((state) => state.ui.projectTabs)
  const view = useAppSelector((state) => state.ui.view)
  const params = useAppSelector((state) => selectCurrentRoute(state).params)

  return useCallback(() => {
    if (popHistory(dispatch, canGoBack)) return
    if (memo) {
      dispatch(
        routerActions.redirect(
          withTodoRouteParams(
            fallbackMemoRoute({ memo, tasks, projects, projectTabs, view }),
            params,
          ),
        ),
      )
      return
    }
    dispatch(
      routerActions.redirect(
        withTodoRouteParams(backgroundRoute(view, projects, projectTabs), params),
      ),
    )
  }, [dispatch, canGoBack, memo, tasks, projects, projectTabs, view, params])
}

/** Close the settings dialog: Back/close if it was pushed, else replace its section query. */
export function useCloseSettings(): () => void {
  const dispatch = useAppDispatch()
  const canGoBack = useAppSelector(selectCanGoBack)
  const currentRoute = useAppSelector(selectCurrentRoute)

  return useCallback(() => {
    if (popHistory(dispatch, canGoBack)) return
    dispatch(routerActions.redirect(withoutTodoRouteParam(currentRoute, 'settings')))
  }, [dispatch, canGoBack, currentRoute])
}
