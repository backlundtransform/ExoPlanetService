import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber'
import { OrbitControls, Stars as Starfield } from '@react-three/drei'
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib'
import * as THREE from 'three'
import { useTranslation } from 'react-i18next'
import { Capacitor } from '@capacitor/core'
import type { Star, TransitIndexEntry } from './types'
import { LIGHT_YEARS_PER_PARSEC, raDecToXYZ, significantDigits } from './utils'
import { DeviceAstronomy } from './DeviceAstronomy'
import { hasInteresting, INTERESTING_COLOR, TRANSIT_COLOR } from './transit/transitLayer'

interface StarMapProps {
  stars: Star[]
  habitableStars: ReadonlySet<string>
  onSelectStar: (id: number) => void
  /** Stars with a Transit Lab result, by star id: drawn in the layer's colours. */
  transit?: ReadonlyMap<number, TransitIndexEntry>
  /** Draw stars without a Transit Lab result faintly, so the analysed ones stand out. */
  dimUnmarked?: boolean
  /** Fly the camera to this star and highlight it. */
  focusId?: number | null
}

export default function StarMap({ stars, habitableStars, onSelectStar, transit, dimUnmarked = false, focusId = null }: StarMapProps) {
  const { t, i18n } = useTranslation()
  const [hovered, setHovered] = useState<Star | null>(null)
  const controls = useRef<OrbitControlsImpl>(null)
  const isAndroid = Capacitor.getPlatform() === 'android'

  // Stars without coordinates (e.g. the Sun) cannot be placed on the sky.
  const placed = useMemo(() => stars.filter((s) => s.ra != null && s.dec != null), [stars])
  const focused = useMemo(() => (focusId == null ? null : placed.find((s) => s.id === focusId) ?? null), [placed, focusId])

  const pointCamera = useCallback((raHours: number, decDegrees: number) => {
    if (!controls.current) return
    controls.current.object.position.set(...raDecToXYZ(raHours, decDegrees))
    controls.current.target.set(0, 0, 0)
    controls.current.update()
  }, [])

  // The card shows the hovered star, or the focused one when nothing is hovered.
  const shown = hovered ?? focused
  const entry = shown ? transit?.get(shown.id) : undefined
  const score = (v: number) => v.toLocaleString(i18n.language, { maximumFractionDigits: 2, minimumFractionDigits: 2 })

  return (
    <div className="starmap">
      {shown && (
        <div className="info-card info-card--star">
          <b>{shown.name}</b>
          <br />
          RA: {significantDigits(shown.ra ?? 0)}h · Dec: {significantDigits(shown.dec ?? 0)}°
          {shown.constellation && <> · {shown.constellation}</>}
          {shown.distance != null && (
            <>
              <br />
              {t('app.star_distance')}: {significantDigits(shown.distance * LIGHT_YEARS_PER_PARSEC)} ly
            </>
          )}
          {shown.planets != null && (
            <>
              <br />
              {t('app.planets_count', { count: shown.planets })}
            </>
          )}
          {habitableStars.has(shown.name) && <div className="habitable-note">🌍 {t('app.habitable_tooltip')}</div>}
          {entry && (
            <div className="transit-note" style={{ color: hasInteresting(entry) ? INTERESTING_COLOR : TRANSIT_COLOR }}>
              🔭 {t('map.transit_summary', { found: entry.knownPlanetsFound, known: entry.knownPlanets })}
              {entry.topUnmatchedScore != null && <> · {t('map.top_score', { score: score(entry.topUnmatchedScore) })}</>}
              {hasInteresting(entry) && <> · ★ {t('transit.interesting')}</>}
            </div>
          )}
        </div>
      )}

      <Canvas camera={{ position: [0, 0, 100], fov: 60 }} dpr={[1, 2]}>
        <ambientLight intensity={0.5} />
        <Starfield radius={100} depth={50} count={1000} factor={4} saturation={0} fade />
        <StarField
          stars={placed}
          habitableStars={habitableStars}
          transit={transit}
          dimUnmarked={dimUnmarked}
          hoveredId={hovered?.id ?? null}
          focused={focused}
          onHover={setHovered}
          onSelect={onSelectStar}
        />
        <OrbitControls ref={controls} />
        <CameraFlight target={focused} controls={controls} />
      </Canvas>

      {isAndroid && <DeviceAstronomy onPointing={pointCamera} />}
    </div>
  )
}

const WHITE = new THREE.Color('white')
const YELLOW = new THREE.Color('yellow')
const DIM = new THREE.Color('#2b3038')
/** Stars with a Transit Lab result are drawn larger, so the few stand out among thousands. */
const MARKED_SCALE = 1.7
/** Faint stars are also smaller, so they do not hide the coloured ones behind them. */
const DIM_SCALE = 0.6
const TRANSIT = new THREE.Color(TRANSIT_COLOR)
const INTERESTING = new THREE.Color(INTERESTING_COLOR)

interface StarFieldProps {
  stars: Star[]
  habitableStars: ReadonlySet<string>
  transit?: ReadonlyMap<number, TransitIndexEntry>
  dimUnmarked: boolean
  hoveredId: number | null
  focused: Star | null
  onHover: (star: Star | null) => void
  onSelect: (id: number) => void
}

/**
 * All stars as one instanced mesh (one draw call), plus green halos for habitable systems. With
 * the Transit Lab layer, analysed stars are coloured and those with an interesting candidate get
 * a pulsing ring; a focused star gets a white ring.
 */
function StarField({ stars, habitableStars, transit, dimUnmarked, hoveredId, focused, onHover, onSelect }: StarFieldProps) {
  const starMesh = useRef<THREE.InstancedMesh>(null)
  const haloMesh = useRef<THREE.InstancedMesh>(null)
  const pulseMesh = useRef<THREE.InstancedMesh>(null)
  const markedMesh = useRef<THREE.InstancedMesh>(null)
  const marked = useMemo(() => (transit ? stars.filter((s) => transit.has(s.id)) : []), [stars, transit])
  const habitable = useMemo(() => stars.filter((s) => habitableStars.has(s.name)), [stars, habitableStars])
  const interesting = useMemo(() => (transit ? stars.filter((s) => hasInteresting(transit.get(s.id))) : []), [stars, transit])
  const interestingPositions = useMemo(() => interesting.map((s) => new THREE.Vector3(...raDecToXYZ(s.ra!, s.dec!))), [interesting])

  useLayoutEffect(() => {
    const matrix = new THREE.Matrix4()
    const place = (mesh: THREE.InstancedMesh | null, list: Star[], scaleOf: (s: Star) => number) => {
      if (!mesh) return
      list.forEach((s, i) => {
        const scale = scaleOf(s)
        matrix.makeScale(scale, scale, scale).setPosition(...raDecToXYZ(s.ra!, s.dec!))
        mesh.setMatrixAt(i, matrix)
      })
      mesh.instanceMatrix.needsUpdate = true
      mesh.computeBoundingSphere()
    }
    place(starMesh.current, stars, (s) => (transit?.has(s.id) ? MARKED_SCALE : dimUnmarked ? DIM_SCALE : 1))
    place(haloMesh.current, habitable, () => 1)
    place(markedMesh.current, marked, () => MARKED_SCALE)
  }, [stars, habitable, transit, dimUnmarked, marked])

  useLayoutEffect(() => {
    const mesh = starMesh.current
    if (!mesh) return
    stars.forEach((s, i) => {
      const entry = transit?.get(s.id)
      const color = s.id === hoveredId ? YELLOW
        : entry ? (hasInteresting(entry) ? INTERESTING : TRANSIT)
        : dimUnmarked ? DIM : WHITE
      mesh.setColorAt(i, color)
    })
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true

    const overlay = markedMesh.current
    if (!overlay) return
    marked.forEach((s, i) => overlay.setColorAt(i, s.id === hoveredId ? YELLOW : hasInteresting(transit?.get(s.id)) ? INTERESTING : TRANSIT))
    if (overlay.instanceColor) overlay.instanceColor.needsUpdate = true
  }, [stars, hoveredId, transit, dimUnmarked, marked])

  // The rings around interesting stars grow and fade once a second; a handful of matrices per frame.
  // With reduced motion, the rings stand still at a middle size.
  const pulseMaterial = useRef<THREE.MeshBasicMaterial>(null)
  const still = useMemo(() => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false, [])
  useFrame(({ clock }) => {
    const mesh = pulseMesh.current
    if (!mesh || interestingPositions.length === 0) return
    const phase = still ? 0.4 : (clock.getElapsedTime() % 1.6) / 1.6
    const scale = 1 + phase * 2.2
    const matrix = new THREE.Matrix4()
    interestingPositions.forEach((p, i) => {
      matrix.makeScale(scale, scale, scale).setPosition(p)
      mesh.setMatrixAt(i, matrix)
    })
    mesh.instanceMatrix.needsUpdate = true
    if (pulseMaterial.current) pulseMaterial.current.opacity = 0.6 * (1 - phase)
  })

  const starAt = (e: ThreeEvent<PointerEvent | MouseEvent>) => (e.instanceId == null ? null : stars[e.instanceId])

  return (
    <>
      <instancedMesh
        ref={starMesh}
        args={[undefined, undefined, stars.length]}
        onPointerMove={(e) => {
          e.stopPropagation()
          onHover(starAt(e))
        }}
        onPointerOut={() => onHover(null)}
        onClick={(e) => {
          e.stopPropagation()
          const star = starAt(e)
          if (star) onSelect(star.id)
        }}
      >
        <sphereGeometry args={[0.5, 12, 12]} />
        <meshBasicMaterial />
      </instancedMesh>
      <instancedMesh ref={haloMesh} args={[undefined, undefined, habitable.length]} raycast={() => null}>
        <sphereGeometry args={[0.65, 12, 12]} />
        <meshBasicMaterial color="green" transparent opacity={0.5} depthWrite={false} />
      </instancedMesh>
      {marked.length > 0 && (
        // The analysed stars again, drawn last and without the depth test: on a sky map they should
        // never be hidden behind the other stars. Clicks still go to the star mesh below.
        <instancedMesh key={`marked-${marked.length}`} ref={markedMesh} args={[undefined, undefined, marked.length]}
          raycast={() => null} renderOrder={1} frustumCulled={false}>
          <sphereGeometry args={[0.5, 12, 12]} />
          <meshBasicMaterial depthTest={false} />
        </instancedMesh>
      )}
      {interesting.length > 0 && (
        // Keyed by count: an instanced mesh cannot grow after it is created.
        <instancedMesh key={interesting.length} ref={pulseMesh} args={[undefined, undefined, interesting.length]} raycast={() => null}
          frustumCulled={false}>
          <sphereGeometry args={[0.6, 16, 16]} />
          <meshBasicMaterial ref={pulseMaterial} color={INTERESTING_COLOR} transparent opacity={0.6} depthWrite={false} />
        </instancedMesh>
      )}
      {focused && (
        <mesh position={raDecToXYZ(focused.ra!, focused.dec!)} raycast={() => null}>
          <sphereGeometry args={[1.1, 16, 16]} />
          <meshBasicMaterial color="white" transparent opacity={0.25} depthWrite={false} />
        </mesh>
      )}
    </>
  )
}

/** Distance of the camera from the centre after flying to a star: closer than the start (100). */
const FLIGHT_DISTANCE = 70
const FLIGHT_SECONDS = 1.2

/**
 * Turns the camera around the centre until the target star is straight ahead (the camera looks at
 * the centre, and the stars lie on a sphere inside its orbit), easing in and out.
 */
function CameraFlight({ target, controls }: { target: Star | null; controls: RefObject<OrbitControlsImpl | null> }) {
  const { camera } = useThree()
  const flight = useRef<{ from: THREE.Vector3; to: THREE.Vector3; t: number } | null>(null)

  useEffect(() => {
    if (!target) return
    const direction = new THREE.Vector3(...raDecToXYZ(target.ra!, target.dec!)).normalize()
    flight.current = { from: camera.position.clone(), to: direction.multiplyScalar(FLIGHT_DISTANCE), t: 0 }
  }, [target, camera])

  useFrame((_, delta) => {
    const f = flight.current
    if (!f) return
    f.t = Math.min(1, f.t + delta / FLIGHT_SECONDS)
    const ease = f.t < 0.5 ? 2 * f.t * f.t : 1 - (-2 * f.t + 2) ** 2 / 2
    // Along the sphere, not through the centre: direction by slerp, length by lerp.
    const length = THREE.MathUtils.lerp(f.from.length(), f.to.length(), ease)
    const direction = slerpDirection(f.from, f.to, ease)
    camera.position.copy(direction.multiplyScalar(length))
    camera.lookAt(0, 0, 0)
    controls.current?.update()
    if (f.t >= 1) flight.current = null
  })

  return null
}

function slerpDirection(from: THREE.Vector3, to: THREE.Vector3, t: number): THREE.Vector3 {
  const a = new THREE.Quaternion()
  const b = new THREE.Quaternion().setFromUnitVectors(from.clone().normalize(), to.clone().normalize())
  return from.clone().normalize().applyQuaternion(a.slerp(b, t))
}
