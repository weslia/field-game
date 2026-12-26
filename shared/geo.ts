export type Coordinate = {
  lng: number
  lat: number
}

/** 相對於活動範圍的位置：安全、靠近邊界、已越界 */
export type Zone = 'inside' | 'near' | 'outside'

export const NEAR_EDGE_METERS = 20
const ZONE_HYSTERESIS_METERS = 3
const MAX_ZONE_ACCURACY_METERS = 100
const RETURN_DEPTH_METERS = 10

export const ARRIVAL_MAX_ACCURACY_METERS = 40
/** 連續停留在任務半徑內超過這段時間才算抵達，避免 GPS 飄移誤判 */
export const ARRIVAL_DWELL_MS = 2000

const EARTH_RADIUS_METERS = 6371000

export function getDistanceMeters(from: Coordinate, to: Coordinate) {
  const fromLat = toRadians(from.lat)
  const toLat = toRadians(to.lat)
  const deltaLat = toRadians(to.lat - from.lat)
  const deltaLng = toRadians(to.lng - from.lng)

  const a =
    Math.sin(deltaLat / 2) ** 2 +
    Math.cos(fromLat) * Math.cos(toLat) * Math.sin(deltaLng / 2) ** 2

  return EARTH_RADIUS_METERS * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}

/** 從正北順時針計算的方位角 (0-360) */
export function getBearingDegrees(from: Coordinate, to: Coordinate) {
  const fromLat = toRadians(from.lat)
  const toLat = toRadians(to.lat)
  const deltaLng = toRadians(to.lng - from.lng)

  const y = Math.sin(deltaLng) * Math.cos(toLat)
  const x =
    Math.cos(fromLat) * Math.sin(toLat) -
    Math.sin(fromLat) * Math.cos(toLat) * Math.cos(deltaLng)

  return (toDegrees(Math.atan2(y, x)) + 360) % 360
}

// 活動範圍只有數百公尺到數公里，用以 origin 為原點的平面近似即可
function toLocalMeters(origin: Coordinate, point: Coordinate) {
  const metersPerDegree = toRadians(EARTH_RADIUS_METERS)
  return {
    x: (point.lng - origin.lng) * metersPerDegree * Math.cos(toRadians(origin.lat)),
    y: (point.lat - origin.lat) * metersPerDegree,
  }
}

function fromLocalMeters(origin: Coordinate, x: number, y: number): Coordinate {
  const metersPerDegree = toRadians(EARTH_RADIUS_METERS)
  return {
    lng: origin.lng + x / (metersPerDegree * Math.cos(toRadians(origin.lat))),
    lat: origin.lat + y / metersPerDegree,
  }
}

export function isInsidePolygon(point: Coordinate, polygon: Coordinate[]) {
  let inside = false

  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i]
    const b = polygon[j]
    const crosses =
      a.lat > point.lat !== b.lat > point.lat &&
      point.lng < ((b.lng - a.lng) * (point.lat - a.lat)) / (b.lat - a.lat) + a.lng

    if (crosses) {
      inside = !inside
    }
  }

  return inside
}

export function getNearestEdgePoint(point: Coordinate, polygon: Coordinate[]) {
  let best = { x: 0, y: 0, distance: Number.POSITIVE_INFINITY }

  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = toLocalMeters(point, polygon[j])
    const b = toLocalMeters(point, polygon[i])
    const dx = b.x - a.x
    const dy = b.y - a.y
    const lengthSquared = dx * dx + dy * dy
    const t = lengthSquared === 0 ? 0 : clamp(-(a.x * dx + a.y * dy) / lengthSquared, 0, 1)
    const x = a.x + t * dx
    const y = a.y + t * dy
    const distance = Math.hypot(x, y)

    if (distance < best.distance) {
      best = { x, y, distance }
    }
  }

  return { point: fromLocalMeters(point, best.x, best.y), distanceMeters: best.distance }
}

/** 越界時指南針要指向的點：最近邊界再往範圍內推一小段 */
export function getReturnPoint(point: Coordinate, polygon: Coordinate[]): Coordinate {
  const edge = getNearestEdgePoint(point, polygon)
  const offset = toLocalMeters(point, edge.point)
  const length = Math.hypot(offset.x, offset.y)

  if (length === 0) {
    return edge.point
  }

  const direction = isInsidePolygon(point, polygon) ? -1 : 1
  const scale = (length + direction * RETURN_DEPTH_METERS) / length
  const deeper = fromLocalMeters(point, offset.x * scale, offset.y * scale)

  return isInsidePolygon(deeper, polygon) ? deeper : edge.point
}

export function getZone(
  point: Coordinate,
  polygon: Coordinate[],
  previous: Zone = 'inside',
  accuracy = 0,
): Zone {
  // 沒有設定範圍時一律視為安全；定位太差時維持原判定
  if (polygon.length < 3) {
    return 'inside'
  }
  if (accuracy > MAX_ZONE_ACCURACY_METERS) {
    return previous
  }

  const { distanceMeters } = getNearestEdgePoint(point, polygon)
  const depth = isInsidePolygon(point, polygon) ? distanceMeters : -distanceMeters
  const outsideBelow = previous === 'outside' ? ZONE_HYSTERESIS_METERS : -ZONE_HYSTERESIS_METERS

  if (depth < outsideBelow) {
    return 'outside'
  }

  const nearBelow =
    previous === 'inside' ? NEAR_EDGE_METERS : NEAR_EDGE_METERS + ZONE_HYSTERESIS_METERS

  return depth < nearBelow ? 'near' : 'inside'
}

// 由遠到近的燈號門檻（公尺）；特工只看得到 1-5 的亮燈數
const PROXIMITY_THRESHOLDS = [300, 150, 75, 35]

export function getProximityLevel(distanceMeters: number, previous?: number) {
  const level = 1 + PROXIMITY_THRESHOLDS.filter((limit) => distanceMeters <= limit).length

  // 退燈時多給 15% 緩衝，避免在門檻附近閃爍
  if (previous !== undefined && level < previous) {
    const buffered =
      1 + PROXIMITY_THRESHOLDS.filter((limit) => distanceMeters <= limit * 1.15).length
    return Math.min(previous, buffered)
  }

  return level
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

function toRadians(degrees: number) {
  return (degrees * Math.PI) / 180
}

function toDegrees(radians: number) {
  return (radians * 180) / Math.PI
}
