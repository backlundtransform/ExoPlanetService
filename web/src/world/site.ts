import { temperatureAt, type World } from './physics'
import type { Planet } from '../types'

export type Site = 'noon' | 'twilight' | 'night' | 'equator' | 'middle' | 'pole'
export const sitesFor = (w: World): Site[] =>
  w.spin === 'locked' ? ['noon', 'twilight', 'night'] : ['equator', 'middle', 'pole']

const RAD = Math.PI / 180
const LATITUDE: Record<Site, number> = { noon: 4, twilight: 4, night: 4, equator: 3, middle: 42, pole: 78 }
/** Hour angle of the star on a locked planet, degrees: 0 is overhead, −90 is on the eastern horizon. */
const HOUR_ANGLE: Partial<Record<Site, number>> = { noon: -56, twilight: -84, night: 168 }

export type Direction = [east: number, up: number, south: number]

function direction(latDeg: number, decDeg: number, hourAngle: number): Direction {
  const lat = latDeg * RAD, dec = decDeg * RAD
  return [
    -Math.cos(dec) * Math.sin(hourAngle),
    Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(hourAngle),
    -(Math.cos(lat) * Math.sin(dec) - Math.sin(lat) * Math.cos(dec) * Math.cos(hourAngle)),
  ]
}

/** Latitude the star stands above: early summer in the north, held still. */
const declination = (w: World) => Math.min(w.tiltDeg * 0.5, 30)

/**
 * Hour angle of the star, radians. `hours` is time since the visit began, `clock` the local time
 * at that moment (0–1, 0.5 is noon).
 */
export function starHourAngle(w: World, site: Site, hours: number, clock: number, planet: Planet): number {
  if (w.spin === 'locked' || w.solarDayHours == null) {
    // On an eccentric orbit even a locked planet rocks a little: libration.
    const wobble = 2 * (planet.eccentricity ?? 0) * Math.sin((2 * Math.PI * hours) / ((planet.period ?? 1) * 24))
    return (HOUR_ANGLE[site] ?? 0) * RAD + wobble
  }
  return (clock + hours / w.solarDayHours - 0.5) * 2 * Math.PI
}

export const starDirection = (w: World, site: Site, hourAngle: number) => direction(LATITUDE[site], declination(w), hourAngle)

/** Large-scale temperature at the site, K. */
export function siteTemperature(w: World, site: Site): number {
  const star = starDirection(w, site, (HOUR_ANGLE[site] ?? 0) * RAD)
  return temperatureAt(w, star[1], Math.sin(LATITUDE[site] * RAD))
}

export interface Neighbour {
  planet: Planet
  direction: Direction
  /** From the neighbour towards the star, in the same axes. */
  toStar: Direction
  diameterDeg: number
}

const EARTH_RADIUS_AU = 4.26e-5

/** Where the system's other planets stand in the sky, from circular orbits in one plane. */
export function neighbours(w: World, site: Site, home: Planet, planets: Planet[], hours: number, hourAngle: number): Neighbour[] {
  const place = (p: Planet) => {
    const a = p.meanDistance ?? 0
    // The catalogue has no orbital phases, so the starting places are made up (but always the same).
    const angle = ((p.id * 0.618034) % 1) * 2 * Math.PI + (2 * Math.PI * hours) / ((p.period ?? 1e6) * 24)
    return { a, angle }
  }
  const me = place(home)
  if (!me.a) return []
  const star = starDirection(w, site, hourAngle)
  return planets.filter((p) => p.id !== home.id && p.meanDistance).map((planet) => {
    const it = place(planet)
    const between = it.angle - me.angle
    // Seen from home: x towards the star, y along the orbit.
    const x = me.a - it.a * Math.cos(between), y = -it.a * Math.sin(between)
    const distance = Math.hypot(x, y)
    const d = direction(LATITUDE[site], declination(w), hourAngle - Math.atan2(y, x))
    const toStar = star.map((v, i) => v * me.a - d[i] * distance) as Direction
    const length = Math.hypot(...toStar) || 1
    return {
      planet, direction: d,
      toStar: toStar.map((v) => v / length) as Direction,
      diameterDeg: (2 * Math.atan(((planet.radius ?? 1) * EARTH_RADIUS_AU) / distance)) / RAD,
    }
  })
}
