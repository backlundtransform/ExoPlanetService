import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { TransitCutout } from '../types'
import { Chart, type ChartExport, type ChartSeries } from './Chart'
import { useNumber } from './useTable'

/** Odd and even transits: apart from the three candidate colours, told apart in the legend. */
const ODD_COLOR = '#a371f7'
const EVEN_COLOR = '#c9d1d9'

const CELL = { width: 120, height: 64, pad: 4 }

/**
 * Each transit of a candidate on its own (10-minute bins, ±3 durations), on one shared y scale so
 * depths compare at a glance; transits that are not clean are faded and marked. Clicking one shows
 * it large, with every point. Below, odd and even transits are overlaid: an eclipsing binary at
 * twice the period shows two different depths.
 */
export function TransitByTransit({ cutouts, durationHours, color, exportAs, initialTransit = null, onSelectTransit }: {
  cutouts: TransitCutout[]; durationHours: number; color: string
  /** Base file name and CSV comments for the charts' downloads. */
  exportAs?: ChartExport
  /** Transit (its number from the first, 0-based) to open with, e.g. from a shared link. */
  initialTransit?: number | null
  /** Called with the chosen transit's number, or null when none is chosen. */
  onSelectTransit?: (number: number | null) => void
}) {
  const { t } = useTranslation()
  const number = useNumber()
  const [selected, setSelectedIndex] = useState<number | null>(() => {
    const i = cutouts.findIndex((c) => c.number === initialTransit)
    return i >= 0 ? i : null
  })
  // A shared link to a transit opens the section once; after that it opens and closes as usual.
  const details = useRef<HTMLDetailsElement>(null)
  const openAtStart = useRef(selected !== null)
  useEffect(() => {
    if (openAtStart.current && details.current) details.current.open = true
  }, [])
  const setSelected = (i: number | null) => {
    setSelectedIndex(i)
    onSelectTransit?.(i === null ? null : cutouts[i].number)
  }

  const yRange = useMemo(() => robustRange(cutouts.flatMap((c) => c.points.y)), [cutouts])
  const xHalf = useMemo(() => Math.max(...cutouts.flatMap((c) => c.points.x.map(Math.abs)), 1), [cutouts])
  const band = [{ from: -durationHours / 2, to: durationHours / 2 }]
  const formatHours = (v: number) => number(v, Math.abs(v) < 2 ? 1 : 0)
  const formatFlux = (v: number) => number(v, 4)

  const parity = useMemo<ChartSeries[]>(() => {
    const collect = (odd: boolean) => {
      const points = cutouts
        .filter((c) => (c.number % 2 !== 0) === odd)
        .flatMap((c) => c.points.x.map((x, i) => [x, c.points.y[i]] as const))
        .sort((a, b) => a[0] - b[0])
      return { x: points.map((p) => p[0]), y: points.map((p) => p[1]) }
    }
    const odd = collect(true)
    const even = collect(false)
    const binWidth = Math.max(durationHours / 6, 1 / 6) // at least the 10-minute cadence
    return [
      { label: t('transit.even'), ...even, color: EVEN_COLOR, kind: 'dots', faint: true },
      { label: t('transit.odd'), ...odd, color: ODD_COLOR, kind: 'dots', faint: true },
      { label: `${t('transit.even')} (${t('transit.binned')})`, ...binnedMedian(even, binWidth), color: EVEN_COLOR, kind: 'line' },
      { label: `${t('transit.odd')} (${t('transit.binned')})`, ...binnedMedian(odd, binWidth), color: ODD_COLOR, kind: 'line' },
    ]
  }, [cutouts, durationHours, t])

  const hasOdd = cutouts.some((c) => c.number % 2 !== 0)
  const hasEven = cutouts.some((c) => c.number % 2 === 0)
  const chosen = selected === null ? null : cutouts[selected]

  return (
    <details className="transit-by-transit" ref={details}>
      <summary>{t('transit.transits_title', { count: cutouts.length })}</summary>
      <p className="muted small">{t('transit.transits_help')}</p>
      <div className="transit-grid">
        {cutouts.map((c, i) => (
          <button key={c.number} type="button"
            className={`transit-cell${c.clean ? '' : ' transit-cell--unclean'}${selected === i ? ' transit-cell--selected' : ''}`}
            onClick={() => setSelected(selected === i ? null : i)} aria-pressed={selected === i}
            title={`${t('transit.transit_n', { n: c.number + 1 })} · BTJD ${number(c.epochBtjd, 3)}${c.clean ? '' : ` · ${t('transit.not_clean')}`}`}>
            <MiniTransit cutout={c} xHalf={xHalf} yRange={yRange} durationHours={durationHours} color={color} />
            <span className="transit-cell__label">
              {c.number + 1}{!c.clean && <span className="transit-cell__flag"> · {t('transit.not_clean')}</span>}
            </span>
          </button>
        ))}
      </div>

      {chosen && (
        <div className="transit-detail">
          <h4>
            {t('transit.transit_n', { n: chosen.number + 1 })} · BTJD {number(chosen.epochBtjd, 3)}
            {!chosen.clean && <span className="muted"> · {t('transit.not_clean')}</span>}
          </h4>
          <Chart
            ariaLabel={t('transit.transit_n', { n: chosen.number + 1 })}
            series={[{ label: t('transit.transit_n', { n: chosen.number + 1 }), x: chosen.points.x, y: chosen.points.y, color, kind: 'dots' }]}
            bands={band}
            height={200}
            xLabel={t('transit.hours_axis')}
            yLabel={t('transit.flux_axis')}
            formatX={formatHours}
            formatY={formatFlux}
            exportAs={exportAs && {
              comments: [...exportAs.comments, `Transit ${chosen.number + 1} at BTJD ${chosen.epochBtjd}${chosen.clean ? '' : ' (not clean)'}`],
              fileName: `${exportAs.fileName}_transit_${chosen.number + 1}`, columns: ['hours_from_mid', 'flux'],
            }}
          />
        </div>
      )}

      {hasOdd && hasEven && (
        <div className="transit-detail">
          <h4>{t('transit.odd_even_title')}</h4>
          <Chart
            ariaLabel={t('transit.odd_even_title')}
            series={parity}
            bands={band}
            height={200}
            xLabel={t('transit.hours_axis')}
            yLabel={t('transit.flux_axis')}
            formatX={formatHours}
            formatY={formatFlux}
            exportAs={exportAs && { comments: exportAs.comments, fileName: `${exportAs.fileName}_odd_even`, columns: ['hours_from_mid', 'flux'] }}
          />
          <p className="legend small">
            <span className="legend__item"><span className="legend__swatch" style={{ background: ODD_COLOR }} /> {t('transit.odd')}</span>
            <span className="legend__item"><span className="legend__swatch" style={{ background: EVEN_COLOR }} /> {t('transit.even')}</span>
            <span className="muted"> · {t('transit.odd_even_help')}</span>
          </p>
        </div>
      )}
    </details>
  )
}

/** One transit as a tiny dot plot without axes; the shaded band is the transit duration. */
function MiniTransit({ cutout, xHalf, yRange, durationHours, color }: {
  cutout: TransitCutout; xHalf: number; yRange: [number, number]; durationHours: number; color: string
}) {
  const { width, height, pad } = CELL
  const toX = (x: number) => pad + ((x + xHalf) / (2 * xHalf)) * (width - 2 * pad)
  const toY = (y: number) => height - pad - ((y - yRange[0]) / (yRange[1] - yRange[0] || 1)) * (height - 2 * pad)
  let d = ''
  cutout.points.x.forEach((x, i) => {
    const y = Math.min(Math.max(cutout.points.y[i], yRange[0]), yRange[1])
    d += `M${toX(x).toFixed(1)} ${toY(y).toFixed(1)}h0`
  })
  return (
    <svg width="100%" viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      <rect x={toX(-durationHours / 2)} width={toX(durationHours / 2) - toX(-durationHours / 2)} height={height} className="chart__band" />
      <path d={d} stroke={color} strokeWidth={2.2} strokeLinecap="round" fill="none" />
    </svg>
  )
}

/** Median y in bins of the given width, at the bin centres; bins with fewer than 2 points are skipped. */
function binnedMedian(series: { x: number[]; y: number[] }, width: number): { x: number[]; y: number[] } {
  const bins = new Map<number, number[]>()
  series.x.forEach((x, i) => {
    const k = Math.floor(x / width)
    const bin = bins.get(k)
    if (bin) bin.push(series.y[i])
    else bins.set(k, [series.y[i]])
  })
  const keys = [...bins.keys()].filter((k) => bins.get(k)!.length >= 2).sort((a, b) => a - b)
  return {
    x: keys.map((k) => (k + 0.5) * width),
    y: keys.map((k) => {
      const v = bins.get(k)!.sort((a, b) => a - b)
      const m = v.length >> 1
      return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2
    }),
  }
}

function robustRange(values: number[]): [number, number] {
  const finite = values.filter(Number.isFinite).sort((a, b) => a - b)
  if (finite.length === 0) return [0, 1]
  const lo = finite[Math.floor(finite.length * 0.01)]
  const hi = finite[Math.ceil(finite.length * 0.99) - 1]
  const pad = (hi - lo || Math.abs(hi) || 1) * 0.1
  return [lo - pad, hi + pad]
}
