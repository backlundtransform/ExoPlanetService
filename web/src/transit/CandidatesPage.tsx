import { useDeferredValue, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { useTransitIndexState } from '../hooks/useTransitIndex'
import type { CandidateSummary } from '../types'
import { saveFile, toCsv } from './exportData'
import { InterestingBadge, ScoreCell, SortableHeader } from './Score'
import { Empty, Loading, LoadError } from './States'
import { TransitHeader } from './TransitHeader'
import { useUrlFlag, useUrlParam } from './urlState'
import { useNumber, useSorted, type Column } from './useTable'

type Row = CandidateSummary & { starId: number; starName: string }
type StatusFilter = 'all' | 'unmatched' | 'known' | 'secondary'

const STATUSES: StatusFilter[] = ['all', 'unmatched', 'known', 'secondary']

const statusOf = (c: CandidateSummary): Exclude<StatusFilter, 'all'> =>
  c.matchedPlanet ? 'known' : c.secondaryEclipseOf ? 'secondary' : 'unmatched'

/** /transit/candidates — every candidate from every star, to sort and filter (filters in the URL). */
export default function CandidatesPage() {
  const { t } = useTranslation()
  const number = useNumber()
  const { index: entries, error: loadError, retry } = useTransitIndexState()
  const [exportError, setError] = useState<string | null>(null)
  const [query, setQuery] = useUrlParam('q')
  const [statusParam, setStatus] = useUrlParam('status', 'all')
  const status: StatusFilter = STATUSES.includes(statusParam as StatusFilter) ? (statusParam as StatusFilter) : 'all'
  const [interestingOnly, setInterestingOnly] = useUrlFlag('interesting')
  const deferredQuery = useDeferredValue(query)

  useEffect(() => {
    document.title = `${t('transit.all_candidates')} · Transit Lab · Exoplanet Hunter`
  }, [t])

  const rows = useMemo<Row[]>(
    () => (entries ?? []).flatMap((e) => (e.candidateList ?? []).map((c) => ({ ...c, starId: e.starId, starName: e.starName }))),
    [entries],
  )

  const columns = useMemo<Column<Row>[]>(() => [
    { key: 'star', label: t('transit.star'), sortValue: (r) => r.starName },
    { key: 'period', label: t('transit.period_short'), sortValue: (r) => r.periodDays, numeric: true },
    { key: 'depth', label: t('transit.depth_short'), sortValue: (r) => r.depthPpm, firstDirection: 'desc', numeric: true },
    { key: 'duration', label: t('transit.duration_short'), sortValue: (r) => r.durationHours, numeric: true },
    { key: 'snr', label: 'SNR', sortValue: (r) => r.snr, firstDirection: 'desc', numeric: true },
    { key: 'transits', label: t('transit.clean_transits'), sortValue: (r) => r.cleanTransits, firstDirection: 'desc', numeric: true },
    { key: 'score', label: t('transit.vetting_score'), sortValue: (r) => (r.secondaryEclipseOf ? null : r.vettingScore), firstDirection: 'desc', numeric: true },
    { key: 'identity', label: t('transit.identity'), sortValue: (r) => statusOf(r) },
  ], [t])

  const filtered = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase()
    return rows
      .filter((r) => !q || r.starName.toLowerCase().includes(q))
      .filter((r) => status === 'all' || statusOf(r) === status)
      .filter((r) => !interestingOnly || r.interesting)
  }, [rows, deferredQuery, status, interestingOnly])

  const { sorted, sort, choose } = useSorted(filtered, columns, { key: 'score', direction: 'desc' })
  const interestingCount = rows.filter((r) => r.interesting).length

  // The rows as shown: same filters, same order. Machine-friendly column names; the filters in the comments.
  const exportCsv = () => {
    const models = [...new Set((entries ?? []).map((e) => e.vettingModel).filter(Boolean))].join(' ') || 'none'
    const comments = [
      'Exoplanet Hunter Transit Lab: all candidates',
      'Source: https://exoplanethunter.com/astro3d/transit/candidates',
      `Filters: status=${status}; interesting only=${interestingOnly}; star search="${deferredQuery.trim()}"; ${sorted.length} of ${rows.length} candidates`,
      `Vetting model: ${models}; exported: ${new Date().toISOString()}`,
      'vetting_score is the model probability of a planet, not a confirmation',
    ]
    const header = ['star_id', 'star', 'candidate', 'period_days', 'depth_ppm', 'duration_hours', 'snr', 'transits_observed',
      'clean_transits', 'vetting_score', 'interesting', 'matched_planet', 'secondary_eclipse_of', 'url']
    const data = sorted.map((r) => [
      r.starId, r.starName, r.index + 1, r.periodDays, r.depthPpm, r.durationHours, r.snr, r.transitsObserved, r.cleanTransits,
      r.secondaryEclipseOf ? null : r.vettingScore, r.interesting, r.matchedPlanet, r.secondaryEclipseOf,
      `https://exoplanethunter.com/astro3d/transit/${r.starId}#candidate-${r.index + 1}`,
    ])
    saveFile('transit-lab-candidates.csv', toCsv(header, data, comments), 'text/csv').catch((e: unknown) => {
      const message = e instanceof Error ? e.message : String(e)
      if (!/cancel/i.test(message)) setError(message)
    })
  }

  const identity = (r: Row) =>
    r.matchedPlanet
      ? t('transit.matches', { planet: r.matchedPlanet })
      : r.secondaryEclipseOf
        ? t('transit.secondary_short', { planet: r.secondaryEclipseOf })
        : t('transit.unmatched_short')

  return (
    <div className="transit-page">
      <TransitHeader active="candidates">
        <p className="muted">{t('transit.all_candidates_intro')}</p>
      </TransitHeader>

      {loadError && <LoadError message={loadError} onRetry={retry} />}
      {exportError && <LoadError message={exportError} />}
      {!entries && !loadError && <Loading />}
      {entries && rows.length === 0 && <Empty>{t('transit.no_results_yet')}</Empty>}
      {entries && rows.length > 0 && (
        <>
          <div className="transit-filters">
            <input type="search" className="sidebar__search" placeholder={t('transit.search_star')} value={query}
              onChange={(e) => setQuery(e.target.value)} aria-label={t('transit.search_star')} />
            <label className="transit-filters__select">
              {t('transit.status_filter')}{' '}
              <select value={status} onChange={(e) => setStatus(e.target.value)}>
                <option value="all">{t('transit.status_all')}</option>
                <option value="unmatched">{t('transit.status_unmatched')}</option>
                <option value="known">{t('transit.status_known')}</option>
                <option value="secondary">{t('transit.status_secondary')}</option>
              </select>
            </label>
            <label className="sidebar__filter">
              <input type="checkbox" checked={interestingOnly} onChange={(e) => setInterestingOnly(e.target.checked)} />
              {t('transit.only_interesting', { count: interestingCount })}
            </label>
          </div>

          <div className="transit-actions">
            <span className="muted small">{t('transit.n_rows', { count: sorted.length })}</span>
            {sorted.length > 0 && (
              <button type="button" className="small-button" onClick={exportCsv}>⤓ {t('export.table_csv')}</button>
            )}
          </div>

          {interestingOnly && interestingCount === 0 ? (
            <Empty>{t('transit.none_interesting')}</Empty>
          ) : sorted.length === 0 ? (
            <Empty>{t('transit.no_match')}</Empty>
          ) : (
            <div className="table-scroll">
              <table className="transit-index">
                <thead>
                  <SortableHeader columns={columns} sort={sort} onSort={choose} />
                </thead>
                <tbody>
                  {sorted.map((r) => (
                    <tr key={`${r.starId}-${r.index}`} className={r.interesting ? 'row--interesting' : undefined}>
                      <td>
                        <Link to={`/transit/${r.starId}#candidate-${r.index + 1}`}>{r.starName}</Link>{' '}
                        <span className="muted">#{r.index + 1}</span>
                        {r.interesting && <> <InterestingBadge /></>}
                      </td>
                      <td className="numeric">{number(r.periodDays, 4)}</td>
                      <td className="numeric">{number(r.depthPpm)}</td>
                      <td className="numeric">{number(r.durationHours, 2)}</td>
                      <td className="numeric">{number(r.snr, 1)}</td>
                      <td className="numeric">
                        {r.transitsObserved == null ? <span className="muted">–</span>
                          : r.cleanTransits == null ? r.transitsObserved
                          : t('transit.clean_of', { clean: r.cleanTransits, count: r.transitsObserved })}
                      </td>
                      <td className="numeric"><ScoreCell score={r.secondaryEclipseOf ? null : r.vettingScore} /></td>
                      <td className="muted">{identity(r)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="muted small">{t('transit.interesting_help')}</p>
        </>
      )}
    </div>
  )
}
