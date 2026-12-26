import { describe, expect, it } from 'vitest'

import type { AgentRoomView } from '../../shared/protocol.ts'
import { getGuidance, INITIAL_GUIDANCE } from './guidance.ts'

const view: AgentRoomView = {
  area: [
    { lng: 121.5, lat: 25.0 },
    { lng: 121.502, lat: 25.0 },
    { lng: 121.502, lat: 25.002 },
    { lng: 121.5, lat: 25.002 },
  ],
  missions: [],
  current: { id: 'm1', name: '第一站', position: { lng: 121.501, lat: 25.0015 }, radius: 15 },
  arrived: false,
}
const inside = { position: { lng: 121.501, lat: 25.001 }, accuracy: 5 }
const outside = { position: { lng: 121.503, lat: 25.001 }, accuracy: 5 }

describe('compass guidance', () => {
  it('points at the current mission', () => {
    const guidance = getGuidance(view, inside, INITIAL_GUIDANCE)
    expect(guidance.mode).toBe('mission')
    expect(guidance.bearing).toBeCloseTo(0)
    expect(guidance.level).toBe(4)
  })

  it('puts returning to the area ahead of an arrived mission', () => {
    const guidance = getGuidance({ ...view, arrived: true }, outside, INITIAL_GUIDANCE)
    expect(guidance.mode).toBe('return')
    expect(guidance.bearing).toBeCloseTo(270, 0)
  })

  it('waits without a location fix or an assigned mission', () => {
    expect(getGuidance(view, null, INITIAL_GUIDANCE).mode).toBe('locating')
    expect(getGuidance({ ...view, current: null }, inside, INITIAL_GUIDANCE).mode).toBe('standby')
  })
})
