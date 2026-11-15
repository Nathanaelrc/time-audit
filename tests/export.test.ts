import { describe, expect, it } from 'vitest'
import * as XLSX from 'xlsx'
import { exportRows, HEADERS, makeCsv, makeWorkbook } from '../src/export'
import { HOUR } from '../src/time'
import type { Client, Task, TimeEntry } from '../src/types'

process.env.TZ = 'America/New_York'
const clients: Client[] = [{ id: 1, name: '=Client', color: '#6366f1', archived: 1, weekly_goal: null, monthly_goal: null }]
const tasks: Task[] = [{ id: 1, client_id: 1, name: 'Meeting', archived: 1 }]
const entry: TimeEntry = {
  id: 1, client_id: 1, task_id: 1, source: 'timer', notes: 'Quoted "notes",\nnext line',
  start_ms: new Date('2026-05-01T10:00:00-04:00').getTime(),
  end_ms: new Date('2026-05-01T11:30:00.123-04:00').getTime(), duration_ms: 1.5 * HOUR + 123,
}

describe('Native report serialization', () => {
  it('exports all nine columns, archived names, numeric decimals and exact elapsed time', () => {
    const rows = exportRows([entry], clients, tasks)
    expect(rows[0]).toHaveLength(9)
    expect(rows[0].slice(0, 5)).toEqual(['2026-05-01', 'viernes', '=Client', 'Meeting', entry.notes])
    expect(rows[0][7]).toBe('01:30')
    expect(rows[0][8]).toBe(entry.duration_ms / HOUR)
    const workbook = makeWorkbook(rows)
    const restored = XLSX.read(XLSX.write(workbook, { type: 'array', bookType: 'xlsx' }), { type: 'array' })
    expect(restored.Sheets.Registros.I2.t).toBe('n')
    expect(restored.Sheets.Registros.I2.v).toBeCloseTo(entry.duration_ms / HOUR, 12)
    expect(restored.Sheets.Registros.C2.t).toBe('s')
    expect(restored.Sheets.Registros.C2.f).toBeUndefined()
    expect(XLSX.utils.sheet_to_json(restored.Sheets.Registros, { header: 1 })[0]).toEqual(HEADERS)
  })

  it('splits cross-midnight records and preserves report sums', () => {
    const start_ms = new Date('2026-05-01T23:00:00-04:00').getTime()
    const end_ms = start_ms + 2.5 * HOUR
    const rows = exportRows([{ ...entry, start_ms, end_ms, duration_ms: end_ms - start_ms }], clients, tasks)
    expect(rows).toHaveLength(2)
    expect(rows[0][6]).toBe('24:00:00')
    expect(rows[1][0]).toBe('2026-05-02')
    expect(rows.reduce((total, row) => total + Number(row[8]), 0)).toBe(2.5)
  })

  it('writes UTF-8 CSV with BOM, escaping and formula-injection protection', () => {
    const csv = makeCsv(exportRows([entry], clients, tasks))
    expect(csv.startsWith('\uFEFF')).toBe(true)
    expect(csv).toContain('"\'=Client"')
    expect(csv).toContain('"Quoted ""notes"",\nnext line"')
    expect(csv).toContain('\r\n')
    expect(makeCsv([['  @SUM(A1)', '-not a number', 1.5]])).toContain('"\'  @SUM(A1)","\'-not a number","1.5"')
  })

  it('exports English headers and weekdays without translating client data or rounding durations', () => {
    const rows = exportRows([entry], clients, tasks, 'en')
    expect(rows[0].slice(0, 5)).toEqual(['2026-05-01', 'Friday', '=Client', 'Meeting', entry.notes])
    const book = makeWorkbook(rows, 'en')
    expect(XLSX.utils.sheet_to_json(book.Sheets.Entries, { header: 1 })[0]).toEqual([
      'Date', 'Day', 'Client', 'Task', 'Notes', 'Start Time', 'End Time', 'Duration (HH:MM)', 'Decimal Duration (e.g. 1.50)',
    ])
    expect(book.Sheets.Entries.I2.v).toBe(entry.duration_ms / HOUR)
    expect(makeCsv(rows, 'en')).toContain('"Date","Day","Client","Task","Notes","Start Time","End Time"')
  })
})
