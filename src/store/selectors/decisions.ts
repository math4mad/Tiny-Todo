// Stage 77 — 人类信箱 P0 的读模型选择器。
import { createSelector } from '@reduxjs/toolkit'
import { collectDecisionItems } from '@/shared/decisions'
import { selectLibrary } from './entities'

export const selectDecisionItems = createSelector([selectLibrary], (library) =>
  collectDecisionItems(library),
)

export const selectDecisionCount = createSelector(
  [selectDecisionItems],
  (items) => items.length,
)
