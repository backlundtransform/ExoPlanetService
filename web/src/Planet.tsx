import React, { useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import type { Group } from 'three'
import type { Planet as PlanetData } from './types'
import { usePlanetMaterial } from './planetMaterial'
import { getPositionFromAngle } from './utils'
import type { World } from './world/physics'
import { PlanetGlobe } from './world/PlanetGlobe'

interface PlanetProps {
  planet: PlanetData
  scaleDistanceFn: (distanceAU: number) => number
  scaleRadiusFn: (radiusEarthRadii: number) => number
  /** All planets of the system; the fastest one sets the animation speed. */
  planets: PlanetData[]
  onHover: (planet: PlanetData | null) => void
  /** Draw from physical properties in this shader style; left out, the planet gets its class's texture. */
  detailed?: { world: World; style: number }
  orbitSpeedMultiplier?: number // global speed multiplier
}

export const Planet: React.FC<PlanetProps> = ({
  planet,
  scaleDistanceFn,
  scaleRadiusFn,
  planets,
  onHover,
  detailed,
  orbitSpeedMultiplier = 0.3, // Långsammare rotation som default
}) => {
  const ref = useRef<Group>(null)

  const scaledRadius = scaleRadiusFn(planet.radius ?? 0)

  const a = scaleDistanceFn(planet.meanDistance ?? 0)
  const e = planet.eccentricity ?? 0
  const i = planet.inclination ?? 0

  const shortestPeriod = Math.min(...planets.map(p => p.period ?? 1))
  const periodDays = planet.period ?? 1
  const fastestOrbitSeconds = 20 // bas för snabbaste planeten

  useFrame(({ clock }) => {
    if (!ref.current) return

    const elapsed = clock.getElapsedTime()

    // Beräkna kontinuerlig vinkel
    const angle =
      (elapsed / fastestOrbitSeconds) *
      (shortestPeriod / periodDays) *
      2 *
      Math.PI *
      orbitSpeedMultiplier

    const pos = getPositionFromAngle(a, e, i, angle)
    ref.current.position.set(pos.x, pos.y, pos.z)
  })

  return (
    <group ref={ref}>
      {detailed ? (
        <PlanetGlobe
          world={detailed.world}
          style={detailed.style}
          radius={scaledRadius}
          onPointerOver={() => onHover(planet)}
          onPointerOut={() => onHover(null)}
        />
      ) : (
        <TexturedPlanet planet={planet} radius={scaledRadius} onHover={onHover} />
      )}
    </group>
  )
}

function TexturedPlanet({ planet, radius, onHover }: { planet: PlanetData; radius: number; onHover: PlanetProps['onHover'] }) {
  const material = usePlanetMaterial(planet)
  return (
    <mesh onPointerOver={() => onHover(planet)} onPointerOut={() => onHover(null)}>
      <sphereGeometry args={[radius, 32, 32]} />
      <primitive object={material} attach="material" />
    </mesh>
  )
}
