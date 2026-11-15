import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react'
import type { Snapshot, TimeEntry } from '../types'
import { addDays, clipEntries, dateKey, dayStart, HOUR, layoutBlocks, overlapIds, timeLabel, weekStart } from '../time'
import { useI18n } from '../i18n'

const HEIGHT = 64
const minutesOfDay = (ms: number) => {
  const date = new Date(ms)
  return date.getHours() * 60 + date.getMinutes() + date.getSeconds() / 60 + date.getMilliseconds() / 60_000
}

export function Calendar({ snapshot, anchor, now, onAnchor, clientId, onCreate, onEdit }: {
  snapshot: Snapshot; anchor: number; now: number; onAnchor: (value: number) => void; clientId: number | null
  onCreate: (start: number) => void; onEdit: (entry: TimeEntry) => void
}) {
  const { t, locale } = useI18n()
  const [mode, setMode] = useState<'week' | 'day'>('week')
  const scroll = useRef<HTMLDivElement>(null)
  useEffect(() => { if (scroll.current) scroll.current.scrollTop = 8 * HEIGHT }, [mode])
  const start = mode === 'week' ? weekStart(anchor) : dayStart(anchor)
  const days = Array.from({ length: mode === 'week' ? 7 : 1 }, (_, index) => addDays(start, index))
  const conflicts = overlapIds(snapshot.entries)
  return <section>
    <header className="section-heading">
      <div><h1>{t('Calendario')}</h1><p className="muted">{new Date(start).toLocaleDateString(locale, { month: 'long', year: 'numeric' })}</p></div>
      <button className="primary" onClick={() => onCreate(Date.now())}><Plus size={18} />{t('Registrar horas')}</button>
    </header>
    <div className="toolbar panel">
      <div className="flex items-center gap-2">
        <button className="icon-button" aria-label={t('Anterior')} onClick={() => onAnchor(addDays(anchor, mode === 'week' ? -7 : -1))}><ChevronLeft size={18} /></button>
        <button onClick={() => onAnchor(Date.now())}>{t('Hoy')}</button>
        <button className="icon-button" aria-label={t('Siguiente')} onClick={() => onAnchor(addDays(anchor, mode === 'week' ? 7 : 1))}><ChevronRight size={18} /></button>
        <input aria-label={t('Fecha del calendario')} type="date" value={dateKey(anchor)} onChange={e => {
          if (e.target.value) onAnchor(new Date(`${e.target.value}T12:00:00`).getTime())
        }} />
      </div>
      <div className="flex gap-2"><button className={mode === 'day' ? 'selected' : ''} onClick={() => setMode('day')}>{t('Día')}</button>
        <button className={mode === 'week' ? 'selected' : ''} onClick={() => setMode('week')}>{t('Semana')}</button></div>
    </div>
    <div className="calendar panel">
      <div className="calendar-head" style={{ gridTemplateColumns: `60px repeat(${days.length}, minmax(0, 1fr))` }}>
        <div className="muted text-xs">{t('Hora')}</div>
        {days.map(day => <div key={day} className={dateKey(day) === dateKey(now) ? 'today' : ''}>
          <span>{new Date(day).toLocaleDateString(locale, { weekday: 'short' })}</span><strong>{new Date(day).getDate()}</strong>
        </div>)}
      </div>
      <div ref={scroll} className="calendar-scroll">
        <div className="calendar-grid" style={{ gridTemplateColumns: `60px repeat(${days.length}, minmax(0, 1fr))` }}>
          <div className="hours" style={{ height: 24 * HEIGHT }}>
            {Array.from({ length: 24 }, (_, hour) => <div key={hour} style={{ height: HEIGHT }}>{String(hour).padStart(2, '0')}:00</div>)}
          </div>
          {days.map(day => {
            const entries = clipEntries(snapshot.entries, { start: day, end: addDays(day, 1) }, clientId)
            const blocks = layoutBlocks(entries)
            return <div className="day-column" key={day} style={{ height: HEIGHT * 24 }}>
              {Array.from({ length: 48 }, (_, half) => <button className="time-slot" key={half}
                style={{ top: half * HEIGHT / 2, height: HEIGHT / 2 }}
                aria-label={t('Registrar {date} a las {time}', { date: dateKey(day), time: `${Math.floor(half / 2)}:${half % 2 ? '30' : '00'}` })}
                onClick={() => {
                  const date = new Date(day)
                  date.setHours(Math.floor(half / 2), half % 2 ? 30 : 0)
                  onCreate(date.getTime())
                }} />)}
              {blocks.map(({ entry, column, columns }) => {
                const client = snapshot.clients.find(c => c.id === entry.client_id)
                const task = snapshot.tasks.find(t => t.id === entry.task_id)
                const top = minutesOfDay(entry.start_ms) * HEIGHT / 60
                const end = entry.end_ms === addDays(day, 1) ? 24 * HEIGHT : minutesOfDay(entry.end_ms) * HEIGHT / 60
                const conflict = conflicts.has(entry.id)
                return <button key={entry.id} className={`calendar-block ${conflict ? 'conflict' : ''}`} style={{
                  top, height: Math.max(20, end - top), left: `calc(${column / columns * 100}% + 3px)`,
                  width: `calc(${100 / columns}% - 6px)`, borderLeftColor: client?.color,
                }} onClick={() => {
                  const original = snapshot.entries.find(e => e.id === entry.id)
                  if (original) onEdit(original)
                }} title={`${client?.name} · ${task?.name}\n${timeLabel(entry.start_ms, locale)} - ${entry.end_ms === addDays(day, 1) ? '24:00:00' : timeLabel(entry.end_ms, locale)}\n${entry.notes}${conflict ? `\n⚠ ${t('Solapamiento')}` : ''}`}>
                  <strong>{client?.name}</strong><span>{task?.name}</span>
                  <small>{timeLabel(entry.start_ms, locale).slice(0, 5)} · {(entry.duration_ms / HOUR).toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} h{conflict ? ' ⚠' : ''}</small>
                </button>
              })}
              {dayStart(now) === day && <div className="now-line" style={{ top: minutesOfDay(now) * HEIGHT / 60 }} />}
            </div>
          })}
        </div>
      </div>
    </div>
    <p className="muted text-sm mt-3">{t('Borde rojo: horarios superpuestos. El cronómetro guarda los bloques al finalizar.')}</p>
  </section>
}
