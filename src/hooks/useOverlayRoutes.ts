/**
 * Stage 62 — close route-backed overlays by going back in history when
 * possible, or by redirecting to a sensible parent route on a cold deep link.
 */
import { useCallback } from 'react'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { routerActions } from '@/store/routerSlice'
import {
  selectCanGoBack,
  selectMemoById,
  selectProjects,
  selectTaskById,
  selectTasks,
} from '@/store/selectors'
import { backgroundRoute, fallbackMemoRoute, fallbackTaskRoute } from '@/lib/router'

export function useCloseTaskDetail(): () => void {
  const dispatch = useAppDispatch()
  const canGoBack = useAppSelector(selectCanGoBack)
  const taskId = useAppSelector((state) => state.ui.selectedTaskId)
  const task = useAppSelector((state) => (taskId ? selectTaskById(state, taskId) : null))
  const projects = useAppSelector(selectProjects)
  const projectTabs = useAppSelector((state) => state.ui.projectTabs)
  const view = useAppSelector((state) => state.ui.view)

  return useCallback(() => {
    if (canGoBack) {
      dispatch(routerActions.pop())
      return
    }
    if (task) {
      dispatch(
        routerActions.redirect(
          fallbackTaskRoute({ task, projects, projectTabs, view }),
        ),
      )
      return
    }
    // The task disappeared (deleted from another window / duplicate close):
    // replace the stale entry with the page underneath the overlay.
    dispatch(
      routerActions.redirect(backgroundRoute(view, projects, projectTabs)),
    )
  }, [dispatch, canGoBack, task, projects, projectTabs, view])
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

  return useCallback(() => {
    if (canGoBack) {
      dispatch(routerActions.pop())
      return
    }
    if (memo) {
      dispatch(
        routerActions.redirect(
          fallbackMemoRoute({ memo, tasks, projects, projectTabs, view }),
        ),
      )
      return
    }
    dispatch(
      routerActions.redirect(backgroundRoute(view, projects, projectTabs)),
    )
  }, [dispatch, canGoBack, memo, tasks, projects, projectTabs, view])
}
