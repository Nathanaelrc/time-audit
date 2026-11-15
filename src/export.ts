import { save } from '@tauri-apps/plugin-dialog'
import { writeFile, writeTextFile } from '@tauri-apps/plugin-fs'
import * as XLSX from 'xlsx'
import type { Client, Language, Task, TimeEntry } from './types'
import { dateKey, hhmm, HOUR, splitDays, timeLabel } from './time'
import { translate } from './i18n'

export const HEADERS = ['Fecha', 'Día', 'Cliente', 'Tarea', 'Notas', 'Hora Inicio', 'Hora Fin',
  'Duración (HH:MM)', 'Duración Decimal (ej. 1.50)'] as const

export function exportRows(entries: TimeEntry[], clients: Client[], tasks: Task[], language: Language = 'es'): (string | number)[][] {
  return entries.flatMap(splitDays).sort((a, b) => a.start_ms - b.start_ms).map(entry => {
    const client = clients.find(c => c.id === entry.client_id)
    const task = tasks.find(t => t.id === entry.task_id)
    if (!client || !task) throw new Error(translate(language, 'El registro {id} no tiene un cliente o tarea válido.', { id: entry.id }))
    const sameDay = dateKey(entry.start_ms) === dateKey(entry.end_ms)
    return [
      dateKey(entry.start_ms),
      new Date(entry.start_ms).toLocaleDateString(language, { weekday: 'long' }),
      client.name, task.name, entry.notes, timeLabel(entry.start_ms, language),
      sameDay ? timeLabel(entry.end_ms, language) : '24:00:00',
      hhmm(entry.duration_ms), entry.duration_ms / HOUR,
    ]
  })
}

// CSV consumers interpret formula-like text; XLSX cells below remain typed strings.
function csvCell(value: string | number): string {
  const text = typeof value === 'string' && /^[\s]*[=+\-@\t\r]/.test(value) ? `'${value}` : String(value)
  return `"${text.replaceAll('"', '""')}"`
}

export function makeCsv(rows: (string | number)[][], language: Language = 'es'): string {
  return '\uFEFF' + [HEADERS.map(header => translate(language, header)), ...rows].map(row => row.map(csvCell).join(',')).join('\r\n') + '\r\n'
}

export function makeWorkbook(rows: (string | number)[][], language: Language = 'es'): XLSX.WorkBook {
  const sheet = XLSX.utils.aoa_to_sheet([HEADERS.map(header => translate(language, header)), ...rows])
  sheet['!cols'] = [12, 14, 24, 24, 40, 14, 14, 20, 30].map(wch => ({ wch }))
  sheet['!autofilter'] = { ref: `A1:I${rows.length + 1}` }
  for (let index = 0; index < rows.length; index++) {
    const cell = sheet[`I${index + 2}`]
    if (cell) cell.z = '0.00'
  }
  const book = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book, sheet, translate(language, 'Registros'))
  return book
}

export async function exportEntries(format: 'xlsx' | 'csv', entries: TimeEntry[], clients: Client[], tasks: Task[], language: Language = 'es'): Promise<string | null> {
  if (entries.length === 0) throw new Error(translate(language, 'No hay registros en el rango seleccionado.'))
  const rows = exportRows(entries, clients, tasks, language)
  const path = await save({
    title: translate(language, 'Guardar reporte'),
    defaultPath: `time-audit-${dateKey(Date.now())}.${format}`,
    filters: [{ name: format === 'xlsx' ? 'Excel' : 'CSV', extensions: [format] }],
  })
  if (path === null) return null
  if (!path.toLowerCase().endsWith(`.${format}`)) {
    throw new Error(translate(language, 'El nombre debe terminar en .{format}. Selecciona nuevamente el destino.', { format }))
  }
  if (format === 'csv') await writeTextFile(path, makeCsv(rows, language))
  else {
    const bytes: ArrayBuffer = XLSX.write(makeWorkbook(rows, language), { type: 'array', bookType: 'xlsx', compression: true })
    await writeFile(path, new Uint8Array(bytes))
  }
  return path
}
