import { useCallback, useEffect, useState } from 'react'
import { fetchTransitIndex } from '../api'
import type { TransitIndexEntry } from '../types'

// Loaded once per page: small, and shared by the map, the system view and the Transit Lab pages.
let indexPromise: Promise<TransitIndexEntry[]> | null = null

/** Stars with a Transit Lab analysis, with the error when the request failed and a way to retry. */
export function useTransitIndexState() {
  const [index, setIndex] = useState<TransitIndexEntry[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let active = true
    indexPromise ??= fetchTransitIndex().catch((e: unknown) => {
      indexPromise = null // allow a retry
      throw e
    })
    indexPromise
      .then((entries) => active && setIndex(entries))
      .catch((e: unknown) => active && setError(e instanceof Error ? e.message : String(e)))
    return () => {
      active = false
    }
  }, [attempt])

  const retry = useCallback(() => {
    setError(null)
    setAttempt((n) => n + 1)
  }, [])

  return { index, error, retry }
}

/** Stars with a Transit Lab analysis; null while loading or when the request failed. */
export function useTransitIndex() {
  return useTransitIndexState().index
}
