import type { Planet, Star } from '../types'

// Turns the catalogue's numbers into what a planet could look like. Three kinds of values come out:
// measured (in the catalogue, or known for the Solar System), calculated (from physics) and assumed (picked at random, but the same
// every time, because nobody knows). The page shows which is which.

export type Source = 'measured' | 'calculated' | 'assumed'
export type Spin = 'locked' | 'resonant' | 'free'
export type WorldKind =
  | 'lava' | 'barren' | 'desert' | 'greenhouse' | 'temperate' | 'ocean' | 'ice'
  | 'neptune' | 'hot-neptune' | 'giant' | 'hot-giant'
export type Rgb = [number, number, number]

/** What the graphics lab can change; anything left out comes from the planet's own data. */
export interface Overrides {
  spin?: Spin
  /** Surface pressure, bar. */
  pressure?: number
  /** Share of the surface below sea level, 0–1. */
  water?: number
  clouds?: number
  /** Stellar flux relative to the planet's own. */
  flux?: number
  rings?: boolean
  life?: boolean
  seed?: number
}

export interface World {
  kind: WorldKind
  solid: boolean
  seed: number
  spin: Spin
  /** How sure the tidal calculation is: locking time well below the star's age, near it, or well above. */
  spinSure: boolean
  /** Time to slow an initial 12-hour day to synchronous rotation, billions of years. */
  lockGyr: number | null
  rotationHours: number
  /** Noon to noon, hours; null when the star stands still in the sky. */
  solarDayHours: number | null
  tiltDeg: number
  flux: number
  tempMean: number
  /** Warmest and coldest large-scale temperature, K. */
  tempMax: number
  tempMin: number
  /** Shape of the day–night temperature curve: exponent, and how much heat the air carries past the terminator. */
  tempPower: number
  tempWrap: number
  pressure: number
  water: number
  clouds: number
  /** Surface gravity, Earth = 1. */
  gravity: number
  radius: number
  craters: number
  dust: number
  life: boolean
  rings: boolean
  bands: number
  bandContrast: number
  storms: number
  /** Dark, middle and light surface or cloud colours (linear RGB). */
  palette: [Rgb, Rgb, Rgb]
  skyColor: Rgb
  starColor: Rgb
  starTeff: number
  /** Angular diameter of the star in the planet's sky, degrees (the Sun from Earth: 0.53). */
  starDiameterDeg: number
  sources: Record<'spin' | 'temperature' | 'pressure' | 'water' | 'gravity' | 'starSize', Source>
}

// ---------- Small helpers ----------

export const clamp = (x: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x))
export const mix = (a: number, b: number, t: number) => a + (b - a) * t
export const smoothstep = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}
const mixRgb = (a: Rgb, b: Rgb, t: number): Rgb => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)]

/** Repeatable random numbers (mulberry32): the same seed always gives the same planet. */
export function randomFrom(seed: number) {
  let a = Math.imul(seed + 1, 0x9e3779b1)
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Colour of a black body, linear RGB with the strongest channel at 1 (Tanner Helland's fit). */
export function blackbodyRgb(kelvin: number): Rgb {
  const t = clamp(kelvin, 1000, 20000) / 100
  const r = t <= 66 ? 255 : 329.7 * (t - 60) ** -0.1332
  const g = t <= 66 ? 99.47 * Math.log(t) - 161.12 : 288.12 * (t - 60) ** -0.0755
  const b = t >= 66 ? 255 : t <= 19 ? 0 : 138.52 * Math.log(t - 10) - 305.04
  const linear = [r, g, b].map((v) => (clamp(v, 0, 255) / 255) ** 2.2)
  const max = Math.max(...linear)
  return linear.map((v) => v / max) as Rgb
}

// ---------- Solar System: the values we do know ----------

interface Known {
  rotationHours: number
  tiltDeg: number
  pressure?: number
  water?: number
  clouds?: number
  rings?: boolean
  life?: boolean
  bandContrast?: number
  storms?: number
}
const SOLAR_SYSTEM: Record<string, Known> = {
  Mercury: { rotationHours: 1407.6, tiltDeg: 0, pressure: 0, water: 0 },
  Venus: { rotationHours: 5832.5, tiltDeg: 3, pressure: 92, water: 0, clouds: 1 },
  Tellus: { rotationHours: 23.93, tiltDeg: 23.4, pressure: 1, water: 0.71, clouds: 0.5, life: true },
  Mars: { rotationHours: 24.62, tiltDeg: 25.2, pressure: 0.006, water: 0, clouds: 0.05 },
  Jupiter: { rotationHours: 9.93, tiltDeg: 3.1, bandContrast: 1, storms: 1 },
  Saturn: { rotationHours: 10.7, tiltDeg: 26.7, rings: true, bandContrast: 0.45, storms: 0 },
  Uranus: { rotationHours: 17.2, tiltDeg: 97.8, bandContrast: 0.08, storms: 0 },
  Neptune: { rotationHours: 16.1, tiltDeg: 28.3, bandContrast: 0.3, storms: 1 },
}

// ---------- Rotation ----------

const G = 6.674e-11
const AU = 1.496e11
const EARTH_MASS = 5.972e24
const EARTH_RADIUS = 6.371e6
const SUN_MASS = 1.989e30
const SECONDS_PER_GYR = 3.156e16
const SUN_RADIUS_AU = 0.00465

/** Tidal locking time (Gladman et al. 1996) from a 12-hour day, in billions of years. */
function lockingTime(massEarth: number, radiusEarth: number, starMass: number, au: number, solid: boolean) {
  const m = massEarth * EARTH_MASS
  const r = radiusEarth * EARTH_RADIUS
  const spin = (2 * Math.PI) / (12 * 3600)
  const inertia = (solid ? 0.35 : 0.25) * m * r ** 2
  // Tidal quality Q over Love number k2: rock dissipates far better than gas.
  const qOverK2 = solid ? 100 / 0.3 : radiusEarth > 6 ? 1e5 / 0.4 : 1e4 / 0.3
  return (spin * (au * AU) ** 6 * inertia * qOverK2) / (3 * G * (starMass * SUN_MASS) ** 2 * r ** 5) / SECONDS_PER_GYR
}

/** Spin relative to orbital motion for a fluid planet on an eccentric orbit (Hut 1981). */
function pseudoSynchronous(e: number) {
  const e2 = e * e
  return (1 + 7.5 * e2 + 5.625 * e2 ** 2 + 0.3125 * e2 ** 3) / ((1 - e2) ** 1.5 * (1 + 3 * e2 + 0.375 * e2 ** 2))
}

// ---------- Colours ----------

/** Rock: dark, middle, light. */
const ROCK: Record<'iron' | 'basalt' | 'granite' | 'tan' | 'rust' | 'sulphur', [Rgb, Rgb, Rgb]> = {
  iron: [[0.045, 0.04, 0.038], [0.13, 0.115, 0.105], [0.3, 0.27, 0.24]],
  basalt: [[0.03, 0.03, 0.033], [0.1, 0.098, 0.1], [0.26, 0.25, 0.245]],
  granite: [[0.08, 0.07, 0.065], [0.24, 0.2, 0.17], [0.46, 0.41, 0.36]],
  tan: [[0.12, 0.07, 0.04], [0.36, 0.22, 0.12], [0.62, 0.45, 0.28]],
  rust: [[0.09, 0.028, 0.014], [0.33, 0.11, 0.04], [0.58, 0.28, 0.13]],
  sulphur: [[0.14, 0.07, 0.02], [0.42, 0.26, 0.08], [0.72, 0.54, 0.26]],
}

// Cloud-top colours by temperature, after the giant-planet classes of Sudarsky et al. (2000): ammonia
// clouds, water clouds, clear blue air, dark alkali metals, then silicate clouds that glow.
type GasStop = [kelvin: number, dark: Rgb, mid: Rgb, light: Rgb]
const GIANT: GasStop[] = [
  [60, [0.1, 0.2, 0.36], [0.22, 0.38, 0.55], [0.5, 0.66, 0.78]],
  [130, [0.26, 0.11, 0.045], [0.56, 0.36, 0.2], [0.84, 0.74, 0.58]],
  [190, [0.34, 0.17, 0.08], [0.64, 0.46, 0.29], [0.9, 0.82, 0.68]],
  [290, [0.36, 0.43, 0.52], [0.66, 0.73, 0.8], [0.94, 0.96, 0.98]],
  [450, [0.02, 0.08, 0.26], [0.06, 0.2, 0.5], [0.22, 0.44, 0.74]],
  [1150, [0.008, 0.025, 0.11], [0.02, 0.08, 0.28], [0.08, 0.2, 0.46]],
  [1400, [0.015, 0.012, 0.03], [0.06, 0.045, 0.075], [0.19, 0.13, 0.13]],
  [1800, [0.05, 0.012, 0.01], [0.2, 0.055, 0.03], [0.46, 0.2, 0.1]],
]
const NEPTUNE: GasStop[] = [
  [55, [0.04, 0.13, 0.42], [0.1, 0.27, 0.64], [0.4, 0.62, 0.86]],
  [80, [0.2, 0.46, 0.56], [0.36, 0.64, 0.71], [0.64, 0.84, 0.87]],
  [200, [0.3, 0.42, 0.46], [0.52, 0.64, 0.66], [0.8, 0.86, 0.85]],
  [300, [0.22, 0.4, 0.54], [0.45, 0.64, 0.74], [0.86, 0.93, 0.95]],
  [550, [0.27, 0.22, 0.34], [0.48, 0.41, 0.53], [0.74, 0.68, 0.76]],
  [1000, [0.11, 0.06, 0.08], [0.26, 0.15, 0.16], [0.48, 0.32, 0.28]],
  [1600, [0.07, 0.02, 0.015], [0.25, 0.08, 0.04], [0.5, 0.24, 0.12]],
]

function gasPalette(kelvin: number, giant: boolean, tint: number): [Rgb, Rgb, Rgb] {
  const stops = giant ? GIANT : NEPTUNE
  const next = stops.findIndex((s) => s[0] > kelvin)
  const hi = next === -1 ? stops.length - 1 : next
  const lo = next === -1 ? hi : Math.max(0, next - 1)
  const t = hi === lo ? 0 : (kelvin - stops[lo][0]) / (stops[hi][0] - stops[lo][0])
  // A little warmer or cooler, so two planets at the same temperature still differ.
  const shift: Rgb = [1 + 0.22 * tint, 1 + 0.04 * tint, 1 - 0.22 * tint]
  return [1, 2, 3].map((i) =>
    mixRgb(stops[lo][i] as Rgb, stops[hi][i] as Rgb, t).map((v, c) => clamp(v * shift[c])) as Rgb) as [Rgb, Rgb, Rgb]
}

// ---------- The model ----------

const isGasClass = (planet: Planet) => {
  const c = planet.massClass?.toLowerCase()
  return !c || c === 'neptunian' || c === 'jovian'
}

export function deriveWorld(planet: Planet, star: Star, o: Overrides = {}): World {
  const seed = o.seed ?? planet.id
  const rnd = randomFrom(seed)
  // Drawn in a fixed order, so an override never changes the other random values.
  const r = {
    rotation: rnd(), tilt: rnd(), pressure: rnd(), water: rnd(), clouds: rnd(), rock: rnd(),
    tint: rnd(), contrast: rnd(), storms: rnd(), rings: rnd(),
  }
  const known: Known | undefined = star.name === 'Sun' ? SOLAR_SYSTEM[planet.name] : undefined

  const radius = planet.radius ?? (isGasClass(planet) ? 10 : 1)
  const mass = planet.mass ?? (isGasClass(planet) ? 100 : radius ** 3.7)
  const teff = star.teff ?? 5500
  const au = planet.semMajorAxis ?? planet.meanDistance ?? 1
  const age = star.age ?? 5
  const period = planet.period ?? 365.25 * Math.sqrt(au ** 3 / (star.mass ?? 1))
  const eccentricity = planet.eccentricity ?? 0
  const gravity = planet.gravity ?? mass / radius ** 2
  const escape = planet.escVel ?? Math.sqrt(mass / radius)
  const baseFlux = planet.sFluxMean
    ?? (star.luminosity != null ? star.luminosity / au ** 2 : ((planet.teqMean ?? 255) / 254.6) ** 4)
  const flux = Math.max(1e-6, baseFlux * (o.flux ?? 1))

  // Rock or gas: compare with the radius a ball of Earth-like rock of this mass would have.
  const bloat = radius / mass ** 0.27
  const solid = !isGasClass(planet) && radius < 2.6 && !(radius > 1.7 && bloat > 1.25)

  // --- Rotation ---
  const lockGyr = known ? null : lockingTime(mass, radius, star.mass ?? 1, au, solid)
  const slowed = lockGyr != null && lockGyr < age
  const spin: Spin = o.spin
    ?? (known ? (planet.name === 'Mercury' ? 'resonant' : 'free')
      : !slowed ? 'free' : eccentricity < 0.1 ? 'locked' : solid ? 'resonant' : 'free')
  const spinSure = known != null || (lockGyr != null && (lockGyr < age / 10 || lockGyr > age * 10))
  const rotationHours = spin === 'locked' ? period * 24
    : spin === 'resonant' ? (period * 24) / 1.5
      : known?.rotationHours
        ?? (slowed && !solid ? (period * 24) / pseudoSynchronous(eccentricity)
          : solid ? 10 * 4 ** r.rotation : 9 + 9 * r.rotation)
  const beat = Math.abs(1 / rotationHours - 1 / (period * 24))
  const solarDayHours = spin === 'locked' || beat < 1e-9 ? null
    : known && planet.name === 'Venus' ? 2802 // it spins backwards
      : 1 / beat
  const tiltDeg = known?.tiltDeg ?? (spin === 'free' && !slowed ? 45 * r.tilt ** 1.5 : 0)

  // --- Atmosphere ---
  // Cosmic shoreline (Zahnle & Catling 2017): escape velocity against starlight. Red dwarfs strip
  // harder, because more of their light is X-ray and extreme ultraviolet.
  const stripping = teff < 3350 ? 30 : teff < 3900 ? 10 : teff < 5200 ? 3 : 1
  const retention = escape ** 4 / (flux * stripping)
  const runaway = flux > (spin === 'locked' ? 1.4 : 1.2)
  const keepsAir = retention > 0.025
  const pressure = !solid ? 1
    : o.pressure ?? known?.pressure
      ?? (!keepsAir ? 0
        : runaway ? 15 + 80 * r.pressure
          : flux > 0.25 ? Math.max(0.4 + 2 * r.pressure, Math.min(5, retention ** 2.2))
            : Math.min(3, retention ** 2.2))

  // --- Temperature ---
  const albedo = !solid ? 0.3 : pressure > 10 ? 0.75 : pressure > 0.1 ? 0.3 : 0.12
  const equilibrium = 278.3 * (flux * (1 - albedo)) ** 0.25
  let tempMean: number
  if (solid) {
    // Grey greenhouse fitted to Earth (+33 K) and Venus (+500 K). Farther out, volcanic CO2 is
    // assumed to build up, as the carbonate–silicate cycle does on Earth.
    const co2 = pressure > 0.1 && pressure <= 10 && !known ? clamp(flux ** -2, 1, 5) : 1
    tempMean = equilibrium * (1 + 0.75 * 0.85 * pressure ** 1.12 * co2) ** 0.25
    // The same cycle works as a thermostat: warmth speeds up weathering, which removes CO2 again.
    if (co2 > 1 && o.pressure == null) tempMean = Math.min(tempMean, Math.max(288, equilibrium))
  } else {
    // Heat left from formation matters for young, heavy planets (Burrows et al. 2001).
    const internal = 1550 * Math.max(age, 0.01) ** -0.32 * (mass / 15900) ** 0.83
    tempMean = (equilibrium ** 4 + Math.min(internal, 2000) ** 4) ** 0.25
  }
  if (known && planet.tsMean != null && o.flux == null && o.pressure == null) tempMean = planet.tsMean

  const carry = solid ? pressure / (pressure + 0.15) : clamp(1.15 - tempMean / 3500, 0.35, 0.9)
  const bare = equilibrium * Math.SQRT2
  let tempMax: number, tempMin: number
  if (spin === 'locked' || (solid && pressure < 0.05)) {
    tempMax = solid ? mix(bare, tempMean * 1.1, carry) : tempMean * mix(1.35, 1.05, carry)
    // Ground that turns into the light again before it has cooled keeps some warmth through the night.
    const night = spin === 'locked' ? 0.12 : spin === 'resonant' ? 0.25 : 0.55
    tempMin = solid ? mix(Math.max(40, equilibrium * night), tempMean * 0.82, carry) : tempMean * mix(0.45, 0.95, carry)
  } else {
    const gradient = (0.2 * tempMean) / (1 + pressure / 8)
    tempMax = tempMean + gradient / 3
    tempMin = tempMean - (gradient * 2) / 3
  }

  if (known && planet.tsMin != null && planet.tsMax != null && o.flux == null && o.pressure == null) {
    tempMin = planet.tsMin
    tempMax = planet.tsMax
  }

  // --- Water ---
  const waterPossible = solid && (pressure > 0.006 ? tempMean < 350 : tempMean < 180)
  const wet = bloat > 1.06 ? 0.85 + 0.15 * r.water : flux < 0.25 ? 0.5 + 0.5 * r.water : 0.1 + 0.85 * r.water
  const water = !solid ? 0 : o.water ?? known?.water ?? (waterPossible ? wet : 0)
  const thawed = tempMax > 268

  const clouds = o.clouds ?? known?.clouds
    ?? (!solid ? 1 : pressure > 10 ? 1 : pressure < 0.01 ? 0 : water > 0 && thawed ? 0.3 + 0.4 * r.clouds : 0.15 * r.clouds)
  const dust = solid && water < 0.02 && pressure > 0.001 && pressure < 0.3 ? 1 : 0

  const kind: WorldKind = !solid
    ? radius > 6 ? (tempMean > 900 ? 'hot-giant' : 'giant') : tempMean > 500 ? 'hot-neptune' : 'neptune'
    : tempMax > 1400 ? 'lava'
      : pressure > 10 && tempMean > 400 ? 'greenhouse'
        : water > 0.02 ? (!thawed ? 'ice' : water > 0.85 ? 'ocean' : 'temperate')
          : pressure > 0.003 ? 'desert' : 'barren'

  // --- Colours ---
  const rock = pressure > 10 ? ROCK.sulphur
    : kind === 'lava' ? ROCK.basalt
      : dust ? ROCK.rust
        : bloat < 0.94 ? ROCK.iron
          : pressure > 0.1 ? (r.rock < 0.4 ? ROCK.tan : r.rock < 0.7 ? ROCK.granite : ROCK.rust)
            : r.rock < 0.45 ? ROCK.basalt : r.rock < 0.8 ? ROCK.granite : ROCK.tan
  const giant = radius > 6
  const palette = solid
    ? rock.map((c) => mixRgb(c, c.map((v, i) => v * [1.25, 1, 0.8][i]) as Rgb, r.tint)) as [Rgb, Rgb, Rgb]
    : gasPalette(tempMean, giant, known ? 0 : r.tint * 2 - 1)

  const starColor = blackbodyRgb(teff)
  // Rayleigh scattering (blue strongest) of this star's light; dust and sulphur clouds give their own colour.
  const scattered = [0.2, 0.44, 1].map((v, i) => v * starColor[i]) as Rgb
  const brightest = Math.max(...scattered)
  const rayleigh = scattered.map((v) => (v / brightest) * 0.85) as Rgb
  const skyColor: Rgb = !solid ? mixRgb(rayleigh, palette[1], 0.3)
    : pressure > 10 ? [0.78, 0.42, 0.13]
      : dust ? [0.62, 0.4, 0.24] : rayleigh

  return {
    kind, solid, seed, spin, spinSure: o.spin == null && spinSure, lockGyr, rotationHours, solarDayHours, tiltDeg, flux,
    tempMean, tempMax, tempMin,
    tempPower: mix(solid ? 0.25 : 0.6, 1, carry), tempWrap: carry,
    pressure, water, clouds, gravity, radius,
    craters: solid && kind !== 'lava' ? (1 - smoothstep(0.0005, 0.05, pressure)) * (1 - 0.6 * water) : 0,
    dust,
    life: o.life ?? known?.life ?? false,
    rings: o.rings ?? known?.rings ?? (!solid && equilibrium < 250 && r.rings < 0.3),
    // Fast spin cuts the air into many narrow jets; a locked planet gets a few broad ones.
    bands: spin === 'locked' ? 2.5 : clamp(Math.sqrt(radius) * (20 / Math.max(rotationHours, 8)), 2.5, 9),
    bandContrast: known?.bandContrast ?? (giant ? 0.45 + 0.55 * r.contrast : 0.1 + 0.4 * r.contrast),
    storms: known?.storms ?? (r.storms > 0.45 ? 1 : 0),
    palette, skyColor, starColor, starTeff: teff,
    starDiameterDeg: (2 * Math.atan(((star.radius ?? 1) * SUN_RADIUS_AU) / au) * 180) / Math.PI,
    sources: {
      spin: o.spin ? 'assumed' : known ? 'measured' : 'calculated',
      temperature: known && o.flux == null && o.pressure == null ? 'measured' : 'calculated',
      pressure: o.pressure == null && known?.pressure != null ? 'measured' : o.pressure == null && !keepsAir ? 'calculated' : 'assumed',
      water: o.water == null && known?.water != null ? 'measured' : o.water == null && !waterPossible ? 'calculated' : 'assumed',
      gravity: planet.gravity != null ? 'measured' : 'calculated',
      starSize: 'calculated',
    },
  }
}

/** Large-scale temperature, K, at a place: cosine of the angle to the substellar point, and sine of latitude. */
export function temperatureAt(w: World, cosStar: number, sinLat: number): number {
  if (w.spin === 'locked') {
    const x = Math.max(0, mix(cosStar, cosStar * 0.5 + 0.5, w.tempWrap))
    return w.tempMin + (w.tempMax - w.tempMin) * x ** w.tempPower
  }
  return w.tempMean + latitudeGradient(w) * (1 / 3 - sinLat ** 2)
}

/** Equator-to-pole temperature difference, K. */
export const latitudeGradient = (w: World) => (0.2 * w.tempMean) / (1 + w.pressure / 8)
