import { Outlines } from '@react-three/drei'
import { Canvas, useFrame } from '@react-three/fiber'
import { useRef, useState } from 'react'
import { ExtrudeGeometry, MathUtils, Shape, type Group, type Mesh } from 'three'

import { COLORS, supportsWebGL, toonGradient } from '../three/toon.ts'
import type { GuidanceMode } from './guidance.ts'

type CompassProps = {
  /** 指針在畫面上的角度（順時針，0 為手機前方） */
  angle: number | null
  /** 北方在畫面上的角度 */
  north: number
  mode: GuidanceMode
  level: number
}

function extrude(points: [number, number][], depth: number) {
  const shape = new Shape()
  points.forEach(([x, y], index) => (index ? shape.lineTo(x, y) : shape.moveTo(x, y)))
  const geometry = new ExtrudeGeometry(shape, { depth, bevelEnabled: false })
  // 讓圖形平躺在盤面上，+y 指向畫面上方
  geometry.rotateX(-Math.PI / 2)
  return geometry
}

const needle = extrude(
  [
    [0, 1.6],
    [0.55, -0.15],
    [0, 0.15],
    [-0.55, -0.15],
  ],
  0.22,
)
const tail = extrude(
  [
    [0, -1.2],
    [-0.32, -0.15],
    [0, -0.05],
    [0.32, -0.15],
  ],
  0.14,
)
const star = extrude(
  Array.from({ length: 10 }, (_, index) => {
    const radius = index % 2 ? 0.6 : 1.35
    const theta = (index * Math.PI) / 5
    return [radius * Math.sin(theta), radius * Math.cos(theta)] as [number, number]
  }),
  0.35,
)

function Toon({ color, glow = 0 }: { color: string; glow?: number }) {
  return (
    <>
      <meshToonMaterial
        color={color}
        gradientMap={toonGradient}
        emissive={color}
        emissiveIntensity={glow}
      />
      <Outlines thickness={3} color={COLORS.ink} />
    </>
  )
}

function turnTowards(group: Group, degrees: number, delta: number) {
  const goal = -MathUtils.degToRad(degrees)
  // 走最短的轉向
  const difference = Math.atan2(
    Math.sin(goal - group.rotation.y),
    Math.cos(goal - group.rotation.y),
  )
  group.rotation.y += difference * Math.min(1, delta * 8)
}

function CompassModel({ angle, north, mode, level }: CompassProps) {
  const needleRef = useRef<Group>(null)
  const northRef = useRef<Group>(null)
  const crystalRef = useRef<Mesh>(null)
  const starRef = useRef<Group>(null)

  useFrame(({ clock }, delta) => {
    const time = clock.elapsedTime

    if (needleRef.current) {
      if (angle === null) needleRef.current.rotation.y -= delta * 0.8
      else turnTowards(needleRef.current, angle, delta)
    }
    if (northRef.current) turnTowards(northRef.current, north, delta)
    if (crystalRef.current) {
      // 越接近目標，水晶跳得越快
      const pulse = 1 + Math.sin(time * (1 + level * 1.8)) * 0.04 * (1 + level)
      crystalRef.current.scale.setScalar(pulse)
      crystalRef.current.rotation.y += delta * (0.5 + level * 0.4)
    }
    if (starRef.current) {
      starRef.current.rotation.y += delta * 2
      starRef.current.position.y = 1 + Math.sin(time * 3) * 0.15
    }
  })

  const needleColor =
    mode === 'return' ? COLORS.coral : angle === null ? COLORS.grey : COLORS.mustard

  return (
    <group>
      <mesh position={[0, -0.2, 0]}>
        <cylinderGeometry args={[2.15, 2.3, 0.45, 48]} />
        <Toon color={mode === 'return' ? COLORS.coral : COLORS.cream} />
      </mesh>
      <mesh position={[0, 0.04, 0]}>
        <cylinderGeometry args={[1.82, 1.82, 0.06, 48]} />
        <Toon color={mode === 'arrived' ? COLORS.leaf : COLORS.teal} />
      </mesh>
      <mesh position={[0, 0.1, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[1.98, 0.14, 12, 64]} />
        <Toon color={COLORS.mustard} />
      </mesh>

      <group ref={northRef}>
        <mesh position={[0, 0.34, -1.98]}>
          <sphereGeometry args={[0.17, 16, 16]} />
          <Toon color={COLORS.coral} />
        </mesh>
      </group>

      {mode === 'arrived' ? (
        <group ref={starRef}>
          <mesh geometry={star} rotation={[Math.PI / 2, 0, 0]}>
            <Toon color={COLORS.mustard} glow={0.35} />
          </mesh>
        </group>
      ) : (
        <>
          <group ref={needleRef} position={[0, 0.2, 0]}>
            <mesh geometry={needle}>
              <Toon color={needleColor} glow={0.15} />
            </mesh>
            <mesh geometry={tail}>
              <Toon color={COLORS.cream} />
            </mesh>
          </group>
          <mesh ref={crystalRef} position={[0, 0.62, 0]}>
            <octahedronGeometry args={[0.28]} />
            <Toon color={level >= 4 ? COLORS.mustard : COLORS.cream} glow={level * 0.14} />
          </mesh>
        </>
      )}
    </group>
  )
}

export default function Compass(props: CompassProps) {
  const [webgl] = useState(supportsWebGL)

  return (
    <div className="compass-stage" role="img" aria-label="任務指南針">
      {webgl ? (
        <Canvas flat dpr={[1, 2]} camera={{ position: [0, 6.6, 4.4], fov: 38 }}>
          <ambientLight intensity={1.4} />
          <directionalLight position={[3, 8, 4]} intensity={1.6} />
          <CompassModel {...props} />
        </Canvas>
      ) : (
        <svg
          className="compass-fallback"
          viewBox="0 0 100 100"
          style={{ transform: `rotate(${props.angle ?? 0}deg)` }}
        >
          <circle cx="50" cy="50" r="46" fill={COLORS.cream} stroke={COLORS.ink} strokeWidth="4" />
          <path
            d="M50 10l18 52-18-10-18 10z"
            fill={props.mode === 'return' ? COLORS.coral : COLORS.mustard}
            stroke={COLORS.ink}
            strokeWidth="3"
          />
        </svg>
      )}
    </div>
  )
}
