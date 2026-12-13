import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { saveFile, standaloneSvg, svgToPng, toCsv } from './exportData'

export interface ChartSeries {
  label: string
  x: number[]
  y: number[]
  color: string
  /** Dots for measurements, a line for a curve such as a periodogram. */
  kind: 'dots' | 'line'
  /** Draw fainter, e.g. raw points under a binned curve. */
  faint?: boolean
}

/** A vertical reference line, e.g. a candidate period or a predicted transit. */
export interface ChartMarker {
  x: number
  color: string
  label?: string
  dashed?: boolean
  /** Draw a short tick at the bottom instead of a full-height line (for many markers). */
  tick?: boolean
  /** Clicking the marker zooms the x axis to this range (e.g. one transit). */
  zoomTo?: [number, number]
  /** Accessible name of the click target, when zoomTo is set. */
  title?: string
}

/** A shaded x range drawn behind the data, e.g. the transit window. */
export interface ChartBand {
  from: number
  to: number
}

interface ChartProps {
  ariaLabel: string
  series: ChartSeries[]
  markers?: ChartMarker[]
  bands?: ChartBand[]
  xLabel: string
  yLabel: string
  xLog?: boolean
  xDomain?: [number, number]
  height?: number
  formatX: (value: number) => string
  formatY: (value: number) => string
  /** Allow zooming and panning the x axis (default true). */
  zoomable?: boolean
  /** Offer PNG, SVG and CSV downloads of the chart; comments go at the top of the CSV. */
  exportAs?: ChartExport
  /** Zoom to start with, e.g. from a shared link (x range in data units). */
  initialView?: [number, number] | null
  /** Called when the zoom changes; null when everything is shown. */
  onViewChange?: (view: [number, number] | null) => void
}

export interface ChartExport {
  /** File name without extension. */
  fileName: string
  comments: string[]
  /** CSV column names for x and y (default: the axis labels). */
  columns?: [string, string]
}

const BASE_MARGIN = { top: 18, right: 14, bottom: 40, left: 64 }
/** Zoomable charts get room above the plot for the toolbar, so the buttons never cover data. */
const TOOLBAR_HEIGHT = 18
/** Zoom stops at this fraction of the full x range. */
const MIN_SPAN_FRACTION = 1 / 5000
/** A drag shorter than this (px) is a tap or click, not a selection. */
const MIN_DRAG = 6

type Range = [number, number]

/**
 * Small SVG chart for dense scientific series: one x axis, one y axis, recessive grid, a
 * crosshair with a tooltip on hover or touch. The y range ignores the extreme 0.5% of the
 * visible points at each end so a few outliers do not flatten the transits.
 *
 * Zoom (x only; y follows what is visible): drag to select a range, Ctrl/⌘ + wheel or a trackpad
 * pinch, two-finger pinch on touch, the +/− buttons or keys. Pan: Shift + drag, one-finger drag
 * when zoomed, the arrow buttons or keys. Double-click, Esc or the reset button shows everything.
 */
export function Chart({
  ariaLabel, series, markers = [], bands = [], xLabel, yLabel, xLog = false, xDomain, height = 240,
  formatX, formatY, zoomable = true, exportAs, initialView = null, onViewChange,
}: ChartProps) {
  const { t } = useTranslation()
  const container = useRef<HTMLDivElement>(null)
  const overlay = useRef<SVGRectElement>(null)
  const svgRef = useRef<SVGSVGElement>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  // 0 until measured, so an unmeasured chart never widens its container.
  const [width, setWidth] = useState(0)
  const [hover, setHover] = useState<{ series: number; index: number } | null>(null)
  const [view, setView] = useState<Range | null>(zoomable ? initialView : null)
  const [selection, setSelection] = useState<Range | null>(null) // screen px within the plot
  const gesture = useRef<
    | { kind: 'select'; startPx: number }
    | { kind: 'pan'; startPx: number; startView: Range }
    | { kind: 'pinch'; startDistance: number; startView: Range; centre: number }
    | null
  >(null)
  const pointers = useRef(new Map<number, number>()) // pointer id → client x

  useLayoutEffect(() => {
    const element = container.current
    if (!element) return
    // Measure now (before paint), then follow resizes.
    setWidth(Math.max(240, element.clientWidth))
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(240, entry.contentRect.width)))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const hasToolbar = zoomable || exportAs !== undefined
  const MARGIN = hasToolbar ? { ...BASE_MARGIN, top: BASE_MARGIN.top + TOOLBAR_HEIGHT } : BASE_MARGIN
  const plotWidth = width - MARGIN.left - MARGIN.right
  const plotHeight = height - MARGIN.top - MARGIN.bottom

  // Zoom maths happens in "axis units": log10 for a log axis, the value itself otherwise.
  const toAxis = useMemo(() => (xLog ? (v: number) => Math.log10(v) : (v: number) => v), [xLog])
  const fromAxis = useMemo(() => (xLog ? (a: number) => 10 ** a : (a: number) => a), [xLog])

  const full = useMemo<Range>(() => {
    if (xDomain) return xDomain
    const xs = series.flatMap((s) => s.x).filter((v) => Number.isFinite(v) && (!xLog || v > 0))
    return xs.length ? [Math.min(...xs), Math.max(...xs)] : [0, 1]
  }, [series, xDomain, xLog])

  // A zoom belongs to one x range: when the data's range changes (another star), it no longer
  // applies. Compared by value, since callers pass new arrays on every render.
  const fullKey = `${full[0]}|${full[1]}`
  const [zoomKey, setZoomKey] = useState(fullKey)
  if (zoomKey !== fullKey) {
    setZoomKey(fullKey)
    setView(null)
  }

  const visible = view ?? full

  // Report zoom changes (not the first render: that is the initial view the caller gave).
  const reported = useRef(view)
  useEffect(() => {
    if (reported.current === view) return
    reported.current = view
    onViewChange?.(view)
  }, [view, onViewChange])

  /** Keeps a range inside the full range and no narrower than the minimum span (axis units in, data units out). */
  const clamp = (a0: number, a1: number): Range | null => {
    const [f0, f1] = [toAxis(full[0]), toAxis(full[1])]
    const fullSpan = f1 - f0
    if (!(fullSpan > 0)) return null
    let span = Math.max(a1 - a0, fullSpan * MIN_SPAN_FRACTION)
    if (span >= fullSpan * 0.999) return null // everything: no zoom
    span = Math.min(span, fullSpan)
    let start = (a0 + a1) / 2 - span / 2
    start = Math.min(Math.max(start, f0), f1 - span)
    return [fromAxis(start), fromAxis(start + span)]
  }

  const zoomAround = (factor: number, centreAxis?: number) => {
    const [v0, v1] = [toAxis(visible[0]), toAxis(visible[1])]
    const c = centreAxis ?? (v0 + v1) / 2
    setView(clamp(c - (c - v0) * factor, c + (v1 - c) * factor))
  }

  const pan = (fraction: number) => {
    const [v0, v1] = [toAxis(visible[0]), toAxis(visible[1])]
    const shift = (v1 - v0) * fraction
    setView(view ? clamp(v0 + shift, v1 + shift) : null)
  }

  const scales = useMemo(() => {
    const [x0, x1] = visible
    const inView = (x: number) => x >= x0 && x <= x1
    const visibleY = series.flatMap((s) => s.y.filter((_, i) => inView(s.x[i])))
    const [y0, y1] = robustRange(visibleY.length ? visibleY : series.flatMap((s) => s.y))

    const toX = xLog
      ? (v: number) => ((Math.log10(v) - Math.log10(x0)) / (Math.log10(x1) - Math.log10(x0))) * plotWidth
      : (v: number) => ((v - x0) / (x1 - x0 || 1)) * plotWidth
    const toY = (v: number) => plotHeight - ((v - y0) / (y1 - y0 || 1)) * plotHeight
    /** Screen px in the plot to axis units. */
    const pxToAxis = (px: number) => toAxis(x0) + (px / plotWidth) * (toAxis(x1) - toAxis(x0))

    return {
      toX,
      toY,
      pxToAxis,
      xTicks: xLog ? logTicks(x0, x1) : niceTicks(x0, x1, Math.max(3, Math.round(plotWidth / 90))),
      yTicks: niceTicks(y0, y1, Math.max(3, Math.round(plotHeight / 50))),
    }
  }, [series, visible, xLog, plotWidth, plotHeight, toAxis])

  const paths = useMemo(
    () =>
      series.map((s) => {
        let d = ''
        const [x0, x1] = visible
        for (let i = 0; i < s.x.length; i++) {
          if (xLog && s.x[i] <= 0) continue
          // Points outside the view are skipped; a line keeps one neighbour each side so it reaches the edge.
          const outside = s.x[i] < x0 || s.x[i] > x1
          if (outside && (s.kind === 'dots' || !((s.x[i + 1] ?? -Infinity) >= x0 && (s.x[i - 1] ?? Infinity) <= x1))) continue
          const px = scales.toX(s.x[i]).toFixed(1)
          const py = scales.toY(s.y[i]).toFixed(1)
          // A zero-length segment with round caps draws a dot; one path keeps thousands of points cheap.
          d += s.kind === 'dots' ? `M${px} ${py}h0` : `${d ? 'L' : 'M'}${px} ${py}`
        }
        return d
      }),
    [series, scales, xLog, visible],
  )

  // Ctrl/⌘ + wheel (and trackpad pinch, which arrives as a wheel event with ctrlKey) zooms. A plain
  // wheel scrolls the page as usual. React's wheel handler is passive, so attach one that can cancel.
  useEffect(() => {
    const element = overlay.current
    if (!element || !zoomable) return
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return
      event.preventDefault()
      const px = event.clientX - element.getBoundingClientRect().left
      zoomAround(Math.exp(event.deltaY * 0.002), scales.pxToAxis(px))
    }
    element.addEventListener('wheel', onWheel, { passive: false })
    return () => element.removeEventListener('wheel', onWheel)
  })

  const plotX = (event: PointerEvent<SVGRectElement>) => event.clientX - event.currentTarget.getBoundingClientRect().left

  const updateHover = (px: number) => {
    let best: { series: number; index: number; distance: number } | null = null
    series.forEach((s, si) => {
      const index = nearestIndex(s.x, (x) => scales.toX(x), px)
      if (index < 0) return
      const distance = Math.abs(scales.toX(s.x[index]) - px)
      if (!best || distance < best.distance) best = { series: si, index, distance }
    })
    setHover(best)
  }

  const onPointerDown = (event: PointerEvent<SVGRectElement>) => {
    const px = plotX(event)
    updateHover(px)
    if (!zoomable) return
    pointers.current.set(event.pointerId, event.clientX)
    event.currentTarget.setPointerCapture(event.pointerId)
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()]
      const left = event.currentTarget.getBoundingClientRect().left
      gesture.current = { kind: 'pinch', startDistance: Math.abs(a - b) || 1, startView: visible, centre: scales.pxToAxis((a + b) / 2 - left) }
      setSelection(null)
    } else if (event.pointerType === 'mouse' && !event.shiftKey) {
      gesture.current = { kind: 'select', startPx: px }
    } else if (event.pointerType !== 'mouse' && !view) {
      gesture.current = null // not zoomed: leave one-finger moves to the page and the tooltip
    } else {
      gesture.current = { kind: 'pan', startPx: px, startView: visible }
    }
  }

  const onPointerMove = (event: PointerEvent<SVGRectElement>) => {
    const px = plotX(event)
    updateHover(px)
    if (pointers.current.has(event.pointerId)) pointers.current.set(event.pointerId, event.clientX)
    const g = gesture.current
    if (!g) return
    if (g.kind === 'select') {
      if (Math.abs(px - g.startPx) >= MIN_DRAG) setSelection([Math.min(g.startPx, px), Math.max(g.startPx, px)])
    } else if (g.kind === 'pan') {
      const [s0, s1] = [toAxis(g.startView[0]), toAxis(g.startView[1])]
      const shift = ((g.startPx - px) / plotWidth) * (s1 - s0)
      setView(clamp(s0 + shift, s1 + shift) ?? view)
    } else if (g.kind === 'pinch' && pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()]
      const factor = g.startDistance / (Math.abs(a - b) || 1)
      const [s0, s1] = [toAxis(g.startView[0]), toAxis(g.startView[1])]
      setView(clamp(g.centre - (g.centre - s0) * factor, g.centre + (s1 - g.centre) * factor))
    }
  }

  const onPointerUp = (event: PointerEvent<SVGRectElement>) => {
    pointers.current.delete(event.pointerId)
    const g = gesture.current
    if (g?.kind === 'select' && selection) setView(clamp(scales.pxToAxis(selection[0]), scales.pxToAxis(selection[1])))
    if (pointers.current.size === 0 || g?.kind === 'pinch') gesture.current = null
    setSelection(null)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!zoomable) return
    const actions: Record<string, () => void> = {
      '+': () => zoomAround(0.5),
      '=': () => zoomAround(0.5),
      '-': () => zoomAround(2),
      ArrowLeft: () => pan(-0.25),
      ArrowRight: () => pan(0.25),
      Escape: () => setView(null),
      '0': () => setView(null),
    }
    const action = actions[event.key]
    if (action) {
      event.preventDefault()
      action()
    }
  }

  // Close the download menu on a click anywhere else.
  useEffect(() => {
    if (!menuOpen) return
    const close = (event: globalThis.PointerEvent) => {
      if (!(event.target instanceof Node && container.current?.querySelector('.chart__export')?.contains(event.target))) setMenuOpen(false)
    }
    document.addEventListener('pointerdown', close)
    return () => document.removeEventListener('pointerdown', close)
  }, [menuOpen])

  const download = async (format: 'png' | 'svg' | 'csv') => {
    setMenuOpen(false)
    if (!exportAs) return
    const name = `${exportAs.fileName}.${format}`
    if (format === 'csv') {
      const one = series.length === 1
      const [xName, yName] = exportAs.columns ?? [xLabel, yLabel]
      const header = one ? [xName, yName] : ['series', xName, yName]
      const rows = series.flatMap((s) => s.x.map((x, i) => (one ? [x, s.y[i]] : [s.label, x, s.y[i]])))
      await saveFile(name, toCsv(header, rows, exportAs.comments), 'text/csv')
      return
    }
    if (!svgRef.current) return
    const svgText = standaloneSvg(svgRef.current)
    if (format === 'svg') await saveFile(name, svgText, 'image/svg+xml')
    else await saveFile(name, await svgToPng(svgText, width, height), 'image/png')
  }

  const hovered = hover && series[hover.series]
  const hx = hovered ? scales.toX(hovered.x[hover!.index]) : 0
  const hy = hovered ? scales.toY(hovered.y[hover!.index]) : 0
  const clipId = useMemo(() => `clip-${Math.random().toString(36).slice(2)}`, [])
  const zoomed = view !== null

  return (
    <div className={`chart${zoomable ? ' chart--zoomable' : ''}`} ref={container} style={{ height }}
      role={zoomable ? 'group' : undefined} tabIndex={zoomable ? 0 : undefined} onKeyDown={onKeyDown}
      aria-label={zoomable ? `${ariaLabel}. ${t('chart.keys')}` : undefined}>
      {width > 0 && (
      <svg ref={svgRef} width={width} height={height} role="img" aria-label={ariaLabel}>
        <defs>
          <clipPath id={clipId}>
            <rect width={plotWidth} height={plotHeight} />
          </clipPath>
        </defs>
        <g transform={`translate(${MARGIN.left},${MARGIN.top})`}>
          {scales.yTicks.map((v) => (
            <g key={`y${v}`} transform={`translate(0,${scales.toY(v)})`}>
              <line className="chart__grid" x2={plotWidth} />
              <text className="chart__tick" x={-8} dy="0.32em" textAnchor="end">{formatY(v)}</text>
            </g>
          ))}
          {scales.xTicks.map((v) => (
            <text key={`x${v}`} className="chart__tick" x={scales.toX(v)} y={plotHeight + 18} textAnchor="middle">
              {formatX(v)}
            </text>
          ))}
          <line className="chart__axis" y1={plotHeight} x2={plotWidth} y2={plotHeight} />

          <g clipPath={`url(#${clipId})`}>
            {bands.map((b, i) => (
              <rect key={`b${i}`} className="chart__band" x={scales.toX(b.from)} width={Math.max(0, scales.toX(b.to) - scales.toX(b.from))}
                height={plotHeight} />
            ))}
            {markers.map((m, i) => (
              <line key={`m${i}`} x1={scales.toX(m.x)} x2={scales.toX(m.x)} y1={m.tick ? plotHeight - 10 : 0} y2={plotHeight}
                stroke={m.color} strokeWidth={1.5} strokeDasharray={m.dashed ? '4 4' : undefined} opacity={0.9} />
            ))}
            {paths.map((d, i) => (
              <path key={i} d={d} fill="none" stroke={series[i].color} opacity={series[i].faint ? 0.45 : 1}
                strokeWidth={series[i].kind === 'dots' ? 2.5 : 2} strokeLinecap="round" strokeLinejoin="round" />
            ))}
          </g>
          {markers.filter((m) => m.label).map((m, i) => (
            <text key={`l${i}`} className="chart__marker-label" x={scales.toX(m.x) + 4} y={-6}>{m.label}</text>
          ))}

          {hovered && (
            <g pointerEvents="none" data-export="skip">
              <line className="chart__crosshair" x1={hx} x2={hx} y2={plotHeight} />
              <circle cx={hx} cy={hy} r={4.5} fill={hovered.color} stroke="var(--bg)" strokeWidth={2} />
            </g>
          )}
          {selection && (
            <rect data-export="skip" className="chart__selection" x={selection[0]} width={selection[1] - selection[0]} height={plotHeight} pointerEvents="none" />
          )}
          <rect ref={overlay} data-export="skip" width={plotWidth} height={plotHeight} fill="transparent"
            style={{ touchAction: zoomable ? 'pan-y' : 'auto', cursor: zoomable ? (zoomed ? 'grab' : 'crosshair') : undefined }}
            onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}
            onPointerLeave={() => setHover(null)} onDoubleClick={() => zoomable && setView(null)} />

          {/* Click targets for markers that zoom, above the overlay; wider than the tick itself. */}
          {markers.filter((m) => m.zoomTo).map((m, i) => {
            const x = scales.toX(m.x)
            if (x < -6 || x > plotWidth + 6) return null
            return (
              <rect key={`z${i}`} data-export="skip" className="chart__marker-target" x={x - 6} y={m.tick ? plotHeight - 16 : 0} width={12}
                height={m.tick ? 16 : plotHeight} fill="transparent" onClick={() => setView(clamp(toAxis(m.zoomTo![0]), toAxis(m.zoomTo![1])))}>
                {m.title && <title>{m.title}</title>}
              </rect>
            )
          })}

          <text className="chart__label" x={plotWidth / 2} y={plotHeight + 34} textAnchor="middle">{xLabel}</text>
          <text className="chart__label" transform={`translate(${-MARGIN.left + 12},${plotHeight / 2}) rotate(-90)`} textAnchor="middle">{yLabel}</text>
        </g>
      </svg>
      )}

      {hasToolbar && width > 0 && (
        <div className="chart__toolbar">
          {zoomable && zoomed && <button type="button" onClick={() => pan(-0.25)} title={t('chart.pan_left')} aria-label={t('chart.pan_left')}>←</button>}
          {zoomable && zoomed && <button type="button" onClick={() => pan(0.25)} title={t('chart.pan_right')} aria-label={t('chart.pan_right')}>→</button>}
          {zoomable && <button type="button" onClick={() => zoomAround(0.5)} title={t('chart.zoom_in')} aria-label={t('chart.zoom_in')}>+</button>}
          {zoomable && <button type="button" onClick={() => zoomAround(2)} disabled={!zoomed} title={t('chart.zoom_out')} aria-label={t('chart.zoom_out')}>−</button>}
          {zoomable && zoomed && <button type="button" onClick={() => setView(null)} title={t('chart.reset')}>{t('chart.reset')}</button>}
          {exportAs && (
            <span className="chart__export">
              <button type="button" onClick={() => setMenuOpen((o) => !o)} aria-expanded={menuOpen} aria-haspopup="menu"
                title={t('chart.download')} aria-label={t('chart.download')}>⤓</button>
              {menuOpen && (
                <span className="chart__menu" role="menu" onKeyDown={(e) => e.key === 'Escape' && (e.stopPropagation(), setMenuOpen(false))}>
                  <button type="button" role="menuitem" onClick={() => download('png')}>PNG</button>
                  <button type="button" role="menuitem" onClick={() => download('svg')}>SVG</button>
                  <button type="button" role="menuitem" onClick={() => download('csv')}>{t('chart.data_csv')}</button>
                </span>
              )}
            </span>
          )}
        </div>
      )}

      {hovered && (
        <div className="chart__tooltip"
          style={{ left: Math.min(MARGIN.left + hx + 12, width - 170), top: Math.max(0, MARGIN.top + hy - 48) }}>
          {series.length > 1 && <div className="chart__tooltip-title">{hovered.label}</div>}
          <div>{xLabel}: <b>{formatX(hovered.x[hover!.index])}</b></div>
          <div>{yLabel}: <b>{formatY(hovered.y[hover!.index])}</b></div>
        </div>
      )}
    </div>
  )
}

/** Index of the point whose screen x is closest to px; assumes x is sorted ascending. */
function nearestIndex(x: number[], toScreen: (v: number) => number, px: number): number {
  if (x.length === 0) return -1
  let lo = 0
  let hi = x.length - 1
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (toScreen(x[mid]) < px) lo = mid
    else hi = mid
  }
  return Math.abs(toScreen(x[lo]) - px) <= Math.abs(toScreen(x[hi]) - px) ? lo : hi
}

function robustRange(values: number[]): [number, number] {
  const finite = values.filter(Number.isFinite).sort((a, b) => a - b)
  if (finite.length === 0) return [0, 1]
  const lo = finite[Math.floor(finite.length * 0.005)]
  const hi = finite[Math.ceil(finite.length * 0.995) - 1]
  const pad = (hi - lo || Math.abs(hi) || 1) * 0.08
  return [lo - pad, hi + pad]
}

function niceTicks(min: number, max: number, count: number): number[] {
  const span = max - min
  if (!(span > 0)) return [min]
  const raw = span / count
  const power = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map((f) => f * power).find((s) => s >= raw) ?? raw
  const ticks: number[] = []
  for (let v = Math.ceil(min / step) * step; v <= max + step * 1e-9; v += step)
    ticks.push(Number(v.toPrecision(12)))
  return ticks
}

function logTicks(min: number, max: number): number[] {
  const ticks: number[] = []
  for (let p = Math.floor(Math.log10(min)); p <= Math.ceil(Math.log10(max)); p++)
    for (const f of [1, 2, 5]) {
      const v = f * 10 ** p
      if (v >= min && v <= max) ticks.push(Number(v.toPrecision(12)))
    }
  // Zoomed in on a log axis, fewer than two decade ticks would leave the axis blank.
  return ticks.length >= 2 ? ticks : niceTicks(min, max, 4)
}
