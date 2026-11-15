import { useState } from 'react'
import { Pause, Play, Square } from 'lucide-react'
import type { Snapshot } from '../types'
import { startTimer, transitionTimer } from '../db'
import { clock, timerElapsed } from '../time'
import { Assignment, Field } from './shared'
import type { Run } from './shared'
import { useI18n } from '../i18n'

export function Timer({ snapshot, now, run, busy, onManage }: {
  snapshot: Snapshot; now: number; run: Run; busy: boolean; onManage: () => void
}) {
  const { t } = useI18n()
  const [clientChoice, setClientChoice] = useState(0)
  const [taskChoice, setTaskChoice] = useState(0)
  const [notes, setNotes] = useState('')
  const timer = snapshot.timer
  const clientId = timer?.client_id ?? (snapshot.clients.find(c => c.id === clientChoice && !c.archived)?.id ?? snapshot.clients.find(c => !c.archived)?.id ?? 0)
  const taskId = timer?.task_id ?? (snapshot.tasks.find(t => t.id === taskChoice && t.client_id === clientId && !t.archived)?.id
    ?? snapshot.tasks.find(t => t.client_id === clientId && !t.archived)?.id ?? 0)
  const clockError = timer && now < timer.transition_ms
  const elapsed = timer && !clockError ? timerElapsed(timer, now) : timer?.elapsed_ms ?? 0
  return <section className="panel timer-panel">
    <div className="timer-time"><span className={`status-dot ${timer?.status === 'running' ? 'running' : ''}`} />
      <div><small className="muted">{t(timer ? timer.status === 'running' ? 'Registro activo' : 'Registro en pausa' : 'Cronómetro')}</small>
        <strong aria-label={t('Tiempo transcurrido')}>{clock(elapsed)}</strong></div></div>
    <div className="timer-fields"><Assignment clients={snapshot.clients} tasks={snapshot.tasks} clientId={clientId} taskId={taskId}
      onClient={setClientChoice} onTask={setTaskChoice} disabled={busy || Boolean(timer)} />
      <Field label={t('Observaciones')}><input value={timer?.notes ?? notes} onChange={e => setNotes(e.target.value)} disabled={busy || Boolean(timer)} placeholder={t('Descripción del trabajo (opcional)')} /></Field></div>
    <div className="timer-actions">
      {!timer ? <button className="primary" disabled={busy || !clientId || !taskId} onClick={() => void run(async () => {
        await startTimer(clientId, taskId, notes)
        setNotes('')
      })}><Play size={17} />{t('Iniciar')}</button>
        : <>
          <button disabled={busy || Boolean(clockError)} onClick={() => void run(() => transitionTimer(timer, timer.status === 'running' ? 'paused' : 'running'))}>
            {timer.status === 'running' ? <Pause size={17} /> : <Play size={17} />}{t(timer.status === 'running' ? 'Pausar' : 'Reanudar')}</button>
          <button className="primary" title={t('Finalizar y guardar el registro de horas')} disabled={busy || Boolean(clockError)}
            onClick={() => void run(() => transitionTimer(timer, 'completed'))}><Square size={17} />{t('Finalizar')}</button>
        </>}
    </div>
    {clockError && <p role="alert" className="timer-message error">{t('El reloj retrocedió. Corrige la hora del sistema para continuar.')}</p>}
    {!taskId && <div className="timer-message timer-setup"><p className="muted text-sm">
      {t(!clientId
        ? snapshot.clients.some(c => !c.archived) ? 'Seleccione un cliente.' : 'No hay clientes activos.'
        : snapshot.tasks.some(t => t.client_id === clientId && !t.archived)
          ? 'Seleccione una tarea.' : 'El cliente seleccionado no tiene tareas activas.')}</p>
      <button type="button" disabled={busy} onClick={onManage}>{t('Gestionar clientes y tareas')}</button></div>}
  </section>
}
