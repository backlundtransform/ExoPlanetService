import type { Star, TransitIndexEntry } from '../types'

/** Colours of the Transit Lab layer on the star map: analysed stars, and those with an interesting candidate (--interesting). */
export const TRANSIT_COLOR = '#58a6ff'
export const INTERESTING_COLOR = '#d29922'

export const hasInteresting = (e: TransitIndexEntry | undefined) => (e?.interestingCandidates ?? 0) > 0

export const byStarId = (entries: TransitIndexEntry[]) => new Map(entries.map((e) => [e.starId, e]))

/**
 * The catalogue's stars plus any Transit Lab star that is not in it (TOI hosts), placed from the
 * position in the index. A catalogue star without coordinates takes them from the index too.
 */
export function withTransitStars(stars: Star[], entries: TransitIndexEntry[]): Star[] {
  const known = new Set(stars.map((s) => s.id))
  const positions = byStarId(entries)
  const filled = stars.map((s) => {
    const e = positions.get(s.id)
    return e && (s.ra == null || s.dec == null) && e.ra != null && e.dec != null ? { ...s, ra: e.ra, dec: e.dec } : s
  })
  const extra = entries
    .filter((e) => !known.has(e.starId) && e.ra != null && e.dec != null)
    .map<Star>((e) => ({
      id: e.starId, name: e.starName, nameHD: null, nameHIP: null, constellation: null, type: null, mass: null,
      radius: null, teff: null, luminosity: null, feH: null, age: null, apparMag: null, distance: e.distance ?? null,
      ra: e.ra!, dec: e.dec!, habZoneMin: null, habZoneMax: null, planets: null,
    }))
  return extra.length ? [...filled, ...extra] : filled
}
