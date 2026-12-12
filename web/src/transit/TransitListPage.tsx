import { lazy, Suspense, useDeferredValue, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { useTranslation } from 'react-i18next'
import { fetchTransitIndex } from '../api'
import { useCatalog } from '../hooks/useCatalog'
import type { TransitIndexEntry } from '../types'
import { InterestingBadge, ScoreCell, SortableHeader } from './Score'
import { byStarId, INTERESTING_COLOR, TRANSIT_COLOR, withTransitStars } from './transitLayer'
import { useSorted, type Column } from './useTable'

// The map pulls in three.js; the list does not need it.
const StarMap = lazy(() => import('../StarMap'))

/** /transit — stars with a precomputed TESS transit search, as a table or (`?view=map`) on the sky. */
export default function TransitListPage() {
  const { t } = useTranslation()
  const [params, setParams] = useSearchParams()
  const view = params.get('view') === 'map' ? 'map' : 'list'
  const setView = (v: 'map' | 'list') => setParams(v === 'map' ? { view: 'map' } : {}, { replace: true })
  const [entries, setEntries] = useState<TransitIndexEntry[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [interestingOnly, setInterestingOnly] = useState(false)
  const deferredQuery = useDeferredValue(query)

  useEffect(() => {
    document.title = 'Transit Lab · Exoplanet Hunter'
    const controller = new AbortController()
    fetchTransitIndex(controller.signal)
      .then(setEntries)
      .catch((e: unknown) => !controller.signal.aborted && setError(e instanceof Error ? e.message : String(e)))
    return () => controller.abort()
  }, [])

  const columns = useMemo<Column<TransitIndexEntry>[]>(() => [
    { key: 'star', label: t('transit.star'), sortValue: (e) => e.starName },
    { key: 'found', label: t('transit.found_of_known'), sortValue: (e) => e.knownPlanetsFound, firstDirection: 'desc', numeric: true },
    { key: 'candidates', label: t('transit.candidates'), sortValue: (e) => e.candidates, firstDirection: 'desc', numeric: true },
    { key: 'score', label: t('transit.top_score'), sortValue: (e) => e.topUnmatchedScore, firstDirection: 'desc', numeric: true },
    { key: 'sectors', label: t('transit.sectors'), sortValue: (e) => e.sectors.length, firstDirection: 'desc' },
  ], [t])

  const filtered = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase()
    return (entries ?? [])
      .filter((e) => !q || e.starName.toLowerCase().includes(q))
      .filter((e) => !interestingOnly || (e.interestingCandidates ?? 0) > 0)
  }, [entries, deferredQuery, interestingOnly])

  const { sorted, sort, choose } = useSorted(filtered, columns, { key: 'star', direction: 'asc' })
  const interestingStars = entries?.filter((e) => (e.interestingCandidates ?? 0) > 0).length ?? 0

  return (
    <div className="transit-page">
      <header className="transit-page__header">
        <Link to="/">← {t('app.back_to_map')}</Link>
        <h1>{t('transit.title')}</h1>
        <p className="muted">{t('transit.intro')}</p>
        <nav className="transit-tabs" aria-label={t('transit.title')}>
          <span className="transit-tabs__tab transit-tabs__tab--active" aria-current="page">{t('transit.stars')}</span>
          <Link className="transit-tabs__tab" to="/transit/candidates">{t('transit.all_candidates')}</Link>
        </nav>
      </header>

      {error && <p className="error">{t('app.error', { message: error })}</p>}
      {!entries && !error && <p className="muted">{t('app.loading')}</p>}
      {entries && (
        <>
          <div className="transit-filters">
            <div className="view-toggle" role="group" aria-label={t('transit.view')}>
              <button type="button" aria-pressed={view === 'list'} onClick={() => setView('list')}>☰ {t('transit.view_list')}</button>
              <button type="button" aria-pressed={view === 'map'} onClick={() => setView('map')}>✦ {t('transit.view_map')}</button>
            </div>
            <input type="search" className="sidebar__search" placeholder={t('transit.search_star')} value={query}
              onChange={(e) => setQuery(e.target.value)} aria-label={t('transit.search_star')} />
            <label className="sidebar__filter">
              <input type="checkbox" checked={interestingOnly} onChange={(e) => setInterestingOnly(e.target.checked)} />
              {t('transit.only_interesting_stars', { count: interestingStars })}
            </label>
          </div>

          {view === 'map' ? (
            <TransitMap entries={filtered} all={entries} />
          ) : interestingOnly && interestingStars === 0 ? (
            <p className="muted">{t('transit.none_interesting')}</p>
          ) : sorted.length === 0 ? (
            <p className="muted">{t('transit.no_match')}</p>
          ) : (
            <div className="table-scroll">
              <table className="transit-index">
                <thead>
                  <SortableHeader columns={columns} sort={sort} onSort={choose} />
                </thead>
                <tbody>
                  {sorted.map((e) => (
                    <tr key={e.starId} className={(e.interestingCandidates ?? 0) > 0 ? 'row--interesting' : undefined}>
                      <td>
                        <Link to={`/transit/${e.starId}`}>{e.starName}</Link>
                        {(e.interestingCandidates ?? 0) > 0 && <> <InterestingBadge /></>}
                      </td>
                      <td className="numeric">{e.knownPlanetsFound} / {e.knownPlanets}</td>
                      <td className="numeric">{e.candidates}</td>
                      <td className="numeric"><ScoreCell score={e.topUnmatchedScore} /></td>
                      <td>{e.sectors.join(', ')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="muted small">{t('transit.top_score_help')}</p>
        </>
      )}
    </div>
  )
}

/** The analysed stars (after the filters) in colour on the star map; the rest of the catalogue faint. */
function TransitMap({ entries, all }: { entries: TransitIndexEntry[]; all: TransitIndexEntry[] }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { catalog, error } = useCatalog()
  const marked = useMemo(() => byStarId(entries), [entries])
  const stars = useMemo(() => (catalog ? withTransitStars(catalog.stars, all) : []), [catalog, all])

  if (error) return <p className="error">{t('app.error', { message: error })}</p>
  if (!catalog) return <p className="muted">{t('app.loading')}</p>
  return (
    <>
      <p className="map-legend small">
        <span><span className="map-legend__dot" style={{ background: TRANSIT_COLOR }} /> {t('map.legend_analysed')}</span>
        <span><span className="map-legend__dot map-legend__dot--pulse" style={{ background: INTERESTING_COLOR }} /> {t('map.legend_interesting_short')}</span>
        <span className="muted">{t('transit.map_help', { count: entries.length })}</span>
      </p>
      <div className="transit-map">
        <Suspense fallback={<p className="muted">{t('app.loading')}</p>}>
          <StarMap stars={stars} habitableStars={catalog.habitableStars} transit={marked} dimUnmarked
            onSelectStar={(id) => navigate(marked.has(id) ? `/transit/${id}` : `/star/${id}`)} />
        </Suspense>
      </div>
    </>
  )
}
