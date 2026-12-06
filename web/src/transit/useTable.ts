import { useMemo, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

/** Locale number formatting with a fixed number of decimals. */
export function useNumber() {
  const { i18n } = useTranslation()
  return (value: number, digits = 0) =>
    value.toLocaleString(i18n.language, { maximumFractionDigits: digits, minimumFractionDigits: digits })
}

export type SortDirection = 'asc' | 'desc'

export interface Column<Row> {
  key: string
  label: ReactNode
  /** Value to sort on; null and undefined sort last in both directions. */
  sortValue: (row: Row) => string | number | null | undefined
  /** First direction when the column is chosen: numbers that should be large first use 'desc'. */
  firstDirection?: SortDirection
  numeric?: boolean
}

/** Sorting state for a table: the chosen column and direction, and the rows in that order. */
export function useSorted<Row>(rows: Row[], columns: Column<Row>[], initial: { key: string; direction: SortDirection }) {
  const [sort, setSort] = useState(initial)
  const sorted = useMemo(() => {
    const column = columns.find((c) => c.key === sort.key)
    if (!column) return rows
    const sign = sort.direction === 'asc' ? 1 : -1
    return [...rows].sort((a, b) => {
      const va = column.sortValue(a)
      const vb = column.sortValue(b)
      if (va == null || vb == null) return va == null ? (vb == null ? 0 : 1) : -1
      return sign * (typeof va === 'string' ? va.localeCompare(String(vb)) : va - (vb as number))
    })
  }, [rows, columns, sort])

  const choose = (column: Column<Row>) =>
    setSort((s) =>
      s.key === column.key
        ? { key: s.key, direction: s.direction === 'asc' ? 'desc' : 'asc' }
        : { key: column.key, direction: column.firstDirection ?? 'asc' },
    )
  return { sorted, sort, choose }
}
