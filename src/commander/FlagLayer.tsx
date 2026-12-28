import { Outlines } from '@react-three/drei'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import type { Map as MapLibreMap } from 'maplibre-gl'
import { useRef, type RefObject } from 'react'
import { ExtrudeGeometry, Shape, type Group } from 'three'

import type { Mission } from '../../shared/protocol.ts'
import { COLORS, toonGradient } from '../three/toon.ts'

type FlagLayerProps = {
  mapRef: RefObject<MapLibreMap | null>
  missions: Mission[]
  /** 目前有特工被指派的任務 */
  activeIds: string[]
  /** 剛有特工抵達、要顯示徽章的任務 */
  celebrating: string[]
}

function extrude(points: [number, number][], depth: number) {
  const shape = new Shape()
  points.forEach(([x, y], index) => (index ? shape.lineTo(x, y) : shape.moveTo(x, y)))
  return new ExtrudeGeometry(shape, { depth, bevelEnabled: false })
}

const cloth = extrude(
  [
    [0, 48],
    [32, 37],
    [0, 26],
  ],
  5,
)
const badge = extrude(
  Array.from({ length: 10 }, (_, index) => {
    const radius = index % 2 ? 8 : 18
    const theta = (index * Math.PI) / 5
    return [radius * Math.sin(theta), radius * Math.cos(theta)] as [number, number]
  }),
  7,
)

function Toon({ color }: { color: string }) {
  return (
    <>
      <meshToonMaterial color={color} gradientMap={toonGradient} />
      <Outlines thickness={2} color={COLORS.ink} />
    </>
  )
}

function Flag({
  mapRef,
  mission,
  current,
  celebrating,
}: {
  mapRef: FlagLayerProps['mapRef']
  mission: Mission
  current: boolean
  celebrating: boolean
}) {
  const root = useRef<Group>(null)
  const flag = useRef<Group>(null)
  const star = useRef<Group>(null)
  const size = useThree((state) => state.size)

  useFrame(({ clock }) => {
    const map = mapRef.current
    if (!map || !root.current) return

    // 每一幀跟著地圖投影，拖曳縮放時不需要重新渲染 React
    const point = map.project([mission.position.lng, mission.position.lat])
    root.current.position.set(point.x - size.width / 2, size.height / 2 - point.y, 0)

    const time = clock.elapsedTime
    if (flag.current) flag.current.rotation.y = Math.sin(time * 2) * 0.45
    if (star.current) {
      star.current.rotation.y = time * 4
      star.current.position.y = 76 + Math.sin(time * 5) * 4
    }
  })

  return (
    <group ref={root}>
      <group rotation={[0.3, 0, 0]} scale={current ? 1.25 : 0.95}>
        <mesh position={[0, 24, 0]}>
          <cylinderGeometry args={[2.4, 2.4, 48, 10]} />
          <Toon color={COLORS.cream} />
        </mesh>
        <group ref={flag}>
          <mesh geometry={cloth} position={[2, 0, -2]}>
            <Toon color={current ? COLORS.coral : COLORS.mustard} />
          </mesh>
        </group>
      </group>
      {celebrating && (
        <group ref={star}>
          <mesh geometry={badge}>
            <Toon color={COLORS.mustard} />
          </mesh>
        </group>
      )}
    </group>
  )
}

export default function FlagLayer({ mapRef, missions, activeIds, celebrating }: FlagLayerProps) {
  return (
    <div className="map-overlay">
      <Canvas
        flat
        orthographic
        dpr={[1, 2]}
        camera={{ position: [0, 0, 500], near: 1, far: 1000 }}
        style={{ pointerEvents: 'none' }}
      >
        <ambientLight intensity={1.5} />
        <directionalLight position={[2, 3, 4]} intensity={1.6} />
        {missions.map((mission) => (
          <Flag
            key={mission.id}
            mapRef={mapRef}
            mission={mission}
            current={activeIds.includes(mission.id)}
            celebrating={celebrating.includes(mission.id)}
          />
        ))}
      </Canvas>
    </div>
  )
}
