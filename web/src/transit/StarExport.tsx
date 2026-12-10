import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { TransitResult } from '../types'
import { fileSafe, saveFile, starCsv, type StarTable } from './exportData'

/** "Export" on the star page: each table as CSV, or the whole result as JSON. */
export function StarExport({ result }: { result: TransitResult }) {
  const { t } = useTranslation()
  const menu = useRef<HTMLDetailsElement>(null)
  const [error, setError] = useState<string | null>(null)
  const base = `${fileSafe(result.starName)}_TIC${result.ticId}`
  const hasCutouts = result.candidates.some((c) => (c.transits?.length ?? 0) > 0)

  const run = async (save: () => Promise<void>) => {
    if (menu.current) menu.current.open = false
    setError(null)
    try {
      await save()
    } catch (e) {
      // Closing the Android share sheet without choosing is not an error.
      const message = e instanceof Error ? e.message : String(e)
      if (!/cancel/i.test(message)) setError(message)
    }
  }

  const csv = (table: StarTable) => () => run(() => saveFile(`${base}_${table}.csv`, starCsv(result, table), 'text/csv'))
  const json = () => run(() => saveFile(`${base}_transit.json`, JSON.stringify(result), 'application/json'))

  return (
    <>
      <details className="export-menu" ref={menu}>
        <summary>⤓ {t('export.button')}</summary>
        <div className="export-menu__items" role="menu">
          <button type="button" role="menuitem" onClick={csv('light-curve')}>{t('export.light_curve')}</button>
          <button type="button" role="menuitem" onClick={csv('periodogram')}>{t('export.periodogram')}</button>
          {result.candidates.length > 0 && (
            <>
              <button type="button" role="menuitem" onClick={csv('candidates')}>{t('export.candidates')}</button>
              <button type="button" role="menuitem" onClick={csv('folded')}>{t('export.folded')}</button>
            </>
          )}
          {hasCutouts && <button type="button" role="menuitem" onClick={csv('transits')}>{t('export.transits')}</button>}
          <button type="button" role="menuitem" onClick={json}>{t('export.json')}</button>
        </div>
      </details>
      {error && <span className="error small">{t('export.failed', { message: error })}</span>}
    </>
  )
}
