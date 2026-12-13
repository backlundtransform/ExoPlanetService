import { useEffect } from 'react'
import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { TransitHeader } from './TransitHeader'
import { useNumber } from './useTable'

const DOCS = 'https://github.com/backlundtransform/ExoPlanetService/blob/master/docs'

/**
 * The model's numbers, from docs/transit-vetting-model.md (vetter-2, cross-validated on the real
 * TOIs) and the weekly run's own evaluation. Update them with the model.
 */
const MODEL = {
  name: 'vetter-2',
  tois: 2299,
  rocAuc: 0.915,
  precisionAt90: 0.858,
  brier: 0.111,
  knownMean: 0.86,
  unmatchedMean: 0.17,
}

/** /transit/about — how the search and the planet score work, their limits, and where to read more. */
export default function AboutPage() {
  const { t } = useTranslation()
  const number = useNumber()

  useEffect(() => {
    document.title = `${t('transit.about')} · Transit Lab · Exoplanet Hunter`
  }, [t])

  const steps = ['step_data', 'step_clean', 'step_search', 'step_validate', 'step_repeat', 'step_compare'] as const
  const limits = ['limit_hosts', 'limit_sectors', 'limit_transits', 'limit_score', 'limit_bias', 'limit_discovery'] as const

  return (
    <div className="transit-page about-page">
      <TransitHeader active="about">
        <p className="muted">{t('about.intro')}</p>
      </TransitHeader>

      <section className="transit-section">
        <h2>{t('about.search_title')}</h2>
        <ol className="about-steps">
          {steps.map((s) => <li key={s}>{t(`about.${s}`)}</li>)}
        </ol>
      </section>

      <section className="transit-section">
        <h2>{t('about.score_title')}</h2>
        <p>{t('about.score_model', { tois: number(MODEL.tois), model: MODEL.name })}</p>
        <table className="about-metrics">
          <tbody>
            <tr><th>ROC-AUC</th><td>{number(MODEL.rocAuc, 3)}</td><td className="muted">{t('about.metric_auc')}</td></tr>
            <tr><th>{t('about.precision_90')}</th><td>{number(MODEL.precisionAt90, 3)}</td><td className="muted">{t('about.metric_precision')}</td></tr>
            <tr><th>Brier</th><td>{number(MODEL.brier, 3)}</td><td className="muted">{t('about.metric_brier')}</td></tr>
          </tbody>
        </table>
        <p>{t('about.score_calibration')}</p>
        <p>{t('about.score_lab', { known: number(MODEL.knownMean, 2), unmatched: number(MODEL.unmatchedMean, 2) })}</p>
        <p>{t('about.score_bands')}</p>
      </section>

      <section className="transit-section">
        <h2>{t('about.clean_title')}</h2>
        <p>{t('about.clean')}</p>
        <p>
          {t('about.interesting')}{' '}
          <Link to="/transit/candidates?interesting=1">{t('about.interesting_link')}</Link>
        </p>
      </section>

      <section className="transit-section">
        <h2>{t('about.limits_title')}</h2>
        <ul className="about-limits">
          {limits.map((l) => <li key={l}>{t(`about.${l}`)}</li>)}
        </ul>
      </section>

      <section className="transit-section">
        <h2>{t('about.more_title')}</h2>
        <ul className="about-links">
          <li><a href={`${DOCS}/transit-lab.md`} target="_blank" rel="noopener noreferrer">{t('about.link_method')} ↗</a></li>
          <li><a href={`${DOCS}/transit-vetting-model.md`} target="_blank" rel="noopener noreferrer">{t('about.link_model')} ↗</a></li>
          <li><a href="https://archive.stsci.edu/missions-and-data/tess" target="_blank" rel="noopener noreferrer">{t('about.link_tess')} ↗</a></li>
          <li><a href="https://exoplanetarchive.ipac.caltech.edu/" target="_blank" rel="noopener noreferrer">{t('about.link_archive')} ↗</a></li>
        </ul>
      </section>
    </div>
  )
}
