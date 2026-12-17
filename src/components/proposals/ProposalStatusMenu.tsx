import { ChevronDown } from 'lucide-react'
import { useT } from '@/i18n'
import {
  canTransitionProposalStatus,
  proposalReadyToClose,
  type ProposalProgress,
} from '@/shared/proposals'
import type { Proposal, ProposalStatus } from '@/shared/types'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu'

interface StatusAction {
  to: ProposalStatus
  label: string
}

/**
 * Proposal status switch: active cards close when ready; archived / done cards
 * can be restored, reopened, archived or marked done (when all cards are done).
 */
export function ProposalStatusMenu({
  proposal,
  progress,
  onChange,
}: {
  proposal: Proposal
  progress: ProposalProgress
  onChange: (status: ProposalStatus) => void
}) {
  const { t } = useT()
  const status = proposal.status
  const ready = proposalReadyToClose(proposal, progress)
  const actions: StatusAction[] = []

  if (status !== 'done' && canTransitionProposalStatus(status, 'done', progress)) {
    actions.push({ to: 'done', label: t('proposal.markDone') })
  }
  if (
    (status === 'archived' || status === 'done' || status === 'backlog') &&
    canTransitionProposalStatus(status, 'active', progress)
  ) {
    actions.push({
      to: 'active',
      label: t(
        status === 'done'
          ? 'proposal.reopenActive'
          : status === 'backlog'
            ? 'proposal.startActive'
            : 'proposal.restoreActive',
      ),
    })
  }
  if (
    (status === 'archived' || status === 'backlog') &&
    canTransitionProposalStatus(status, 'drafting', progress)
  ) {
    actions.push({
      to: 'drafting',
      label: t(status === 'backlog' ? 'proposal.moveToDraft' : 'proposal.restoreDraft'),
    })
  }
  if (status !== 'backlog' && canTransitionProposalStatus(status, 'backlog', progress)) {
    actions.push({ to: 'backlog', label: t('proposal.moveToBacklog') })
  }
  if (status !== 'archived' && canTransitionProposalStatus(status, 'archived', progress)) {
    actions.push({ to: 'archived', label: t('proposal.archive') })
  }

  if (actions.length === 0) return null
  const settled = status === 'archived' || status === 'done'
  const parked = status === 'backlog'
  const triggerLabel = settled || parked
    ? t('proposal.statusMenu')
    : ready
      ? t('proposal.close')
      : t('proposal.statusMenu')

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          title={t(settled || parked || !ready ? 'proposal.statusMenuHint' : 'proposal.closeHint')}
          className="flex items-center gap-0.5 rounded-md border border-line px-1.5 py-px text-caption text-muted transition-colors hover:border-line-strong hover:text-fg"
        >
          {triggerLabel}
          <ChevronDown className="size-2.5" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        {actions.map((action) => (
          <DropdownMenuItem key={action.to} onSelect={() => onChange(action.to)}>
            {action.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
