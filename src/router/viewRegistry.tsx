/**
 * Stage 60 — data-driven view registry for the main pane.
 *
 * Task-backed views (lists, board, project, area, tag) all share TaskList;
 * the full-page views opt in with one row here instead of another ternary in
 * App.tsx. The memo editor stays an overlay in App.
 */
import type { ComponentType, ReactNode } from 'react'
import { BlackboardView } from '@/components/BlackboardView'
import { DecisionsView } from '@/components/DecisionsView'
import { LinkBoard } from '@/components/LinkBoard'
import { SkillBrowser } from '@/components/SkillBrowser'
import { TaskList } from '@/components/TaskList'
import type { ViewKind } from '@/store/uiSlice'

const SPECIAL_VIEWS: Partial<Record<ViewKind, ComponentType>> = {
  decisions: DecisionsView,
  skills: SkillBrowser,
  links: LinkBoard,
  blackboard: BlackboardView,
}

export function MainView({ kind, overlay }: { kind: ViewKind; overlay?: ReactNode }) {
  const View = SPECIAL_VIEWS[kind]
  if (View) return <View />
  return (
    <>
      <TaskList />
      {overlay}
    </>
  )
}
