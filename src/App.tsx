import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { BarChart3, CalendarDays, RefreshCw, Users } from 'lucide-react'
import { loadSnapshot, saveLanguage, saveTheme } from './db'
import { LanguageContext, translate, translateError } from './i18n'
import type { MessageKey, Parameters } from './i18n'
import { Field } from './components/shared'
import type { Snapshot, TimeEntry } from './types'
import { Calendar } from './components/Calendar'
import { Clients } from './components/Clients'
import { EntryModal } from './components/EntryModal'
import { Timer } from './components/Timer'
import type { Run } from './components/shared'

const errorMessage = (error: unknown) => error instanceof Error ? error.message : String(error)
const Reports = lazy(() => import('./components/Reports').then(module => ({ default: module.Reports })))
type View = 'calendar' | 'clients' | 'reports'

export default function App() {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null)
  const [view, setView] = useState<View>('calendar')
  const [anchor, setAnchor] = useState(() => Date.now())
  const [clientId, setClientId] = useState<number | null>(null)
  const [editing, setEditing] = useState<{ entry?: TimeEntry; start: number } | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<{ kind: 'operation' | 'font' | 'refresh'; detail: string } | null>(null)
  const locked = useRef(false)
  const dark = snapshot?.theme === 'dark' || (snapshot?.theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches)
  const language = snapshot?.language ?? 'es'
  const t = (key: MessageKey, parameters?: Parameters) => translate(language, key, parameters)

  useEffect(() => {
    let cancelled = false
    void loadSnapshot().then(async data => {
      if (cancelled) return
      setSnapshot(data)
      try {
        const family = await invoke<string>('system_font_family')
        if (!cancelled) document.documentElement.style.setProperty('--system-font-family', JSON.stringify(family))
      } catch (err) {
        console.error('System interface font detection failed', err)
        if (!cancelled) setError({ kind: 'font', detail: errorMessage(err) })
      }
    }).catch(err => {
      console.error('SQLite initialization failed', err)
      if (!cancelled) setError({ kind: 'operation', detail: errorMessage(err) })
    })
    const interval = window.setInterval(() => setNow(Date.now()), 1000)
    return () => { cancelled = true; window.clearInterval(interval) }
  }, [])

  useEffect(() => {
    document.documentElement.classList.toggle('dark', Boolean(dark))
  }, [dark])

  useEffect(() => {
    document.documentElement.lang = language
  }, [language])

  const run: Run = async operation => {
    if (locked.current) {
      setError({ kind: 'operation', detail: 'Hay una operación en curso. Espera a que termine.' })
      return false
    }
    locked.current = true
    setBusy(true)
    setError(null)
    try {
      await operation()
      try { setSnapshot(await loadSnapshot()) }
      catch (err) {
        console.error('SQLite refresh failed after operation', err)
        setError({ kind: 'refresh', detail: errorMessage(err) })
      }
      return true
    } catch (err) {
      console.error('Operation failed', err)
      setError({ kind: 'operation', detail: errorMessage(err) })
      return false
    } finally {
      locked.current = false
      setBusy(false)
    }
  }

  const reload = () => void run(async () => { setSnapshot(await loadSnapshot()) })
  const edit = (entry: TimeEntry) => setEditing({ entry, start: entry.start_ms })
  return <LanguageContext.Provider value={language}><div className="app-shell">
    <aside className="sidebar">
      <div className="brand"><img src="/time-audit.svg" className="brand-icon" alt="" /><div>Time Audit<small>{t('Registro de horas')}</small></div></div>
      <nav aria-label={t('Navegación principal')}>
        {([{ id: 'calendar', label: 'Calendario semanal', icon: CalendarDays }, { id: 'clients', label: 'Clientes y tareas', icon: Users },
          { id: 'reports', label: 'Reportes de horas', icon: BarChart3 }] as const).map(item => <button
            key={item.id} className={view === item.id ? 'nav-active' : ''} onClick={() => setView(item.id)}>
            <item.icon size={19} />{t(item.label)}</button>)}
      </nav>
      <div className="sidebar-footer">
        <Field label={t('Idioma')}><select id="app-language" disabled={busy || !snapshot} value={language}
          onChange={e => { const value = e.target.value; void run(() => saveLanguage(value)) }}>
          <option value="es" lang="es">Español</option><option value="en" lang="en">English</option>
        </select></Field>
        <Field label={t('Tema')}><select id="app-theme" disabled={busy || !snapshot} value={dark ? 'dark' : 'light'}
          onChange={e => { const value = e.target.value; void run(() => saveTheme(value)) }}>
          <option value="light">{t('Claro')}</option><option value="dark">{t('Oscuro')}</option>
        </select></Field>
        <p>{t('Datos almacenados en este equipo.')}</p>
      </div>
    </aside>
    <main>
      <header className="topbar"><span className="muted text-sm">{t('Control de horas')}</span>
        <div className="flex items-center gap-2"><label htmlFor="global-client" className="text-sm">{t('Filtrar cliente')}</label>
          <select id="global-client" value={clientId ?? ''} onChange={e => setClientId(e.target.value ? Number(e.target.value) : null)}>
            <option value="">{t('Todos los clientes')}</option>{snapshot?.clients.map(c => <option key={c.id} value={c.id}>{c.name}{c.archived ? t(' (archivado)') : ''}</option>)}
          </select><button className="icon-button" aria-label={t('Recargar datos')} disabled={busy} onClick={reload}><RefreshCw size={17} /></button></div>
      </header>
      {error && <div className="error-banner" role="alert"><strong>{t('No se pudo completar la operación')}</strong><p>
        {error.kind === 'font' ? t('No se pudo detectar la fuente del escritorio; se usará system-ui. {error}', { error: translateError(language, error.detail) })
          : error.kind === 'refresh' ? t('La operación terminó, pero no se pudo actualizar la vista. Recarga sin repetirla: {error}', { error: translateError(language, error.detail) })
            : translateError(language, error.detail)}
      </p><button disabled={busy} onClick={reload}>{t('Recargar datos')}</button></div>}
      {busy && <div className="busy-bar" role="status">{t('Procesando…')}</div>}
      {!snapshot ? <div className="panel empty">{t(error ? 'No se pudieron cargar los registros. Revise el error indicado.' : 'Cargando registros…')}</div>
        : <>
          <Timer snapshot={snapshot} now={now} run={run} busy={busy} onManage={() => setView('clients')} />
          {view === 'calendar' && <Calendar snapshot={snapshot} anchor={anchor} now={now} onAnchor={setAnchor} clientId={clientId} onCreate={start => setEditing({ start })} onEdit={edit} />}
          {view === 'clients' && <Clients snapshot={snapshot} run={run} busy={busy} />}
          {view === 'reports' && <Suspense fallback={<div className="panel empty">{t('Cargando reportes…')}</div>}><Reports snapshot={snapshot} clientId={clientId} anchor={anchor} run={run} busy={busy} onEdit={edit} /></Suspense>}
          {editing && <EntryModal snapshot={snapshot} {...editing} preferredClientId={clientId ?? snapshot.timer?.client_id}
            run={run} busy={busy} onClose={() => setEditing(null)} onManage={() => { setEditing(null); setView('clients') }} />}
        </>}
    </main>
  </div></LanguageContext.Provider>
}
