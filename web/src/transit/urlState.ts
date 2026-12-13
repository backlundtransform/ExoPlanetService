import { useState } from 'react'

/**
 * Updates query parameters of the current URL without a navigation: the view stays as it is and
 * no history entry is added, but the address can be copied and shared. A null value removes the
 * parameter; the hash is kept.
 */
export function replaceUrlParams(updates: Record<string, string | null>) {
  const url = new URL(window.location.href)
  for (const [key, value] of Object.entries(updates)) {
    if (value == null || value === '') url.searchParams.delete(key)
    else url.searchParams.set(key, value)
  }
  // Keep the router's own history state, so back and forward still work.
  window.history.replaceState(window.history.state, '', url)
}

export const readUrlParam = (key: string) => new URL(window.location.href).searchParams.get(key)

/** State kept in a query parameter: read once when the page opens, written on every change. */
export function useUrlParam(key: string, fallback = ''): [string, (value: string) => void] {
  const [value, setValue] = useState(() => readUrlParam(key) ?? fallback)
  const set = (next: string) => {
    setValue(next)
    replaceUrlParams({ [key]: next === fallback ? null : next })
  }
  return [value, set]
}

/** A boolean in a query parameter, written as 1 when true and left out when false. */
export function useUrlFlag(key: string): [boolean, (value: boolean) => void] {
  const [value, set] = useUrlParam(key)
  return [value === '1', (on: boolean) => set(on ? '1' : '')]
}

/** A numeric range such as a chart's zoom, written as "from,to"; null when absent or invalid. */
export function parseRange(text: string | null): [number, number] | null {
  if (!text) return null
  const [a, b] = text.split(',').map(Number)
  return Number.isFinite(a) && Number.isFinite(b) && a < b ? [a, b] : null
}

export const formatRange = (range: [number, number] | null) =>
  range ? range.map((v) => Number(v.toPrecision(7))).join(',') : null
