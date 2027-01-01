import { useCallback, useEffect, useState } from 'react'
import { ApiError, fetchSystem } from '../api'
import type { StarSystem } from '../types'

export type SystemState =
  | { status: 'loading' }
  | { status: 'ready'; system: StarSystem }
  | { status: 'not-found' }
  | { status: 'error'; message: string }

/** A star and its planets; `retry` asks the API again. */
export function useSystem(starId: number) {
  const [state, setState] = useState<SystemState>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (!Number.isInteger(starId)) {
      setState({ status: 'not-found' })
      return
    }

    const controller = new AbortController()
    setState({ status: 'loading' })
    fetchSystem(starId, controller.signal)
      .then((system) => setState({ status: 'ready', system }))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        if (error instanceof ApiError && error.status === 404) setState({ status: 'not-found' })
        else setState({ status: 'error', message: error instanceof Error ? error.message : String(error) })
      })
    return () => controller.abort()
  }, [starId, attempt])

  const retry = useCallback(() => setAttempt((n) => n + 1), [])
  return { state, retry }
}
