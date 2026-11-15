import { isTauri } from '@tauri-apps/api/core'
import Database from '@tauri-apps/plugin-sql'
import type { Client, ClientInput, EntryInput, Snapshot, Task, TimeEntry, TimerSession } from './types'
import { validateInterval } from './time'
import { isLanguage } from './i18n'

let connection: Promise<Database> | undefined

function db(): Promise<Database> {
  if (!isTauri()) throw new Error('Esta aplicación requiere Tauri. Iníciala con npm run tauri dev; el navegador no tiene acceso a SQLite ni al diálogo nativo.')
  connection ??= Database.load('sqlite:time-audit.db').catch(error => {
    connection = undefined
    throw error
  })
  return connection
}

async function change(sql: string, values: unknown[]): Promise<void> {
  const result = await (await db()).execute(sql, values)
  if (result.rowsAffected !== 1) throw new Error('El registro cambió o ya no existe. Recarga antes de reintentar.')
}

export async function loadSnapshot(): Promise<Snapshot> {
  const database = await db()
  const [clients, tasks, entries, timers, settings] = await Promise.all([
    database.select<Client[]>('SELECT * FROM clients ORDER BY archived, name COLLATE NOCASE'),
    database.select<Task[]>('SELECT * FROM tasks ORDER BY archived, name COLLATE NOCASE'),
    database.select<TimeEntry[]>('SELECT * FROM time_entries ORDER BY start_ms DESC'),
    database.select<TimerSession[]>("SELECT * FROM timer_sessions WHERE status != 'completed'"),
    database.select<{ key: string; value: string }[]>("SELECT key,value FROM settings WHERE key IN ('theme','language')"),
  ])
  const theme = settings.find(setting => setting.key === 'theme')?.value
  if (theme !== 'light' && theme !== 'dark' && theme !== 'system') throw new Error('La configuración de tema en SQLite no es válida.')
  const language = settings.find(setting => setting.key === 'language')?.value
  if (language === undefined || !isLanguage(language)) throw new Error('La configuración de idioma en SQLite no es válida.')
  return { clients, tasks, entries, timer: timers[0] ?? null, theme, language }
}

export async function saveTheme(theme: string): Promise<void> {
  if (theme !== 'light' && theme !== 'dark') throw new Error('Seleccione un tema claro u oscuro.')
  await change("UPDATE settings SET value=$1 WHERE key='theme'", [theme])
}

export async function saveLanguage(language: string): Promise<void> {
  if (!isLanguage(language)) throw new Error('Seleccione inglés o español.')
  await change("UPDATE settings SET value=$1 WHERE key='language'", [language])
}

export async function saveClient(input: ClientInput, id?: number): Promise<void> {
  if (!input.name.trim() || !/^#[0-9a-f]{6}$/i.test(input.color)) throw new Error('Indica un nombre y un color HEX válido.')
  for (const goal of [input.weekly_goal, input.monthly_goal]) {
    if (goal !== null && (!Number.isFinite(goal) || goal <= 0)) throw new Error('Las metas deben ser números positivos o quedar vacías.')
  }
  const values = [input.name.trim(), input.color, input.weekly_goal, input.monthly_goal]
  if (id === undefined) await change('INSERT INTO clients(name,color,weekly_goal,monthly_goal) VALUES($1,$2,$3,$4)', values)
  else await change('UPDATE clients SET name=$1,color=$2,weekly_goal=$3,monthly_goal=$4 WHERE id=$5', [...values, id])
}

export async function archiveClient(id: number, archived: boolean): Promise<void> {
  await change('UPDATE clients SET archived=$1 WHERE id=$2', [Number(archived), id])
}

export async function saveTask(clientId: number, name: string, id?: number): Promise<void> {
  if (!name.trim()) throw new Error('La tarea necesita un nombre.')
  if (id === undefined) await change('INSERT INTO tasks(client_id,name) VALUES($1,$2)', [clientId, name.trim()])
  else await change('UPDATE tasks SET name=$1 WHERE id=$2 AND client_id=$3', [name.trim(), id, clientId])
}

export async function archiveTask(id: number, archived: boolean): Promise<void> {
  await change('UPDATE tasks SET archived=$1 WHERE id=$2', [Number(archived), id])
}

export async function saveEntry(input: EntryInput, id?: number): Promise<void> {
  validateInterval(input.start_ms, input.end_ms)
  if (!input.client_id || !input.task_id) throw new Error('Selecciona cliente y tarea.')
  const values = [input.client_id, input.task_id, input.notes, input.start_ms, input.end_ms]
  if (id === undefined) await change('INSERT INTO time_entries(client_id,task_id,notes,start_ms,end_ms) VALUES($1,$2,$3,$4,$5)', values)
  else await change("UPDATE time_entries SET client_id=$1,task_id=$2,notes=$3,start_ms=$4,end_ms=$5,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=$6", [...values, id])
}

export async function deleteEntry(id: number): Promise<void> {
  await change('DELETE FROM time_entries WHERE id=$1', [id])
}

export async function startTimer(clientId: number, taskId: number, notes: string): Promise<void> {
  const now = Date.now()
  await change("INSERT INTO timer_sessions(id,client_id,task_id,notes,status,started_at_ms,active_start_ms,transition_ms) VALUES($1,$2,$3,$4,'running',$5,$5,$5)",
    [crypto.randomUUID(), clientId, taskId, notes, now])
}

export async function transitionTimer(timer: TimerSession, status: 'running' | 'paused' | 'completed'): Promise<void> {
  const now = Date.now()
  if (now < timer.transition_ms) throw new Error('El reloj del sistema retrocedió. Corrígelo antes de continuar.')
  await change(`UPDATE timer_sessions SET status=$1,transition_ms=$2,active_start_ms=$3,
    elapsed_ms=elapsed_ms + CASE WHEN status='running' THEN $2-active_start_ms ELSE 0 END
    WHERE id=$4 AND status=$5 AND transition_ms=$6`,
    [status, now, status === 'running' ? now : null, timer.id, timer.status, timer.transition_ms])
}
