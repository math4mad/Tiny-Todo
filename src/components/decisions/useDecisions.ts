// Stage 77 — 待决队列的视图 hook：读库 + 设备级项目策略（verification）。
import { useEffect, useMemo, useState } from 'react'
import { useAppSelector } from '@/store/hooks'
import { selectLibrary } from '@/store/selectors'
import { isDesktop } from '@/lib/bridge'
import { seatPolicies } from '@/lib/seats'
import { collectDecisionItems, type DecisionItem } from '@/shared/decisions'

export function useDecisions(): DecisionItem[] {
  const library = useAppSelector(selectLibrary)
  const [optionalProjects, setOptionalProjects] = useState<Set<string>>(() => new Set())

  useEffect(() => {
    if (!isDesktop) return
    let live = true
    void seatPolicies().then((prefs) => {
      if (!live || !prefs) return
      const next = new Set<string>()
      for (const [projectId, policy] of Object.entries(prefs.projectPolicy ?? {})) {
        if (policy?.verification === 'optional') next.add(projectId)
      }
      setOptionalProjects(next)
    })
    return () => {
      live = false
    }
  }, [])

  return useMemo(
    () =>
      collectDecisionItems(library, {
        requireEvidenceFor: (task) =>
          !task.projectId || !optionalProjects.has(task.projectId),
      }),
    [library, optionalProjects],
  )
}
