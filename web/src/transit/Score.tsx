import { useTranslation } from 'react-i18next'
import { useNumber, type Column, type SortDirection } from './useTable'

/** A bar from 0 to 1. Neutral in colour: the candidate colours already mean "which candidate". */
export function ScoreMeter({ score, className = '' }: { score: number; className?: string }) {
  return (
    <span className={`vetting-badge__meter ${className}`} aria-hidden="true">
      <span style={{ width: `${Math.round(score * 100)}%` }} />
    </span>
  )
}

/** A score in a table cell: the value and a short bar, or a dash when there is none. */
export function ScoreCell({ score }: { score: number | null | undefined }) {
  const number = useNumber()
  if (score == null) return <span className="muted">–</span>
  return (
    <span className="score-cell">
      <span className="score-cell__value">{number(score, 2)}</span>
      <ScoreMeter score={score} className="score-cell__meter" />
    </span>
  )
}

/**
 * The vetting model's planet score, with a bar from 0 to 1. Thresholds: 0.7 and above "looks like
 * a planet", below 0.4 "looks like a false positive", in between "uncertain".
 */
export function VettingBadge({ score }: { score: number }) {
  const { t } = useTranslation()
  const number = useNumber()
  const level = score >= 0.7 ? 'likely' : score >= 0.4 ? 'uncertain' : 'unlikely'
  return (
    <div className="vetting-badge">
      <p>
        <span className="vetting-badge__label">{t('transit.vetting_score')}</span>{' '}
        <strong>{number(score, 2)}</strong> · {t(`transit.vetting_${level}`)}
      </p>
      <ScoreMeter score={score} />
    </div>
  )
}

/**
 * Marks an unmatched signal with a high planet score and enough clean transits (decided by the
 * analysis, `interesting` in the result). The tooltip says what it does and does not mean.
 */
export function InterestingBadge() {
  const { t } = useTranslation()
  return (
    <span className="interesting-badge" title={t('transit.interesting_help')}>
      <span aria-hidden="true">★</span> {t('transit.interesting')}
    </span>
  )
}

/** A header row whose cells sort the table when clicked. */
export function SortableHeader<Row>({ columns, sort, onSort }: {
  columns: Column<Row>[]
  sort: { key: string; direction: SortDirection }
  onSort: (column: Column<Row>) => void
}) {
  return (
    <tr>
      {columns.map((c) => {
        const active = sort.key === c.key
        return (
          <th key={c.key} aria-sort={active ? (sort.direction === 'asc' ? 'ascending' : 'descending') : 'none'}
            className={c.numeric ? 'numeric' : undefined}>
            <button type="button" className="sort-button" onClick={() => onSort(c)}>
              {c.label}
              <span className="sort-button__arrow" aria-hidden="true">{active ? (sort.direction === 'asc' ? '▲' : '▼') : ''}</span>
            </button>
          </th>
        )
      })}
    </tr>
  )
}
