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

type MapViewProps = {
  area: Coordinate[]
  missions: Mission[]
  currentId: string | null
  celebrating: string[]
  agents: AgentSnapshot[]
  serverNow: number
  editingArea: boolean
  placing: boolean
  /** 要把鏡頭移過去的位置；每次傳入新物件就移動一次 */
  focus: Coordinate | null
  onAreaChange: (area: Coordinate[]) => void
  onPlace: (position: Coordinate) => void
  onMoveMission: (id: string, position: Coordinate) => void
}

export default function MapView(props: MapViewProps) {
  const { area, missions, agents, serverNow, editingArea, placing, focus } = props
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<MapLibreMap | null>(null)
  const propsRef = useRef(props)
  const [ready, setReady] = useState(false)
  const fittedRef = useRef(false)
  const agentMarkers = useRef(new Map<string, maplibregl.Marker>())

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
        propsRef.current.onPlace({ lng: event.lngLat.lng, lat: event.lngLat.lat })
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
      propsRef.current.onAreaChange(ring.map(([lng, lat]) => ({ lng, lat })))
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
      element.className = 'mission-pin'
      element.title = mission.name
      const marker = new maplibregl.Marker({ element, draggable: true })
        .setLngLat([mission.position.lng, mission.position.lat])
        .addTo(mapRef.current!)
      marker.on('dragend', () => {
        const { lng, lat } = marker.getLngLat()
        propsRef.current.onMoveMission(mission.id, { lng, lat })
      })
      return marker
    })

    return () => markers.forEach((marker) => marker.remove())
  }, [ready, missions, editingArea])

  useEffect(() => {
    if (!ready) return
    const stale = new Set(agentMarkers.current.keys())

    for (const agent of agents) {
      if (!agent.position) continue
      stale.delete(agent.id)

      let marker = agentMarkers.current.get(agent.id)
      if (!marker) {
        const element = document.createElement('div')
        element.className = 'agent-marker'
        element.append(document.createElement('span'), document.createElement('i'))
        marker = new maplibregl.Marker({ element })
          .setLngLat([agent.position.lng, agent.position.lat])
          .addTo(mapRef.current!)
        agentMarkers.current.set(agent.id, marker)
      }
      marker.setLngLat([agent.position.lng, agent.position.lat])
      const element = marker.getElement()
      element.dataset.status = getAgentStatus(agent, serverNow)
      element.querySelector('span')!.textContent = agent.nickname
    }

    for (const id of stale) {
      agentMarkers.current.get(id)!.remove()
      agentMarkers.current.delete(id)
    }
  }, [ready, agents, serverNow])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !focus) return
    fittedRef.current = true
    map.easeTo({ center: [focus.lng, focus.lat], zoom: Math.max(map.getZoom(), 17) })
  }, [focus])

  useEffect(() => {
    const canvas = mapRef.current?.getCanvas()
    if (canvas) canvas.style.cursor = placing ? 'crosshair' : ''
  }, [placing])

  return (
    <>
      <div className="map-canvas" ref={containerRef} aria-label="活動地圖" />
      <FlagLayer
        mapRef={mapRef}
        missions={missions}
        currentId={props.currentId}
        celebrating={props.celebrating}
      />
    </>
  )
}

function addLayers(map: MapLibreMap) {
  map.addSource('area', { type: 'geojson', data: polygon([]) })
  map.addSource('radius', { type: 'geojson', data: polygon([]) })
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
