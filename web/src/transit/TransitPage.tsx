import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router'
import { useTranslation } from 'react-i18next'
import { ApiError, fetchTransit } from '../api'
import type { KnownPlanetStatus, TransitCandidate, TransitResult } from '../types'
import { Chart, type ChartExport, type ChartMarker } from './Chart'
import { copyText, ephemerisText, fileSafe, provenance, shareableUrl } from './exportData'
import { InterestingBadge, VettingBadge } from './Score'
import { Empty, Loading, LoadError } from './States'
import { TransitHeader } from './TransitHeader'
import { formatRange, parseRange, readUrlParam, replaceUrlParams } from './urlState'
import { StarExport } from './StarExport'
import { TransitByTransit } from './TransitByTransit'

/** Candidate colours: the first three categorical slots, validated together on the app's dark surface. */
const CANDIDATE_COLORS = ['#3987e5', '#d95926', '#199e70']
const DATA_COLOR = '#8b949e'
const KNOWN_COLOR = '#c9d1d9'

const STATUS_ICON: Record<KnownPlanetStatus, string> = {
  found: '✔',
  'found-at-harmonic': '≈',
  'not-found': '✖',
  'out-of-range': '⏱',
  'no-period': '–',
}

type State = { status: 'loading' } | { status: 'ready'; result: TransitResult } | { status: 'missing' } | { status: 'error'; message: string }

/** /transit/:id — the precomputed TESS transit search for one star. */
export default function TransitPage() {
  const { t } = useTranslation()
  const { id } = useParams()
  const [state, setState] = useState<State>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    setState({ status: 'loading' })
    fetchTransit(Number(id), controller.signal)
      .then((result) => setState({ status: 'ready', result }))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        if (error instanceof ApiError && error.status === 404) setState({ status: 'missing' })
        else setState({ status: 'error', message: error instanceof Error ? error.message : String(error) })
      })
    return () => controller.abort()
  }, [id, attempt])

  useEffect(() => {
    if (state.status === 'ready') document.title = `${state.result.starName} · Transit Lab · Exoplanet Hunter`
  }, [state])

  if (state.status !== 'ready') {
    return (
      <div className="transit-page">
        <TransitHeader active={null} title={state.status === 'loading' ? '…' : t('transit.star')} />
        {state.status === 'loading' && <Loading />}
        {state.status === 'missing' && (
          <Empty>
            {t('transit.not_analysed')} <Link to="/transit">{t('transit.see_analysed')}</Link>
          </Empty>
        )}
        {state.status === 'error' && <LoadError message={state.message} onRetry={() => setAttempt((n) => n + 1)} />}
      </div>
    )
  }

  return <TransitReport result={state.result} />
}

function TransitReport({ result }: { result: TransitResult }) {
  const { t, i18n } = useTranslation()
  const { hash } = useLocation()
  const number = (value: number, digits = 0) =>
    value.toLocaleString(i18n.language, { maximumFractionDigits: digits, minimumFractionDigits: digits })

  // Zoom and the chosen transit are kept in the URL (lc, pg, transit), so the view can be shared.
  // They are read once, when the report opens; written a moment after each change.
  const initial = useRef({
    lc: parseRange(readUrlParam('lc')),
    pg: parseRange(readUrlParam('pg')),
    transit: readUrlParam('transit'),
  })
  const timers = useRef(new Map<string, number>())
  const writeParam = useCallback((key: string, value: string | null) => {
    window.clearTimeout(timers.current.get(key))
    timers.current.set(key, window.setTimeout(() => replaceUrlParams({ [key]: value }), 300))
  }, [])
  const onLightCurveView = useCallback((v: [number, number] | null) => writeParam('lc', formatRange(v)), [writeParam])
  const onPeriodogramView = useCallback((v: [number, number] | null) => writeParam('pg', formatRange(v)), [writeParam])
  const [copied, setCopied] = useState(false)
  const copyLink = async () => {
    await copyText(shareableUrl())
    setCopied(true)
    window.setTimeout(() => setCopied(false), 2000)
  }

  // A link such as /transit/12#candidate-2 (from the list of all candidates) opens at that card.
  useEffect(() => {
    if (hash) document.getElementById(decodeURIComponent(hash.slice(1)))?.scrollIntoView({ block: 'start' })
  }, [hash, result])

  // Predicted transit times of each candidate, as short ticks under the light curve. Clicking one
  // zooms to that transit: three durations either side, at least 6 hours.
  const transitTicks = useMemo<ChartMarker[]>(() => {
    const times = result.lightCurve.x
    if (times.length === 0) return []
    const [start, end] = [times[0], times[times.length - 1]]
    return result.candidates.flatMap((c, i) => {
      const ticks: ChartMarker[] = []
      const half = Math.max((3 * c.durationHours) / 24, 0.25)
      let n = 1
      for (let time = c.epochBtjd; time <= end && c.periodDays > 0; time += c.periodDays, n++)
        if (time >= start)
          ticks.push({
            x: time, color: CANDIDATE_COLORS[i % 3], tick: true, zoomTo: [time - half, time + half],
            title: t('transit.zoom_transit', { n, candidate: i + 1 }),
          })
      return ticks
    })
  }, [result, t])

  // BLS power has no natural unit; show it relative to the strongest peak.
  const relativePower = useMemo(() => {
    const max = Math.max(...result.periodogram.y)
    return max > 0 ? result.periodogram.y.map((v) => v / max) : result.periodogram.y
  }, [result])

  const base = `${fileSafe(result.starName)}_TIC${result.ticId}`
  const exportAs = (name: string, what: string, columns: [string, string]): ChartExport =>
    ({ fileName: `${base}_${name}`, comments: provenance(result, what), columns })

  const periodMarkers: ChartMarker[] = [
    ...result.knownPlanets
      .filter((k) => k.periodDays && k.status !== 'out-of-range' && k.status !== 'no-period')
      .map((k) => ({ x: k.periodDays!, color: KNOWN_COLOR, dashed: true })),
    ...result.candidates.map((c, i) => ({ x: c.periodDays, color: CANDIDATE_COLORS[i % 3], label: `${i + 1}` })),
  ]

  return (
    <div className="transit-page">
      <TransitHeader active={null} title={result.starName}>
        <p className="muted">
          {t('transit.observed', {
            mission: result.mission,
            sectors: result.sectors.join(', '),
            points: number(result.points),
            tic: result.ticId,
          })}{' '}
          <Link to={`/star/${result.starId}`}>{t('transit.open_system')}</Link>
        </p>
        <div className="transit-actions">
          <StarExport result={result} />
          <Link to={`/?layer=transit&focus=${result.starId}`}>✦ {t('transit.show_on_map')}</Link>
          <button type="button" className="small-button" onClick={copyLink} title={t('transit.copy_link_help')}>
            {copied ? `✓ ${t('export.copied')}` : `🔗 ${t('transit.copy_link')}`}
          </button>
          <a href={`https://exofop.ipac.caltech.edu/tess/target.php?id=${result.ticId}`} target="_blank" rel="noopener noreferrer">
            ExoFOP ↗
          </a>
          <a href={`https://mast.stsci.edu/portal/Mashup/Clients/Mast/Portal.html?searchQuery=${encodeURIComponent(`TIC ${result.ticId}`)}`}
            target="_blank" rel="noopener noreferrer">
            MAST ↗
          </a>
        </div>
      </TransitHeader>

      <section className="transit-section">
        <h2>{t('transit.known_planets')}</h2>
        {result.knownPlanets.length === 0 ? (
          <p className="muted">{t('transit.no_known_planets')}</p>
        ) : (
          <ul className="known-planets">
            {result.knownPlanets.map((k) => (
              <li key={k.name} className={`known-planet known-planet--${k.status}`}>
                <span className="known-planet__icon" aria-hidden>{STATUS_ICON[k.status]}</span>
                <span className="known-planet__name">{k.name}</span>
                <span className="muted">
                  {k.periodDays != null && <>{number(k.periodDays, 3)} {t('app.planet_days')} · </>}
                  {t(`transit.status.${k.status}`)}
                  {k.candidateIndex != null && <> ({t('transit.candidate_n', { n: k.candidateIndex + 1 })})</>}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="transit-section">
        <h2>{t('transit.light_curve')}</h2>
        <p className="muted small">{t('transit.light_curve_help')} {t('transit.zoom_help')}</p>
        <Chart
          ariaLabel={t('transit.light_curve')}
          series={[{ label: t('transit.light_curve'), x: result.lightCurve.x, y: result.lightCurve.y, color: DATA_COLOR, kind: 'dots' }]}
          markers={transitTicks}
          xLabel={t('transit.time_axis')}
          yLabel={t('transit.flux_axis')}
          formatX={(v) => number(v, 1)}
          formatY={(v) => number(v, 4)}
          height={280}
          initialView={initial.current.lc}
          onViewChange={onLightCurveView}
          exportAs={exportAs('light-curve', 'detrended light curve in 10-minute bins', ['time_btjd', 'flux'])}
        />
      </section>

      <section className="transit-section">
        <h2>{t('transit.periodogram')}</h2>
        <p className="muted small">{t('transit.periodogram_help')}</p>
        <Chart
          ariaLabel={t('transit.periodogram')}
          series={[{ label: t('transit.periodogram'), x: result.periodogram.x, y: relativePower, color: DATA_COLOR, kind: 'line' }]}
          markers={periodMarkers}
          xLog
          xLabel={t('transit.period_axis')}
          yLabel={t('transit.power_axis')}
          formatX={(v) => number(v, v < 1 ? 2 : 1)}
          formatY={(v) => number(v, 2)}
          initialView={initial.current.pg}
          onViewChange={onPeriodogramView}
          exportAs={exportAs('periodogram', 'BLS periodogram, power relative to the highest peak', ['period_days', 'relative_power'])}
        />
        <p className="legend small">
          <span className="legend__swatch legend__swatch--dashed" style={{ borderColor: KNOWN_COLOR }} /> {t('transit.legend_known')}
          {result.candidates.map((_, i) => (
            <span key={i} className="legend__item">
              <span className="legend__swatch" style={{ background: CANDIDATE_COLORS[i % 3] }} /> {t('transit.candidate_n', { n: i + 1 })}
            </span>
          ))}
        </p>
      </section>

      <section className="transit-section">
        <h2>{t('transit.candidates')}</h2>
        {result.candidates.length === 0 && <p className="muted">{t('transit.no_candidates')}</p>}
        {result.vettingModel && result.candidates.some((c) => c.vettingScore != null || c.transitsObserved != null) && (
          <p className="muted small">{t('transit.vetting_note', { model: result.vettingModel })}</p>
        )}
        {result.candidates.length > 1 && (
          <nav className="candidate-jump" aria-label={t('transit.jump_to')}>
            {result.candidates.map((c, i) => (
              <a key={i} href={`#candidate-${i + 1}`} className={`candidate-jump__item${c.interesting ? ' candidate-jump__item--interesting' : ''}`}>
                <span className="legend__swatch" style={{ background: CANDIDATE_COLORS[i % 3] }} />
                {i + 1} · {number(c.periodDays, 2)} {t('app.planet_days')}
                {c.vettingScore != null && !c.secondaryEclipseOf && <> · {number(c.vettingScore, 2)}</>}
                {c.interesting && <span aria-label={t('transit.interesting')}> ★</span>}
              </a>
            ))}
          </nav>
        )}
        <div className="candidates">
          {result.candidates.map((c, i) => (
            <CandidateCard key={i} index={i} result={result} candidate={c} number={number}
              initialTransit={transitParam(initial.current.transit, i)}
              onSelectTransit={(n) => writeParam('transit', n === null ? null : `${i + 1}.${n + 1}`)}
              exportAs={exportAs(`candidate${i + 1}`, `candidate ${i + 1}`, ['phase', 'flux'])} />
          ))}
        </div>
      </section>

      <p className="muted small">{t('transit.method_note', { date: new Date(result.generatedAt).toLocaleDateString(i18n.language) })}</p>
    </div>
  )
}

/** The transit (0-based number) a `transit=<candidate>.<transit>` parameter picks for candidate `index`, if any. */
function transitParam(value: string | null, index: number): number | null {
  const [candidate, transit] = (value ?? '').split('.').map(Number)
  return candidate === index + 1 && Number.isInteger(transit) && transit >= 1 ? transit - 1 : null
}

function CandidateCard({ index, result, candidate: c, number, exportAs, initialTransit, onSelectTransit }: {
  index: number; result: TransitResult; candidate: TransitCandidate; number: (v: number, d?: number) => string; exportAs: ChartExport
  initialTransit: number | null; onSelectTransit: (number: number | null) => void
}) {
  const { t } = useTranslation()
  const [copied, setCopied] = useState(false)
  const copyEphemeris = async () => {
    await copyText(ephemerisText(result, index))
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }
  const color = CANDIDATE_COLORS[index % 3]
  // Zoom on the transit: three durations either side, within the full phase range.
  const window = Math.min(0.5, Math.max(0.05, (3 * c.durationHours) / 24 / c.periodDays))

  const identity = c.matchedPlanet
    ? t('transit.matches', { planet: c.matchedPlanet })
    : c.secondaryEclipseOf
      ? t('transit.secondary_eclipse', { planet: c.secondaryEclipseOf })
      : t('transit.unknown_signal')

  return (
    <article id={`candidate-${index + 1}`} className={`candidate-card${c.interesting ? ' candidate-card--interesting' : ''}`}
      style={{ borderTopColor: color }}>
      <h3>
        <span className="legend__swatch" style={{ background: color }} /> {t('transit.candidate_n', { n: index + 1 })}
        <span className="candidate-card__identity">{identity}</span>
        {c.interesting && <InterestingBadge />}
      </h3>
      <Chart
        ariaLabel={t('transit.folded', { n: index + 1 })}
        series={[{ label: t('transit.folded', { n: index + 1 }), x: c.folded.x, y: c.folded.y, color, kind: 'dots' }]}
        xDomain={[-window, window]}
        height={200}
        xLabel={t('transit.phase_axis')}
        yLabel={t('transit.flux_axis')}
        formatX={(v) => number(v, 2)}
        formatY={(v) => number(v, 4)}
        exportAs={{ ...exportAs, fileName: `${exportAs.fileName}_folded` }}
      />
      <table className="candidate-card__table">
        <tbody>
          <tr><th>{t('app.planet_period')}</th><td>{number(c.periodDays, 5)} {t('app.planet_days')}</td></tr>
          <tr><th>{t('transit.depth')}</th><td>{number(c.depthPpm)} ppm</td></tr>
          <tr><th>{t('transit.duration')}</th><td>{number(c.durationHours, 2)} h</td></tr>
          <tr><th>{t('transit.radius_ratio')}</th><td>{number(c.radiusRatio, 3)}</td></tr>
          <tr><th>SNR</th><td>{number(c.snr, 1)}</td></tr>
          <tr><th>{t('transit.odd_even')}</th><td>{number(c.oddEvenDepthRatio, 2)}</td></tr>
          <tr><th>{t('transit.first_transit')}</th><td>BTJD {number(c.epochBtjd, 3)}</td></tr>
        </tbody>
      </table>
      <div className="candidate-card__actions">
        <button type="button" className="small-button" onClick={copyEphemeris}>
          {copied ? `✓ ${t('export.copied')}` : t('export.copy_ephemeris')}
        </button>
        <span className="muted small" aria-live="polite">{copied ? t('export.copied_help') : ''}</span>
      </div>
      {c.vettingScore != null && !c.secondaryEclipseOf && <VettingBadge score={c.vettingScore} />}
      {c.interesting && <p className="interesting-note">{t('transit.interesting_help')}</p>}
      {(c.transits?.length ?? 0) > 0 && <TransitByTransit cutouts={c.transits!} durationHours={c.durationHours} color={color} exportAs={exportAs}
        initialTransit={initialTransit} onSelectTransit={onSelectTransit} />}
      {c.vettingScore == null && c.transitsObserved != null && !c.secondaryEclipseOf && (
        <p className="vetting-badge">
          <span className="vetting-badge__label">{t('transit.vetting_score')}</span>{' '}
          {c.cleanTransits != null && c.cleanTransits < c.transitsObserved
            ? t('transit.vetting_unclean', { clean: c.cleanTransits, count: c.transitsObserved })
            : t('transit.vetting_too_few', { count: c.transitsObserved })}
        </p>
      )}
      {c.warnings.length > 0 && (
        <ul className="candidate-card__warnings">
          {c.warnings.map((w) => <li key={w}>⚠ {w}</li>)}
        </ul>
      )}
    </article>
  )
}

