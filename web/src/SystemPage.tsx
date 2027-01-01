import { Suspense, useEffect } from 'react'
import { useNavigate, useParams } from 'react-router'
import { useTranslation } from 'react-i18next'
import { useSystem } from './hooks/useSystem'
import { useTransitIndex } from './hooks/useTransitIndex'
import { ExoplanetSystem } from './ExoplanetSystem'
import { SystemMessage } from './SystemMessage'

/** /star/:id — a shareable link to one star system. */
export default function SystemPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { id } = useParams()
  const starId = Number(id)
  const { state, retry } = useSystem(starId)
  const transitIndex = useTransitIndex()
  const transitEntry = transitIndex?.find((e) => e.starId === starId)

  useEffect(() => {
    document.title = state.status === 'ready' ? `${state.system.star.name} · Exoplanet Hunter` : 'Exoplanet Hunter'
  }, [state])

  if (state.status !== 'ready') return <SystemMessage state={state} retry={retry} />
  return (
    <Suspense fallback={<p className="page-message">{t('app.loading')}</p>}>
      <ExoplanetSystem system={state.system} onBack={() => navigate('/')} transit={transitEntry && {
        link: `/transit/${starId}`,
        topScore: transitEntry.topUnmatchedScore ?? null,
        interesting: (transitEntry.interestingCandidates ?? 0) > 0,
      }} />
    </Suspense>
  )
}
