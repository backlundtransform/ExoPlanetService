import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

/** A loading indicator that screen readers announce. */
export function Loading({ label }: { label?: string }) {
  const { t } = useTranslation()
  return (
    <p className="state state--loading" role="status" aria-live="polite">
      <span className="spinner" aria-hidden="true" /> {label ?? t('app.loading')}
    </p>
  )
}

/** A failed request, with a retry button when there is something to retry. */
export function LoadError({ message, onRetry }: { message: string; onRetry?: () => void }) {
  const { t } = useTranslation()
  return (
    <div className="state state--error" role="alert">
      <p className="error">{t('app.error', { message })}</p>
      {onRetry && <button type="button" className="small-button" onClick={onRetry}>{t('app.retry')}</button>}
    </div>
  )
}

/** Nothing to show, and why. */
export function Empty({ children }: { children: ReactNode }) {
  return <p className="state state--empty muted">{children}</p>
}
