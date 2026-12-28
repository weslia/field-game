import maplibregl, { type GeoJSONSource, type Map as MapLibreMap } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import { useEffect, useRef, useState } from 'react'
import {
  TerraDraw,
  TerraDrawPolygonMode,
  TerraDrawSelectMode,
  ValidateNotSelfIntersecting,
} from 'terra-draw'
import { TerraDrawMapLibreGLAdapter } from 'terra-draw-maplibre-gl-adapter'

import type { Coordinate } from '../../shared/geo.ts'
import type { AgentSnapshot, Mission } from '../../shared/protocol.ts'
import FlagLayer from './FlagLayer.tsx'
import { applyToonPalette } from './mapStyle.ts'
import { getAgentStatus } from './status.ts'

const STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty'
const DEFAULT_CENTER: [number, number] = [121.5654, 25.033]
const LONG_PRESS_MS = 600
const LONG_PRESS_TOLERANCE_PX = 10
/** 在任務點附近設定前往點時，自動對準任務點 */
const SNAP_PX = 28

export type MapMission = Mission & { editable: boolean }

/** 指揮官用：框選特工、設定前往點 */
export type MapSelection = {
  selectedIds: ReadonlySet<string>
  /** 觸控裝置的框選模式；開啟時無法拖曳地圖 */
  boxMode: boolean
  onSelect: (ids: string[], additive: boolean) => void
  onToggle: (id: string) => void
  onWaypoint: (position: Coordinate) => void
}

type MapViewProps = {
  area: Coordinate[]
  missions: MapMission[]
  /** 目前有特工被指派的任務，旗幟會放大 */
  activeMissionIds: string[]
  celebrating: string[]
  agents: AgentSnapshot[]
  /** 主辦頁面依隊伍上色 */
  teamColors?: Record<string, string>
  serverNow: number
  editingArea: boolean
  placing: boolean
  /** 要把鏡頭移過去的位置；每次傳入新物件就移動一次 */
  focus: Coordinate | null
  selection?: MapSelection
  onAreaChange?: (area: Coordinate[]) => void
  onPlace?: (position: Coordinate) => void
  onMoveMission?: (id: string, position: Coordinate) => void
}

export default function MapView(props: MapViewProps) {
  const { area, missions, agents, serverNow, editingArea, placing, focus, selection } = props
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<MapLibreMap | null>(null)
  const propsRef = useRef(props)
  const [ready, setReady] = useState(false)
  const fittedRef = useRef(false)
  const agentMarkers = useRef(new Map<string, maplibregl.Marker>())
  const selectable = selection !== undefined
  const boxMode = selection?.boxMode ?? false

  useEffect(() => {
    propsRef.current = props
  })

  useEffect(() => {
    const map = new maplibregl.Map({
      container: containerRef.current!,
      style: STYLE_URL,
      center: DEFAULT_CENTER,
      zoom: 15,
      // 固定北方朝上，3D 旗幟才能直接疊在地圖上
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
    })
    map.touchZoomRotate.disableRotation()
    map.keyboard.disableRotation()
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }))
    map.addControl(new maplibregl.GeolocateControl({ positionOptions: { enableHighAccuracy: true } }))
    map.on('click', (event) => {
      if (propsRef.current.placing) {
        propsRef.current.onPlace?.({ lng: event.lngLat.lng, lat: event.lngLat.lat })
      }
    })
    // 使用者一旦自己操作過地圖，就不再自動移動鏡頭
    const keepCamera = () => {
      fittedRef.current = true
    }
    map.on('mousedown', keepCamera)
    map.on('touchstart', keepCamera)
    map.on('wheel', keepCamera)
    map.on('load', () => {
      applyToonPalette(map)
      addLayers(map)
      setReady(true)
    })
    mapRef.current = map
    const markers = agentMarkers.current

    return () => {
      map.remove()
      mapRef.current = null
      markers.clear()
      setReady(false)
    }
  }, [])

  // 第一次拿到活動內容時把鏡頭移過去
  useEffect(() => {
    const points = [...area, ...missions.map((mission) => mission.position)]
    if (!ready || fittedRef.current || points.length === 0) return

    const bounds = new maplibregl.LngLatBounds()
    points.forEach((point) => bounds.extend([point.lng, point.lat]))
    mapRef.current!.fitBounds(bounds, { padding: 60, maxZoom: 17, animate: false })
    fittedRef.current = true
  }, [ready, area, missions])

  useEffect(() => {
    if (!ready) return
    const map = mapRef.current!
    const shownArea = editingArea ? [] : area
    map.getSource<GeoJSONSource>('area')!.setData(polygon(shownArea))
    map.getSource<GeoJSONSource>('radius')!.setData({
      type: 'FeatureCollection',
      features: missions.map((mission) => polygon(circle(mission.position, mission.radius))),
    })
  }, [ready, area, missions, editingArea])

  // 進入編輯時才啟動繪圖工具，結束時移除
  useEffect(() => {
    if (!ready || !editingArea) return

    const draw = new TerraDraw({
      adapter: new TerraDrawMapLibreGLAdapter({ map: mapRef.current! }),
      modes: [
        new TerraDrawPolygonMode({
          validation: (feature, context) =>
            context.updateType === 'finish' || context.updateType === 'commit'
              ? ValidateNotSelfIntersecting(feature)
              : { valid: true },
          styles: { fillColor: '#f2c94c', outlineColor: '#22333b', outlineWidth: 3 },
        }),
        new TerraDrawSelectMode({
          styles: {
            selectedPolygonColor: '#f2c94c',
            selectedPolygonOutlineColor: '#22333b',
            selectedPolygonOutlineWidth: 3,
            selectionPointColor: '#fffdf6',
            selectionPointOutlineColor: '#22333b',
            selectionPointWidth: 7,
            midPointColor: '#e8664f',
            midPointOutlineColor: '#22333b',
          },
          flags: {
            polygon: {
              feature: {
                draggable: true,
                coordinates: { draggable: true, midpoints: true, deletable: true },
              },
            },
          },
        }),
      ],
    })
    draw.start()

    const save = () => {
      const feature = draw.getSnapshot().find((item) => item.properties.mode === 'polygon')
      if (feature?.geometry.type !== 'Polygon') return
      // GeoJSON 的環首尾相同，我們只存不重複的頂點
      const ring = feature.geometry.coordinates[0].slice(0, -1)
      propsRef.current.onAreaChange?.(ring.map(([lng, lat]) => ({ lng, lat })))
    }

    const existing = propsRef.current.area
    if (existing.length >= 3) {
      const feature = polygon(existing)
      const id = draw.getFeatureId()
      draw.addFeatures([{ ...feature, id, properties: { mode: 'polygon' } }])
      draw.setMode('select')
      draw.selectFeature(id)
    } else {
      draw.setMode('polygon')
    }

    draw.on('finish', (id) => {
      save()
      if (draw.getMode() === 'polygon') {
        // 切換模式不能在 finish 事件中同步進行
        window.setTimeout(() => {
          if (!draw.enabled) return
          draw.setMode('select')
          draw.selectFeature(id)
        })
      }
    })

    return () => draw.stop()
  }, [ready, editingArea])

  useEffect(() => {
    if (!ready || editingArea) return

    const markers = missions.map((mission) => {
      const element = document.createElement('div')
      element.className = mission.editable ? 'mission-pin editable' : 'mission-pin'
      element.title = mission.name
      const marker = new maplibregl.Marker({ element, draggable: mission.editable })
        .setLngLat([mission.position.lng, mission.position.lat])
        .addTo(mapRef.current!)
      marker.on('dragend', () => {
        const { lng, lat } = marker.getLngLat()
        propsRef.current.onMoveMission?.(mission.id, { lng, lat })
      })
      return marker
    })

    return () => markers.forEach((marker) => marker.remove())
  }, [ready, missions, editingArea])

  useEffect(() => {
    if (!ready) return
    const stale = new Set(agentMarkers.current.keys())
    const { teamColors } = propsRef.current

    for (const agent of agents) {
      if (!agent.position) continue
      stale.delete(agent.id)

      let marker = agentMarkers.current.get(agent.id)
      if (!marker) {
        const element = document.createElement('div')
        element.className = 'agent-marker'
        element.append(document.createElement('span'), document.createElement('i'))
        element.addEventListener('click', (event) => {
          event.stopPropagation()
          propsRef.current.selection?.onToggle(agent.id)
        })
        marker = new maplibregl.Marker({ element })
          .setLngLat([agent.position.lng, agent.position.lat])
          .addTo(mapRef.current!)
        agentMarkers.current.set(agent.id, marker)
      }
      marker.setLngLat([agent.position.lng, agent.position.lat])
      const element = marker.getElement()
      element.dataset.status = getAgentStatus(agent, serverNow)
      element.dataset.selectable = String(selectable)
      element.dataset.selected = String(selection?.selectedIds.has(agent.id) ?? false)
      const label = element.querySelector('span')!
      label.textContent = agent.nickname
      label.style.background = teamColors?.[agent.teamId] ?? ''
    }

    for (const id of stale) {
      agentMarkers.current.get(id)!.remove()
      agentMarkers.current.delete(id)
    }
  }, [ready, agents, serverNow, selectable, selection?.selectedIds])

  // 前往點：同一位置的特工合併成一個標記，並畫出特工到前往點的虛線
  useEffect(() => {
    if (!ready) return
    const map = mapRef.current!
    const groups = new Map<string, { position: Coordinate; count: number; reached: number }>()
    const lines: [number, number][][] = []

    for (const agent of agents) {
      if (!agent.waypoint) continue
      const key = `${agent.waypoint.lng},${agent.waypoint.lat}`
      const group = groups.get(key) ?? { position: agent.waypoint, count: 0, reached: 0 }
      group.count++
      if (agent.waypointReachedAt !== null) group.reached++
      groups.set(key, group)
      if (agent.position && agent.waypointReachedAt === null) {
        lines.push([
          [agent.position.lng, agent.position.lat],
          [agent.waypoint.lng, agent.waypoint.lat],
        ])
      }
    }

    map.getSource<GeoJSONSource>('waypoint-lines')!.setData({
      type: 'FeatureCollection',
      features: lines.map((coordinates) => ({
        type: 'Feature',
        properties: {},
        geometry: { type: 'LineString', coordinates },
      })),
    })

    const markers = [...groups.values()].map((group) => {
      const element = document.createElement('div')
      element.className = 'waypoint-pin'
      element.dataset.reached = String(group.reached === group.count)
      element.textContent = String(group.count)
      element.title = `前往點：${group.reached}/${group.count} 位已抵達`
      return new maplibregl.Marker({ element })
        .setLngLat([group.position.lng, group.position.lat])
        .addTo(map)
    })

    return () => markers.forEach((marker) => marker.remove())
  }, [ready, agents])

  // 框選特工：桌機 Alt＋拖曳，觸控裝置開啟框選模式後拖曳
  useEffect(() => {
    if (!ready || !selectable) return
    const map = mapRef.current!
    const container = map.getContainer()
    const box = document.createElement('div')
    box.className = 'select-box'
    let start: { x: number; y: number } | null = null
    let additive = false

    const pointOf = (event: { clientX: number; clientY: number }) => {
      const rect = container.getBoundingClientRect()
      return { x: event.clientX - rect.left, y: event.clientY - rect.top }
    }

    const draw = (end: { x: number; y: number }) => {
      if (!start) return
      Object.assign(box.style, {
        left: `${Math.min(start.x, end.x)}px`,
        top: `${Math.min(start.y, end.y)}px`,
        width: `${Math.abs(end.x - start.x)}px`,
        height: `${Math.abs(end.y - start.y)}px`,
      })
    }

    const down = (event: PointerEvent) => {
      const current = propsRef.current.selection
      if (!current || event.button !== 0 || !event.isPrimary) return
      if (!current.boxMode && !(event.pointerType === 'mouse' && event.altKey)) return

      // 阻止預設行為也會擋下後續的 mousedown，地圖就不會跟著拖曳
      event.preventDefault()
      event.stopPropagation()
      start = pointOf(event)
      additive = event.shiftKey || event.ctrlKey || event.metaKey
      container.setPointerCapture(event.pointerId)
      draw(start)
      container.append(box)
    }

    const move = (event: PointerEvent) => {
      if (!start) return
      event.stopPropagation()
      draw(pointOf(event))
    }

    const up = (event: PointerEvent) => {
      if (!start) return
      event.stopPropagation()
      const end = pointOf(event)
      const [left, right] = [Math.min(start.x, end.x), Math.max(start.x, end.x)]
      const [top, bottom] = [Math.min(start.y, end.y), Math.max(start.y, end.y)]
      start = null
      box.remove()

      const ids = propsRef.current.agents
        .filter((agent) => {
          if (!agent.position) return false
          const point = map.project([agent.position.lng, agent.position.lat])
          return point.x >= left && point.x <= right && point.y >= top && point.y <= bottom
        })
        .map((agent) => agent.id)
      propsRef.current.selection?.onSelect(ids, additive)
    }

    // Firefox 放開 Alt 會打開選單列
    const keyup = (event: KeyboardEvent) => {
      if (event.key === 'Alt') event.preventDefault()
    }

    container.addEventListener('pointerdown', down, true)
    container.addEventListener('pointermove', move, true)
    container.addEventListener('pointerup', up, true)
    container.addEventListener('pointercancel', up, true)
    window.addEventListener('keyup', keyup)
    return () => {
      container.removeEventListener('pointerdown', down, true)
      container.removeEventListener('pointermove', move, true)
      container.removeEventListener('pointerup', up, true)
      container.removeEventListener('pointercancel', up, true)
      window.removeEventListener('keyup', keyup)
      box.remove()
    }
  }, [ready, selectable])

  // 設定前往點：右鍵或長按
  useEffect(() => {
    if (!ready || !selectable) return
    const map = mapRef.current!
    const container = map.getContainer()
    let timer = 0
    let pressAt: { x: number; y: number } | null = null
    let lastSetAt = 0

    const setWaypoint = (clientX: number, clientY: number) => {
      // Android 長按也會觸發 contextmenu，避免重複設定
      if (Date.now() - lastSetAt < 1000) return
      lastSetAt = Date.now()

      const rect = container.getBoundingClientRect()
      const point = { x: clientX - rect.left, y: clientY - rect.top }
      const snapped = propsRef.current.missions.find((mission) => {
        const projected = map.project([mission.position.lng, mission.position.lat])
        return Math.hypot(projected.x - point.x, projected.y - point.y) <= SNAP_PX
      })
      const { lng, lat } = map.unproject([point.x, point.y])
      propsRef.current.selection?.onWaypoint(snapped ? { ...snapped.position } : { lng, lat })
    }

    const contextmenu = (event: MouseEvent) => {
      event.preventDefault()
      setWaypoint(event.clientX, event.clientY)
    }

    const cancel = () => {
      window.clearTimeout(timer)
      pressAt = null
    }

    const touchstart = (event: TouchEvent) => {
      cancel()
      if (event.touches.length !== 1 || propsRef.current.selection?.boxMode) return
      const touch = event.touches[0]
      pressAt = { x: touch.clientX, y: touch.clientY }
      timer = window.setTimeout(() => {
        if (pressAt) setWaypoint(pressAt.x, pressAt.y)
        pressAt = null
      }, LONG_PRESS_MS)
    }

    const touchmove = (event: TouchEvent) => {
      const touch = event.touches[0]
      if (
        !pressAt ||
        event.touches.length !== 1 ||
        Math.hypot(touch.clientX - pressAt.x, touch.clientY - pressAt.y) > LONG_PRESS_TOLERANCE_PX
      ) {
        cancel()
      }
    }

    container.addEventListener('contextmenu', contextmenu)
    container.addEventListener('touchstart', touchstart, { passive: true })
    container.addEventListener('touchmove', touchmove, { passive: true })
    container.addEventListener('touchend', cancel)
    container.addEventListener('touchcancel', cancel)
    return () => {
      cancel()
      container.removeEventListener('contextmenu', contextmenu)
      container.removeEventListener('touchstart', touchstart)
      container.removeEventListener('touchmove', touchmove)
      container.removeEventListener('touchend', cancel)
      container.removeEventListener('touchcancel', cancel)
    }
  }, [ready, selectable])

  // 框選模式時手指拖曳是框選，不移動地圖，也不讓瀏覽器捲動頁面
  useEffect(() => {
    const map = mapRef.current
    if (!ready || !map) return
    map.getContainer().style.touchAction = boxMode ? 'none' : ''
    if (boxMode) {
      map.dragPan.disable()
      map.touchZoomRotate.disable()
    } else {
      map.dragPan.enable()
      map.touchZoomRotate.enable()
      map.touchZoomRotate.disableRotation()
    }
  }, [ready, boxMode])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !focus) return
    fittedRef.current = true
    map.easeTo({ center: [focus.lng, focus.lat], zoom: Math.max(map.getZoom(), 17) })
  }, [focus])

  useEffect(() => {
    const canvas = mapRef.current?.getCanvas()
    if (canvas) canvas.style.cursor = placing || boxMode ? 'crosshair' : ''
  }, [placing, boxMode])

  return (
    <>
      <div className="map-canvas" ref={containerRef} aria-label="活動地圖" />
      <FlagLayer
        mapRef={mapRef}
        missions={missions}
        activeIds={props.activeMissionIds}
        celebrating={props.celebrating}
      />
    </>
  )
}

function addLayers(map: MapLibreMap) {
  map.addSource('area', { type: 'geojson', data: polygon([]) })
  map.addSource('radius', { type: 'geojson', data: polygon([]) })
  map.addSource('waypoint-lines', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
  map.addLayer({
    id: 'area-fill',
    type: 'fill',
    source: 'area',
    paint: { 'fill-color': '#f2c94c', 'fill-opacity': 0.18 },
  })
  map.addLayer({
    id: 'area-line',
    type: 'line',
    source: 'area',
    paint: { 'line-color': '#e8664f', 'line-width': 4, 'line-dasharray': [2, 1] },
  })
  map.addLayer({
    id: 'radius-fill',
    type: 'fill',
    source: 'radius',
    paint: { 'fill-color': '#2f8f8a', 'fill-opacity': 0.25, 'fill-outline-color': '#22333b' },
  })
  map.addLayer({
    id: 'waypoint-lines',
    type: 'line',
    source: 'waypoint-lines',
    paint: {
      'line-color': '#22333b',
      'line-width': 2,
      'line-opacity': 0.55,
      'line-dasharray': [1, 1.5],
    },
  })
}

function polygon(points: Coordinate[]) {
  const ring = points.map((point) => [round(point.lng), round(point.lat)])
  return {
    type: 'Feature' as const,
    properties: {},
    geometry: {
      type: 'Polygon' as const,
      coordinates: ring.length ? [[...ring, ring[0]]] : [],
    },
  }
}

function circle(center: Coordinate, radiusMeters: number): Coordinate[] {
  const latRadius = radiusMeters / 111195
  const lngRadius = latRadius / Math.cos((center.lat * Math.PI) / 180)

  return Array.from({ length: 32 }, (_, index) => {
    const theta = (index / 32) * Math.PI * 2
    return {
      lng: center.lng + lngRadius * Math.cos(theta),
      lat: center.lat + latRadius * Math.sin(theta),
    }
  })
}

// 繪圖工具限制座標小數位數
function round(value: number) {
  return Math.round(value * 1e7) / 1e7
}
