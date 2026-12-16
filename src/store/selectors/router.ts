/**
 * Stage 60 — router selectors.
 *
 * `selectCurrentRoute` derives the canonical route from ui + library;
 * `selectRouterRoute` reads the recorded history cursor. They are expected to
 * agree after App's record effect has run.
 */
import { createSelector } from '@reduxjs/toolkit'
import type { RootState } from '../index'
import { deriveTodoRoute } from '@/lib/router'
import type { TodoRoute } from '@/shared/uri'
import { selectProjects, selectTasks } from './entities'
import { selectView } from './views'

export const selectRouterRoute = (state: RootState): TodoRoute | null =>
  state.router.index >= 0 ? (state.router.history[state.router.index] ?? null) : null

export const selectCanGoBack = (state: RootState): boolean => state.router.index > 0

export const selectCanGoForward = (state: RootState): boolean =>
  state.router.index >= 0 && state.router.index < state.router.history.length - 1

export const selectRouterApplySeq = (state: RootState): number => state.router.applySeq

export const selectRouterBooted = (state: RootState): boolean => state.router.booted

export const selectCurrentRoute = createSelector(
  [
    selectView,
    selectProjects,
    selectTasks,
    (state: RootState) => state.ui.projectTabs,
    (state: RootState) => state.ui.selectedTaskId,
    (state: RootState) => state.ui.selectedSkillId,
    (state: RootState) => state.ui.memoId,
    (state: RootState) => state.ui.focusedProposalId,
    (state: RootState) => state.ui.detailOpen,
  ],
  (
    view,
    projects,
    tasks,
    projectTabs,
    selectedTaskId,
    selectedSkillId,
    memoId,
    focusedProposalId,
    detailOpen,
  ): TodoRoute =>
    deriveTodoRoute({
      view,
      projectTabs,
      selectedTaskId,
      selectedSkillId,
      memoId,
      focusedProposalId,
      detailOpen,
      projects,
      tasks,
    }),
)
