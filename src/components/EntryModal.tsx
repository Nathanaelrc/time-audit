import { useState } from 'react'
import { confirm } from '@tauri-apps/plugin-dialog'
import { Trash2 } from 'lucide-react'
import type { Range, Snapshot, TimeEntry } from '../types'
import { deleteEntry, saveEntry } from '../db'
import { addDays, dateKey, durationFromParts, exactDuration, HOUR, localInput, MINUTE, overlaps, resolveLocalMinute, validateInterval } from '../time'
import { Assignment, Field, Modal } from './shared'
import type { Run } from './shared'
import { useI18n } from '../i18n'

const message = (error: unknown) => error instanceof Error ? error.message : String(error)

export function EntryModal({ snapshot, entry, start, preferredClientId, onClose, onManage, run, busy }: {
  snapshot: Snapshot; entry?: TimeEntry; start: number; preferredClientId?: number
  onClose: () => void; onManage: () => void; run: Run; busy: boolean
}) {
  const { t, locale, errorText } = useI18n()
  const first = snapshot.clients.find(c => c.id === preferredClientId && !c.archived)?.id
    ?? snapshot.clients.find(c => !c.archived)?.id ?? 0
  const initialStart = entry?.start_ms ?? Math.floor(start / MINUTE) * MINUTE
  const initialEnd = entry?.end_ms ?? initialStart + HOUR
  const [clientId, setClientId] = useState(entry?.client_id ?? first)
  const [taskId, setTaskId] = useState(entry?.task_id ?? snapshot.tasks.find(t => t.client_id === first && !t.archived)?.id ?? 0)
  const [fromDate, setFromDate] = useState(dateKey(initialStart))
  const [fromTime, setFromTime] = useState(localInput(initialStart).slice(11, 16))
  const [toDate, setToDate] = useState(dateKey(initialEnd))
  const [toTime, setToTime] = useState(localInput(initialEnd).slice(11, 16))
  const [startReference, setStartReference] = useState<number | undefined>(entry?.start_ms)
  const [endReference, setEndReference] = useState<number | undefined>(entry?.end_ms)
  const [anotherDay, setAnotherDay] = useState(dateKey(initialStart) !== dateKey(initialEnd))
  const [mode, setMode] = useState<'end' | 'duration'>('end')
  const [hours, setHours] = useState('1')
  const [minutes, setMinutes] = useState('0')
  const [durationReference, setDurationReference] = useState<number | undefined>()
  const [notes, setNotes] = useState(entry?.notes ?? '')
  const [formError, setFormError] = useState('')
  let startValue: number | undefined
  let preview: Range | undefined
  let scheduleError = ''
  try {
    startValue = resolveLocalMinute(fromDate, fromTime, startReference)
    const end = mode === 'end'
      ? resolveLocalMinute(anotherDay ? toDate : fromDate, toTime, endReference)
      : startValue + (durationReference ?? durationFromParts(hours, minutes))
    validateInterval(startValue, end)
    preview = { start: startValue, end }
  } catch (error) {
    scheduleError = message(error)
  }
  const interval = preview
  const conflicts = interval ? snapshot.entries.filter(e => e.id !== entry?.id && overlaps(
    { start: e.start_ms, end: e.end_ms }, interval,
  )) : []
  const changeMode = (next: 'end' | 'duration') => {
    if (next === 'duration') {
      setDurationReference(preview ? preview.end - preview.start : undefined)
      if (preview) {
        setHours(String(Math.floor((preview.end - preview.start) / HOUR)))
        setMinutes(String(Math.floor((preview.end - preview.start) / MINUTE) % 60))
      }
    } else if (preview && next === 'end') {
      setToDate(dateKey(preview.end))
      setToTime(localInput(preview.end).slice(11, 16))
      setAnotherDay(dateKey(preview.end) !== fromDate)
      setEndReference(preview.end)
    }
    setMode(next)
    setFormError('')
  }
  const submit = async () => {
    setFormError('')
    if (!preview) {
      setFormError(scheduleError || 'Complete un horario válido.')
      return
    }
    const range = preview
    await run(async () => {
      try {
        if (conflicts.length && !await confirm(t('El horario coincide con {count} registro(s). Las duraciones se sumarán por separado. ¿Guardar el registro?', { count: conflicts.length }),
          { title: t('Coincidencia de horarios'), kind: 'warning', okLabel: t('Guardar registro'), cancelLabel: t('Cancelar') })) return
        await saveEntry({ client_id: clientId, task_id: taskId, notes, start_ms: range.start, end_ms: range.end }, entry?.id)
        onClose()
      } catch (error) {
        setFormError(message(error))
        throw error
      }
    })
  }
  return <Modal title={t(entry ? 'Editar registro de horas' : 'Registrar horas')} onClose={onClose} busy={busy}>
    <form onSubmit={e => { e.preventDefault(); void submit() }}>
      <p className="muted text-xs mb-3">{t('Los campos con * son obligatorios.')}</p>
      <fieldset disabled={busy} className="entry-section">
        <legend>{t('Cliente y tarea')}</legend>
        <div className="form-grid"><Assignment clients={snapshot.clients} tasks={snapshot.tasks} clientId={clientId} taskId={taskId}
          onClient={setClientId} onTask={setTaskId} historical={Boolean(entry)} disabled={busy} /></div>
        {(!clientId || !taskId) && <div className="form-notice">
          <p>{t(!clientId
            ? snapshot.clients.some(c => !c.archived) ? 'Seleccione un cliente.' : 'No hay clientes activos.'
            : snapshot.tasks.some(t => t.client_id === clientId && !t.archived)
              ? 'Seleccione una tarea.' : 'El cliente seleccionado no tiene tareas activas.')}</p>
          <button type="button" onClick={onManage}>{t('Gestionar clientes y tareas')}</button>
        </div>}
      </fieldset>
      <fieldset disabled={busy} className="entry-section">
        <legend>{t('Fecha y horario')}</legend>
        <div className="form-grid">
          <Field label={t('Fecha')} required><input type="date" required value={fromDate} onChange={e => {
            setFromDate(e.target.value)
            if (!anotherDay) setToDate(e.target.value)
            setStartReference(undefined)
          }} /></Field>
          <fieldset className="entry-method"><legend>{t('Forma de ingreso')}</legend>
            <label><input type="radio" name="entry-mode" checked={mode === 'end'} onChange={() => changeMode('end')} />{t('Inicio y fin')}</label>
            <label><input type="radio" name="entry-mode" checked={mode === 'duration'} onChange={() => changeMode('duration')} />{t('Duración')}</label>
          </fieldset>
          <Field label={t('Hora de inicio')} required><input type="time" step="60" required value={fromTime} onChange={e => {
            setFromTime(e.target.value)
            setStartReference(undefined)
          }} /></Field>
          {mode === 'end' ? <Field label={t('Hora de fin')} required><input type="time" step="60" required value={toTime} onChange={e => {
            setToTime(e.target.value)
            setEndReference(undefined)
          }} /></Field> : <div className="duration-inputs">
            <Field label={t('Horas')}><input type="number" min="0" step="1" value={hours} onChange={e => {
              setHours(e.target.value)
              setDurationReference(undefined)
            }} /></Field>
            <Field label={t('Minutos')}><input type="number" min="0" max="59" step="1" value={minutes} onChange={e => {
              setMinutes(e.target.value)
              setDurationReference(undefined)
            }} /></Field>
          </div>}
          {mode === 'end' && <label className="entry-other-day"><input type="checkbox" checked={anotherDay} onChange={e => {
            setAnotherDay(e.target.checked)
            setEndReference(undefined)
            if (e.target.checked && startValue !== undefined && toDate <= fromDate) setToDate(dateKey(addDays(startValue, 1)))
          }} />{t('Finaliza otro día')}</label>}
          {mode === 'end' && anotherDay && <Field label={t('Fecha de fin')} required><input type="date" min={fromDate} required value={toDate} onChange={e => {
            setToDate(e.target.value)
            setEndReference(undefined)
          }} /></Field>}
        </div>
      </fieldset>
      <Field label={t('Observaciones (opcional)')}><textarea value={notes} onChange={e => setNotes(e.target.value)} rows={2}
        disabled={busy} placeholder={t('Descripción del trabajo realizado')} /></Field>
      <div className="entry-summary" role="status" aria-live="polite">
        <span>{t('Duración calculada')}</span><strong>{preview ? exactDuration(preview.end - preview.start) : '—'}</strong>
        {preview && <small>{((preview.end - preview.start) / HOUR).toLocaleString(locale, { maximumFractionDigits: 2 })} h</small>}
      </div>
      {scheduleError && <p className="error text-sm mt-3" role="alert">{errorText(scheduleError)}</p>}
      {conflicts.length > 0 && <p className="entry-overlap" role="status">{t('El horario coincide con {count} registro(s). Se solicitará confirmación al guardar.', { count: conflicts.length })}</p>}
      {formError && <p className="error text-sm mt-3" role="alert">{errorText(formError)}</p>}
      {entry && <p className="muted text-xs mt-3">{t('Los horarios no modificados conservan su precisión original.')}</p>}
      <footer className="form-actions">
        {entry ? <button type="button" className="danger" disabled={busy} onClick={() => void run(async () => {
          if (await confirm(t('¿Eliminar este registro de horas? Esta acción no se puede deshacer.'), {
            title: t('Eliminar registro'), kind: 'warning', okLabel: t('Eliminar registro'), cancelLabel: t('Cancelar'),
          })) {
            await deleteEntry(entry.id)
            onClose()
          }
        })}><Trash2 size={16} />{t('Eliminar registro')}</button> : <span />}
        <div className="flex gap-2"><button type="button" disabled={busy} onClick={onClose}>{t('Cancelar')}</button>
          <button className="primary" disabled={busy || !clientId || !taskId || !preview}>{t('Guardar registro')}</button></div>
      </footer>
    </form>
  </Modal>
}
