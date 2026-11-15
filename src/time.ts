import type { Period, Range, TimeEntry, TimerSession } from './types'

export const HOUR = 3_600_000
export const MINUTE = 60_000
const pad = (n: number, digits = 2) => String(n).padStart(digits, '0')

export function dateKey(value: number | Date): string {
  const date = new Date(value)
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

export function localInput(value: number): string {
  const date = new Date(value)
  return `${dateKey(date)}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}.${pad(date.getMilliseconds(), 3)}`
}

export function parseLocal(value: string): number {
  const date = new Date(value)
  if (!Number.isFinite(date.getTime()) || localInput(date.getTime()) !== localInputNormalized(value)) {
    throw new Error('Fecha u hora inválida (puede no existir por el cambio de horario de verano).')
  }
  return date.getTime()
}

function localInputNormalized(value: string): string {
  const match = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?$/.exec(value)
  return match ? `${match[1]}:${match[2] ?? '00'}.${(match[3] ?? '').padEnd(3, '0')}` : value
}

export function resolveLocalMinute(date: string, time: string, original?: number): number {
  const value = `${date}T${time}`
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) {
    throw new Error('Complete la fecha y el horario.')
  }
  if (original !== undefined && value === localInput(original).slice(0, 16)) return original
  return parseLocal(value)
}

export function durationFromParts(hours: string, minutes: string): number {
  if (!/^\d+$/.test(hours || '0') || !/^\d+$/.test(minutes || '0') || Number(minutes || '0') >= 60) {
    throw new Error('Ingrese horas enteras y minutos entre 0 y 59.')
  }
  return parseDuration(`${hours || '0'}h ${minutes || '0'}m`)
}

export function dayStart(value: number): number {
  const date = new Date(value)
  date.setHours(0, 0, 0, 0)
  return date.getTime()
}

export function addDays(value: number, count: number): number {
  const date = new Date(value)
  date.setDate(date.getDate() + count)
  return date.getTime()
}

export function weekStart(value: number): number {
  const date = new Date(dayStart(value))
  return addDays(date.getTime(), -((date.getDay() + 6) % 7))
}

export function periodRange(period: Exclude<Period, 'custom'>, anchor: number): Range {
  if (period === 'day') return { start: dayStart(anchor), end: addDays(dayStart(anchor), 1) }
  if (period === 'week') return { start: weekStart(anchor), end: addDays(weekStart(anchor), 7) }
  const date = new Date(anchor)
  return {
    start: new Date(date.getFullYear(), date.getMonth(), 1).getTime(),
    end: new Date(date.getFullYear(), date.getMonth() + 1, 1).getTime(),
  }
}

export function parseDuration(value: string): number {
  const text = value.trim().toLowerCase()
  const colon = /^(\d+):([0-5]\d)$/.exec(text)
  const units = /^(?:(\d+)\s*h)?\s*(?:(\d+)\s*m)?$/.exec(text)
  let minutes: number
  if (colon) minutes = Number(colon[1]) * 60 + Number(colon[2])
  else if (units && (units[1] || units[2])) minutes = Number(units[1] ?? 0) * 60 + Number(units[2] ?? 0)
  else throw new Error('Usa una duración como 1h 45m, 45m o 01:45.')
  const result = minutes * MINUTE
  if (!Number.isSafeInteger(result) || result <= 0) throw new Error('La duración debe ser positiva y válida.')
  return result
}

export function validateInterval(start: number, end: number): void {
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start <= 0 || end <= start
    || !Number.isFinite(new Date(end).getTime())) {
    throw new Error('El fin debe ser posterior al inicio. Si el registro continúa al día siguiente, indique la fecha de fin.')
  }
}

export function hhmm(ms: number): string {
  const minutes = Math.floor(ms / MINUTE)
  return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`
}

export function clock(ms: number): string {
  return `${hhmm(ms)}:${pad(Math.floor(ms / 1000) % 60)}`
}

export function exactDuration(ms: number): string {
  const fraction = ms % 1000
  return fraction ? `${clock(ms)}.${pad(fraction, 3)}` : clock(ms)
}

export const timeLabel = (ms: number, locale = 'es') => new Date(ms).toLocaleTimeString(locale, {
  hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
})

export function timerElapsed(timer: TimerSession, now: number): number {
  if (timer.active_start_ms !== null && now < timer.active_start_ms) {
    throw new Error('El reloj del sistema retrocedió. Corrígelo antes de continuar el temporizador.')
  }
  return timer.elapsed_ms + (timer.active_start_ms === null ? 0 : now - timer.active_start_ms)
}

export function overlaps(a: Range, b: Range): boolean {
  return a.start < b.end && b.start < a.end
}

export function overlapIds(entries: TimeEntry[]): Set<number> {
  const result = new Set<number>()
  const sorted = [...entries].sort((a, b) => a.start_ms - b.start_ms)
  for (let i = 0; i < sorted.length; i++) {
    for (let j = i + 1; j < sorted.length && sorted[j].start_ms < sorted[i].end_ms; j++) {
      result.add(sorted[i].id)
      result.add(sorted[j].id)
    }
  }
  return result
}

export function clipEntries(entries: TimeEntry[], range: Range, clientId: number | null): TimeEntry[] {
  return entries.filter(e => (clientId === null || e.client_id === clientId)
    && overlaps({ start: e.start_ms, end: e.end_ms }, range)).map(e => {
      const start_ms = Math.max(e.start_ms, range.start)
      const end_ms = Math.min(e.end_ms, range.end)
      return { ...e, start_ms, end_ms, duration_ms: end_ms - start_ms }
    })
}

export function splitDays(entry: TimeEntry): TimeEntry[] {
  const parts: TimeEntry[] = []
  for (let start = entry.start_ms; start < entry.end_ms;) {
    const end = Math.min(entry.end_ms, addDays(dayStart(start), 1))
    parts.push({ ...entry, start_ms: start, end_ms: end, duration_ms: end - start })
    start = end
  }
  return parts
}

export interface CalendarBlock {
  entry: TimeEntry
  column: number
  columns: number
}

export function layoutBlocks(entries: TimeEntry[]): CalendarBlock[] {
  const sorted = [...entries].sort((a, b) => a.start_ms - b.start_ms || b.end_ms - a.end_ms)
  const result: CalendarBlock[] = []
  let group: CalendarBlock[] = []
  let ends: number[] = []
  let groupEnd = 0
  const flush = () => {
    for (const block of group) block.columns = ends.length
    result.push(...group)
    group = []
    ends = []
  }
  for (const entry of sorted) {
    if (entry.start_ms >= groupEnd) flush()
    let column = ends.findIndex(end => end <= entry.start_ms)
    if (column === -1) column = ends.length
    ends[column] = entry.end_ms
    groupEnd = Math.max(groupEnd, entry.end_ms)
    group.push({ entry, column, columns: 1 })
  }
  flush()
  return result
}
