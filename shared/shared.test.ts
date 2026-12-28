import { describe, expect, it } from 'vitest'

import {
  getBearingDegrees,
  getDistanceMeters,
  getProximityLevel,
  getReturnPoint,
  getZone,
  isInsidePolygon,
  type Coordinate,
} from './geo.ts'
import { parseClientMessage, parseConfig } from './protocol.ts'

// 約 222m x 202m 的矩形
const area: Coordinate[] = [
  { lng: 121.5, lat: 25.0 },
  { lng: 121.502, lat: 25.0 },
  { lng: 121.502, lat: 25.002 },
  { lng: 121.5, lat: 25.002 },
]
const center = { lng: 121.501, lat: 25.001 }
// 東側邊界外約 30m
const outside = { lng: 121.5023, lat: 25.001 }
// 東側邊界內約 10m
const nearEdge = { lng: 121.5019, lat: 25.001 }

describe('distance and bearing', () => {
  it('measures one millidegree of latitude heading north', () => {
    const north = { lng: center.lng, lat: center.lat + 0.001 }
    expect(getDistanceMeters(center, north)).toBeCloseTo(111.2, 0)
    expect(getBearingDegrees(center, north)).toBeCloseTo(0)
    expect(getBearingDegrees(north, center)).toBeCloseTo(180)
  })
})

describe('activity area', () => {
  it('classifies inside, near the edge and outside', () => {
    expect(getZone(center, area)).toBe('inside')
    expect(getZone(nearEdge, area)).toBe('near')
    expect(getZone(outside, area)).toBe('outside')
  })

  it('keeps the previous zone while jittering across the boundary', () => {
    const barelyOutside = { lng: 121.50201, lat: 25.001 }
    const barelyInside = { lng: 121.50199, lat: 25.001 }
    expect(getZone(barelyOutside, area, 'near')).toBe('near')
    expect(getZone(barelyInside, area, 'outside')).toBe('outside')
  })

  it('ignores very inaccurate fixes and a missing area', () => {
    expect(getZone(outside, area, 'inside', 500)).toBe('inside')
    expect(getZone(outside, [])).toBe('inside')
  })

  it('guides an outside agent to a point inside the area', () => {
    const point = getReturnPoint(outside, area)
    expect(isInsidePolygon(point, area)).toBe(true)
    expect(getBearingDegrees(outside, point)).toBeCloseTo(270, 0)
  })
})

describe('proximity lamps', () => {
  it('lights more lamps when closer and does not flicker at a threshold', () => {
    expect(getProximityLevel(500)).toBe(1)
    expect(getProximityLevel(10)).toBe(5)
    expect(getProximityLevel(80, 4)).toBe(4)
    expect(getProximityLevel(100, 4)).toBe(3)
  })
})

describe('message validation', () => {
  const mission = { id: 'm1', name: ' 集合點 ', position: center, radius: 15 }

  it('accepts a valid config and trims names', () => {
    expect(parseConfig({ area, missions: [mission] })?.missions[0].name).toBe('集合點')
  })

  it('rejects degenerate areas, duplicate ids and bad coordinates', () => {
    expect(parseConfig({ area: area.slice(0, 2), missions: [] })).toBeNull()
    expect(parseConfig({ area: [], missions: [mission, mission] })).toBeNull()
    expect(
      parseConfig({ area: [], missions: [{ ...mission, position: { lng: 200, lat: 0 } }] }),
    ).toBeNull()
  })

  it('rejects malformed messages', () => {
    expect(parseClientMessage('not json')).toBeNull()
    expect(
      parseClientMessage('{"type":"hello","role":"agent","joinCode":"123456","nickname":"  "}'),
    ).toBeNull()
    expect(parseClientMessage('{"type":"hello","role":"agent","joinCode":"12345a","nickname":"a"}')).toBeNull()
    expect(parseClientMessage('{"type":"hello","role":"commander","teamId":"abc"}')).toBeNull()
    expect(parseClientMessage('{"type":"position","position":{"lng":1},"accuracy":1}')).toBeNull()
    // 指派至少要改變任務或前往點其中之一
    expect(parseClientMessage('{"type":"assign","agentIds":"all"}')).toBeNull()
  })
})
