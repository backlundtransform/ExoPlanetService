import { useEffect, useMemo, useRef, type RefObject } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { Planet } from '../types'
import { deriveWorld, randomFrom, type Rgb, type World } from './physics'
import type { Star } from '../types'
import {
  GROUND_FRAGMENT, GROUND_VERTEX, MOON_FRAGMENT, MOON_VERTEX, SKY_FRAGMENT, SKY_VERTEX,
} from './shaders'
import { neighbours, siteTemperature, starDirection, starHourAngle, type Site } from './site'
import { makeTerrain, rockMatrices, SEA, terrainGeometry, TERRAIN_SIZE, WALK_RADIUS } from './terrain'

/** Time on the planet, shared with the controls without a React render per frame. */
export interface PlanetClock {
  hours: number
  /** Local time when the visit began, 0–1. */
  start: number
  /** Planet hours per real second. */
  rate: number
}

/** What the on-screen buttons hold down. */
export interface Controls {
  forward: boolean
  jump: boolean
}

const vec = (c: Rgb) => new THREE.Vector3(...c)
const EYE = 1.75
const SKY_RADIUS = 15000
/** Planets smaller than this in the sky are drawn as a point of light this large, degrees. */
const SMALLEST = 0.12

interface SurfaceSceneProps {
  world: World
  planet: Planet
  planets: Planet[]
  star: Star
  site: Site
  style: number
  clock: RefObject<PlanetClock>
  controls: RefObject<Controls>
}

export function SurfaceScene({ world, planet, planets, star, site, style, clock, controls }: SurfaceSceneProps) {
  const temperature = siteTemperature(world, site)
  const scene = useMemo(() => {
    const index = ['noon', 'twilight', 'night', 'equator', 'middle', 'pole'].indexOf(site)
    const terrain = makeTerrain(world, temperature, index)
    const rnd = randomFrom(world.seed + index)
    const shared = {
      uStyle: { value: style },
      uTime: { value: 0 },
      uSun: { value: new THREE.Vector3(0, 1, 0) },
      uSky: { value: vec(world.skyColor) },
      uStar: { value: vec(world.starColor) },
      uPressure: { value: world.pressure },
      uDust: { value: world.dust },
      uClouds: { value: world.solid ? world.clouds : 0.3 },
      uSunRadius: { value: (world.starDiameterDeg / 2) * (Math.PI / 180) },
    }
    const ground = {
      ...shared,
      uDark: { value: vec(world.palette[0]) },
      uMid: { value: vec(world.palette[1]) },
      uLight: { value: vec(world.palette[2]) },
      uSeed: { value: new THREE.Vector3(rnd() * 50, rnd() * 50, rnd() * 50) },
      uTemp: { value: temperature },
      uRelief: { value: 1 },
      uGravity: { value: Math.min(3, Math.max(0.15, world.gravity)) },
      uSea: { value: terrain.sea },
      uLife: { value: world.life },
      uWet: { value: world.water > 0.02 },
    }
    const groundMaterial = (level: boolean) => new THREE.ShaderMaterial({
      uniforms: { ...ground, uLevel: { value: level } }, vertexShader: GROUND_VERTEX, fragmentShader: GROUND_FRAGMENT,
    })
    // Corners shared between faces, so the stones are shaded round instead of facet by facet.
    const facets = new THREE.IcosahedronGeometry(1, 3)
    facets.deleteAttribute('normal')
    facets.deleteAttribute('uv')
    const rock = mergeVertices(facets)
    facets.dispose()
    const at = rock.attributes.position
    for (let i = 0; i < at.count; i++) {
      const x = at.getX(i), y = at.getY(i), z = at.getZ(i)
      const dent = 0.82 + 0.2 * Math.sin(x * 5 + y * 3) * Math.cos(z * 4 - y * 2) + 0.1 * Math.sin(z * 9 + x * 7)
      at.setXYZ(i, x * dent, y * dent, z * dent)
    }
    rock.computeVertexNormals()
    return {
      terrain, shared, rock,
      geometry: terrainGeometry(terrain),
      stones: rockMatrices(terrain, world.seed + index),
      land: groundMaterial(false),
      level: groundMaterial(true),
      sky: new THREE.ShaderMaterial({
        uniforms: shared, vertexShader: SKY_VERTEX, fragmentShader: SKY_FRAGMENT,
        side: THREE.BackSide, depthWrite: false, depthTest: false,
      }),
    }
  }, [world, site, style, temperature])
  useEffect(() => () => {
    for (const x of [scene.geometry, scene.rock, scene.land, scene.level, scene.sky]) x.dispose()
  }, [scene])

  const moons = useMemo(() => planets.filter((p) => p.id !== planet.id && p.meanDistance).map((p) => {
    const w = deriveWorld(p, star)
    return new THREE.ShaderMaterial({
      vertexShader: MOON_VERTEX, fragmentShader: MOON_FRAGMENT,
      uniforms: {
        ...scene.shared,
        uToStar: { value: new THREE.Vector3(1, 0, 0) },
        uColor: { value: vec(w.pressure > 10 ? [0.85, 0.74, 0.5] : w.water > 0.3 ? [0.45, 0.55, 0.68] : w.palette[1]).multiplyScalar(1.25) },
        uSeed: { value: new THREE.Vector3(p.id % 41, p.id % 17, 3) },
        uBanded: { value: w.solid ? 0 : 1 },
      },
    })
  }), [planets, planet.id, star, scene])
  useEffect(() => () => moons.forEach((m) => m.dispose()), [moons])

  const stones = useRef<THREE.InstancedMesh>(null)
  useEffect(() => {
    scene.stones.forEach((m, i) => stones.current?.setMatrixAt(i, m))
    if (stones.current) stones.current.instanceMatrix.needsUpdate = true
  }, [scene])

  const sky = useRef<THREE.Group>(null)
  const moonGroup = useRef<THREE.Group>(null)
  useFrame((state, delta) => {
    const c = clock.current
    c.hours += c.rate * Math.min(delta, 0.1)
    const hourAngle = starHourAngle(world, site, c.hours, c.start, planet)
    scene.shared.uTime.value = state.clock.getElapsedTime()
    scene.shared.uSun.value.set(...starDirection(world, site, hourAngle)).normalize()
    sky.current?.position.copy(state.camera.position)
    neighbours(world, site, planet, planets, c.hours, hourAngle).forEach((n, i) => {
      const mesh = moonGroup.current?.children[i]
      if (!mesh) return
      mesh.position.set(...n.direction).multiplyScalar(SKY_RADIUS * 0.9)
      mesh.scale.setScalar(SKY_RADIUS * 0.9 * Math.tan((Math.max(n.diameterDeg, SMALLEST) / 2) * (Math.PI / 180)))
      moons[i].uniforms.uToStar.value.set(...n.toStar)
    })
  })

  const { terrain } = scene
  return (
    <>
      <group ref={sky}>
        <mesh material={scene.sky} renderOrder={-2} frustumCulled={false}>
          <sphereGeometry args={[SKY_RADIUS, 32, 24]} />
        </mesh>
        <group ref={moonGroup}>
          {moons.map((m, i) => (
            <mesh key={i} material={m} renderOrder={-1}>
              <sphereGeometry args={[1, 32, 32]} />
            </mesh>
          ))}
        </group>
      </group>
      {!(terrain.afloat && terrain.sea === SEA.water) && (
        <mesh geometry={scene.geometry} material={scene.land} frustumCulled={false} />
      )}
      {(terrain.sea === SEA.water || terrain.sea === SEA.ice || terrain.sea === SEA.lava) && (
        <mesh material={scene.level} rotation-x={0} geometry={LEVEL} />
      )}
      {scene.stones.length > 0 && (
        <instancedMesh key={scene.rock.uuid} ref={stones} args={[scene.rock, scene.land, scene.stones.length]} frustumCulled={false} />
      )}
      <Visitor world={world} site={site} terrain={terrain} clock={clock} controls={controls} planet={planet} />
    </>
  )
}

const LEVEL = new THREE.PlaneGeometry(TERRAIN_SIZE * 2, TERRAIN_SIZE * 2).rotateX(-Math.PI / 2)

/** First-person camera: drag to look, WASD or arrows to walk, space to jump, scroll to zoom. */
function Visitor({ world, site, terrain, clock, controls, planet }: {
  world: World
  site: Site
  terrain: ReturnType<typeof makeTerrain>
  clock: RefObject<PlanetClock>
  controls: RefObject<Controls>
  planet: Planet
}) {
  const { camera, gl } = useThree()
  const look = useRef({ yaw: 0, pitch: 0.06, fov: 65 })
  const keys = useRef(new Set<string>())
  const body = useRef({ x: 0, z: 0, lift: 0, speed: 0 })

  const ground = useMemo(() => (x: number, z: number) =>
    terrain.sea === SEA.cloud ? 30 : terrain.sea === SEA.none ? terrain.height(x, z) : Math.max(terrain.height(x, z), terrain.afloat ? 2 : 0), [terrain])

  const latest = useRef(world)
  useEffect(() => { latest.current = world })
  const { spin } = world
  // Start with the star a little to the side, so both it and the lit landscape are in view.
  useEffect(() => {
    const c = clock.current
    const w = latest.current
    const s = starDirection(w, site, starHourAngle(w, site, c.hours, c.start, planet))
    look.current.yaw = Math.atan2(-s[0], -s[2]) - 0.15
    look.current.pitch = Math.min(0.16, Math.max(0.03, s[1] * 0.3))
    body.current = { x: 0, z: 0, lift: 0, speed: 0 }
  }, [spin, site, clock, planet])

  useEffect(() => {
    const el = gl.domElement
    const pointers = new Map<number, { x: number; y: number }>()
    const spread = () => {
      const [a, b] = [...pointers.values()]
      return Math.hypot(a.x - b.x, a.y - b.y)
    }
    const zoom = (factor: number) => { look.current.fov = Math.min(80, Math.max(4, look.current.fov * factor)) }
    const down = (e: PointerEvent) => {
      el.setPointerCapture(e.pointerId)
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    }
    const move = (e: PointerEvent) => {
      const before = pointers.get(e.pointerId)
      if (!before) return
      if (pointers.size === 2) {
        const was = spread()
        pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
        zoom(was / Math.max(spread(), 1))
        return
      }
      const perPixel = (look.current.fov * Math.PI) / 180 / el.clientHeight
      look.current.yaw += (e.clientX - before.x) * perPixel
      look.current.pitch = Math.min(1.5, Math.max(-1.2, look.current.pitch + (e.clientY - before.y) * perPixel))
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    }
    const up = (e: PointerEvent) => pointers.delete(e.pointerId)
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      zoom(Math.exp(e.deltaY * 0.001))
    }
    // Typing in the panel, or moving a slider with the arrow keys, must not walk.
    const inControl = (e: KeyboardEvent) => e.target instanceof Element && e.target.closest('input, select, button, a, summary') != null
    const keyDown = (e: KeyboardEvent) => {
      if (inControl(e) || e.ctrlKey || e.metaKey || e.altKey) return
      if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault()
      keys.current.add(e.code)
    }
    const keyUp = (e: KeyboardEvent) => keys.current.delete(e.code)
    const held = keys.current
    const blur = () => held.clear()
    el.addEventListener('pointerdown', down)
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
    el.addEventListener('pointercancel', up)
    el.addEventListener('wheel', wheel, { passive: false })
    window.addEventListener('keydown', keyDown)
    window.addEventListener('keyup', keyUp)
    window.addEventListener('blur', blur)
    return () => {
      el.removeEventListener('pointerdown', down)
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up)
      el.removeEventListener('pointercancel', up)
      el.removeEventListener('wheel', wheel)
      window.removeEventListener('keydown', keyDown)
      window.removeEventListener('keyup', keyUp)
      window.removeEventListener('blur', blur)
      held.clear()
    }
  }, [gl])

  useFrame((_, frame) => {
    const delta = Math.min(frame, 0.1)
    const k = keys.current, b = body.current, { yaw, pitch, fov } = look.current
    const on = (...codes: string[]) => (codes.some((c) => k.has(c)) ? 1 : 0)
    const ahead = Math.max(on('KeyW', 'ArrowUp'), controls.current.forward ? 1 : 0) - on('KeyS', 'ArrowDown')
    const side = on('KeyD', 'ArrowRight') - on('KeyA', 'ArrowLeft')
    const pace = (on('ShiftLeft', 'ShiftRight') ? 40 : 9) * delta
    const x = b.x + (-Math.sin(yaw) * ahead + Math.cos(yaw) * side) * pace
    const z = b.z + (-Math.cos(yaw) * ahead - Math.sin(yaw) * side) * pace
    const wades = terrain.sea === SEA.water || terrain.sea === SEA.lava
    if (Math.hypot(x, z) < WALK_RADIUS && !(wades && !terrain.afloat && terrain.height(x, z) < -0.3)) {
      b.x = x
      b.z = z
    }
    // The same push-off everywhere (half a metre on Earth); gravity decides how high it carries.
    if ((on('Space') || controls.current.jump) && b.lift === 0 && world.solid) b.speed = 3.1
    controls.current.jump = false
    b.lift = Math.max(0, b.lift + b.speed * delta)
    b.speed = b.lift > 0 ? b.speed - 9.81 * world.gravity * delta : 0

    camera.position.set(b.x, ground(b.x, b.z) + EYE + b.lift, b.z)
    camera.rotation.set(pitch, yaw, 0, 'YXZ')
    if (camera instanceof THREE.PerspectiveCamera && camera.fov !== fov) {
      camera.fov = fov
      camera.updateProjectionMatrix()
    }
  })
  return null
}
