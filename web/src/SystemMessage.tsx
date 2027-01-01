import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import type { SystemState } from './hooks/useSystem'

/** Shown instead of a system that is loading, missing or failed to load. */
export function SystemMessage({ state, retry }: { state: SystemState; retry: () => void }) {
  const { t } = useTranslation()
  return (
    <div className="page-message">
      {state.status === 'loading' && <p>{t('app.loading')}</p>}
      {state.status === 'not-found' && <p>{t('app.not_found')}</p>}
      {state.status === 'error' && (
        <>
          <p className="error">{t('app.error', { message: state.message })}</p>
          <button onClick={retry}>{t('app.retry')}</button>
        </>
      )}
      <p>
        <Link to="/">← {t('app.back_to_map')}</Link>
      </p>
    </div>
  )
}
