// Shapes of the ExoplanetHunter API responses (see docs/api-compatibility.md).
// Units: star mass/radius/luminosity in solar units, distance in parsecs, RA in hours,
// Dec in degrees; planet mass/radius in Earth units, distances in AU, period in days.

export interface Star {
  id: number
  name: string
  nameHD: string | null
  nameHIP: string | null
  constellation: string | null
  type: string | null
  mass: number | null
  radius: number | null
  teff: number | null
  luminosity: number | null
  feH: number | null
  age: number | null
  apparMag: number | null
  distance: number | null
  ra: number | null
  dec: number | null
  habZoneMin: number | null
  habZoneMax: number | null
  /** Number of planets. */
  planets: number | null
}

export interface Planet {
  id: number
  name: string
  zoneClass: string | null
  massClass: string | null
  compositionClass: string | null
  mass: number | null
  radius: number | null
  density: number | null
  gravity: number | null
  escVel: number | null
  sFluxMean: number | null
  teqMean: number | null
  tsMean: number | null
  tsMin: number | null
  tsMax: number | null
  period: number | null
  semMajorAxis: number | null
  eccentricity: number | null
  meanDistance: number | null
  inclination: number | null
  esi: number | null
  habitable: boolean | null
  disc_Method: string | null
  disc_Year: number | null
}

export interface StarPlanets {
  id: number
  name: string
  planets: Planet[]
}

/** Item of /api/ExoSolarSystems/GetHabitablePlanets. */
export interface HabitablePlanet {
  name: string
  star: { name: string } | null
}

export interface StarSystem {
  star: Star
  planets: Planet[]
}

// --- Transit Lab (/api/v2/Transits) ---
// Times are BTJD (BJD − 2457000), flux is normalised to 1, depths in ppm, durations in hours.

export interface TransitIndexEntry {
  starId: number
  starName: string
  ticId: number
  sectors: number[]
  candidates: number
  knownPlanetsFound: number
  knownPlanets: number
  generatedAt: string
  /** Absent in results written before these fields existed. */
  vettingModel?: string | null
  /** Highest planet score among signals that match no known planet and are no secondary eclipse. */
  topUnmatchedScore?: number | null
  interestingCandidates?: number
  candidateList?: CandidateSummary[]
  /** Right ascension (hours), declination (degrees), distance (parsecs), for the star map. */
  ra?: number | null
  dec?: number | null
  distance?: number | null
}

/** One candidate in short, in the index: index is its place in the star's result. */
export interface CandidateSummary {
  index: number
  periodDays: number
  depthPpm: number
  durationHours: number
  snr: number
  vettingScore: number | null
  transitsObserved: number | null
  cleanTransits: number | null
  matchedPlanet: string | null
  secondaryEclipseOf: string | null
  interesting: boolean
}

/** Two equally long arrays, e.g. time and flux, or period and power. */
export interface Series {
  x: number[]
  y: number[]
}

export interface TransitCandidate {
  periodDays: number
  epochBtjd: number
  depthPpm: number
  durationHours: number
  radiusRatio: number
  snr: number
  oddEvenDepthRatio: number
  score: number
  /** Vetting model's probability (0–1) that the signal is a planet; absent or null when not scored. */
  vettingScore?: number | null
  /** Transits with data, counted when vetted; too few and there is no vettingScore. */
  transitsObserved?: number | null
  /** Of transitsObserved, those fully covered and away from gaps and other candidates' transits. */
  cleanTransits?: number | null
  disposition: string
  warnings: string[]
  /** Phase −0.5…0.5 (transit at 0) against flux. */
  folded: Series
  matchedPlanet: string | null
  secondaryEclipseOf: string | null
  /** Unmatched, planet score ≥ 0.7 and enough clean transits: highlighted, not a discovery. */
  interesting?: boolean
  /** The light curve around each transit (analysis version 8 and later). */
  transits?: TransitCutout[]
}

/** The detrended light curve around one transit: x hours from mid-transit, y relative flux (10-minute bins). */
export interface TransitCutout {
  epochBtjd: number
  /** Counts transits from the first in the data: 0, 1, 2 … (odd and even). */
  number: number
  /** Fully covered, away from gaps and other candidates' transits. */
  clean: boolean
  points: Series
}

export type KnownPlanetStatus = 'found' | 'found-at-harmonic' | 'not-found' | 'out-of-range' | 'no-period'

export interface KnownPlanetMatch {
  name: string
  periodDays: number | null
  status: KnownPlanetStatus
  candidateIndex: number | null
}

export interface TransitResult {
  starId: number
  starName: string
  ticId: number
  mission: string
  sectors: number[]
  points: number
  generatedAt: string
  /** Version of the analysis that wrote the result; 0 or absent for the oldest results. */
  analysisVersion?: number
  lightCurve: Series
  periodogram: Series
  candidates: TransitCandidate[]
  knownPlanets: KnownPlanetMatch[]
  /** Name of the vetting model that scored the candidates, if any. */
  vettingModel?: string | null
}
