// Stage 77 — 人类信箱 P0：「待决」页。
//
// 跨项目汇总需要人判断的事项（待验收 / 失败运行 / 可收尾提案）。它只是
// 现有实体之上的派生的读模型：不新增表，也不复制待办。
import { ClipboardCheck } from 'lucide-react'
import { useT } from '@/i18n'
import { EmptyState } from './ui/EmptyState'
import { DecisionCard } from './decisions/DecisionCard'
import { InFlightRuns } from './decisions/InFlightRuns'
import { useDecisions } from './decisions/useDecisions'

export function DecisionsView() {
  const { t } = useT()
  const items = useDecisions()

  return (
    <div className="min-h-0 flex-1 overflow-y-auto" data-route-scroll="main">
      <div className="mx-auto w-full max-w-[860px] px-8 pb-28 pt-5">
        <InFlightRuns />
        {items.length === 0 ? (
          <EmptyState
            icon={ClipboardCheck}
            title={t('decisions.emptyTitle')}
            body={t('decisions.emptyBody')}
          />
        ) : (
          <>
            <p className="mb-3 text-meta text-muted">
              {t('decisions.intro', { n: items.length })}
            </p>
            <div className="space-y-2.5">
              {items.map((item) => (
                <DecisionCard key={item.id} item={item} />
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  )
}
