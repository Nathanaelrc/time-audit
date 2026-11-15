import { describe, expect, it } from 'vitest'
import { translate, translateError } from '../src/i18n'

describe('Language selection', () => {
  it('translates parameterized notices in both languages without changing user content', () => {
    const path = '/reports/Informe español.xlsx'
    expect(translate('es', 'Reporte guardado en {path}', { path })).toBe(`Reporte guardado en ${path}`)
    expect(translate('en', 'Reporte guardado en {path}', { path })).toBe(`Report saved to ${path}`)
    expect(translate('en', 'El horario coincide con {count} registro(s). Se solicitará confirmación al guardar.', { count: 2 }))
      .toBe('Overlapping entries: 2. Confirmation will be required when saving.')
    expect(() => translate('en', 'Reporte guardado en {path}')).toThrow('Missing translation parameter')
  })

  it('localizes validation and native SQLite notices while retaining unknown error details', () => {
    expect(translateError('en', new Error('Ingrese horas enteras y minutos entre 0 y 59.')))
      .toBe('Enter whole hours and minutes between 0 and 59.')
    expect(translateError('es', 'SQLite (1811): Stop the timer before archiving its client'))
      .toBe('SQLite (1811): Finalice el cronómetro antes de archivar su cliente.')
    expect(translateError('en', 'SQLite: disk I/O error')).toBe('SQLite: disk I/O error')
  })
})
