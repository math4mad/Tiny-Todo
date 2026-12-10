import { describe, expect, it } from 'vitest'
import { parseSeatMention, seatMentions, threadKeyFor, threadKeyWithSeat } from '../src/shared/seatChat'
import { opencodeArgs, piArgs, READ_ONLY_TOOLS } from '../src/shared/seats'

describe('parseSeatMention', () => {
  it('routes a leading @pi / @opencode and keeps the rest as the prompt', () => {
    expect(parseSeatMention('@pi 看看 Stage 目录')).toEqual({ seat: 'pi', prompt: '看看 Stage 目录' })
    expect(parseSeatMention('@opencode: fix the build')).toEqual({
      seat: 'opencode',
      prompt: 'fix the build',
    })
    expect(parseSeatMention('  @PI  hi  ')).toEqual({ seat: 'pi', prompt: 'hi' })
  })

  it('ignores a mention in the middle of a sentence', () => {
    expect(parseSeatMention('ask @pi later')).toBeNull()
    expect(parseSeatMention('@pi')).toBeNull()
    expect(parseSeatMention('@pi   ')).toBeNull()
  })

  it('does not grab a longer word', () => {
    expect(parseSeatMention('@pixel thing')).toBeNull()
  })
})

describe('seatMentions', () => {
  it('finds mentions anywhere, once each', () => {
    expect(seatMentions('hey @pi and @opencode, @pi again')).toEqual(['pi', 'opencode'])
    expect(seatMentions('no seats here')).toEqual([])
  })
})

describe('thread keys', () => {
  it('keys on the task, else the project', () => {
    expect(threadKeyFor({ taskId: 't1', projectId: 'p1' })).toBe('task:t1')
    expect(threadKeyFor({ taskId: null, projectId: 'p1' })).toBe('project:p1')
  })

  it('separates the seats so pi and opencode keep their own sessions', () => {
    expect(threadKeyWithSeat('task:t1', 'pi')).toBe('task:t1#pi')
    expect(threadKeyWithSeat('task:t1', 'opencode')).toBe('task:t1#opencode')
  })
})

describe('piArgs', () => {
  const base = { sessionsDir: '/data/pi-sessions', threadKey: 'project:p1#pi' }

  it('starts a named session when there is nothing to resume', () => {
    // the thread key is sanitised into a session name (`#` → `-`)
    expect(piArgs(base)).toEqual([
      '--mode',
      'rpc',
      '--session-dir',
      '/data/pi-sessions',
      '--name',
      'project:p1-pi',
    ])
  })

  it('resumes by file first, then by id', () => {
    expect(piArgs({ ...base, sessionPath: '/s/a.jsonl', sessionId: 'abc' })).toContain('/s/a.jsonl')
    const byId = piArgs({ ...base, sessionId: 'abc' })
    expect(byId).toContain('--session')
    expect(byId[byId.indexOf('--session') + 1]).toBe('abc')
  })

  it('read-only hands the CLI a read-only tool list', () => {
    const args = piArgs({ ...base, policy: 'read' })
    expect(args[args.indexOf('--tools') + 1]).toBe(READ_ONLY_TOOLS.join(','))
  })

  it('confirm loads the gate extension, trust loads nothing', () => {
    const gate = piArgs({ ...base, policy: 'confirm', gatePath: '/data/pi-extensions/todo-gate.ts' })
    expect(gate[gate.indexOf('--extension') + 1]).toBe('/data/pi-extensions/todo-gate.ts')
    const trusted = piArgs({ ...base, policy: 'trust', gatePath: '/data/pi-extensions/todo-gate.ts' })
    expect(trusted).not.toContain('--extension')
    expect(trusted).not.toContain('--tools')
  })

  it('passes the model when one is configured', () => {
    const args = piArgs({ ...base, model: 'opencode/free' })
    expect(args[args.indexOf('--model') + 1]).toBe('opencode/free')
  })
})

describe('opencodeArgs', () => {
  const base = { text: 'do it' }

  it('is a one-shot JSON run, resuming the session when there is one', () => {
    expect(opencodeArgs(base)).toEqual(['run', '--format', 'json', '--archived', 'do it'])
    expect(opencodeArgs({ ...base, sessionId: 'ses_1' })).toEqual([
      'run',
      '--format',
      'json',
      '--archived',
      '-s',
      'ses_1',
      'do it',
    ])
  })

  it('only auto-approves in trust mode', () => {
    expect(opencodeArgs({ ...base, policy: 'confirm' })).not.toContain('--auto')
    expect(opencodeArgs({ ...base, policy: 'read' })).not.toContain('--auto')
    expect(opencodeArgs({ ...base, policy: 'trust' })).toContain('--auto')
  })
})
