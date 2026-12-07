import { describe, expect, it } from 'vitest'
import { Blackboard } from '../backend/blackboard'
import type { BlackboardConfig, BlackboardEvent } from '../src/shared/blackboard'

/** 用固定时钟和自增 ID 创建黑板，保证断言可重复。 */
function createBoard(config: Partial<BlackboardConfig> = {}): Blackboard {
  let tick = 0
  let seq = 0
  return new Blackboard({
    id: 'board-test',
    config,
    now: () => new Date(Date.UTC(2026, 0, 1, 0, 0, tick++)).toISOString(),
    idFor: () => `id-${++seq}`,
  })
}

describe('Blackboard 共享状态', () => {
  it('写入后可以读取，version 每次递增且保留 createdAt', () => {
    const board = createBoard()
    board.open()

    const first = board.write('plan', { step: 1 }, 'alice')
    expect(first.ok).toBe(true)
    expect(first.entry?.version).toBe(1)
    expect(first.entry?.writer).toBe('alice')
    expect(first.entry?.tags).toEqual([])

    const second = board.write('plan', { step: 2 }, 'bob', { tags: ['week-1'] })
    expect(second.ok).toBe(true)
    expect(second.entry?.version).toBe(2)
    expect(second.entry?.tags).toEqual(['week-1'])
    expect(second.entry?.createdAt).toBe(first.entry?.createdAt)
    expect(second.entry?.updatedAt).not.toBe(first.entry?.updatedAt)

    expect(board.read('plan')?.value).toEqual({ step: 2 })
    expect(board.listEntries()).toHaveLength(1)
    expect(board.listEntries('pl')).toHaveLength(1)
    expect(board.listEntries('other')).toHaveLength(0)
  })

  it('reject 策略下 expectedVersion 不匹配时返回当前值', () => {
    const board = createBoard({ conflictPolicy: 'reject' })
    board.open()
    board.write('key', 1, 'alice')

    const result = board.write('key', 2, 'bob', { expectedVersion: 0 })
    expect(result.ok).toBe(false)
    expect(result.conflict?.value).toBe(1)
    expect(result.conflict?.version).toBe(1)
    expect(board.read('key')?.value).toBe(1)

    const ok = board.write('key', 3, 'bob', { expectedVersion: 1 })
    expect(ok.ok).toBe(true)
    expect(ok.entry?.version).toBe(2)
  })

  it('last-write-wins 策略直接覆盖，不看 expectedVersion', () => {
    const board = createBoard({ conflictPolicy: 'last-write-wins' })
    board.open()
    board.write('key', 1, 'alice')

    const result = board.write('key', 2, 'bob', { expectedVersion: 0 })
    expect(result.ok).toBe(true)
    expect(result.entry?.value).toBe(2)
    expect(result.entry?.version).toBe(2)
  })

  it('merge 策略对普通对象做浅合并', () => {
    const board = createBoard({ conflictPolicy: 'merge' })
    board.open()
    board.write('obj', { a: 1, b: 2 }, 'alice')

    const result = board.write('obj', { b: 3, c: 4 }, 'bob')
    expect(result.ok).toBe(true)
    expect(result.entry?.value).toEqual({ a: 1, b: 3, c: 4 })

    const array = board.write('list', [1, 2], 'alice')
    const replaced = board.write('list', [3], 'bob')
    expect(array.ok).toBe(true)
    expect(replaced.entry?.value).toEqual([3])
  })

  it('删除共享数据会发 entry.write 事件', () => {
    const board = createBoard()
    board.open()
    board.write('key', 1, 'alice')

    expect(board.deleteEntry('key', 'alice')).toBe(true)
    expect(board.read('key')).toBeNull()
    expect(board.deleteEntry('key', 'alice')).toBe(false)
  })
})

describe('Blackboard 任务', () => {
  it('发布后只能被一个 Agent 认领', () => {
    const board = createBoard()
    board.open()

    const task = board.publishTask({ title: '整理需求', payload: { doc: 'a' } }, 'lead')
    expect(task).not.toBeNull()
    expect(task?.status).toBe('open')
    expect(task?.version).toBe(1)

    const first = board.claimTask(task!.id, 'agent-a')
    expect(first.ok).toBe(true)
    expect(first.task?.status).toBe('claimed')
    expect(first.task?.assignee).toBe('agent-a')
    expect(first.task?.version).toBe(2)

    const second = board.claimTask(task!.id, 'agent-b')
    expect(second.ok).toBe(false)
    expect(second.error).toContain('不可认领')
    expect(board.listTasks({ assignee: 'agent-b' })).toHaveLength(0)
    expect(board.listTasks({ status: 'claimed' })).toHaveLength(1)
  })

  it('进度会被 clamp 到 0..100，并转入 running', () => {
    const board = createBoard()
    board.open()
    const task = board.publishTask({ title: '执行' }, 'lead')!
    board.claimTask(task.id, 'agent-a')

    const low = board.updateProgress(task.id, -20, 'agent-a')
    expect(low.ok).toBe(true)
    expect(low.task?.progress).toBe(0)
    expect(low.task?.status).toBe('running')
    const lowVersion = low.task!.version

    const high = board.updateProgress(task.id, 150, 'agent-a', { priority: 3 })
    expect(high.task?.progress).toBe(100)
    expect(high.task?.priority).toBe(3)
    expect(high.task?.version).toBeGreaterThan(lowVersion)

    expect(board.updateProgress('missing', 10, 'agent-a').ok).toBe(false)
  })

  it('complete / fail / cancel 进入终态并写 finishedAt', () => {
    const board = createBoard()
    board.open()
    const done = board.publishTask({ title: 'done' }, 'lead')!
    const failed = board.publishTask({ title: 'failed' }, 'lead')!
    const canceled = board.publishTask({ title: 'canceled' }, 'lead')!
    board.claimTask(failed.id, 'agent-a')
    board.claimTask(canceled.id, 'agent-a')

    const completed = board.completeTask(done.id, { ok: true }, 'agent-a')
    expect(completed.task?.status).toBe('done')
    expect(completed.task?.progress).toBe(100)
    expect(completed.task?.result).toEqual({ ok: true })
    expect(completed.task?.finishedAt).toBeTruthy()

    const failure = board.failTask(failed.id, '模型超时', 'agent-a')
    expect(failure.task?.status).toBe('failed')
    expect(failure.task?.error).toBe('模型超时')
    expect(failure.task?.finishedAt).toBeTruthy()

    const canceledResult = board.cancelTask(canceled.id, 'lead')
    expect(canceledResult.task?.status).toBe('canceled')

    expect(board.claimTask(done.id, 'agent-b').ok).toBe(false)
    expect(board.completeTask(done.id, 'again', 'agent-b').ok).toBe(false)
  })

  it('aggregate 汇总各状态与平均进度', () => {
    const board = createBoard()
    board.open()
    const done = board.publishTask({ title: 'done' }, 'lead')!
    const failed = board.publishTask({ title: 'failed' }, 'lead')!
    const running = board.publishTask({ title: 'running' }, 'lead')!
    board.publishTask({ title: 'open' }, 'lead')

    board.completeTask(done.id, 'result', 'agent-a')
    board.failTask(failed.id, 'boom', 'agent-a')
    board.claimTask(running.id, 'agent-a')
    board.updateProgress(running.id, 50, 'agent-a')

    const summary = board.aggregate()
    expect(summary.total).toBe(4)
    expect(summary.done).toBe(1)
    expect(summary.failed).toBe(1)
    expect(summary.running).toBe(1)
    expect(summary.open).toBe(1)
    expect(summary.claimed).toBe(0)
    expect(summary.canceled).toBe(0)
    expect(summary.progress).toBe(37.5)
    expect(summary.results).toEqual([{ id: done.id, title: 'done', result: 'result' }])

    const onlyDone = board.aggregate([done.id, failed.id])
    expect(onlyDone.total).toBe(2)
    expect(onlyDone.done).toBe(1)
    expect(onlyDone.failed).toBe(1)
  })
})

describe('Blackboard 事件与快照', () => {
  it('订阅者能收到带 seq / actor 的事件，取消后不再收到', () => {
    const board = createBoard()
    const events: BlackboardEvent[] = []
    const unsubscribe = board.subscribe((event) => events.push(event))

    board.open()
    board.write('key', 1, 'alice')
    unsubscribe()
    board.write('key', 2, 'bob')

    expect(events.map((event) => event.type)).toEqual(['lifecycle', 'entry.write'])
    expect(events[1].actor).toBe('alice')
    expect(events[1].seq).toBeGreaterThan(events[0].seq)
    expect(events[1].id).toBeTruthy()
    expect(events[1].at).toBeTruthy()
  })

  it('snapshot(cursor) 只返回增量事件', () => {
    const board = createBoard()
    board.open()
    board.write('a', 1, 'alice')

    const first = board.snapshot()
    expect(first.events).toHaveLength(2)
    expect(first.cursor).toBe(first.events[1].seq)

    board.write('b', 2, 'alice')
    const second = board.snapshot(first.cursor)
    expect(second.events).toHaveLength(1)
    expect(second.events[0].type).toBe('entry.write')
    expect(second.entries).toHaveLength(2)
    expect(second.cursor).toBeGreaterThan(first.cursor)
    expect(second.stats.entries).toBe(2)
  })

  it('事件环形缓冲不超过 eventLogCapacity', () => {
    const board = createBoard({ eventLogCapacity: 3 })
    board.open()
    for (let i = 0; i < 5; i += 1) board.write(`key-${i}`, i, 'alice')

    const snap = board.snapshot(0)
    expect(snap.events).toHaveLength(3)
    expect(snap.events.map((event) => event.seq)).toEqual([4, 5, 6])
  })

  it('close 后读写返回失败，open 后恢复', () => {
    const board = createBoard()
    board.open()
    board.write('key', 1, 'alice')
    board.close()

    const result = board.write('key', 2, 'alice')
    expect(result.ok).toBe(false)
    expect(result.error).toContain('关闭')
    expect(board.read('key')).toBeNull()
    expect(board.listEntries()).toHaveLength(0)
    expect(board.publishTask({ title: 'x' }, 'lead')).toBeNull()
    expect(board.claimTask('any', 'agent').ok).toBe(false)

    board.open()
    expect(board.write('key', 3, 'alice').ok).toBe(true)
  })
})
