import type { Overrides, Spin } from './physics'

// The lab's settings as link parameters, so a test can be shared or bookmarked.
const NUMBERS = { pressure: [0, 100], water: [0, 1], clouds: [0, 1], flux: [0.01, 100], seed: [0, 1e6] } as const
const FLAGS = ['rings', 'life'] as const
const SPINS: Spin[] = ['locked', 'resonant', 'free']

export function readOverrides(params: URLSearchParams): Overrides {
  const o: Overrides = {}
  for (const [key, [min, max]] of Object.entries(NUMBERS) as [keyof typeof NUMBERS, readonly [number, number]][]) {
    const text = params.get(key)
    const value = Number(text)
    if (text && Number.isFinite(value)) o[key] = Math.min(max, Math.max(min, value))
  }
  for (const key of FLAGS) if (params.has(key)) o[key] = params.get(key) === '1'
  const spin = SPINS.find((s) => s === params.get('spin'))
  if (spin) o.spin = spin
  return o
}

export function writeOverrides(params: URLSearchParams, o: Overrides): URLSearchParams {
  for (const key of ['spin', ...Object.keys(NUMBERS), ...FLAGS] as (keyof Overrides)[]) {
    const value = o[key]
    if (value == null) params.delete(key)
    else params.set(key, typeof value === 'boolean' ? (value ? '1' : '0') : typeof value === 'number' ? String(Number(value.toPrecision(4))) : value)
  }
  return params
}
