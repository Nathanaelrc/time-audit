export interface Client {
  id: number
  name: string
  color: string
  weekly_goal: number | null
  monthly_goal: number | null
  archived: number
}

export interface Task {
  id: number
  client_id: number
  name: string
  archived: number
}

export interface TimeEntry {
  id: number
  client_id: number
  task_id: number
  notes: string
  start_ms: number
  end_ms: number
  duration_ms: number
  source: 'manual' | 'timer'
}

export interface TimerSession {
  id: string
  client_id: number
  task_id: number
  notes: string
  status: 'running' | 'paused'
  started_at_ms: number
  active_start_ms: number | null
  transition_ms: number
  elapsed_ms: number
}

export type Language = 'en' | 'es'

export interface Snapshot {
  language: Language
  theme: 'light' | 'dark' | 'system'
  clients: Client[]
  tasks: Task[]
  entries: TimeEntry[]
  timer: TimerSession | null
}

export type Period = 'day' | 'week' | 'month' | 'custom'
export interface Range { start: number; end: number }
export type EntryInput = Pick<TimeEntry, 'client_id' | 'task_id' | 'notes' | 'start_ms' | 'end_ms'>
export type ClientInput = Omit<Client, 'id' | 'archived'>
