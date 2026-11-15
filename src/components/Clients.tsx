import { useState } from 'react'
import { Archive, ArchiveRestore, Pencil, Plus } from 'lucide-react'
import type { Client, Snapshot, Task } from '../types'
import { archiveClient, archiveTask, saveClient, saveTask } from '../db'
import { Field, Modal } from './shared'
import type { Run } from './shared'
import { useI18n } from '../i18n'

function ClientForm({ client, run, busy, close }: { client?: Client; run: Run; busy: boolean; close: () => void }) {
  const { t } = useI18n()
  const [name, setName] = useState(client?.name ?? '')
  const [color, setColor] = useState(client?.color ?? '#6366f1')
  const [weekly, setWeekly] = useState(client?.weekly_goal?.toString() ?? '')
  const [monthly, setMonthly] = useState(client?.monthly_goal?.toString() ?? '')
  return <Modal title={t(client ? 'Editar cliente' : 'Nuevo cliente')} onClose={close} busy={busy}>
    <form onSubmit={e => {
      e.preventDefault()
      void run(async () => {
        await saveClient({ name, color, weekly_goal: weekly === '' ? null : Number(weekly), monthly_goal: monthly === '' ? null : Number(monthly) }, client?.id)
        close()
      })
    }}>
      <div className="form-grid">
        <Field label={t('Nombre del cliente')} required><input autoFocus required value={name} onChange={e => setName(e.target.value)} /></Field>
        <Field label={t('Color identificativo')}><input type="color" value={color} onChange={e => setColor(e.target.value)} /></Field>
        <Field label={t('Objetivo semanal (horas, opcional)')}><input type="number" min="0.01" step="0.01" value={weekly} onChange={e => setWeekly(e.target.value)} /></Field>
        <Field label={t('Objetivo mensual (horas, opcional)')}><input type="number" min="0.01" step="0.01" value={monthly} onChange={e => setMonthly(e.target.value)} /></Field>
      </div>
      <footer className="form-actions justify-end"><button type="button" disabled={busy} onClick={close}>{t('Cancelar')}</button>
        <button className="primary" disabled={busy}>{t('Guardar cliente')}</button></footer>
    </form>
  </Modal>
}

function TaskForm({ clientId, task, run, busy, close }: {
  clientId: number; task?: Task; run: Run; busy: boolean; close: () => void
}) {
  const { t } = useI18n()
  const [name, setName] = useState(task?.name ?? '')
  return <Modal title={t(task ? 'Editar tarea' : 'Nueva tarea')} onClose={close} busy={busy}>
    <form onSubmit={e => {
      e.preventDefault()
      void run(async () => { await saveTask(clientId, name, task?.id); close() })
    }}>
      <Field label={t('Nombre de la tarea')} required><input autoFocus required value={name} onChange={e => setName(e.target.value)} placeholder={t('Desarrollo de aplicaciones')} /></Field>
      <footer className="form-actions justify-end"><button type="button" disabled={busy} onClick={close}>{t('Cancelar')}</button>
        <button className="primary" disabled={busy}>{t('Guardar tarea')}</button></footer>
    </form>
  </Modal>
}

export function Clients({ snapshot, run, busy }: { snapshot: Snapshot; run: Run; busy: boolean }) {
  const { t, locale } = useI18n()
  const [showArchived, setShowArchived] = useState(false)
  const [editing, setEditing] = useState<{ client?: Client } | null>(null)
  const [taskEdit, setTaskEdit] = useState<{ clientId: number; task?: Task } | null>(null)
  const clients = snapshot.clients.filter(c => showArchived || !c.archived)
  return <section>
    <header className="section-heading"><div><h1>{t('Clientes y tareas')}</h1><p className="muted">{t('Clientes, tareas asignadas y objetivos de horas.')}</p></div>
      <button className="primary" disabled={busy} onClick={() => setEditing({})}><Plus size={18} />{t('Nuevo cliente')}</button></header>
    <label className="flex items-center gap-2 mb-5"><input type="checkbox" checked={showArchived} onChange={e => setShowArchived(e.target.checked)} />{t('Mostrar archivados')}</label>
    {!clients.length && <div className="panel empty">{t(showArchived ? 'No hay clientes registrados.' : 'No hay clientes activos.')}</div>}
    <div className="client-grid">{clients.map(client => <article className="panel client-card" key={client.id}>
      <header className="flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2"><span className="color-dot" style={{ background: client.color }} />{client.name}</h2>
        <div className="flex gap-1">
          <button className="icon-button" disabled={busy} aria-label={t('Editar {name}', { name: client.name })} onClick={() => setEditing({ client })}><Pencil size={17} /></button>
          <button className="icon-button" disabled={busy} aria-label={t(client.archived ? 'Restaurar {name}' : 'Archivar {name}', { name: client.name })}
            onClick={() => void run(() => archiveClient(client.id, !client.archived))}>{client.archived ? <ArchiveRestore size={17} /> : <Archive size={17} />}</button>
        </div>
      </header>
      <p className="muted text-sm mt-2">{client.archived ? `${t('Archivado')} · ` : ''}{t('Objetivo semanal')}: {client.weekly_goal?.toLocaleString(locale) ?? t('no definido')}{client.weekly_goal ? ' h' : ''} · {t('Mensual')}: {client.monthly_goal?.toLocaleString(locale) ?? t('no definido')}{client.monthly_goal ? ' h' : ''}</p>
      <div className="task-list">{snapshot.tasks.filter(t => t.client_id === client.id && (showArchived || !t.archived)).map(task => <div key={task.id} className="task-row">
        <span className={task.archived ? 'muted' : ''}>{task.name}{task.archived ? t(' (archivada)') : ''}</span>
        <div className="flex gap-1">
          <button className="icon-button" disabled={busy} aria-label={t('Editar tarea {name}', { name: task.name })} onClick={() => setTaskEdit({ clientId: client.id, task })}><Pencil size={14} /></button>
          <button className="icon-button" disabled={busy} aria-label={t(task.archived ? 'Restaurar tarea {name}' : 'Archivar tarea {name}', { name: task.name })}
            onClick={() => void run(() => archiveTask(task.id, !task.archived))}>{task.archived ? <ArchiveRestore size={14} /> : <Archive size={14} />}</button>
        </div>
      </div>)}</div>
      <button className="mt-3" disabled={busy || Boolean(client.archived)} onClick={() => setTaskEdit({ clientId: client.id })}><Plus size={16} />{t('Añadir tarea')}</button>
    </article>)}</div>
    <p className="muted text-sm mt-4">{t('Archivar no elimina el historial. Detén el temporizador antes de archivar su cliente o tarea.')}</p>
    {editing && <ClientForm client={editing.client} run={run} busy={busy} close={() => setEditing(null)} />}
    {taskEdit && <TaskForm {...taskEdit} run={run} busy={busy} close={() => setTaskEdit(null)} />}
  </section>
}
