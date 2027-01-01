import * as THREE from 'three'
import { clamp, mix, randomFrom, smoothstep, type World } from './physics'

/** What lies at height 0: the numbers are uSea in the ground shader. */
export type Sea = 0 | 1 | 2 | 3 | 4
export const SEA = { none: 0, water: 1, ice: 2, lava: 3, cloud: 4 } as const

export const TERRAIN_SIZE = 7000 // metres from the middle to the edge
export const WALK_RADIUS = 900

/** The sea at a place with this temperature. */
export function seaAt(w: World, kelvin: number): Sea {
  if (!w.solid) return SEA.cloud
  if (kelvin > 1250) return SEA.lava
  if (w.water > 0.02) return kelvin > 268 ? SEA.water : SEA.ice
  return SEA.none
}

function makeNoise(seed: number) {
  const hash = (x: number, y: number) => {
    let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1274126177)
    h = Math.imul(h ^ (h >>> 13), 1274126177)
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296
  }
  /** −1 to 1. */
  const noise = (x: number, y: number) => {
    const ix = Math.floor(x), iy = Math.floor(y)
    const fx = x - ix, fy = y - iy
    const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), v = fy * fy * fy * (fy * (fy * 6 - 15) + 10)
    return mix(mix(hash(ix, iy), hash(ix + 1, iy), u), mix(hash(ix, iy + 1), hash(ix + 1, iy + 1), u), v) * 2 - 1
  }
  const sum = (x: number, y: number, octaves: number, shape: (n: number) => number) => {
    let total = 0, a = 0.5
    for (let i = 0; i < octaves; i++) {
      total += a * shape(noise(x, y))
      // Turned each octave, so the grid does not show.
      ;[x, y] = [(0.8 * x - 0.6 * y) * 2.03 + 17, (0.6 * x + 0.8 * y) * 2.03 + 31]
      a *= 0.5
    }
    return total
  }
  return {
    fbm: (x: number, y: number, octaves: number) => sum(x, y, octaves, (n) => n),
    ridged: (x: number, y: number, octaves: number) => sum(x, y, octaves, (n) => (1 - Math.abs(n)) ** 2),
  }
}

export interface Terrain {
  /** Ground height, metres; the sea is at 0. */
  height: (x: number, z: number) => number
  sea: Sea
  /** Nothing but sea: the visitor stands on a small platform just above it. */
  afloat: boolean
}

export function makeTerrain(w: World, kelvin: number, site: number): Terrain {
  const seed = (w.seed * 31 + site * 977) | 0
  const { fbm, ridged } = makeNoise(seed)
  const rnd = randomFrom(seed)
  const sea = seaAt(w, kelvin)
  const afloat = sea === SEA.cloud || (sea === SEA.water && w.water > 0.95)

  if (sea === SEA.cloud) {
    return { sea, afloat, height: (x, z) => fbm(x * 0.0011, z * 0.0011, 5) * 420 + fbm(x * 0.009, z * 0.009, 3) * 36 - 150 }
  }

  // Rock can only hold mountains up to a height set by gravity; air and water wear them down.
  const tall = clamp(1 / w.gravity, 0.35, 1.5) * (w.pressure > 0.1 ? 900 : 620)
  const rough = clamp(1 / w.gravity, 0.5, 2)
  const dunes = w.water < 0.02 && w.pressure > 0.002 && w.pressure < 10 ? 1 : 0
  const wind = rnd() * Math.PI
  // The sea lies to the east, where the star stands when the visit begins.
  const shore = (rnd() - 0.5) * 0.9
  const seaShare = sea === SEA.none ? 0 : sea === SEA.lava ? 0.55 : w.water
  const craters = w.craters < 0.05 ? [] : Array.from({ length: Math.round(150 * w.craters) }, () => {
    const a = rnd() * 2 * Math.PI, d = 60 + 4800 * rnd() ** 1.3
    return { x: Math.cos(a) * d, z: Math.sin(a) * d, r: 9 + 420 * rnd() ** 5 * Math.min(1, d / 900) + d * 0.012 }
  })

  const height = (x: number, z: number) => {
    const d = Math.hypot(x, z)
    const far = smoothstep(350, 4200, d)
    // Low hills by a sea, or they would hide it from the visitor.
    const hills = sea === SEA.none ? 1 : 0.15 + 0.85 * smoothstep(80, 700, d)
    let h = fbm(x * 0.0016, z * 0.0016, 4) * 60 * rough * hills + fbm(x * 0.021, z * 0.021, 5) * 7 * rough * Math.max(hills, 0.4) + fbm(x * 0.24, z * 0.24, 3) * 0.5
    const range = ridged(x * 0.00042 + 5, z * 0.00042 + 9, 7)
    h += Math.max(0, range - 0.4) * tall * 1.9 * far * (1 - 0.45 * seaShare)
    if (dunes) {
      const along = x * Math.cos(wind) + z * Math.sin(wind) + fbm(x * 0.004, z * 0.004, 3) * 130
      const s = (((along / 95) % 1) + 1) % 1
      const crest = s < 0.72 ? smoothstep(0, 0.72, s) : 1 - smoothstep(0.72, 1, s)
      h += crest * 9 * rough * smoothstep(-0.25, 0.25, fbm(x * 0.0012 + 40, z * 0.0012, 3)) * (1 - 0.8 * far)
    }
    for (const c of craters) {
      const q = Math.hypot(x - c.x, z - c.z) / c.r
      if (q > 2.2) continue
      const bowl = q < 1 ? (q * q - 1) * 0.3 + 0.07 : 0.07 * Math.exp(-(q - 1) * 3.2)
      h += bowl * c.r * (1 - smoothstep(1.8, 2.2, q))
    }
    if (sea !== SEA.none) {
      // The visitor stands on a shore: land behind, sea ahead, islands where it is not too wet.
      const out = x * Math.cos(shore) + z * Math.sin(shore)
      h = h * mix(0.9, 0.5, seaShare) - (out - 28) * mix(0.035, 0.05, seaShare) * (1 - 0.6 * smoothstep(1500, 6000, d))
      h = Math.max(h, -60)
    }
    return h
  }
  if (afloat) return { height: () => -60, sea, afloat }

  // Lift or lower everything so the visitor starts on dry, fairly level ground.
  const start = height(0, 0)
  const offset = sea === SEA.none ? -start : 2.4 - start
  return { sea, afloat, height: (x, z) => height(x, z) + offset * (sea === SEA.none ? 1 : 1 - 0.7 * smoothstep(300, 2500, Math.hypot(x, z))) }
}

/** Mesh of the terrain out to TERRAIN_SIZE. */
export function terrainGeometry(terrain: Terrain, cells = 300): THREE.BufferGeometry {
  // The grid is dense at the visitor's feet and sparse at the horizon.
  const warp = (i: number) => {
    const u = (i / cells) * 2 - 1
    return Math.sign(u) * (0.035 * Math.abs(u) + 0.965 * Math.abs(u) ** 3.2) * TERRAIN_SIZE
  }
  const axis = Array.from({ length: cells + 1 }, (_, i) => warp(i))
  const positions = new Float32Array((cells + 1) ** 2 * 3)
  let k = 0
  for (const z of axis) for (const x of axis) {
    positions[k++] = x
    positions[k++] = terrain.height(x, z)
    positions[k++] = z
  }
  const index = new Uint32Array(cells * cells * 6)
  k = 0
  for (let j = 0; j < cells; j++) for (let i = 0; i < cells; i++) {
    const a = j * (cells + 1) + i, b = a + 1, c = a + cells + 1, d = c + 1
    index.set([a, c, b, b, c, d], k)
    k += 6
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geometry.setIndex(new THREE.BufferAttribute(index, 1))
  geometry.computeVertexNormals()
  return geometry
}

/** Loose stones around the start, for a sense of scale. */
export function rockMatrices(terrain: Terrain, seed: number, count = 700): THREE.Matrix4[] {
  if (terrain.afloat) return []
  const rnd = randomFrom(seed + 5)
  const result: THREE.Matrix4[] = []
  const at = new THREE.Vector3(), turn = new THREE.Quaternion(), size = new THREE.Vector3()
  const angles = new THREE.Euler()
  for (let i = 0; i < count; i++) {
    const a = rnd() * 2 * Math.PI, d = 5 + 330 * rnd() ** 1.7
    const s = 0.07 + 1.5 * rnd() ** 7 + d * 0.0012
    at.set(Math.cos(a) * d, 0, Math.sin(a) * d)
    at.y = terrain.height(at.x, at.z) + s * 0.1
    angles.set(rnd() * 6, rnd() * 6, rnd() * 6)
    size.set(s * (0.7 + 0.7 * rnd()), s * (0.5 + 0.4 * rnd()), s * (0.7 + 0.7 * rnd()))
    turn.setFromEuler(angles)
    if (terrain.sea !== SEA.none && at.y < 0.2) continue
    result.push(new THREE.Matrix4().compose(at, turn, size))
  }
  return result
}
