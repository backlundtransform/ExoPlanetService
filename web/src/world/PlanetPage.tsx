import { Suspense, useDeferredValue, useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { useTranslation } from 'react-i18next'
import { Canvas } from '@react-three/fiber'
import { OrbitControls, Stars } from '@react-three/drei'
import { useSystem } from '../hooks/useSystem'
import { usePlanetMaterial } from '../planetMaterial'
import { SystemMessage } from '../SystemMessage'
import type { Planet, StarSystem } from '../types'
import { shaderStyle, STYLES, useGraphicsStyle } from './graphics'
import { LabPanel } from './LabPanel'
import { readOverrides, writeOverrides } from './overrides'
import { deriveWorld, type Overrides, type Source, type World } from './physics'
import { PlanetGlobe } from './PlanetGlobe'
import { sitesFor, siteTemperature, type Site } from './site'
import { StylePicker } from './StylePicker'
import { SurfaceScene, type Controls, type PlanetClock } from './SurfaceScene'
import { SEA, seaAt } from './terrain'
import './world.css'

/**
 * /star/:id/planet/:planetId — one planet, from space or from its surface (`?view=surface&site=…`).
 * `?lab=1` opens the graphics lab; what it changes is kept in the link too.
 */
export default function PlanetPage() {
  const { id, planetId } = useParams()
  const { state, retry } = useSystem(Number(id))
  if (state.status !== 'ready') return <SystemMessage state={state} retry={retry} />
  const planet = state.system.planets.find((p) => p.id === Number(planetId))
  if (!planet) return <SystemMessage state={{ status: 'not-found' }} retry={retry} />
  return <PlanetView key={planet.id} system={state.system} planet={planet} />
}

const SUN_IN_SPACE: [number, number, number] = [-70, 18, 62]

function PlanetView({ system, planet }: { system: StarSystem; planet: Planet }) {
  const { t } = useTranslation()
  const [params, setParams] = useSearchParams()
  const [savedStyle, setStyle] = useGraphicsStyle()
  const { star, planets } = system

  const [overrides, setOverrides] = useState(() => readOverrides(params))
  const world = useMemo(() => deriveWorld(planet, star, overrides), [planet, star, overrides])
  // A new landscape takes a moment to build; the sliders should not wait for it.
  const shown = useDeferredValue(world)

  const surface = params.get('view') === 'surface'
  const lab = params.has('lab')
  const sites = sitesFor(world)
  const site = sites.find((s) => s === params.get('site')) ?? sites[0]
  // The old textures only exist for the globe.
  const styles = surface ? STYLES.filter((s) => s !== 'classic') : STYLES
  const style = styles.includes(savedStyle) ? savedStyle : 'natural'

  const setParam = (name: string, value: string | null) => setParams((p) => {
    const next = new URLSearchParams(p)
    if (value == null) next.delete(name)
    else next.set(name, value)
    return next
  }, { replace: true })
  const changeOverrides = (change: Overrides | null) => setOverrides((o) => (change ? { ...o, ...change } : {}))
  // Keep the link up to date. The timer merges a slider's many steps into one.
  useEffect(() => {
    const timer = setTimeout(() => {
      setParams((p) => {
        const next = writeOverrides(new URLSearchParams(p), overrides)
        return next.toString() === p.toString() ? p : next
      }, { replace: true })
    }, 250)
    return () => clearTimeout(timer)
  }, [overrides, setParams])

  useEffect(() => {
    document.title = `${planet.name} · Exoplanet Hunter`
  }, [planet])

  const clock = useRef<PlanetClock>({ hours: 0, start: 0.34, rate: 0 })
  const controls = useRef<Controls>({ forward: false, jump: false })

  return (
    <div className="system-view world">
      <Canvas
        key={surface ? 'surface' : 'space'}
        camera={surface ? { fov: 65, near: 0.1, far: 40000 } : { position: [0, 0.5, 3.6 * Math.max(1, window.innerHeight / window.innerWidth)], fov: 45 }}
        dpr={[1, 2]}
      >
        {surface ? (
          <SurfaceScene world={shown} planet={planet} planets={planets} star={star} site={site}
            style={shaderStyle(style)} clock={clock} controls={controls} />
        ) : (
          <Suspense fallback={null}>
            <Stars radius={90} depth={50} count={5000} factor={4} saturation={0} fade speed={0.5} />
            {style === 'classic'
              ? <ClassicGlobe planet={planet} />
              : <PlanetGlobe world={shown} radius={1} style={shaderStyle(style)} star={SUN_IN_SPACE} segments={128} />}
            <OrbitControls enablePan={false} minDistance={1.5} maxDistance={12} />
          </Suspense>
        )}
      </Canvas>

      <div className="world__top">
        <Link className="world__back" to={`/star/${star.id}`}>← {star.name}</Link>
        <div className="segments" role="group" aria-label={t('world.view')}>
          <button aria-pressed={!surface} onClick={() => setParam('view', null)}>{t('world.from_space')}</button>
          <button aria-pressed={surface} onClick={() => setParam('view', 'surface')}>
            {t(world.solid ? 'world.surface' : 'world.in_clouds')}
          </button>
        </div>
        <StylePicker value={style} options={styles} onChange={setStyle} />
        <button className="world__lab-toggle" aria-pressed={lab} onClick={() => setParam('lab', lab ? null : '1')}>
          🧪 {t('world.lab')}
        </button>
      </div>

      <div className="world__side">
        {lab && <LabPanel world={world} overrides={overrides} onChange={changeOverrides} />}
        <Facts planet={planet} world={world} />
      </div>

      {surface && (
        <SurfaceControls world={world} planet={planet} sites={sites} site={site} clock={clock} controls={controls}
          onSite={(s) => setParam('site', s)} />
      )}
    </div>
  )
}

function ClassicGlobe({ planet }: { planet: Planet }) {
  const material = usePlanetMaterial(planet)
  return (
    <>
      <ambientLight intensity={0.3} />
      <directionalLight position={SUN_IN_SPACE} intensity={3} />
      <mesh material={material}>
        <sphereGeometry args={[1, 64, 64]} />
      </mesh>
    </>
  )
}

// ---------- What we know, and how ----------

function useFormat() {
  const { t, i18n } = useTranslation()
  const number = (x: number, digits = 2) => x.toLocaleString(i18n.language, { maximumSignificantDigits: digits })
  return {
    number,
    celsius: (kelvin: number) => `${Math.round(kelvin - 273.15).toLocaleString(i18n.language)} °C`,
    duration: (hours: number) => (hours < 72
      ? t('world.hours', { n: number(hours, 3) })
      : t('world.days', { n: number(hours / 24, 3) })),
  }
}

function Facts({ planet, world: w }: { planet: Planet; world: World }) {
  const { t } = useTranslation()
  const { number, celsius, duration } = useFormat()
  const rows: [label: string, value: string, source: Source][] = [
    [t('world.rotation'), t(`world.spin.${w.spin}`) + (w.sources.spin === 'calculated' && !w.spinSure ? ` (${t('world.uncertain')})` : ''), w.sources.spin],
    [t('world.solar_day'), w.solarDayHours == null ? t('world.no_solar_day') : duration(w.solarDayHours),
      // How fast a free planet turns is only known in the Solar System.
      w.spin === 'free' && w.sources.spin === 'calculated' ? 'assumed' : w.sources.spin],
    [t('world.temperature'), t('world.range', { from: celsius(w.tempMin), to: celsius(w.tempMax) }), w.sources.temperature],
    [t('world.gravity'), `${number(w.gravity)} g`, w.sources.gravity],
    [t('world.star_size'), t('world.star_size_value', { n: number(w.starDiameterDeg / 0.53) }), w.sources.starSize],
  ]
  if (w.solid) {
    rows.push([t('world.pressure'), w.pressure < 0.0005 ? t('world.no_air') : `${number(w.pressure)} bar`, w.sources.pressure])
    rows.push([t('world.water'), w.water < 0.02 ? t('world.no_water')
      : t(w.tempMax < 268 ? 'world.water_frozen' : 'world.water_value', { n: Math.round(w.water * 100) }), w.sources.water])
  }
  return (
    <details className="world__facts" open={window.innerWidth > 768}>
      <summary><b>{planet.name}</b> <span>{t(`world.kind.${w.kind}`)}</span></summary>
      <dl>
        {rows.map(([label, value, source]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value} <small className={`source source--${source}`}>{t(`world.source.${source}`)}</small></dd>
          </div>
        ))}
      </dl>
      <p>{t('world.disclaimer')}</p>
    </details>
  )
}

// ---------- On the surface ----------

/** Real seconds for one day, or one orbit when the star stands still, at speed 1. */
const SECONDS_PER_CYCLE = 120

function SurfaceControls({ world: w, planet, sites, site, clock, controls, onSite }: {
  world: World
  planet: Planet
  sites: Site[]
  site: Site
  clock: RefObject<PlanetClock>
  controls: RefObject<Controls>
  onSite: (site: Site) => void
}) {
  const { t } = useTranslation()
  const { celsius } = useFormat()
  const [speed, setSpeed] = useState(1)
  const [time, setTime] = useState(clock.current.start)
  const moving = w.solarDayHours != null
  const cycleHours = w.solarDayHours ?? (planet.period ?? 10) * 24

  useEffect(() => {
    clock.current.rate = (speed * cycleHours) / SECONDS_PER_CYCLE
  }, [clock, speed, cycleHours])
  useEffect(() => {
    const timer = setInterval(() => {
      const c = clock.current
      setTime((((c.start + c.hours / cycleHours) % 1) + 1) % 1)
    }, 250)
    return () => clearInterval(timer)
  }, [clock, cycleHours])
  const moveTo = (value: number) => {
    clock.current.start = (((value - clock.current.hours / cycleHours) % 1) + 1) % 1
    setTime(value)
  }

  const temperature = siteTemperature(w, site)
  const sea = seaAt(w, temperature)
  const below = sea === SEA.water && w.water > 0.95 ? 'open_sea'
    : sea === SEA.water ? 'water' : sea === SEA.ice ? 'ice' : sea === SEA.lava ? 'lava' : sea === SEA.cloud ? 'cloud' : 'dry'

  return (
    <div className="world__bottom">
      <p>
        {t(`world.below.${below}`)} {t(moving ? 'world.sky_moves' : 'world.sky_still')} · {celsius(temperature)}
      </p>
      <div className="world__row">
        <div className="segments" role="group" aria-label={t('world.place')}>
          {sites.map((s) => (
            <button key={s} aria-pressed={s === site} onClick={() => onSite(s)}>{t(`world.site.${s}`)}</button>
          ))}
        </div>
        {moving && (
          <label className="world__slider">
            {t('world.time_of_day')}
            <input type="range" min={0} max={1} step={0.002} value={time} onChange={(e) => moveTo(Number(e.target.value))} />
          </label>
        )}
        <div className="segments" role="group" aria-label={t('world.speed')}>
          {[0, 1, 5].map((s) => (
            <button key={s} aria-pressed={s === speed} aria-label={s === 0 ? t('world.pause') : `${t('world.speed')} ${s}×`}
              onClick={() => setSpeed(s)}>{s === 0 ? '⏸' : s === 1 ? '▶' : '▶▶'}</button>
          ))}
        </div>
        {w.solid && (
          <div className="segments">
            <button
              onPointerDown={() => { controls.current.forward = true }}
              onPointerUp={() => { controls.current.forward = false }}
              onPointerLeave={() => { controls.current.forward = false }}
              onPointerCancel={() => { controls.current.forward = false }}
              onContextMenu={(e) => e.preventDefault()}
            >{t('world.walk')}</button>
            <button onClick={() => { controls.current.jump = true }}>{t('world.jump')}</button>
          </div>
        )}
      </div>
      <p className="world__help">{t('world.help')}</p>
    </div>
  )
}
