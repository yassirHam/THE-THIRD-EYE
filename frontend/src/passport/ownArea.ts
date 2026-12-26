/** Reads a GeoJSON outline in the browser. Nothing is uploaded, and no published factor is applied to it. */
export interface AreaSummary { polygons: number; km2: number; bbox: [number, number, number, number] }
export type AreaError = 'json' | 'polygon' | 'coordinates' | 'size'
export const MAX_GEOJSON_CHARS = 2_000_000

type Ring = [number, number][]
const R_KM = 6371.0088
const rad = (d: number) => (d * Math.PI) / 180

function ringArea(ring: Ring): number {
  let sum = 0
  for (let i = 0; i < ring.length - 1; i += 1) {
    const [x1, y1] = ring[i]
    const [x2, y2] = ring[i + 1]
    sum += rad(x2 - x1) * (2 + Math.sin(rad(y1)) + Math.sin(rad(y2)))
  }
  return Math.abs((sum * R_KM * R_KM) / 2)
}

function polygonsOf(node: unknown): unknown[] {
  if (!node || typeof node !== 'object') return []
  const g = node as { type?: string; geometry?: unknown; features?: unknown; geometries?: unknown; coordinates?: unknown }
  const list = (v: unknown) => (Array.isArray(v) ? v : [])
  switch (g.type) {
    case 'FeatureCollection': return list(g.features).flatMap(polygonsOf)
    case 'Feature': return polygonsOf(g.geometry)
    case 'GeometryCollection': return list(g.geometries).flatMap(polygonsOf)
    case 'Polygon': return [g.coordinates]
    case 'MultiPolygon': return list(g.coordinates)
    default: return []
  }
}

function isRing(v: unknown): v is Ring {
  return Array.isArray(v) && v.length >= 4 && v.every((p) => Array.isArray(p) && p.length >= 2
    && Number.isFinite(p[0]) && Number.isFinite(p[1]) && Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 90)
    && v[0][0] === v[v.length - 1][0] && v[0][1] === v[v.length - 1][1]
}

export function readArea(text: string): AreaSummary | { error: AreaError } {
  if (text.length > MAX_GEOJSON_CHARS) return { error: 'size' }
  let doc: unknown
  try { doc = JSON.parse(text) } catch { return { error: 'json' } }
  const polygons = polygonsOf(doc)
  if (!polygons.length) return { error: 'polygon' }
  let km2 = 0
  const bbox: AreaSummary['bbox'] = [180, 90, -180, -90]
  for (const poly of polygons) {
    if (!Array.isArray(poly) || !poly.length || !poly.every(isRing)) return { error: 'coordinates' }
    const [outer, ...holes] = poly as Ring[]
    km2 += ringArea(outer) - holes.reduce((n, h) => n + ringArea(h), 0)
    for (const [x, y] of outer) {
      bbox[0] = Math.min(bbox[0], x); bbox[1] = Math.min(bbox[1], y)
      bbox[2] = Math.max(bbox[2], x); bbox[3] = Math.max(bbox[3], y)
    }
  }
  return km2 > 0 ? { polygons: polygons.length, km2, bbox } : { error: 'coordinates' }
}
