import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync, mkdtempSync, rmSync, rmdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const migration = readFileSync(new URL('../src-tauri/migrations/001_initial.sql', import.meta.url), 'utf8')
let database: DatabaseSync
let folder: string
let path: string

function start() {
  database.prepare(`INSERT INTO timer_sessions(id,client_id,task_id,notes,status,started_at_ms,active_start_ms,transition_ms)
    VALUES('session',1,1,'Meeting','running',1000,1000,1000)`).run()
}

function transition(status: 'running' | 'paused' | 'completed', now: number) {
  database.prepare(`UPDATE timer_sessions SET status=?, transition_ms=?, active_start_ms=?,
    elapsed_ms=elapsed_ms + CASE WHEN status='running' THEN ?-active_start_ms ELSE 0 END WHERE id='session'`)
    .run(status, now, status === 'running' ? now : null, now)
}

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'time-audit-test-'))
  path = join(folder, 'test.db')
  database = new DatabaseSync(path)
  database.exec('PRAGMA foreign_keys=ON')
  database.exec(migration)
  database.exec("INSERT INTO clients(id,name,color,weekly_goal) VALUES(1,'Client A','#6366f1',20),(2,'Client B','#22c55e',10)")
  database.exec("INSERT INTO tasks(id,client_id,name) VALUES(1,1,'Meeting'),(2,2,'Support')")
})

afterEach(() => {
  database.close()
  rmSync(path)
  rmdirSync(folder)
})

describe('SQLite migration and atomic timer', () => {
  it('upgrades existing data and persists independent language and theme choices after reopening', () => {
    database.exec("UPDATE settings SET value='dark' WHERE key='theme'")
    start()
    database.exec(readFileSync(new URL('../src-tauri/migrations/002_language.sql', import.meta.url), 'utf8'))
    expect(database.prepare("SELECT value FROM settings WHERE key='language'").get()?.value).toBe('es')
    expect(database.prepare('SELECT status FROM timer_sessions').get()?.status).toBe('running')
    expect(database.prepare('SELECT COUNT(*) AS n FROM clients').get()?.n).toBe(2)
    database.exec("UPDATE settings SET value='en' WHERE key='language'")
    expect(database.prepare("SELECT value FROM settings WHERE key='theme'").get()?.value).toBe('dark')
    expect(() => database.exec("UPDATE settings SET value='fr' WHERE key='language'")).toThrow()
    database.close()
    database = new DatabaseSync(path)
    expect(database.prepare('SELECT key,value FROM settings ORDER BY key').all()).toEqual([
      { key: 'language', value: 'en' }, { key: 'theme', value: 'dark' },
    ])
    database.exec("UPDATE settings SET value='light' WHERE key='theme'")
    expect(database.prepare("SELECT value FROM settings WHERE key='language'").get()?.value).toBe('en')
  })

  it('enforces FK ownership, duration, HEX colors and positive goals', () => {
    expect(() => database.exec("INSERT INTO time_entries(client_id,task_id,start_ms,end_ms) VALUES(1,2,1000,2000)")).toThrow()
    expect(() => database.exec("INSERT INTO time_entries(client_id,task_id,start_ms,end_ms) VALUES(1,1,2000,1000)")).toThrow()
    expect(() => database.exec("UPDATE clients SET color='#xyzxyz' WHERE id=1")).toThrow()
    expect(() => database.exec('UPDATE clients SET weekly_goal=0 WHERE id=1')).toThrow()
    database.exec("INSERT INTO time_entries(client_id,task_id,start_ms,end_ms) VALUES(1,1,1000,123456)")
    expect(database.prepare('SELECT duration_ms FROM time_entries').get()?.duration_ms).toBe(122456)
  })

  it('persists running and paused state after reopening, then commits exact segments once', () => {
    start()
    database.close()
    database = new DatabaseSync(path)
    expect(database.prepare('SELECT active_start_ms FROM timer_sessions').get()?.active_start_ms).toBe(1000)
    transition('paused', 3123)
    expect(database.prepare('SELECT COUNT(*) AS n FROM time_entries').get()?.n).toBe(0)
    database.close()
    database = new DatabaseSync(path)
    expect(database.prepare('SELECT elapsed_ms FROM timer_sessions').get()?.elapsed_ms).toBe(2123)
    transition('running', 10_000)
    transition('completed', 12_456)
    expect(database.prepare('SELECT start_ms,end_ms,duration_ms FROM time_entries ORDER BY start_ms').all()).toEqual([
      { start_ms: 1000, end_ms: 3123, duration_ms: 2123 },
      { start_ms: 10_000, end_ms: 12_456, duration_ms: 2456 },
    ])
    expect(database.prepare('SELECT elapsed_ms FROM timer_sessions').get()?.elapsed_ms).toBe(4579)
    expect(() => transition('completed', 13_000)).toThrow()
    expect(database.prepare('SELECT COUNT(*) AS n FROM time_entries').get()?.n).toBe(2)
  })

  it('stops from paused state without charging the break', () => {
    start()
    transition('paused', 2000)
    transition('completed', 99_000)
    expect(database.prepare('SELECT SUM(duration_ms) AS total FROM time_entries').get()?.total).toBe(1000)
  })

  it('rolls back a failed stop, including segment creation', () => {
    start()
    database.exec("CREATE TRIGGER reject_export BEFORE INSERT ON time_entries BEGIN SELECT RAISE(ABORT,'Disk validation failure'); END")
    expect(() => transition('completed', 5000)).toThrow()
    expect(database.prepare('SELECT status,elapsed_ms FROM timer_sessions').get()).toEqual({ status: 'running', elapsed_ms: 0 })
    expect(database.prepare('SELECT COUNT(*) AS n FROM timer_segments').get()?.n).toBe(0)
    database.exec('DROP TRIGGER reject_export')
    transition('completed', 6000)
    expect(database.prepare('SELECT duration_ms FROM time_entries').get()?.duration_ms).toBe(5000)
  })

  it('prevents duplicate active sessions, backwards clocks and archiving active assignments', () => {
    start()
    expect(() => database.exec(`INSERT INTO timer_sessions(id,client_id,task_id,status,started_at_ms,active_start_ms,transition_ms)
      VALUES('second',1,1,'running',1000,1000,1000)`)).toThrow()
    expect(() => transition('paused', 900)).toThrow()
    expect(() => database.exec('UPDATE clients SET archived=1 WHERE id=1')).toThrow()
    expect(() => database.exec('UPDATE tasks SET archived=1 WHERE id=1')).toThrow()
    transition('completed', 2000)
    database.exec('UPDATE clients SET archived=1 WHERE id=1')
    expect(database.prepare('SELECT COUNT(*) AS n FROM time_entries').get()?.n).toBe(1)
    expect(() => start()).toThrow()
  })
})
