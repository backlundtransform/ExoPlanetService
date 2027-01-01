import { useEffect, useMemo, useRef } from 'react'
import { useFrame, type ThreeEvent } from '@react-three/fiber'
import * as THREE from 'three'
import { latitudeGradient, randomFrom, type Rgb, type World } from './physics'
import {
  GAS_FRAGMENT, GLOBE_VERTEX, HALO_FRAGMENT, RING_FRAGMENT, RING_VERTEX, SOLID_FRAGMENT,
} from './shaders'

const color = ([r, g, b]: Rgb) => new THREE.Vector3(r, g, b)
const RING = new THREE.Vector2(1.35, 2.3)

/** Uniforms shared by the globe, its halo and its rings, so one update reaches all three. */
function makeUniforms(w: World, style: number) {
  const rnd = randomFrom(w.seed + 77)
  return {
    uStyle: { value: style },
    uTime: { value: 0 },
    uSun: { value: new THREE.Vector3(1, 0, 0) },
    uCamera: { value: new THREE.Vector3(0, 0, 3) },
    uSeed: { value: new THREE.Vector3(rnd() * 60, rnd() * 60, rnd() * 60) },
    uDark: { value: color(w.palette[0]) },
    uMid: { value: color(w.palette[1]) },
    uLight: { value: color(w.palette[2]) },
    uSky: { value: color(w.skyColor) },
    uStar: { value: color(w.starColor) },
    uLocked: { value: w.spin === 'locked' },
    uTempMean: { value: w.tempMean },
    uTempMin: { value: w.tempMin },
    uTempMax: { value: w.tempMax },
    uTempPower: { value: w.tempPower },
    uTempWrap: { value: w.tempWrap },
    uGradient: { value: latitudeGradient(w) },
    uWater: { value: w.water },
    uClouds: { value: w.clouds },
    uPressure: { value: w.pressure },
    uCraters: { value: w.craters },
    // Mountains grow higher where gravity is weak.
    uRelief: { value: Math.min(1.6, Math.max(0.35, 1 / Math.sqrt(w.gravity))) },
    uLife: { value: w.life },
    uBands: { value: w.bands },
    uContrast: { value: w.bandContrast },
    uStorms: { value: w.storms },
    uRing: { value: w.rings ? RING : new THREE.Vector2(0, 0) },
    uHeight: { value: w.solid ? 1.045 : 1.03 },
    uStrength: { value: w.solid ? Math.min(0.85, Math.sqrt(w.pressure) * 0.75) : 0.35 },
    uColor: { value: new THREE.Vector3(0.62, 0.54, 0.43) },
  }
}

interface PlanetGlobeProps {
  world: World
  radius: number
  style: number
  /** Where the star is, in scene units. */
  star?: [number, number, number]
  segments?: number
  onPointerOver?: (e: ThreeEvent<PointerEvent>) => void
  onPointerOut?: (e: ThreeEvent<PointerEvent>) => void
}

const ORIGIN: [number, number, number] = [0, 0, 0]
const UP = new THREE.Vector3(0, 1, 0)

/** A planet drawn from its physical properties. Move it by moving its parent. */
export function PlanetGlobe({ world, radius, style, star = ORIGIN, segments = 64, ...events }: PlanetGlobeProps) {
  const group = useRef<THREE.Group>(null)
  const { materials, uniforms } = useMemo(() => {
    const uniforms = makeUniforms(world, style)
    return {
      uniforms,
      materials: {
        body: new THREE.ShaderMaterial({
          uniforms, vertexShader: GLOBE_VERTEX, fragmentShader: world.solid ? SOLID_FRAGMENT : GAS_FRAGMENT,
        }),
        halo: new THREE.ShaderMaterial({
          uniforms, vertexShader: GLOBE_VERTEX, fragmentShader: HALO_FRAGMENT,
          side: THREE.BackSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
        }),
        ring: new THREE.ShaderMaterial({
          uniforms, vertexShader: RING_VERTEX, fragmentShader: RING_FRAGMENT,
          side: THREE.DoubleSide, transparent: true, depthWrite: false,
        }),
      },
    }
  }, [world, style])
  useEffect(() => () => Object.values(materials).forEach((m) => m.dispose()), [materials])

  const scratch = useMemo(() => ({
    at: new THREE.Vector3(), sun: new THREE.Vector3(), north: new THREE.Vector3(), side: new THREE.Vector3(),
    basis: new THREE.Matrix4(), inverse: new THREE.Quaternion(), spin: new THREE.Quaternion(),
    tilt: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), (-world.tiltDeg * Math.PI) / 180),
  }), [world.tiltDeg])

  useFrame(({ clock, camera }) => {
    const g = group.current
    if (!g) return
    const s = scratch
    const time = clock.getElapsedTime()
    g.getWorldPosition(s.at)
    s.sun.set(...star).sub(s.at).normalize()

    if (world.spin === 'locked') {
      // The same side, local +X, always faces the star.
      s.side.crossVectors(s.sun, UP).normalize()
      s.north.crossVectors(s.side, s.sun)
      g.quaternion.setFromRotationMatrix(s.basis.makeBasis(s.sun, s.north, s.side))
    } else {
      // Relative speeds are kept within what is pleasant to watch.
      const secondsPerTurn = Math.min(240, Math.max(25, world.rotationHours * 2.5))
      g.quaternion.copy(s.tilt).multiply(s.spin.setFromAxisAngle(UP, (time / secondsPerTurn) * 2 * Math.PI))
    }

    s.inverse.copy(g.quaternion).invert()
    uniforms.uTime.value = time
    uniforms.uSun.value.copy(s.sun).applyQuaternion(s.inverse)
    uniforms.uCamera.value.copy(camera.position).sub(s.at).applyQuaternion(s.inverse).divideScalar(radius)
  })

  const plain = style === 1
  return (
    <group ref={group} scale={radius}>
      <mesh material={materials.body} {...events}>
        <sphereGeometry args={[1, segments, segments]} />
      </mesh>
      {!plain && (!world.solid || world.pressure > 0.001) && (
        <mesh material={materials.halo} scale={world.solid ? 1.045 : 1.03} raycast={() => null}>
          <sphereGeometry args={[1, segments, segments]} />
        </mesh>
      )}
      {!plain && world.rings && (
        <mesh material={materials.ring} rotation-x={-Math.PI / 2} raycast={() => null}>
          <ringGeometry args={[RING.x, RING.y, 128]} />
        </mesh>
      )}
    </group>
  )
}
