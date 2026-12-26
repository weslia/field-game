import type { Map as MapLibreMap } from 'maplibre-gl'

const ROAD = '#fffaf0'
const ROAD_EDGE = '#7d8a8f'

/** 把 OpenFreeMap 的底圖改成卡通配色 */
export function applyToonPalette(map: MapLibreMap) {
  for (const layer of map.getStyle().layers) {
    const { id, type } = layer
    const set = (property: string, value: string) => map.setPaintProperty(id, property, value)

    if (id === 'natural_earth' || id === 'building-3d') {
      map.setLayoutProperty(id, 'visibility', 'none')
    } else if (type === 'background') {
      set('background-color', '#f3e9cc')
    } else if (type === 'fill') {
      if (id === 'water') set('fill-color', '#6fc3bd')
      else if (/park|wood|grass|pitch|cemetery/.test(id)) set('fill-color', '#a9d18e')
      else if (id === 'building') {
        set('fill-color', '#e8cfb4')
        set('fill-outline-color', '#4a5a61')
      }
    } else if (type === 'line') {
      if (id.startsWith('waterway')) set('line-color', '#6fc3bd')
      else if (/^(road|bridge|tunnel)_/.test(id) && !id.includes('rail')) {
        set('line-color', id.includes('casing') ? ROAD_EDGE : ROAD)
      }
    } else if (type === 'symbol' && !id.includes('shield')) {
      set('text-color', '#22333b')
      set('text-halo-color', '#fbf5e6')
    }
  }
}
