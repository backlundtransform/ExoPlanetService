import { lazy, Suspense, useDeferredValue, useEffect, useMemo } from 'react'
import { Link, useNavigate } from 'react-router'
import { useTranslation } from 'react-i18next'
import { useCatalog } from '../hooks/useCatalog'
import { useTransitIndexState } from '../hooks/useTransitIndex'
import type { TransitIndexEntry } from '../types'
import { InterestingBadge, ScoreCell, SortableHeader } from './Score'
import { Empty, Loading, LoadError } from './States'
import { TransitHeader } from './TransitHeader'
import { useUrlFlag, useUrlParam } from './urlState'
import { byStarId, INTERESTING_COLOR, TRANSIT_COLOR, withTransitStars } from './transitLayer'
import { useSorted, type Column } from './useTable'

// The map pulls in three.js; the list does not need it.
const StarMap = lazy(() => import('../StarMap'))

/**
 * /transit (table) and /transit/map (on the sky): the stars with a precomputed TESS transit
 * search. Search and filter are in the URL (`q`, `interesting`) and carried between the two.
 */
export default function TransitListPage({ view }: { view: 'list' | 'map' }) {
  const { t } = useTranslation()
  const { index: entries, error, retry } = useTransitIndexState()
  const [query, setQuery] = useUrlParam('q')
  const [interestingOnly, setInterestingOnly] = useUrlFlag('interesting')
  const deferredQuery = useDeferredValue(query)

  useEffect(() => {
    document.title = `${view === 'map' ? `${t('transit.view_map')} · ` : ''}Transit Lab · Exoplanet Hunter`
  }, [view, t])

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
  const carry = new URLSearchParams({ ...(query ? { q: query } : {}), ...(interestingOnly ? { interesting: '1' } : {}) }).toString()

  return (
    <div className="transit-page">
      <TransitHeader active={view} carry={carry}>
        <p className="muted">{t('transit.intro')}</p>
      </TransitHeader>

      {error && <LoadError message={error} onRetry={retry} />}
      {!entries && !error && <Loading />}
      {entries && entries.length === 0 && <Empty>{t('transit.no_results_yet')}</Empty>}
      {entries && entries.length > 0 && (
        <>
          <div className="transit-filters">
            <input type="search" className="sidebar__search" placeholder={t('transit.search_star')} value={query}
              onChange={(e) => setQuery(e.target.value)} aria-label={t('transit.search_star')} />
            <label className="sidebar__filter">
              <input type="checkbox" checked={interestingOnly} onChange={(e) => setInterestingOnly(e.target.checked)} />
              {t('transit.only_interesting_stars', { count: interestingStars })}
            </label>
          </div>

          {interestingOnly && interestingStars === 0 ? (
            <Empty>{t('transit.none_interesting')}</Empty>
          ) : view === 'map' ? (
            <TransitMap entries={filtered} all={entries} />
          ) : sorted.length === 0 ? (
            <Empty>{t('transit.no_match')}</Empty>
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
          {view === 'list' && <p className="muted small">{t('transit.top_score_help')}</p>}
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

  if (error) return <LoadError message={error} />
  if (!catalog) return <Loading />
  return (
    <>
      <p className="map-legend small">
        <span><span className="map-legend__dot" style={{ background: TRANSIT_COLOR }} /> {t('map.legend_analysed')}</span>
        <span><span className="map-legend__dot map-legend__dot--pulse" style={{ background: INTERESTING_COLOR }} /> {t('map.legend_interesting_short')}</span>
        <span className="muted">{t('transit.map_help', { count: entries.length })}</span>
      </p>
      <div className="transit-map">
        <Suspense fallback={<Loading />}>
          <StarMap stars={stars} habitableStars={catalog.habitableStars} transit={marked} dimUnmarked
            onSelectStar={(id) => navigate(marked.has(id) ? `/transit/${id}` : `/star/${id}`)} />
        </Suspense>
      </div>
    </>
  )
}
