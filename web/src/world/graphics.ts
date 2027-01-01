import { useCallback, useState } from 'react'

export type GraphicsStyle = 'classic' | 'natural' | 'thermal' | 'poster'
export const STYLES: GraphicsStyle[] = ['classic', 'natural', 'thermal', 'poster']

/** What a first-time visitor sees in the system view. */
const DEFAULT_STYLE: GraphicsStyle = 'natural'
const KEY = 'graphics-style'

export const shaderStyle = (style: GraphicsStyle) => (style === 'thermal' ? 1 : style === 'poster' ? 2 : 0)

/** The chosen graphics, remembered between visits. */
export function useGraphicsStyle() {
  const [style, setStyle] = useState<GraphicsStyle>(() => {
    try {
      const saved = localStorage.getItem(KEY) as GraphicsStyle | null
      return saved && STYLES.includes(saved) ? saved : DEFAULT_STYLE
    } catch {
      return DEFAULT_STYLE
    }
  })
  const choose = useCallback((next: GraphicsStyle) => {
    setStyle(next)
    try {
      localStorage.setItem(KEY, next)
    } catch { /* private browsing: only remembered until the page closes */ }
  }, [])
  return [style, choose] as const
}
