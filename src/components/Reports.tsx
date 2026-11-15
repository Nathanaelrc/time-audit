import { useState } from 'react'
import { Download, Pencil } from 'lucide-react'
import type { Period, Range, Snapshot, TimeEntry } from '../types'
import { addDays, clipEntries, clock, dateKey, exactDuration, HOUR, overlapIds, parseLocal, periodRange, splitDays, timeLabel } from '../time'
import { exportEntries } from '../export'
import { Field } from './shared'
import type { Run } from './shared'
import { useI18n } from '../i18n'

export function Reports({ snapshot, clientId, anchor, run, busy, onEdit }: {
  snapshot: Snapshot; clientId: number | null; anchor: number; run: Run; busy: boolean
  onEdit: (entry: TimeEntry) => void
}) {
  const { t, locale, language, errorText } = useI18n()
  const [period, setPeriod] = useState<Period>('week')
  const [date, setDate] = useState(dateKey(anchor))
  const [from, setFrom] = useState(dateKey(anchor))
  const [to, setTo] = useState(dateKey(anchor))
  const [exported, setExported] = useState('')
  const filters = <div className="toolbar panel">
    <Field label={t('Período')}><select value={period} onChange={e => {
      const value = e.target.value
      if (value === 'day' || value === 'week' || value === 'month' || value === 'custom') setPeriod(value)
    }}><option value="day">{t('Día')}</option><option value="week">{t('Semana')}</option><option value="month">{t('Mes')}</option><option value="custom">{t('Rango personalizado')}</option></select></Field>
    {period === 'custom' ? <div className="flex gap-3"><Field label={t('Desde')}><input type="date" required value={from} onChange={e => { if (e.target.value) setFrom(e.target.value) }} /></Field>
      <Field label={t('Hasta (inclusive)')}><input type="date" required min={from} value={to} onChange={e => { if (e.target.value) setTo(e.target.value) }} /></Field></div>
      : <Field label={t('Fecha de referencia')}><input type="date" required value={date} onChange={e => { if (e.target.value) setDate(e.target.value) }} /></Field>}
  </div>
  let range: Range
  try {
    range = period === 'custom'
      ? { start: parseLocal(`${from}T00:00`), end: addDays(parseLocal(`${to}T00:00`), 1) }
      : periodRange(period, parseLocal(`${date}T12:00`))
    if (range.end <= range.start) throw new Error('La fecha final debe ser igual o posterior a la inicial.')
  } catch (error) {
    return <section><h1 className="mb-5">{t('Reportes de horas')}</h1>{filters}<div className="panel p-5">
      <p className="error" role="alert">{errorText(error)}</p>
      <button onClick={() => { setFrom(dateKey(anchor)); setTo(dateKey(anchor)); setDate(dateKey(anchor)) }}>{t('Restablecer fechas')}</button>
    </div></section>
  }
  const entries = clipEntries(snapshot.entries, range, clientId)
  const total = entries.reduce((sum, e) => sum + e.duration_ms, 0)
  const conflicts = overlapIds(snapshot.entries)
  const rows = entries.flatMap(splitDays)
  const clients = snapshot.clients.filter(c => (clientId === null || c.id === clientId) && (!c.archived || entries.some(e => e.client_id === c.id)))
  return <section>
    <header className="section-heading"><div><h1>{t('Reportes de horas')}</h1><p className="muted">{t('Horas registradas por período y cliente.')}</p></div>
      <div className="flex gap-2">{(['xlsx', 'csv'] as const).map(format => <button key={format} disabled={busy || !entries.length}
        onClick={() => void run(async () => {
          setExported('')
          const path = await exportEntries(format, entries, snapshot.clients, snapshot.tasks, language)
          if (path) setExported(path)
        })}><Download size={17} />{format === 'xlsx' ? 'Excel (.xlsx)' : 'CSV'}</button>)}</div>
    </header>
    {filters}
    <p className="muted text-sm">{dateKey(range.start)} → {dateKey(addDays(range.end, -1))}</p>
    {exported && <p className="success my-3" role="status">{t('Reporte guardado en {path}', { path: exported })}</p>}
    <div className="metric-grid my-5">
      <div className="panel metric"><span>{t('Horas registradas')}</span><strong>{exactDuration(total)}</strong><small>{(total / HOUR).toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {t('horas decimales')}</small></div>
      <div className="panel metric"><span>{t('Registros en el rango')}</span><strong>{entries.length}</strong><small>{t('Pausas excluidas')}</small></div>
      <div className="panel metric"><span>{t('Clientes con registros')}</span><strong>{new Set(entries.map(e => e.client_id)).size}</strong><small>{t('En el período seleccionado')}</small></div>
    </div>
    <div className="panel p-5"><h2>{t('Cumplimiento por cliente')}</h2>
      {!clients.length && <p className="muted mt-3">{t('No hay clientes para este filtro.')}</p>}
      {clients.map(client => {
        const worked = entries.filter(e => e.client_id === client.id).reduce((sum, e) => sum + e.duration_ms, 0)
        const goal = period === 'week' ? client.weekly_goal : period === 'month' ? client.monthly_goal : null
        const percent = goal ? worked / HOUR / goal * 100 : null
        return <div key={client.id} className="compliance-row">
          <div className="flex justify-between gap-3"><strong className="flex items-center gap-2"><span className="color-dot" style={{ background: client.color }} />{client.name}</strong>
            <span>{exactDuration(worked)}{goal ? ` / ${goal.toLocaleString(locale)} h` : ''}</span></div>
          {goal && percent !== null ? <>
            <div className="progress-track" role="progressbar" aria-label={t('Cumplimiento de {name}', { name: client.name })} aria-valuenow={Math.min(100, percent)} aria-valuemin={0} aria-valuemax={100}>
              <div style={{ width: `${Math.min(100, percent)}%`, background: client.color }} /></div>
            <p className="muted text-sm">{t('{percent}% cumplido · {remaining} restantes{extra}', {
              percent: percent.toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }),
              remaining: clock(Math.max(0, goal * HOUR - worked)),
              extra: worked > goal * HOUR ? t(' · {time} extra', { time: clock(worked - goal * HOUR) }) : '',
            })}</p>
          </> : <p className="muted text-sm">{t(period === 'day' || period === 'custom' ? 'Las metas se comparan en semanas o meses completos, sin prorrateos arbitrarios.' : 'Sin meta definida para este período.')}</p>}
        </div>
      })}
    </div>
    <div className="panel table-wrap mt-5"><table>
      <thead><tr><th>{t('Fecha')}</th><th>{t('Cliente / Tarea')}</th><th>{t('Inicio → Fin')}</th><th>{t('Duración exacta')}</th><th>{t('Observaciones')}</th><th>{t('Editar')}</th></tr></thead>
      <tbody>{rows.map(entry => {
        const original = snapshot.entries.find(e => e.id === entry.id)
        return <tr key={`${entry.id}-${entry.start_ms}`}>
          <td>{dateKey(entry.start_ms)}{conflicts.has(entry.id) && <span className="warning" title={t('Solapamiento')}> ⚠</span>}</td>
          <td><strong>{snapshot.clients.find(c => c.id === entry.client_id)?.name}</strong><br /><small className="muted">{snapshot.tasks.find(t => t.id === entry.task_id)?.name}</small></td>
          <td className="whitespace-nowrap">{timeLabel(entry.start_ms, locale)} → {dateKey(entry.start_ms) !== dateKey(entry.end_ms) ? '24:00:00' : timeLabel(entry.end_ms, locale)}</td>
          <td>{exactDuration(entry.duration_ms)}<br /><small className="muted">{(entry.duration_ms / HOUR).toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} h</small></td>
          <td className="notes-cell">{entry.notes}</td>
          <td><button className="icon-button" aria-label={t('Editar registro {id}', { id: entry.id })} disabled={busy} onClick={() => { if (original) onEdit(original) }}><Pencil size={16} /></button></td>
        </tr>
      })}</tbody>
    </table>{!rows.length && <p className="empty muted">{t('No hay registros en este período.')}</p>}</div>
    <p className="muted text-sm mt-3">{t('Los intervalos se recortan al rango y se dividen por día al exportar. HH:MM omite segundos; la columna decimal conserva la duración completa (Excel muestra 2 decimales). Los solapamientos se suman, no se deduplican.')}</p>
  </section>
}
