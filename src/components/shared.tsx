import { useEffect, useRef } from 'react'
import type { ReactNode } from 'react'
import { X } from 'lucide-react'
import type { Client, Task } from '../types'
import { useI18n } from '../i18n'

export type Run = (operation: () => Promise<void>) => Promise<boolean>

export function Field({ label, children, required = false }: { label: string; children: ReactNode; required?: boolean }) {
  return <label className="field"><span>{label}{required && <span className="required-mark" aria-hidden="true"> *</span>}</span>{children}</label>
}

export function Modal({ title, children, onClose, busy }: {
  title: string; children: ReactNode; onClose: () => void; busy: boolean
}) {
  const { t } = useI18n()
  const container = useRef<HTMLElement>(null)
  useEffect(() => {
    const previous = document.activeElement
    const first = container.current?.querySelector<HTMLElement>('input:not(:disabled), select:not(:disabled), textarea:not(:disabled)')
      ?? container.current?.querySelector<HTMLElement>('button:not(:disabled)')
    first?.focus()
    return () => { if (previous instanceof HTMLElement) previous.focus() }
  }, [])
  return <div className="modal-backdrop" onKeyDown={event => {
    if (event.key === 'Escape' && !busy) onClose()
    if (event.key === 'Tab') {
      const items = container.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled)')
      if (!items?.length) return
      const first = items[0]
      const last = items[items.length - 1]
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus() }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
    }
  }}>
    <section ref={container} className="modal panel" role="dialog" aria-modal="true" aria-label={title}>
      <header className="flex items-center justify-between gap-4">
        <h2>{title}</h2><button type="button" className="icon-button" onClick={onClose} disabled={busy} aria-label={t('Cerrar')}><X size={20} /></button>
      </header>
      {children}
    </section>
  </div>
}

export function Assignment({ clients, tasks, clientId, taskId, onClient, onTask, disabled = false, historical = false }: {
  clients: Client[]; tasks: Task[]; clientId: number; taskId: number
  onClient: (id: number) => void; onTask: (id: number) => void
  disabled?: boolean; historical?: boolean
}) {
  const { t } = useI18n()
  const options = clients.filter(c => !c.archived || (historical && c.id === clientId))
  const taskOptions = tasks.filter(t => t.client_id === clientId && (!t.archived || (historical && t.id === taskId)))
  return <>
    <Field label={t('Cliente')} required><select required value={clientId || ''} disabled={disabled || !options.length} onChange={e => {
      const id = Number(e.target.value)
      onClient(id)
      onTask(tasks.find(t => t.client_id === id && !t.archived)?.id ?? 0)
    }}><option value="">{t('Seleccionar cliente')}</option>{options.map(c => <option key={c.id} value={c.id}>{c.name}{c.archived ? t(' (archivado)') : ''}</option>)}</select></Field>
    <Field label={t('Tarea')} required><select required value={taskId || ''} disabled={disabled || !taskOptions.length} onChange={e => onTask(Number(e.target.value))}>
      <option value="">{t(!clientId ? 'Seleccione primero un cliente' : !taskOptions.length ? 'No hay tareas disponibles' : 'Seleccionar tarea')}</option>{taskOptions.map(task => <option key={task.id} value={task.id}>{task.name}{task.archived ? t(' (archivada)') : ''}</option>)}
    </select></Field>
  </>
}
