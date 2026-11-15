import { describe, expect, it } from 'vitest'
import { addDays, clipEntries, dateKey, dayStart, durationFromParts, exactDuration, HOUR, layoutBlocks, localInput, overlapIds, parseDuration, parseLocal, periodRange, resolveLocalMinute, splitDays, timerElapsed, validateInterval } from '../src/time'
import type { TimeEntry, TimerSession } from '../src/types'

process.env.TZ = 'America/New_York'
const entry = (id: number, start_ms: number, end_ms: number, client_id = 1): TimeEntry => ({
  id, client_id, task_id: 1, start_ms, end_ms, duration_ms: end_ms - start_ms, notes: '', source: 'manual',
})

describe('Manual time and local dates', () => {
  it('parses hours/minutes and rejects ambiguous or invalid durations', () => {
    expect(parseDuration('1h 45m')).toBe(1.75 * HOUR)
    expect(parseDuration('01:45')).toBe(1.75 * HOUR)
    expect(parseDuration('90m')).toBe(1.5 * HOUR)
    for (const value of ['0m', '-1h', '1.5', '1:99', 'abc', '']) expect(() => parseDuration(value)).toThrow()
    expect(() => validateInterval(100, 99)).toThrow()
    expect(() => validateInterval(100, 100)).toThrow()
  })

  it('preserves milliseconds and rejects nonexistent DST times', () => {
    const instant = new Date('2026-05-01T10:15:30.123-04:00').getTime()
    expect(parseLocal(localInput(instant))).toBe(instant)
    expect(parseLocal('2026-05-01T10:15:30.12')).toBe(instant - 3)
    expect(parseLocal('2026-05-01T10:15:30.1')).toBe(instant - 23)
    expect(exactDuration(1.5 * HOUR + 123)).toBe('01:30:00.123')
    expect(() => parseLocal('2026-03-08T02:30')).toThrow()
    expect(() => parseLocal('2026-02-30T09:00')).toThrow()
  })

  it('resolves separate minute fields without changing untouched timer precision or DST occurrence', () => {
    const original = new Date('2026-11-01T01:30:45.123-05:00').getTime()
    expect(resolveLocalMinute('2026-11-01', '01:30', original)).toBe(original)
    expect(resolveLocalMinute('2026-11-01', '01:30')).toBe(original - HOUR - 45_123)
    expect(resolveLocalMinute('2026-11-01', '01:31', original)).toBe(parseLocal('2026-11-01T01:31'))
    expect(() => resolveLocalMinute('', '01:30')).toThrow()
    expect(() => resolveLocalMinute('2026-03-08', '02:30')).toThrow()
    expect(() => resolveLocalMinute('2026-02-30', '09:00')).toThrow()
  })

  it('requires an explicit end date for work across midnight', () => {
    const start = resolveLocalMinute('2026-05-01', '23:30')
    expect(() => validateInterval(start, resolveLocalMinute('2026-05-01', '01:15'))).toThrow()
    const end = resolveLocalMinute('2026-05-02', '01:15')
    expect(() => validateInterval(start, end)).not.toThrow()
    expect(end - start).toBe(1.75 * HOUR)
  })

  it('calculates numeric hours and minutes, rejecting fractional, zero and out-of-range input', () => {
    expect(durationFromParts('1', '45')).toBe(1.75 * HOUR)
    expect(durationFromParts('', '45')).toBe(.75 * HOUR)
    expect(durationFromParts('2', '')).toBe(2 * HOUR)
    for (const [hours, minutes] of [['', ''], ['0', '0'], ['1.5', '0'], ['1', '60'], ['1', '-1'], ['-1', '30'], ['1e3', '0']]) {
      expect(() => durationFromParts(hours, minutes)).toThrow()
    }
  })

  it('uses calendar days and Monday-based weeks across DST', () => {
    const start = dayStart(new Date('2026-03-08T12:00:00-04:00').getTime())
    expect(addDays(start, 1) - start).toBe(23 * HOUR)
    const range = periodRange('week', start)
    expect(dateKey(range.start)).toBe('2026-03-02')
    expect(dateKey(range.end)).toBe('2026-03-09')
  })

  it('clips reports and splits midnight without losing elapsed time', () => {
    const start = parseLocal('2026-04-30T23:30')
    const end = parseLocal('2026-05-01T01:15')
    const source = entry(1, start, end)
    const parts = splitDays(source)
    expect(parts).toHaveLength(2)
    expect(parts.reduce((sum, part) => sum + part.duration_ms, 0)).toBe(end - start)
    const clipped = clipEntries([source, entry(2, start, end, 2)], periodRange('month', end), 1)
    expect(clipped).toHaveLength(1)
    expect(clipped[0].duration_ms).toBe(1.25 * HOUR)
    expect(source.start_ms).toBe(start)
  })
})

describe('Timer and calendar', () => {
  it('recovers elapsed wall time while excluding persisted pauses', () => {
    const timer: TimerSession = {
      id: 'session', client_id: 1, task_id: 1, notes: '', status: 'running',
      started_at_ms: 1000, active_start_ms: 10_000, transition_ms: 10_000, elapsed_ms: 5000,
    }
    expect(timerElapsed(timer, 15_123)).toBe(10_123)
    expect(timerElapsed({ ...timer, status: 'paused', active_start_ms: null }, 99_000)).toBe(5000)
    expect(() => timerElapsed(timer, 9000)).toThrow()
  })

  it('warns on cross-client overlaps, not adjacent entries, and allocates columns', () => {
    const entries = [entry(1, 100, 500), entry(2, 200, 300, 2), entry(3, 300, 400), entry(4, 500, 600)]
    expect([...overlapIds(entries)].sort()).toEqual([1, 2, 3])
    const blocks = layoutBlocks(entries)
    expect(blocks.map(block => [block.entry.id, block.column, block.columns])).toEqual([
      [1, 0, 2], [2, 1, 2], [3, 1, 2], [4, 0, 1],
    ])
  })
})
