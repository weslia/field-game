import { DataTexture, NearestFilter, RedFormat } from 'three'

export const COLORS = {
  ink: '#22333b',
  teal: '#64c2bd',
  cream: '#fbf5e6',
  mustard: '#f2c94c',
  coral: '#e8664f',
  leaf: '#79b86f',
  grey: '#aab4b7',
}

/** 三階明暗，做出卡通上色效果 */
export const toonGradient = new DataTexture(new Uint8Array([110, 185, 255]), 3, 1, RedFormat)
toonGradient.minFilter = NearestFilter
toonGradient.magFilter = NearestFilter
toonGradient.needsUpdate = true

export function supportsWebGL() {
  try {
    return Boolean(document.createElement('canvas').getContext('webgl2'))
  } catch {
    return false
  }
}
