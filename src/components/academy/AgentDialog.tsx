import { useState } from 'react'
import { Plug } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { entitiesActions } from '@/store/librarySlice'
import { selectAgentProviders, selectMcpServers, taskTypesForRole } from '@/store/selectors'
import {
  AGENT_ROLES,
  AGENT_TASK_TYPES,
  type AgentModel,
  type AgentProfile,
  type AgentTaskType,
} from '@/shared/types'
import { makeAgentProfile } from '@/lib/agents'
import { useT } from '@/i18n'
import { Input, Textarea } from '../ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select'
import { Field, FormDialog, SelectGroupBlock } from './shared'

export function AgentDialog({
  agent,
  modelMap,
  onClose,
}: {
  agent: AgentProfile | null
  modelMap: Map<string, AgentModel>
  onClose: () => void
}) {
  const dispatch = useAppDispatch()
  const { t } = useT()
  const providers = useAppSelector(selectAgentProviders)
  const servers = useAppSelector(selectMcpServers)
  const [name, setName] = useState(agent?.name ?? '')
  const [role, setRole] = useState<AgentProfile['role']>(agent?.role ?? 'worker')
  const [taskType, setTaskType] = useState<AgentTaskType>(agent?.taskType ?? 'coding')
  const [modelId, setModelId] = useState(agent?.modelId ?? '')
  const [mcpServerIds, setMcpServerIds] = useState<string[]>(agent?.mcpServerIds ?? [])
  const [systemPrompt, setSystemPrompt] = useState(agent?.systemPrompt ?? '')

  const allowedTypes = taskTypesForRole(role)
  const effectiveTaskType = allowedTypes.includes(taskType) ? taskType : allowedTypes[0]

  const save = () => {
    if (!name.trim()) return
    const patch: Partial<AgentProfile> = {
      name: name.trim(),
      role,
      taskType: effectiveTaskType,
      modelId: modelId || null,
      mcpServerIds,
      systemPrompt,
    }
    if (agent) dispatch(entitiesActions.agentUpdated({ id: agent.id, patch }))
    else {
      dispatch(
        entitiesActions.agentCreated(
          makeAgentProfile({ name: name.trim(), role, taskType: effectiveTaskType, modelId: modelId || null, systemPrompt }),
        ),
      )
      const created = name.trim()
      if (created) {
        // mcpServerIds is not part of the factory signature on purpose; set it in the same tick
        const id = created
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '')
        if (id) dispatch(entitiesActions.agentUpdated({ id, patch: { mcpServerIds } }))
      }
    }
    onClose()
  }

  return (
    <FormDialog
      title={t(agent ? 'agents.agents.edit' : 'agents.agents.add')}
      onClose={onClose}
      onSave={save}
      canSave={Boolean(name.trim())}
    >
      <div className="grid grid-cols-2 gap-2">
        <Field label={t('agents.form.name')}>
          <Input value={name} onChange={(event) => setName(event.target.value)} autoFocus className="h-7" />
        </Field>
        <Field label={t('agents.form.role')}>
          <Select value={role} onValueChange={(value) => setRole(value as AgentProfile['role'])}>
            <SelectTrigger className="h-7 text-[12px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {AGENT_ROLES.map((option) => (
                <SelectItem key={option} value={option}>
                  {t(`agents.role.${option}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <Field label={t('agents.form.taskType')} hint={t('agents.form.taskTypeHint')}>
          <Select value={effectiveTaskType} onValueChange={(value) => setTaskType(value as AgentTaskType)}>
            <SelectTrigger className="h-7 text-[12px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {(allowedTypes.length ? allowedTypes : AGENT_TASK_TYPES).map((option) => (
                <SelectItem key={option} value={option}>
                  {t(`agents.task.${option}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label={t('agents.form.model')}>
          <Select value={modelId || 'none'} onValueChange={(value) => setModelId(value === 'none' ? '' : value)}>
            <SelectTrigger className="h-7 text-[12px]">
              <SelectValue placeholder={t('agents.agents.noModel')} />
            </SelectTrigger>
            <SelectContent className="max-h-72">
              <SelectItem value="none">{t('agents.agents.noModel')}</SelectItem>
              {providers.map((provider) => (
                <SelectGroupBlock key={provider.id} label={provider.name}>
                  {[...modelMap.values()]
                    .filter((model) => model.providerId === provider.id)
                    .map((model) => (
                      <SelectItem key={model.id} value={model.id}>
                        {model.label} · {t(model.billing === 'free' ? 'agents.free' : 'agents.paid')}
                      </SelectItem>
                    ))}
                </SelectGroupBlock>
              ))}
            </SelectContent>
          </Select>
        </Field>
      </div>

      <Field label={t('agents.form.mcp')} hint={t('agents.form.mcpHint')}>
        <div className="flex flex-wrap gap-1">
          {servers.map((server) => {
            const on = mcpServerIds.includes(server.id)
            return (
              <button
                key={server.id}
                type="button"
                onClick={() =>
                  setMcpServerIds((prev) =>
                    prev.includes(server.id) ? prev.filter((id) => id !== server.id) : [...prev, server.id],
                  )
                }
                className={cn(
                  'inline-flex h-6 items-center gap-1 rounded-full border px-2 text-[11px] transition-colors',
                  on ? 'border-accent/50 bg-accent-soft text-accent' : 'border-line text-muted hover:text-fg',
                )}
              >
                <Plug className="size-2.5" />
                {server.name}
              </button>
            )
          })}
        </div>
      </Field>

      <Field label={t('agents.form.systemPrompt')} hint={t('agents.form.systemPromptHint')}>
        <Textarea
          value={systemPrompt}
          onChange={(event) => setSystemPrompt(event.target.value)}
          rows={4}
          className="text-[12px]"
        />
      </Field>
    </FormDialog>
  )
}
