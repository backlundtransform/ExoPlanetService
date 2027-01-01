import { lazy, Suspense } from 'react'
import { BrowserRouter, Navigate, Route, Routes, useSearchParams } from 'react-router'
import { useTranslation } from 'react-i18next'
import './App.css'
import './i18n'

// Each view pulls in the 3D libraries; loading them lazily gets the shell on screen first.
const MapPage = lazy(() => import('./MapPage'))
const SystemPage = lazy(() => import('./SystemPage'))
const PlanetPage = lazy(() => import('./world/PlanetPage'))
const LabPage = lazy(() => import('./world/LabPage'))
const TransitListPage = lazy(() => import('./transit/TransitListPage'))
const TransitPage = lazy(() => import('./transit/TransitPage'))
const CandidatesPage = lazy(() => import('./transit/CandidatesPage'))
const AboutPage = lazy(() => import('./transit/AboutPage'))

export default function App() {
  const { t } = useTranslation()

  return (
    // BASE_URL is /astro3d/ on the web and / in the Android app.
    <BrowserRouter basename={import.meta.env.BASE_URL}>
      <Suspense fallback={<p className="page-message">{t('app.loading')}</p>}>
        <Routes>
          <Route path="/" element={<MapPage />} />
          <Route path="/star/:id" element={<SystemPage />} />
          <Route path="/star/:id/planet/:planetId" element={<PlanetPage />} />
          <Route path="/lab" element={<LabPage />} />
          <Route path="/transit" element={<TransitList />} />
          <Route path="/transit/map" element={<TransitListPage view="map" />} />
          <Route path="/transit/candidates" element={<CandidatesPage />} />
          <Route path="/transit/about" element={<AboutPage />} />
          <Route path="/transit/:id" element={<TransitPage />} />
          <Route path="*" element={<MapPage />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  )
}

/** /transit, or /transit/map for links from before the map had its own tab (`?view=map`). */
function TransitList() {
  const [params] = useSearchParams()
  if (params.get('view') !== 'map') return <TransitListPage view="list" />
  params.delete('view')
  const rest = params.toString()
  return <Navigate to={`/transit/map${rest ? `?${rest}` : ''}`} replace />
}
