import { useEffect } from 'react'
import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import './world.css'

// One planet of each kind. Ids stay the same when the catalogue is rebuilt.
const SHOWCASE: { name: string; starId: number; planetId: number; color: string }[] = [
  { name: 'TRAPPIST-1 e', starId: 2033, planetId: 2744, color: '#5b86a8' },
  { name: 'LHS 1140 b', starId: 2122, planetId: 2910, color: '#9fc4d8' },
  { name: '55 Cnc e', starId: 1951, planetId: 2661, color: '#ff6a1f' },
  { name: 'TRAPPIST-1 b', starId: 2033, planetId: 2741, color: '#7d756d' },
  { name: 'TRAPPIST-1 h', starId: 2033, planetId: 2747, color: '#cfdde6' },
  { name: 'Kepler-186 f', starId: 2645, planetId: 3797, color: '#6e8f6a' },
  { name: 'HD 189733 b', starId: 1004, planetId: 1363, color: '#274b9c' },
  { name: 'WASP-121 b', starId: 1322, planetId: 1848, color: '#d8552a' },
  { name: 'GJ 1214 b', starId: 1210, planetId: 1955, color: '#9a86a8' },
  { name: 'Kepler-16 b', starId: 2784, planetId: 3718, color: '#d9b98c' },
  { name: 'Tellus', starId: 1, planetId: 4, color: '#3f78c0' },
  { name: 'Mars', starId: 1, planetId: 7, color: '#c0643a' },
  { name: 'Venus', starId: 1, planetId: 3, color: '#e0b878' },
  { name: 'Saturn', starId: 1, planetId: 8, color: '#e3cfa4' },
]

/** /lab — planets to try the graphics on. */
export default function LabPage() {
  const { t } = useTranslation()
  useEffect(() => {
    document.title = `${t('world.lab')} · Exoplanet Hunter`
  }, [t])
  return (
    <div className="lab-page">
      <p><Link to="/">← {t('app.back_to_map')}</Link></p>
      <h1>🧪 {t('world.lab')}</h1>
      <p className="muted">{t('world.lab_intro')}</p>
      <ul>
        {SHOWCASE.map((p) => (
          <li key={p.planetId}>
            <span className="planet-dot" style={{ background: p.color }} />
            <div>
              <b>{p.name}</b>
              <p>{t(`world.showcase.${p.planetId}`)}</p>
              <Link to={`/star/${p.starId}/planet/${p.planetId}?lab=1`}>{t('world.from_space')}</Link>
              {' · '}
              <Link to={`/star/${p.starId}/planet/${p.planetId}?lab=1&view=surface`}>{t('world.visit')}</Link>
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}
