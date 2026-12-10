import { describe, expect, it } from 'vitest'
import {
  describePeerRound,
  enabledPeers,
  normalizePeers,
  peerLabel,
  removePeer,
  upsertPeer,
  type PeerEntry,
} from '../src/shared/peers'

const peer = (overrides: Partial<PeerEntry> = {}): PeerEntry => ({
  id: 'peer_1',
  url: 'http://mini:7318',
  token: 't',
  enabled: true,
  lastAt: null,
  lastResult: null,
  ...overrides,
})

describe('normalizePeers', () => {
  it('keeps valid entries and drops the rest', () => {
    expect(
      normalizePeers([
        { id: 'a', url: ' http://a:7318 ', token: ' x ', enabled: false },
        { id: 'a', url: 'http://dup:7318' },
        { url: '' },
        'nope',
        { id: 'b', url: 'http://b:7318', lastResult: { ok: true, message: 'synced', at: '2026-01-01T00:00:00.000Z' } },
      ]),
    ).toEqual([
      { id: 'a', url: 'http://a:7318', token: 'x', enabled: false, lastAt: null, lastResult: null },
      {
        id: 'b',
        url: 'http://b:7318',
        token: '',
        enabled: true,
        lastAt: null,
        lastResult: { ok: true, message: 'synced', at: '2026-01-01T00:00:00.000Z' },
      },
    ])
  })

  it('migrates the Stage 27 single peer', () => {
    expect(normalizePeers(null, { url: 'http://old:7318', token: 'k' })).toEqual([
      { id: 'peer_legacy', url: 'http://old:7318', token: 'k', enabled: true, lastAt: null, lastResult: null },
    ])
    // an existing list wins: no duplicate legacy entry
    expect(normalizePeers([peer()], { url: 'http://old:7318', token: 'k' })).toHaveLength(1)
  })

  it('survives junk', () => {
    expect(normalizePeers('x')).toEqual([])
    expect(normalizePeers(null)).toEqual([])
  })
})

describe('list editing', () => {
  it('upserts in place and appends new ones', () => {
    const list = [peer({ id: 'a' }), peer({ id: 'b' })]
    expect(upsertPeer(list, peer({ id: 'b', url: 'http://new:7318' }))[1].url).toBe('http://new:7318')
    expect(upsertPeer(list, peer({ id: 'c' })).map((item) => item.id)).toEqual(['a', 'b', 'c'])
  })

  it('removes by id', () => {
    expect(removePeer([peer({ id: 'a' }), peer({ id: 'b' })], 'a').map((item) => item.id)).toEqual(['b'])
  })

  it('only enabled peers with a url take part', () => {
    const list = [
      peer({ id: 'a' }),
      peer({ id: 'b', enabled: false }),
      peer({ id: 'c', url: '  ' }),
    ]
    expect(enabledPeers(list).map((item) => item.id)).toEqual(['a'])
  })
})

describe('describePeerRound', () => {
  it('summarises one line per peer', () => {
    expect(describePeerRound([])).toBe('no peer enabled')
    expect(
      describePeerRound([
        { id: 'a', ok: true, message: 'synced' },
        { id: 'b', ok: false, message: 'answered 401' },
      ]),
    ).toBe('✓ synced · ✕ answered 401')
  })
})

describe('peerLabel', () => {
  it('shows the host when it can, the raw string otherwise', () => {
    expect(peerLabel(peer({ url: 'http://mini.tailnet.ts.net:7318' }))).toBe('mini.tailnet.ts.net:7318')
    expect(peerLabel(peer({ url: 'not a url' }))).toBe('not a url')
  })
})
