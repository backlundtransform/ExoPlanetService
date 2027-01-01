import { useEffect, useMemo, useRef } from 'react'
import { useFrame, type ThreeEvent } from '@react-three/fiber'
import * as THREE from 'three'
import { blackbodyRgb, smoothstep } from './physics'
import { GLOBE_VERTEX, STAR_FRAGMENT } from './shaders'

interface StarGlobeProps {
  teff: number
  radius: number
  style: number
  onPointerOver?: (e: ThreeEvent<PointerEvent>) => void
  onPointerOut?: (e: ThreeEvent<PointerEvent>) => void
}

/** A star in the colour of its temperature; cool stars have large spots. */
export function StarGlobe({ teff, radius, style, ...events }: StarGlobeProps) {
  const mesh = useRef<THREE.Mesh>(null)
  const material = useMemo(() => new THREE.ShaderMaterial({
    vertexShader: GLOBE_VERTEX,
    fragmentShader: STAR_FRAGMENT,
    uniforms: {
      uStyle: { value: style === 2 ? 2 : 0 },
      uTime: { value: 0 },
      uColor: { value: new THREE.Vector3(...blackbodyRgb(teff)) },
      uCamera: { value: new THREE.Vector3(0, 0, 3) },
      uSpots: { value: smoothstep(6500, 3500, teff) },
    },
  }), [teff, style])
  useEffect(() => () => material.dispose(), [material])

  const glow = useMemo(() => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 128
    const context = canvas.getContext('2d')!
    const fade = context.createRadialGradient(64, 64, 8, 64, 64, 64)
    fade.addColorStop(0, 'rgba(255,255,255,0.9)')
    fade.addColorStop(0.25, 'rgba(255,255,255,0.28)')
    fade.addColorStop(1, 'rgba(255,255,255,0)')
    context.fillStyle = fade
    context.fillRect(0, 0, 128, 128)
    return new THREE.SpriteMaterial({
      map: new THREE.CanvasTexture(canvas), color: new THREE.Color(...blackbodyRgb(teff)),
      blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
    })
  }, [teff])
  useEffect(() => () => {
    glow.map?.dispose()
    glow.dispose()
  }, [glow])

  useFrame(({ clock, camera }) => {
    material.uniforms.uTime.value = clock.getElapsedTime()
    if (mesh.current) mesh.current.worldToLocal(material.uniforms.uCamera.value.copy(camera.position))
  })
  return (
    <>
      <mesh ref={mesh} material={material} scale={radius} {...events}>
        <sphereGeometry args={[1, 64, 64]} />
      </mesh>
      <sprite material={glow} scale={radius * 9} raycast={() => null} />
    </>
  )
}
