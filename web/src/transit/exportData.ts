import { Capacitor } from '@capacitor/core'
import type { TransitResult } from '../types'

export type Cell = string | number | boolean | null | undefined

/** Lines of provenance written as `#` comments at the top of every CSV, so an exported file can be traced. */
export function provenance(result: TransitResult, what: string): string[] {
  return [
    `Exoplanet Hunter Transit Lab: ${what}`,
    `Star: ${result.starName} (TIC ${result.ticId}), ${result.mission} sectors ${result.sectors.join(' ')}`,
    `Source: https://exoplanethunter.com/astro3d/transit/${result.starId}`,
    `Analysis version: ${result.analysisVersion ?? 'unknown'}; vetting model: ${result.vettingModel ?? 'none'}`,
    `Generated: ${result.generatedAt}; exported: ${new Date().toISOString()}`,
    'Times are BTJD (BJD - 2457000); flux is relative (1 = out of transit)',
  ]
}

/** A CSV with optional `#` comment lines, a header row and data rows. Numbers keep full precision. */
export function toCsv(header: string[], rows: Cell[][], comments: string[] = []): string {
  const cell = (v: Cell) => {
    if (v == null) return ''
    if (typeof v === 'number') return Number.isFinite(v) ? String(v) : ''
    const s = String(v)
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  return [...comments.map((c) => `# ${c}`), header.map(cell).join(','), ...rows.map((r) => r.map(cell).join(','))].join('\n') + '\n'
}

/** File-name friendly version of a star name: "HD 136352" → "HD_136352". */
export const fileSafe = (name: string) => name.replace(/[^\w.-]+/g, '_').replace(/^_+|_+$/g, '') || 'star'

/**
 * Saves a file: a download in the browser; in the Android app the file is written to the cache
 * and handed to the share sheet (save to Files, send by mail, open in another app).
 */
export async function saveFile(fileName: string, content: string | Blob, mime: string): Promise<void> {
  const blob = typeof content === 'string' ? new Blob([content], { type: `${mime};charset=utf-8` }) : content
  if (!Capacitor.isNativePlatform()) {
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = fileName
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
    return
  }
  const [{ Filesystem, Directory, Encoding }, { Share }] = await Promise.all([import('@capacitor/filesystem'), import('@capacitor/share')])
  const written =
    typeof content === 'string'
      ? await Filesystem.writeFile({ path: fileName, data: content, directory: Directory.Cache, encoding: Encoding.UTF8 })
      : await Filesystem.writeFile({ path: fileName, data: await toBase64(blob), directory: Directory.Cache })
  await Share.share({ title: fileName, files: [written.uri] })
}

function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '')
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}

/**
 * The public address of the current view. In the Android app the page runs at https://localhost/,
 * which means nothing to anyone else, so the same path is put on the website instead.
 */
export function shareableUrl(): string {
  if (!Capacitor.isNativePlatform()) return window.location.href
  const { pathname, search, hash } = window.location
  return `https://exoplanethunter.com/astro3d${pathname}${search}${hash}`
}

/** Copies text to the clipboard; falls back to a hidden text area where the Clipboard API is missing. */
export async function copyText(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text)
    return
  } catch {
    // fall through
  }
  const area = document.createElement('textarea')
  area.value = text
  area.style.position = 'fixed'
  area.style.opacity = '0'
  document.body.appendChild(area)
  area.select()
  document.execCommand('copy')
  area.remove()
}

/** SVG presentation properties copied inline, so an exported chart looks the same outside the page's CSS. */
const DRAWN = new Set(['path', 'line', 'rect', 'circle', 'text'])
const STYLE_PROPS = ['fill', 'stroke', 'stroke-width', 'stroke-dasharray', 'opacity', 'font-size', 'font-family', 'font-weight', 'text-anchor']

/**
 * A standalone copy of a chart's SVG: computed styles inlined, the page background behind it,
 * and interaction-only elements (crosshair, selection, click targets) left out.
 */
export function standaloneSvg(svg: SVGSVGElement): string {
  const clone = svg.cloneNode(true) as SVGSVGElement
  const source = [svg, ...svg.querySelectorAll('*')]
  const target = [clone, ...clone.querySelectorAll('*')]
  source.forEach((element, i) => {
    const copy = target[i] as SVGElement
    copy.removeAttribute('class')
    copy.removeAttribute('style')
    if (!DRAWN.has(element.tagName) || element.closest('clipPath')) return
    const style = getComputedStyle(element)
    for (const prop of STYLE_PROPS) {
      const value = style.getPropertyValue(prop)
      if (value) copy.style.setProperty(prop, value)
    }
  })
  clone.querySelectorAll('[data-export="skip"]').forEach((e) => e.remove())
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
  const background = document.createElementNS('http://www.w3.org/2000/svg', 'rect')
  background.setAttribute('width', '100%')
  background.setAttribute('height', '100%')
  background.setAttribute('fill', getComputedStyle(document.body).backgroundColor || '#0d1117')
  clone.insertBefore(background, clone.firstChild)
  return `<?xml version="1.0" encoding="UTF-8"?>\n${new XMLSerializer().serializeToString(clone)}`
}

/** Renders a standalone SVG to a PNG at `scale` × its size. */
export function svgToPng(svgText: string, width: number, height: number, scale = 2): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(new Blob([svgText], { type: 'image/svg+xml' }))
    const image = new Image()
    image.onload = () => {
      const canvas = document.createElement('canvas')
      canvas.width = Math.round(width * scale)
      canvas.height = Math.round(height * scale)
      const context = canvas.getContext('2d')
      if (!context) return reject(new Error('Canvas is not available'))
      context.scale(scale, scale)
      context.drawImage(image, 0, 0, width, height)
      URL.revokeObjectURL(url)
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('PNG export failed'))), 'image/png')
    }
    image.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('SVG could not be rendered'))
    }
    image.src = url
  })
}

/** BTJD is BJD − 2457000 (TESS). */
export const BTJD_OFFSET = 2457000

export type StarTable = 'light-curve' | 'periodogram' | 'candidates' | 'folded' | 'transits'

/** One of the star's tables as CSV, with provenance comments and machine-friendly column names. */
export function starCsv(result: TransitResult, table: StarTable): string {
  const comments = (what: string) => provenance(result, what)
  switch (table) {
    case 'light-curve':
      return toCsv(['time_btjd', 'flux'], result.lightCurve.x.map((x, i) => [x, result.lightCurve.y[i]]),
        comments('detrended light curve in 10-minute bins'))
    case 'periodogram':
      return toCsv(['period_days', 'bls_power'], result.periodogram.x.map((x, i) => [x, result.periodogram.y[i]]),
        comments('BLS periodogram'))
    case 'candidates':
      return toCsv(
        ['candidate', 'period_days', 'epoch_btjd', 'epoch_bjd', 'duration_hours', 'depth_ppm', 'radius_ratio', 'snr',
          'odd_even_depth_ratio', 'bls_score', 'vetting_score', 'transits_observed', 'clean_transits', 'interesting',
          'matched_planet', 'secondary_eclipse_of', 'disposition', 'warnings'],
        result.candidates.map((c, i) => [
          i + 1, c.periodDays, c.epochBtjd, c.epochBtjd + BTJD_OFFSET, c.durationHours, c.depthPpm, c.radiusRatio, c.snr,
          c.oddEvenDepthRatio, c.score, c.vettingScore, c.transitsObserved, c.cleanTransits, c.interesting ?? false,
          c.matchedPlanet, c.secondaryEclipseOf, c.disposition, c.warnings.join('; '),
        ]),
        comments('transit candidates; vetting_score is the model probability of a planet, not a confirmation'))
    case 'folded':
      return toCsv(['candidate', 'phase', 'flux'],
        result.candidates.flatMap((c, i) => c.folded.x.map((x, j) => [i + 1, x, c.folded.y[j]])),
        comments('light curve folded on each candidate period; phase 0 is mid-transit'))
    case 'transits':
      return toCsv(['candidate', 'transit', 'epoch_btjd', 'clean', 'hours_from_mid', 'flux'],
        result.candidates.flatMap((c, i) =>
          (c.transits ?? []).flatMap((tr) => tr.points.x.map((x, j) => [i + 1, tr.number + 1, tr.epochBtjd, tr.clean, x, tr.points.y[j]]))),
        comments('light curve around each transit (10-minute bins); transit counts from the first in the data'))
  }
}

/** A candidate's ephemeris as plain text, to paste into other tools. */
export function ephemerisText(result: TransitResult, index: number): string {
  const c = result.candidates[index]
  return [
    `${result.starName} (TIC ${result.ticId}), Transit Lab candidate ${index + 1}`,
    `Period: ${c.periodDays} d`,
    `Epoch: BTJD ${c.epochBtjd} = BJD_TDB ${(c.epochBtjd + BTJD_OFFSET).toFixed(6)}`,
    `Duration: ${c.durationHours} h`,
    `Depth: ${Math.round(c.depthPpm)} ppm`,
    `SNR: ${c.snr}`,
    ...(c.vettingScore != null && !c.secondaryEclipseOf ? [`Vetting score: ${c.vettingScore} (${result.vettingModel ?? 'model'})`] : []),
    `Source: https://exoplanethunter.com/astro3d/transit/${result.starId}#candidate-${index + 1}`,
  ].join('\n')
}
