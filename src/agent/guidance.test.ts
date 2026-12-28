import { describe, expect, it } from 'vitest'

import type { AgentView } from '../../shared/protocol.ts'
import { getGuidance, INITIAL_GUIDANCE } from './guidance.ts'

const view: AgentView = {
  teamName: '紅隊',
  area: [
    { lng: 121.5, lat: 25.0 },
    { lng: 121.502, lat: 25.0 },
    { lng: 121.502, lat: 25.002 },
    { lng: 121.5, lat: 25.002 },
  ],
  waypoint: { lng: 121.501, lat: 25.0015 },
  waypointReached: false,
  mission: { id: 'm1', name: '第一站', arrived: false },
}
const inside = { position: { lng: 121.501, lat: 25.001 }, accuracy: 5 }
const outside = { position: { lng: 121.503, lat: 25.001 }, accuracy: 5 }

describe('compass guidance', () => {
  it('points at the waypoint', () => {
    const guidance = getGuidance(view, inside, INITIAL_GUIDANCE)
    expect(guidance.mode).toBe('guiding')
    expect(guidance.bearing).toBeCloseTo(0)
    expect(guidance.level).toBe(4)
  })

  it('puts returning to the area ahead of a reached waypoint', () => {
    const guidance = getGuidance({ ...view, waypointReached: true }, outside, INITIAL_GUIDANCE)
    expect(guidance.mode).toBe('return')
    expect(guidance.bearing).toBeCloseTo(270, 0)
  })

  it('waits without a location fix or a waypoint', () => {
    expect(getGuidance(view, null, INITIAL_GUIDANCE).mode).toBe('locating')
    expect(getGuidance({ ...view, waypoint: null }, inside, INITIAL_GUIDANCE).mode).toBe('standby')
  })
})
