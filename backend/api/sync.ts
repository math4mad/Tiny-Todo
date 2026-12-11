/** tiny API handlers: Stage 27 tailnet sync and machine facts. */
import { peerSettings, runPeerSync, setPeerSettings, type PeerSyncMode } from '../peerSync'
import { readMachineName } from '../machine'

export const syncApi: Record<string, TinyApiHandler> = {
  'sync:info': async () => peerSettings(),

  'sync:setPeer': async (
    patch: Partial<{ peerUrl: string; peerToken: string; auto: boolean; intervalMinutes: number }>,
    app: TinyApp,
  ) => setPeerSettings(app, patch ?? {}),

  /** Pull / push / both against the configured peer. Never throws. */
  'sync:run': async ({ mode }: { mode?: PeerSyncMode } = {}, app: TinyApp) =>
    runPeerSync(app, mode ?? 'both'),

  /** Stage 12 — where the work ran: this machine's hostname. */
  'env:info': async () => ({ machine: await readMachineName() }),
}
