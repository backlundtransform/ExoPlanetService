import { useDeferredValue, useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { useTranslation } from 'react-i18next'
import StarMap from './StarMap'
import { useCatalog } from './hooks/useCatalog'
import { useTransitIndex } from './hooks/useTransitIndex'
import { byStarId, hasInteresting, INTERESTING_COLOR, TRANSIT_COLOR, withTransitStars } from './transit/transitLayer'

// Rendering every star as a button is slow on phones; search narrows the list.
const MAX_LISTED = 300
const NO_STARS = new Set<string>()

/**
 * The start page: every catalogue star on the sky. `?layer=transit` turns on the Transit Lab
 * layer (analysed stars coloured, clicks open their Transit Lab page); `&focus=<starId>` flies
 * the camera to a star.
 */
export default function MapPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const { catalog, error } = useCatalog()
  const transitIndex = useTransitIndex()
  const [query, setQuery] = useState('')
  const [habitableOnly, setHabitableOnly] = useState(false)
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const deferredQuery = useDeferredValue(query)

  const transitLayer = params.get('layer') === 'transit'
  const focusId = params.has('focus') ? Number(params.get('focus')) : null
  const setTransitLayer = (on: boolean) =>
    setParams((p) => {
      const next = new URLSearchParams(p)
      if (on) next.set('layer', 'transit')
      else next.delete('layer')
      return next
    }, { replace: true })

  const transit = useMemo(() => (transitIndex ? byStarId(transitIndex) : undefined), [transitIndex])
  const stars = useMemo(
    () => (catalog ? (transitIndex ? withTransitStars(catalog.stars, transitIndex) : catalog.stars) : []),
    [catalog, transitIndex],
  )
  const habitableStars = catalog?.habitableStars ?? NO_STARS
  const interestingCount = transitIndex?.filter(hasInteresting).length ?? 0

  const filtered = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase()
    return stars
      .filter((s) => !q || s.name.toLowerCase().includes(q))
      .filter((s) => !habitableOnly || s.name === 'Sun' || catalog?.habitableStars.has(s.name))
      .filter((s) => !transitLayer || transit?.has(s.id))
      .sort((a, b) => a.name.localeCompare(b.name))
  }, [stars, deferredQuery, habitableOnly, catalog, transitLayer, transit])

  // With the layer on, a star with a Transit Lab result opens its analysis; any other its 3D system.
  const openStar = (id: number) => {
    setSidebarOpen(false)
    navigate(transitLayer && transit?.has(id) ? `/transit/${id}` : `/star/${id}`)
  }

  return (
    <div className="app-container">
      <button className="sidebar-toggle" onClick={() => setSidebarOpen(!sidebarOpen)} aria-label="Menu">
        ☰
      </button>

      <aside className={`sidebar ${sidebarOpen ? 'open' : ''}`}>
        <h1 className="sidebar__title">{t('app.title')}</h1>
        <Link className="sidebar__link" to="/transit">🔭 {t('transit.title')}</Link>
        <Link className="sidebar__link" to="/lab">🧪 {t('world.lab')}</Link>

        <input
          className="sidebar__search"
          type="search"
          placeholder={t('app.search_placeholder')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />

        <label className="sidebar__filter">
          <input type="checkbox" checked={habitableOnly} onChange={(e) => setHabitableOnly(e.target.checked)} />
          {t('app.show_habitable_only')} 🌍
        </label>

        <label className="sidebar__filter">
          <input type="checkbox" checked={transitLayer} onChange={(e) => setTransitLayer(e.target.checked)}
            disabled={!transitIndex} />
          {t('map.transit_layer', { count: transitIndex?.length ?? 0 })} 🔭
        </label>
        {transitLayer && (
          <p className="map-legend small">
            <span><span className="map-legend__dot" style={{ background: TRANSIT_COLOR }} /> {t('map.legend_analysed')}</span>
            <span>
              <span className="map-legend__dot map-legend__dot--pulse" style={{ background: INTERESTING_COLOR }} />{' '}
              {t('map.legend_interesting', { count: interestingCount })}
            </span>
            <span className="muted">{t('map.layer_help')}</span>
          </p>
        )}

        {!catalog && !error && <p className="muted">{t('app.loading')}</p>}
        {error && <p className="error">{t('app.error', { message: error })}</p>}
        {catalog && (
          <p className="muted small">{t('app.showing_count', { count: filtered.length, total: stars.length })}</p>
        )}

        <ul className="star-list">
          {filtered.slice(0, MAX_LISTED).map((star) => {
            const habitable = star.name === 'Sun' || habitableStars.has(star.name)
            const interesting = transitLayer && hasInteresting(transit?.get(star.id))
            return (
              <li key={star.id}>
                <button className="star-list__item" onClick={() => openStar(star.id)}>
                  <span>
                    {habitable && '🌍 '}
                    {star.name}
                    {interesting && <span style={{ color: INTERESTING_COLOR }}> ★</span>}
                  </span>
                  {habitable && <span className="habitable-dot" title={t('app.habitable_tooltip')} />}
                </button>
              </li>
            )
          })}
        </ul>
      </aside>

      {sidebarOpen && <div className="overlay" onClick={() => setSidebarOpen(false)} />}

      <main className="starmap-container">
        <StarMap stars={stars} habitableStars={habitableStars} onSelectStar={openStar}
          transit={transitLayer ? transit : undefined} focusId={focusId} />
      </main>
    </div>
  )
}
