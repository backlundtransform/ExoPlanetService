import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'

export type TransitTab = 'list' | 'map' | 'candidates' | 'about'

const TABS: { tab: TransitTab; path: string; label: string }[] = [
  { tab: 'list', path: '/transit', label: 'transit.stars' },
  { tab: 'map', path: '/transit/map', label: 'transit.view_map' },
  { tab: 'candidates', path: '/transit/candidates', label: 'transit.all_candidates' },
  { tab: 'about', path: '/transit/about', label: 'transit.about' },
]

interface TransitHeaderProps {
  /** The tab of this page; none on a star's page. */
  active: TransitTab | null
  /** Heading; "Transit Lab" by default. */
  title?: ReactNode
  children?: ReactNode
  /** Query string carried to the star list and map tabs, so their shared filters follow along. */
  carry?: string
}

/** The header of every Transit Lab page: back to the map, heading, and the tabs. */
export function TransitHeader({ active, title, children, carry = '' }: TransitHeaderProps) {
  const { t } = useTranslation()
  return (
    <header className="transit-page__header">
      <Link to="/">← {t('app.back_to_map')}</Link>
      {title === undefined ? <h1>{t('transit.title')}</h1> : (
        <>
          <p className="transit-page__site"><Link to="/transit">🔭 {t('transit.title')}</Link></p>
          <h1>{title}</h1>
        </>
      )}
      {children}
      <nav className="transit-tabs" aria-label={t('transit.title')}>
        {TABS.map(({ tab, path, label }) => {
          const to = (tab === 'list' || tab === 'map') && carry ? `${path}?${carry}` : path
          return tab === active
            ? <span key={tab} className="transit-tabs__tab transit-tabs__tab--active" aria-current="page">{t(label)}</span>
            : <Link key={tab} className="transit-tabs__tab" to={to}>{t(label)}</Link>
        })}
      </nav>
    </header>
  )
}
