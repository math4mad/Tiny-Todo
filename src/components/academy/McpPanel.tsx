import { useState } from 'react'
import { Check, Copy, Plug } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAppDispatch, useAppSelector } from '@/store/hooks'
import { entitiesActions } from '@/store/librarySlice'
import { uiActions } from '@/store/uiSlice'
import { selectMcpServers } from '@/store/selectors'
import { type McpTransport } from '@/shared/types'
import { makeMcpServer } from '@/lib/agents'
import { useT } from '@/i18n'
import { Button } from '../ui/button'
import { Input } from '../ui/input'
import { Empty, Field, FormDialog, RowActions, SectionAdd } from './shared'

export function McpPanel() {
  const dispatch = useAppDispatch()
  const { t } = useT()
  const servers = useAppSelector(selectMcpServers)
  const [editing, setEditing] = useState<string | null>(null)
  const [copied, setCopied] = useState<string | null>(null)
  const editingServer = editing && editing !== 'new' ? (servers.find((s) => s.id === editing) ?? null) : null

  const configFor = (server: (typeof servers)[number]) => {
    if (server.transport === 'stdio') {
      return JSON.stringify(
        {
          mcpServers: {
            [server.id]: {
              command: server.endpoint,
              ...(server.args.length ? { args: server.args } : {}),
              ...(server.tokenEnv ? { env: { [server.tokenEnv]: '<token>' } } : {}),
            },
          },
        },
        null,
        2,
      )
    }
    return JSON.stringify(
      {
        mcpServers: {
          [server.id]: {
            type: 'http',
            url: server.endpoint,
            ...(server.tokenEnv ? { headers: { Authorization: `Bearer <${server.tokenEnv}>` } } : {}),
          },
        },
      },
      null,
      2,
    )
  }

  const copy = async (server: (typeof servers)[number]) => {
    try {
      await navigator.clipboard.writeText(configFor(server))
      setCopied(server.id)
      setTimeout(() => setCopied(null), 1500)
    } catch {
      dispatch(uiActions.showToast({ message: t('agents.mcp.copyFailed') }))
    }
  }

  return (
    <div className="space-y-1.5">
      <SectionAdd label={t('agents.mcp.add')} onClick={() => setEditing('new')} />
      {servers.length === 0 ? <Empty text={t('agents.mcp.empty')} /> : null}
      {servers.map((server) => (
        <div key={server.id} className="group rounded-xl border border-line bg-panel/60 px-2.5 py-2">
          <div className="flex items-center gap-2">
            <Plug className={cn('size-3.5 shrink-0', server.enabled ? 'text-accent' : 'text-muted/60')} />
            <span className="truncate text-[12.5px] font-medium">{server.name}</span>
            <span className="shrink-0 rounded-full border border-line px-1.5 text-[10px] leading-[15px] uppercase text-muted">
              {server.transport}
            </span>
            {server.builtin ? (
              <span className="shrink-0 rounded-full border border-line px-1.5 text-[10px] leading-[15px] text-muted">
                {t('agents.builtin')}
              </span>
            ) : null}
            <div className="ml-auto flex items-center gap-0.5">
              <Button
                variant="ghost"
                size="icon-sm"
                title={t('agents.mcp.copy')}
                onClick={() => void copy(server)}
                className="text-muted hover:text-fg"
              >
                {copied === server.id ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
              </Button>
              <RowActions
                onEdit={() => setEditing(server.id)}
                onDelete={server.builtin ? null : () => dispatch(entitiesActions.mcpServerDeleted(server.id))}
              />
            </div>
          </div>
          <div className="truncate font-mono text-[10.5px] text-muted/80">
            {server.endpoint}
            {server.args.length ? ` ${server.args.join(' ')}` : ''}
          </div>
        </div>
      ))}

      {editing ? (
        <McpDialog key={editing} server={editingServer} onClose={() => setEditing(null)} />
      ) : null}
    </div>
  )
}

function McpDialog({
  server,
  onClose,
}: {
  server: (typeof selectMcpServers extends never ? never : ReturnType<typeof selectMcpServers>[number]) | null
  onClose: () => void
}) {
  const dispatch = useAppDispatch()
  const { t } = useT()
  const [name, setName] = useState(server?.name ?? '')
  const [transport, setTransport] = useState<McpTransport>(server?.transport ?? 'http')
  const [endpoint, setEndpoint] = useState(server?.endpoint ?? '')
  const [args, setArgs] = useState(server?.args.join(' ') ?? '')
  const [tokenEnv, setTokenEnv] = useState(server?.tokenEnv ?? '')

  const save = () => {
    if (!name.trim() || !endpoint.trim()) return
    const patch = {
      name: name.trim(),
      transport,
      endpoint: endpoint.trim(),
      args: args.trim() ? args.trim().split(/\s+/) : [],
      tokenEnv: tokenEnv.trim(),
    }
    if (server) dispatch(entitiesActions.mcpServerUpdated({ id: server.id, patch }))
    else dispatch(entitiesActions.mcpServerCreated(makeMcpServer({ ...patch })))
    onClose()
  }

  return (
    <FormDialog
      title={t(server ? 'agents.mcp.edit' : 'agents.mcp.add')}
      onClose={onClose}
      onSave={save}
      canSave={Boolean(name.trim() && endpoint.trim())}
    >
      <Field label={t('agents.form.name')}>
        <Input value={name} onChange={(event) => setName(event.target.value)} autoFocus className="h-7" />
      </Field>
      <Field label={t('agents.form.transport')}>
        <div className="flex gap-1">
          {(['http', 'stdio'] as McpTransport[]).map((option) => (
            <button
              key={option}
              type="button"
              onClick={() => setTransport(option)}
              className={cn(
                'h-7 flex-1 rounded-md border text-[11.5px] uppercase transition-colors',
                transport === option
                  ? 'border-accent/50 bg-accent-soft text-accent'
                  : 'border-line text-muted hover:text-fg',
              )}
            >
              {option}
            </button>
          ))}
        </div>
      </Field>
      <Field label={transport === 'http' ? t('agents.form.endpoint') : t('agents.form.command')}>
        <Input
          value={endpoint}
          onChange={(event) => setEndpoint(event.target.value)}
          spellCheck={false}
          placeholder={transport === 'http' ? 'http://127.0.0.1:7317/mcp' : 'npx'}
          className="h-7 font-mono text-[12px]"
        />
      </Field>
      {transport === 'stdio' ? (
        <Field label={t('agents.form.args')}>
          <Input
            value={args}
            onChange={(event) => setArgs(event.target.value)}
            spellCheck={false}
            placeholder="-y some-mcp-server"
            className="h-7 font-mono text-[12px]"
          />
        </Field>
      ) : null}
      <Field label={t('agents.form.tokenEnv')} hint={t('agents.form.tokenEnvHint')}>
        <Input
          value={tokenEnv}
          onChange={(event) => setTokenEnv(event.target.value)}
          spellCheck={false}
          className="h-7 font-mono text-[12px]"
        />
      </Field>
    </FormDialog>
  )
}
