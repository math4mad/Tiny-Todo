import { useState } from 'react'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { uiActions, type ViewKind } from '@/store/uiSlice'
import { selectCounts, selectDecisionCount, selectView } from '@/store/selectors'
import { useT } from '@/i18n'
import { NavButton, SectionHeader } from './parts'
import type { ViewKind as Kind } from '@/store/uiSlice'
import { PRIMARY } from './navItems'

/** The Smart Lists (Inbox, Today, …), collapsed by default on a fresh install. */
export function TodoViewsSection() {
  const { t } = useT()
  const dispatch = useAppDispatch()
  const view = useAppSelector(selectView)
  const counts = useAppSelector(selectCounts)
  const decisionCount = useAppSelector(selectDecisionCount)
  const [collapsed, setCollapsed] = useState(true)
  const active = (kind: ViewKind, id?: string) => view.kind === kind && view.id === id

  /** Sidebar badge for a to-do view (the board shows the whole open pool). */
  const viewCount = (kind: Kind): number | undefined => {
    switch (kind) {
      case 'decisions':
        return decisionCount
      case 'inbox':
        return counts.inbox
      case 'today':
        return counts.today
      case 'upcoming':
        return counts.upcoming
      case 'anytime':
        return counts.anytime
      case 'someday':
        return counts.someday
      case 'kanban':
        return counts.open
      default:
        return undefined
    }
  }

  return (
    <div className="group/section mt-5">
      <SectionHeader
        title={t('sidebar.todo')}
        collapsed={collapsed}
        onToggle={() => setCollapsed((value) => !value)}
      />
      {collapsed ? null : (
        <div className="space-y-px">
          {PRIMARY.map((item) => (
            <NavButton
              key={item.kind}
              viewKind={item.kind}
              active={active(item.kind)}
              label={t(`view.${item.kind}`)}
              icon={item.icon}
              danger={item.kind === 'today' && counts.overdue > 0}
              count={viewCount(item.kind)}
              onClick={() => dispatch(uiActions.setView({ kind: item.kind }))}
            />
          ))}
        </div>
      )}
    </div>
  )
}
