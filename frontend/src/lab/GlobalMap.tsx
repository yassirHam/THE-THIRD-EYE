import { cityStatus } from './globalCitiesLoader'
import { detectionMonths, hasRegularDetections } from './places'
import { CityComparison } from './CityAudit'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import type { AreaView } from './model'
import { OUTLINES as REGISTERED } from './geo'
import { loadBenchmark, type SensorSwitchBenchmark } from '../mission/benchmarkLoader'
import {
  loadGlobalCities,
  loadRegionalTransferReports,
  type CityMethodKey,
  type GlobalCitiesArtifact,
  type GlobalCityRecord,
  type RegionalTransferReport,
} from './globalCitiesLoader'
import './globalMap.css'
import LocationEvidencePanel from './LocationEvidencePanel'

const CITY_METHOD_LABEL: Record<CityMethodKey, string> = {
  raw_handover: 'Raw VIIRS',
  stage_a_point: 'Single-factor a_H',
  seasonal_ratio: 'Seasonal ratio',
  residual_ai: 'Residual AI',
}

type Helps = 'helps' | 'no' | 'unknown'
/** Did one fixed factor bring this box closer to Aqua than no correction? Open months only. */
const HELPS: Record<Helps, { color: string; label: string; tip: string }> = {
  helps: { color: '#4fc3a1', label: 'Simple correction helps', tip: 'a simple correction lowered the error' },
  no: { color: '#e879a6', label: 'It does not help', tip: 'a simple correction did not lower the error' },
  unknown: { color: '#aab4ba', label: 'We do not know', tip: 'no local calibration was possible' },
}
const simpleCorrection = (c: GlobalCityRecord): Helps => {
  const mae = c.audit?.rate_mae
  if (cityStatus(c) !== 'calibrated_local' || mae?.stage_a_point == null || mae.raw_handover == null) return 'unknown'
  return mae.stage_a_point < mae.raw_handover ? 'helps' : 'no'
}

/** Cities outside the Lab menu: say why there is no calendar for them. */
function FewDetections({ city }: { city: GlobalCityRecord }) {
  const { complete, detected } = detectionMonths(city)
  return (
    <p className="gmap__few">
      <strong>{detected === 0 ? 'No fire detected here' : detected * 4 < complete ? 'Almost no fire detected here' : 'Fire is rarely detected here'}:</strong>{' '}
      {detected} of {complete} complete months in 2022–2025. The Lab menu leaves this city out because a calendar would be mostly empty.
    </p>
  )
}

export type PlacePreset = {
  id: string
  name: string
  country: string
  lat: number
  lon: number
  zoom: number
  status: 'evaluated' | 'calibrated_local' | 'raw_only' | 'insufficient_overlap' | 'pending_colab'
  regionId?: string
  cityRecord?: GlobalCityRecord
  transferReport?: RegionalTransferReport
  bbox?: [number, number, number, number] // [west, south, east, north]
  note: string
}

const STATIC_GLOBAL_PLACES: PlacePreset[] = [
  // Primary evaluated statewide NASA LP DAAC benchmark regions
  { id: 'ca-state', name: 'California (Statewide)', country: 'USA', lat: 37.2, lon: -119.5, zoom: 6, status: 'evaluated', regionId: 'GAUL-3218', note: 'Primary statewide NASA LP DAAC benchmark (473,731 1 km cells).' },
  { id: 'bc-state', name: 'British Columbia (Province)', country: 'Canada', lat: 54.0, lon: -125.0, zoom: 5, status: 'evaluated', regionId: 'GAUL-826', note: 'Primary province-wide NASA LP DAAC benchmark (1,101,703 1 km cells).' },
  { id: 'bc-kelowna', name: 'Kelowna, BC (province results only)', country: 'Canada', lat: 49.8880, lon: -119.4960, zoom: 11, status: 'evaluated', regionId: 'GAUL-826', note: 'Inside evaluated British Columbia GAUL-826 footprint.' },
  { id: 'bc-kamloops', name: 'Kamloops, BC (province results only)', country: 'Canada', lat: 50.6745, lon: -120.3273, zoom: 11, status: 'evaluated', regionId: 'GAUL-826', note: 'Inside evaluated British Columbia GAUL-826 footprint.' },
  // International expansion targets outside the active US+Morocco Colab batch
  { id: 'gr-athens', name: 'Athens / Attica, Greece', country: 'Greece', lat: 37.9838, lon: 23.7275, zoom: 10, status: 'pending_colab', bbox: [22.9, 37.6, 24.1, 38.4], note: 'Eastern Mediterranean wildfire corridor; pending Colab NASA calibration.' },
  { id: 'pt-leiria', name: 'Leiria / Central Portugal', country: 'Portugal', lat: 39.7436, lon: -8.8071, zoom: 9, status: 'pending_colab', bbox: [-9.2, 39.3, -7.8, 40.5], note: 'Iberian pine/eucalyptus belt; pending Colab NASA calibration.' },
  { id: 'au-sydney', name: 'Sydney / New South Wales', country: 'Australia', lat: -33.8688, lon: 151.2093, zoom: 9, status: 'pending_colab', bbox: [149.5, -35.2, 152.0, -32.5], note: 'Southeastern Australia bushfire region; pending Colab NASA calibration.' },
  { id: 'br-para', name: 'Pará / Eastern Amazon', country: 'Brazil', lat: -3.4653, lon: -52.2159, zoom: 7, status: 'pending_colab', bbox: [-56.0, -8.5, -47.0, -1.0], note: 'Tropical deforestation-fire frontier; pending Colab NASA calibration.' },
  { id: 'za-cape', name: 'Cape Town / Western Cape', country: 'South Africa', lat: -33.9249, lon: 18.4241, zoom: 10, status: 'pending_colab', bbox: [18.2, -34.4, 20.0, -33.0], note: 'Fynbos fire regime; pending Colab NASA calibration.' },
  { id: 'ca-alberta', name: 'Fort McMurray / Alberta', country: 'Canada', lat: 56.7267, lon: -111.3790, zoom: 8, status: 'pending_colab', bbox: [-115.0, 55.0, -110.0, 58.0], note: 'Boreal forest expansion region; pending Colab NASA calibration.' },
]

function fmtNum(v: number | null | undefined, digits = 4): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—'
  return v.toFixed(digits)
}

type BasemapId = 'satellite' | 'dark' | 'streets'

const BASEMAPS: Record<BasemapId, { label: string; url: string; overlayUrl?: string; attribution: string }> = {
  satellite: {
    label: 'Satellite + Labels',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    overlayUrl: 'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Imagery &copy; Esri, Maxar, Earthstar Geographics',
  },
  dark: {
    label: 'Dark Atlas',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}',
    overlayUrl: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri &mdash; Dark Gray Canvas',
  },
  streets: {
    label: 'Streets',
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; OpenStreetMap contributors',
  },
}

const ROLE_TEXT = {
  primary_region: 'Primary region',
  backup_region: 'Backup region',
  predeclared_sub_area: 'Sub-area',
} as const

function zoomScaleLabel(z: number): string {
  if (z >= 12) return 'Neighborhood / street'
  if (z >= 9) return 'City / metro'
  if (z >= 6) return 'Regional / state'
  return 'Continental / global'
}

export default function GlobalMap({
  areas,
  selected,
  onSelect,
  compact = false,
  place = null,
  onPlace,
}: {
  areas: AreaView[]
  selected?: string
  onSelect: (id: string) => void
  compact?: boolean
  /** City or study region chosen in the Lab menu, kept in step with the map. */
  place?: string | null
  onPlace?: (id: string) => void
}) {
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<L.Map | null>(null)
  const tileGroupRef = useRef<L.LayerGroup | null>(null)
  const polyGroupRef = useRef<L.LayerGroup | null>(null)
  const cityGroupRef = useRef<L.LayerGroup | null>(null)
  const pinGroupRef = useRef<L.LayerGroup | null>(null)

  const [basemap, setBasemap] = useState<BasemapId>('satellite')
  const [query, setQuery] = useState('')
  const [byHelp, setByHelp] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const [cursor, setCursor] = useState<{ lat: number; lon: number; zoom: number }>({ lat: 39.5, lon: -98.5, zoom: 4 })
  const [pendingNotice, setPendingNotice] = useState<PlacePreset | null>(null)
  const [globalCities, setGlobalCities] = useState<GlobalCitiesArtifact | null>(null)
  const [selectedCity, setSelectedCity] = useState<GlobalCityRecord | null>(null)
  const [cityOverview, setCityOverview] = useState<'Morocco' | 'All cities' | null>(null)
  const [transferReports, setTransferReports] = useState<RegionalTransferReport[]>([])
  const [selectedTransfer, setSelectedTransfer] = useState<RegionalTransferReport | null>(null)
  const [bench, setBench] = useState<SensorSwitchBenchmark | null>(null)

  useEffect(() => {
    const base = `${import.meta.env.BASE_URL}artifacts/`
    loadGlobalCities(base).then(setGlobalCities)
    loadRegionalTransferReports(base).then(setTransferReports)
    loadBenchmark(base).then(setBench).catch(() => {})
  }, [])

  const byId = useMemo(() => new Map(areas.map((a) => [a.id, a])), [areas])
  const outlines = useMemo(() => REGISTERED.filter((o) => byId.has(o.id)), [byId])

  // Generate the 4-part Region Evidence Card strictly from sensor_switch_benchmark.json
  const regionEvidenceCard = useMemo(() => {
    if (!bench || !selected) return null
    const regionCases = bench.cases.filter(
      (c) => c.region_id === selected && c.split === 'open_applicability_2022_2025',
    )
    if (!regionCases.length) return null
    const eligible = regionCases.filter((c) => c.paired_comparison_eligible)
    const partialCount = regionCases.length - eligible.length
    let correct = 0
    let wrong = 0
    let withheldEligible = 0
    let withheldDecisive = 0
    for (const c of eligible) {
      const ai = c.predictions.residual_ai
      const ref = c.reference_aqua_to_aqua
      if (ai.is_abstention || ai.label === 'insufficient_evidence') {
        withheldEligible += 1
        if (ref.label === 'increase' || ref.label === 'decrease') withheldDecisive += 1
      } else if (ai.label === ref.label && (ref.label === 'increase' || ref.label === 'decrease')) {
        correct += 1
      } else {
        wrong += 1
      }
    }
    const regionName = regionCases[0].region_name
    const regKey = selected === 'GAUL-3218' || selected === 'GAUL-826' ? selected : null
    const rawMae = regKey ? (bench.regional_competitor_comparison?.by_method.raw_handover[regKey] ?? null) : null
    const aiMae = regKey ? (bench.regional_competitor_comparison?.by_method.residual_ai[regKey] ?? null) : null
    const seasMae = regKey ? (bench.regional_competitor_comparison?.by_method.seasonal_ratio[regKey] ?? null) : null
    const defaultCaseId = selected === 'GAUL-3218' ? 'GAUL-3218:2025-06' : 'GAUL-826:2022-09'
    const defaultCaseLabel = selected === 'GAUL-3218' ? 'California, June 2025' : 'British Columbia, September 2022'

    const watchFor =
      selected === 'GAUL-3218'
        ? `${partialCount} of ${regionCases.length} open months had missing satellite days (including July 2024, where raw VIIRS showed a drop while Aqua showed a rise; 59.3% of that gap came from 11 missing VIIRS days).${seasMae !== null && aiMae !== null && seasMae < aiMae ? ` On California alone, the simple seasonal competitor reached slightly lower rate error (${seasMae.toFixed(4)} vs. ${aiMae.toFixed(4)}).` : ''}`
        : `${partialCount} of ${regionCases.length} open months had missing satellite days, and ${withheldDecisive} real shifts were held back under the error gate (including November 2022, where single-factor calibration flipped direction).`

    return {
      regionId: selected,
      regionName,
      nTotal: regionCases.length,
      nEligible: eligible.length,
      partialCount,
      correct,
      wrong,
      withheldEligible,
      rawMae,
      aiMae,
      watchFor,
      defaultCaseId,
      defaultCaseLabel,
    }
  }, [bench, selected])

  const allPlaces = useMemo<PlacePreset[]>(() => {
    const dynamicDone: PlacePreset[] = (globalCities?.cities ?? []).map((c) => ({
      id: c.city_id,
      name: c.name,
      country: c.country,
      lat: c.lat,
      lon: c.lon,
      zoom: 10,
      status: cityStatus(c),
      cityRecord: c,
      bbox: c.bbox,
      note: cityStatus(c) === 'calibrated_local'
        ? `Locally calibrated on 2016–2018 (${c.n_fp.toLocaleString('en-US')} 1 km cells, local overlap only).`
        : (c.raw_only_reason ?? 'NASA LP DAAC raw observations only.'),
    }))
    // Places still awaiting extraction (pending_colab) are not listed: only places with real data appear.
    const dynamicTransfer: PlacePreset[] = transferReports.map((report) => {
      const [w, s, e, n] = report.region.bbox_wsen
      const isInsuff = report.status === 'insufficient_overlap'
      const country = report.region.id.startsWith('MA-') ? 'Morocco' : 'Australia'
      return {
        id: report.region.id,
        name: report.region.name,
        country,
        lat: (s + n) / 2,
        lon: (w + e) / 2,
        zoom: 7,
        status: isInsuff ? 'insufficient_overlap' : 'evaluated',
        transferReport: report,
        bbox: report.region.bbox_wsen,
        note: isInsuff
          ? `Preregistered transfer pilot excluded before scoring: ${report.eligible_evaluation_months} of 48 months eligible, below the preregistered minimum of 24 (${Object.keys(report.excluded_months).length} months excluded).`
          : `Evaluated regional transfer study (${report.eligible_evaluation_months}/48 paired months, ${report.footprint_cells.toLocaleString('en-US')} native 1 km cells; Local Residual AI 0 false claims).`,
      }
    })
    return [
      ...STATIC_GLOBAL_PLACES.filter((x) => x.status === 'evaluated'),
      ...dynamicTransfer,
      ...dynamicDone,
    ]
  }, [globalCities, transferReports])

  const overviewPlaces = useMemo(() => {
    const places = allPlaces.filter(p => p.cityRecord && (cityOverview === 'All cities' || p.country === cityOverview))
    return {
      local: places.filter(p => p.status === 'calibrated_local'),
      raw: places.filter(p => p.status === 'raw_only'),
    }
  }, [allPlaces, cityOverview])

  const filteredPlaces = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return allPlaces
    return allPlaces.filter(
      (p) => p.name.toLowerCase().includes(q) || p.country.toLowerCase().includes(q) || p.id.toLowerCase().includes(q)
    )
  }, [query, allPlaces])

  // Initialize Leaflet map once
  useEffect(() => {
    const el = containerRef.current
    if (!el || mapRef.current) return

    const map = L.map(el, {
      center: [39.5, -98.5],
      zoom: 4,
      minZoom: 2,
      maxZoom: 15,
      worldCopyJump: true,
      zoomControl: true,
      // The wheel scrolls the page until the visitor clicks the map; then it zooms.
      scrollWheelZoom: false,
    })
    map.once('click', () => map.scrollWheelZoom.enable())
    map.on('mouseout', () => map.scrollWheelZoom.disable())
    map.on('click', () => map.scrollWheelZoom.enable())

    const tileGroup = L.layerGroup().addTo(map)
    const polyGroup = L.layerGroup().addTo(map)
    const cityGroup = L.layerGroup().addTo(map)
    const pinGroup = L.layerGroup().addTo(map)

    map.on('mousemove', (e: L.LeafletMouseEvent) => {
      setCursor({ lat: e.latlng.lat, lon: e.latlng.lng, zoom: map.getZoom() })
    })
    map.on('zoomend', () => {
      const c = map.getCenter()
      setCursor({ lat: c.lat, lon: c.lng, zoom: map.getZoom() })
    })

    mapRef.current = map
    tileGroupRef.current = tileGroup
    polyGroupRef.current = polyGroup
    cityGroupRef.current = cityGroup
    pinGroupRef.current = pinGroup

    return () => {
      map.remove()
      mapRef.current = null
      tileGroupRef.current = null
      polyGroupRef.current = null
      cityGroupRef.current = null
      pinGroupRef.current = null
    }
  }, [])

  // Render completed Colab NASA cities + pending expansion pins
  useEffect(() => {
    const cityGroup = cityGroupRef.current
    const pinGroup = pinGroupRef.current
    const map = mapRef.current
    if (!cityGroup || !pinGroup || !map) return
    cityGroup.clearLayers()
    pinGroup.clearLayers()

    for (const c of globalCities?.cities ?? []) {
      const [w, s, e, n] = c.bbox
      const isSel = selectedCity?.city_id === c.city_id
      const isCal = cityStatus(c) === 'calibrated_local'
      const helps = HELPS[simpleCorrection(c)]
      const color = byHelp ? helps.color : isCal ? '#38bdf8' : '#f59e0b'

      const rect = L.rectangle([[s, w], [n, e]], {
        color,
        weight: isSel ? 2.5 : 1.5,
        dashArray: isCal ? undefined : '4 3',
        fillColor: color,
        fillOpacity: isSel ? 0.28 : 0.14,
      })
      const ahTxt = byHelp ? helps.tip : isCal ? 'calibrated locally' : 'raw observations only'
      const tip = `${c.name} — NASA LP DAAC (${ahTxt}, ${c.n_fp.toLocaleString('en-US')} cells)`
      rect.bindTooltip(tip, { sticky: true })
      const onPick = () => {
        setCityOverview(null)
        setQuery(c.name)
        setPendingNotice(null)
        setSelectedTransfer(null)
        setSelectedCity(c)
        onPlace?.(c.city_id)
        map.flyTo([c.lat, c.lon], 10, { duration: 0.55 })
      }
      rect.on('click', onPick)
      rect.addTo(cityGroup)

      const dot = L.circleMarker([c.lat, c.lon], {
        radius: isSel ? 7 : 5,
        color: isSel ? '#ffffff' : '#090d11',
        weight: isSel ? 2.5 : 1.2,
        fillColor: color,
        fillOpacity: 0.92,
      })
      dot.bindTooltip(tip, { direction: 'top' })
      dot.on('click', onPick)
      dot.addTo(cityGroup)
    }

    for (const report of transferReports) {
      const [w, s, e, n] = report.region.bbox_wsen
      const isSel = selectedTransfer?.region.id === report.region.id
      const isInsuff = report.status === 'insufficient_overlap'
      const color = isSel ? '#facc15' : isInsuff ? '#f87171' : '#4ade80'
      const rect = L.rectangle([[s, w], [n, e]], {
        color,
        weight: isSel ? 2.5 : 1.8,
        dashArray: isInsuff ? '6 4' : undefined,
        fillColor: color,
        fillOpacity: isSel ? 0.24 : 0.14,
      })
      const tip = isInsuff
        ? `${report.region.name} — Insufficient overlap (${report.eligible_evaluation_months} of 48 months eligible, minimum 24; scores withheld)`
        : `${report.region.name} — Locally evaluated (${report.eligible_evaluation_months}/48 paired months · 0 false claims)`
      rect.bindTooltip(tip, { sticky: true })
      const onPickTransfer = () => {
        setCityOverview(null)
        setQuery(report.region.name)
        setPendingNotice(null)
        setSelectedCity(null)
        setSelectedTransfer(report)
        onPlace?.(report.region.id)
        map.flyTo([(s + n) / 2, (w + e) / 2], 7, { duration: 0.55 })
      }
      rect.on('click', onPickTransfer)
      rect.addTo(cityGroup)

      const dot = L.circleMarker([(s + n) / 2, (w + e) / 2], {
        radius: isSel ? 7.5 : 6,
        color: '#090d11',
        weight: 1.4,
        fillColor: color,
        fillOpacity: 0.94,
      })
      dot.bindTooltip(tip, { direction: 'top' })
      dot.on('click', onPickTransfer)
      dot.addTo(cityGroup)
    }

    for (const p of allPlaces.filter((x) => x.status === 'pending_colab')) {
      const marker = L.circleMarker([p.lat, p.lon], {
        radius: 5.5,
        color: '#94a3b8',
        weight: 1.5,
        dashArray: '3 3',
        fillColor: '#334155',
        fillOpacity: 0.72,
      })
      marker.bindTooltip(`${p.name} — Pending Colab extraction (uncalibrated)`, { direction: 'top' })
      marker.on('click', () => {
        setSelectedCity(null)
        setSelectedTransfer(null)
        setPendingNotice(p)
        map.flyTo([p.lat, p.lon], p.zoom, { duration: 0.55 })
      })
      marker.addTo(pinGroup)
    }
  }, [globalCities, selectedCity, transferReports, selectedTransfer, allPlaces, byHelp, onPlace])

  // Swap basemap tiles (+ optional city/border label overlay)
  useEffect(() => {
    const group = tileGroupRef.current
    if (!group) return
    group.clearLayers()
    const cfg = BASEMAPS[basemap]
    L.tileLayer(cfg.url, {
      attribution: cfg.attribution,
      maxZoom: 18,
    }).addTo(group)
    if (cfg.overlayUrl) {
      L.tileLayer(cfg.overlayUrl, {
        maxZoom: 18,
        pane: 'overlayPane',
      }).addTo(group)
    }
  }, [basemap])

  // Draw evaluated region GeoJSON polygons whenever areas or selection change
  useEffect(() => {
    const group = polyGroupRef.current
    const map = mapRef.current
    if (!group || !map) return
    group.clearLayers()

    for (const o of outlines) {
      const isSel = o.id === selected
      const area = byId.get(o.id)
      const latLngRings = o.rings.map((ring) => ring.map(([lon, lat]) => [lat, lon] as [number, number]))
      const poly = L.polygon(latLngRings, {
        color: isSel ? '#e5a43b' : '#4ade80',
        weight: isSel ? 2.5 : 1.5,
        fillColor: isSel ? '#e5a43b' : '#4ade80',
        fillOpacity: isSel ? 0.24 : 0.12,
      })
      poly.bindTooltip(`${area?.name ?? o.name} — Evaluated (NASA LP DAAC 1 km verified)`, { sticky: true })
      poly.on('click', () => {
        setCityOverview(null)
        setQuery('')
        setPendingNotice(null)
        setSelectedCity(null)
        setSelectedTransfer(null)
        onSelect(o.id)
        map.flyToBounds(poly.getBounds().pad(0.25), { duration: 0.5 })
      })
      poly.addTo(group)
    }
  }, [outlines, selected, byId, onSelect])

  const jumpToPlace = (place: PlacePreset) => {
    const map = mapRef.current
    setCityOverview(null)
    setQuery(place.name)
    setSearchOpen(false)
    if (place.status === 'evaluated' && place.regionId) {
      setPendingNotice(null)
      setSelectedCity(null)
      setSelectedTransfer(null)
      onSelect(place.regionId)
    } else if (place.transferReport) {
      setPendingNotice(null)
      setSelectedCity(null)
      setSelectedTransfer(place.transferReport)
      onPlace?.(place.id)
    } else if (place.cityRecord) {
      setPendingNotice(null)
      setSelectedTransfer(null)
      setSelectedCity(place.cityRecord)
      onPlace?.(place.id)
    } else {
      setSelectedCity(null)
      setSelectedTransfer(null)
      setPendingNotice(place)
    }
    if (map) {
      const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
      if (reduced) map.setView([place.lat, place.lon], place.zoom)
      else map.flyTo([place.lat, place.lon], place.zoom, { duration: 0.65 })
    }
  }

  const clearSelection = () => {
    setQuery('')
    setSearchOpen(false)
    setCityOverview(null)
    setPendingNotice(null)
    setSelectedCity(null)
    setSelectedTransfer(null)
  }

  const fitEvaluated = () => {
    const map = mapRef.current
    clearSelection()
    if (!map) return
    map.flyTo([45.5, -122.0], 4, { duration: 0.5 })
  }

  const fitCities = (country: 'Morocco' | 'All cities') => {
    const map = mapRef.current
    clearSelection()
    setCityOverview(country)
    const cities = globalCities?.cities.filter(c => country === 'All cities' || c.country === country)
    if (!map || !cities?.length) return
    const bounds = L.latLngBounds(cities.map(c => [c.lat, c.lon] as [number, number]))
    map.stop().fitBounds(bounds, { paddingTopLeft: [24, 30], paddingBottomRight: [24, 54], animate: false })
  }

  const showWorld = () => {
    const map = mapRef.current
    clearSelection()
    if (globalCities) setCityOverview('All cities')
    if (!map) return
    map.flyTo([24.0, 5.0], 2, { duration: 0.55 })
  }

  const focusArea = (id: string) => {
    clearSelection()
    onSelect(id)
    const map = mapRef.current
    const o = outlines.find((x) => x.id === id)
    if (!map || !o) return
    const pts = o.rings.flat().map(([lon, lat]) => [lat, lon] as [number, number])
    if (pts.length) map.flyToBounds(L.latLngBounds(pts).pad(0.22), { duration: 0.5 })
  }

  // A choice made in the Lab menu moves the map; a choice made on the map is already shown.
  const syncKey = `${place}|${selected}`
  const synced = useRef(syncKey)
  useEffect(() => {
    if (synced.current === syncKey) return
    synced.current = syncKey
    if (!place) {
      if (selected && (selectedCity || selectedTransfer)) focusArea(selected)
      return
    }
    if (place === selectedCity?.city_id || place === selectedTransfer?.region.id) return
    const target = allPlaces.find((p) => p.id === place)
    if (target) jumpToPlace(target)
  })

  return (
    <figure className={`gmap ${compact ? 'gmap--compact' : ''}`}>
      <div className="gmap__bar">
        <div className="gmap__searchwrap" onBlur={e => {
          if (!e.currentTarget.contains(e.relatedTarget)) setSearchOpen(false)
        }} onKeyDown={e => { if (e.key === 'Escape') setSearchOpen(false) }}>
          <input
            type="search"
            className="gmap__search"
            placeholder={`Search city or region (${globalCities?.progress.n_cities_completed ?? 62} US & Morocco cities, CA, BC, Top End)...`}
            aria-label="Search city or country to zoom map"
            value={query}
            onFocus={() => setSearchOpen(true)}
            onClick={() => setSearchOpen(true)}
            onChange={(e) => { setQuery(e.target.value); setSearchOpen(true) }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && filteredPlaces.length) {
                e.preventDefault()
                if (query.trim().toLowerCase() === 'morocco') fitCities('Morocco')
                else jumpToPlace(filteredPlaces[0])
              }
              if (e.key === 'Escape') setSearchOpen(false)
            }}
          />
          {searchOpen && (
            <ul className="gmap__results" aria-label="Matching locations">
              {filteredPlaces.map((p) => (
                <li key={p.id}>
                  <button type="button" onMouseDown={e => e.preventDefault()} onClick={() => jumpToPlace(p)}>
                    <span><strong>{p.name}</strong> <small style={{ opacity: 0.65 }}>· {p.country}</small></span>
                    <span className={`gmap__tag gmap__tag--${p.status === 'evaluated' ? 'eval' : p.status === 'calibrated_local' ? 'city' : p.status === 'raw_only' ? 'raw' : p.status === 'insufficient_overlap' ? 'insuff' : 'pending'}`}>
                      {p.status === 'evaluated'
                        ? 'Regional results'
                        : p.status === 'calibrated_local'
                          ? 'Calibrated locally'
                          : p.status === 'raw_only'
                            ? 'Raw Only'
                            : p.status === 'insufficient_overlap'
                              ? 'Insufficient Overlap'
                              : 'Pending Colab'}
                    </span>
                  </button>
                </li>
              ))}
              {!filteredPlaces.length && (
                <li style={{ padding: '0.5rem', fontSize: '0.8rem', opacity: 0.65 }}>
                  No preset match — pan/zoom anywhere on Earth or run the Colab notebook for a custom bounding box.
                </li>
              )}
            </ul>
          )}
        </div>

        <div className="gmap__layers" role="group" aria-label="Map layers and views">
          <label className="gmap__basemap">
            <span className="sr-only">Map style</span>
            <select value={basemap} onChange={(e) => setBasemap(e.target.value as BasemapId)} aria-label="Map style">
              {(['satellite', 'dark', 'streets'] as BasemapId[]).map((id) => <option key={id} value={id}>{BASEMAPS[id].label}</option>)}
            </select>
          </label>
          <button type="button" className="gmap__btn" onClick={fitEvaluated}>California + BC</button>
          {globalCities && (
            <>
              <button type="button" className="gmap__btn" onClick={() => fitCities('All cities')}>
                All {globalCities.progress.n_cities_completed} cities
              </button>
              <button type="button" className="gmap__btn" aria-pressed={cityOverview === 'Morocco'} onClick={() => fitCities('Morocco')}>Morocco</button>
            </>
          )}
          <button type="button" className="gmap__btn" onClick={showWorld}>World</button>
        </div>
      </div>

      {!compact && globalCities && (globalCities.auditSummary
        ? <CityComparison summary={globalCities.auditSummary} />
        : <p>V2 city audit unavailable. Map colors and rates show the historical V1 archive.</p>)}
      {cityOverview && (
        <section className="gmap__overview" aria-label={`${cityOverview} calibration overview`}>
          <strong>{cityOverview} · {overviewPlaces.local.length + overviewPlaces.raw.length} study areas</strong>
          {globalCities?.auditSummary && (
            <button type="button" className="gmap__btn gmap__helpbtn" aria-pressed={byHelp} onClick={() => setByHelp((v) => !v)}>
              {byHelp ? 'Show calibration status' : 'Where does a simple correction help?'}
            </button>
          )}
          {byHelp ? (
            <>
              <div className="gmap__key gmap__key--helps" role="status">
                {(['helps', 'no', 'unknown'] as const).map((k) => (
                  <span key={k}><i style={{ background: HELPS[k].color }} aria-hidden="true" />{HELPS[k].label}: {[...overviewPlaces.local, ...overviewPlaces.raw].filter((p) => p.cityRecord && simpleCorrection(p.cityRecord) === k).length}</span>
                ))}
              </div>
              <p>One fixed factor per box, compared with no correction, on open months of 2022–2025. This describes past months. A factor from one box must not be used in another place.</p>
            </>
          ) : (
            <div className="gmap__key" role="status">
              <span>{overviewPlaces.local.length} calibrated locally</span>
              <span>{overviewPlaces.raw.length} raw only</span>
            </div>
          )}
          {cityOverview === 'Morocco' && (
            <>
              {transferReports.find(r => r.region.id === 'MA-RIF-MIDDLE-ATLAS-V1' && r.status === 'evaluated') && (
                <div className="gmap__quickcities" role="group" aria-label="Evaluated Moroccan regional study">
                  {(() => {
                    const rif = allPlaces.find(p => p.id === 'MA-RIF-MIDDLE-ATLAS-V1')
                    return rif ? (
                      <button type="button" className="gmap__btn gmap__btn--eval" onClick={() => jumpToPlace(rif)}>
                        Northern Morocco Rif &amp; Middle Atlas · Locally evaluated ({rif.transferReport?.eligible_evaluation_months}/48)
                      </button>
                    ) : null
                  })()}
                </div>
              )}
              <div className="gmap__quickcities" role="group" aria-label="Locally calibrated Moroccan areas">
                {overviewPlaces.local.map(p => <button key={p.id} type="button" className="gmap__btn" onClick={() => jumpToPlace(p)}>{p.name.split(',')[0]}</button>)}
              </div>
              <details>
                <summary>Show {overviewPlaces.raw.length} raw-only areas</summary>
                <div className="gmap__quickcities">
                  {overviewPlaces.raw.map(p => <button key={p.id} type="button" className="gmap__btn" onClick={() => jumpToPlace(p)}>{p.name.split(',')[0]}</button>)}
                </div>
              </details>
              <p>Each local calibration uses that area’s own 2016–2018 observations. The Rif and Middle Atlas study evaluates a separate region. Its results do not apply to individual cities or the whole country.</p>
            </>
          )}
        </section>
      )}
      {selectedCity && (
        <div className="gmap__selection" role="status">
          <strong>{selectedCity.name}</strong>
          <span className={`gmap__tag gmap__tag--${cityStatus(selectedCity) === 'calibrated_local' ? 'city' : 'raw'}`}>
            {cityStatus(selectedCity) === 'calibrated_local' ? 'Calibrated locally' : 'Raw observations only'}
          </span>
          {!hasRegularDetections(selectedCity) && <FewDetections city={selectedCity} />}
        </div>
      )}
      <div className="gmap__stage">
        <div
          ref={containerRef}
          className="gmap__canvas"
          role="application"
          aria-label="Interactive global map. Scroll or click +/- to zoom to city level. Gold/green polygons are evaluated NASA LP DAAC regions."
        />
        <div className="gmap__hud" aria-hidden="true">
          {cursor.lat.toFixed(2)}°{cursor.lat >= 0 ? 'N' : 'S'}, {Math.abs(cursor.lon).toFixed(2)}°{cursor.lon >= 0 ? 'E' : 'W'} · z{cursor.zoom} ({zoomScaleLabel(cursor.zoom)})
        </div>
      </div>

      {!compact && !cityOverview && (
        <LocationEvidencePanel
          selected={selectedCity?.city_id ?? selectedTransfer?.region.id ?? pendingNotice?.id ?? selected}
          benchmark={bench}
          cities={globalCities}
          transfers={transferReports}
        />
      )}

      {!compact && !cityOverview && regionEvidenceCard && !selectedCity && !selectedTransfer && !pendingNotice && (
        <section className="gmap__ecard" aria-label={`${regionEvidenceCard.regionName} region evidence card`}>
          <div className="gmap__ecard-head">
            <div>

              <h3>{regionEvidenceCard.regionName}</h3>
            </div>
            <span className="gmap__tag gmap__tag--eval">Evaluated · {regionEvidenceCard.nEligible}/{regionEvidenceCard.nTotal} complete months</span>
          </div>
          <dl className="gmap__ecard-grid">
            <div>
              <dt>What did we test here?</dt>
              <dd>
                <strong>{regionEvidenceCard.regionName}</strong> across 2022–2025 open months (calibrated on 2016–2018; 2020–2021 sealed separately) using MODIS Aqua (<code>MYD14A1</code>) and VIIRS SNPP (<code>VNP14A1</code>) — <strong>{regionEvidenceCard.nEligible}</strong> complete paired months ({regionEvidenceCard.partialCount} partial withheld).
              </dd>
            </div>
            <div>
              <dt>How reliable were the conclusions?</dt>
              <dd>
                <strong>{regionEvidenceCard.correct} correct</strong>, <strong>{regionEvidenceCard.wrong} wrong</strong>, and <strong>{regionEvidenceCard.withheldEligible} withheld</strong> on complete months
                {regionEvidenceCard.aiMae !== null && regionEvidenceCard.rawMae !== null
                  ? ` (rate error ${regionEvidenceCard.aiMae.toFixed(4)} vs. raw ${regionEvidenceCard.rawMae.toFixed(4)}).`
                  : '.'}
              </dd>
            </div>
            <div>
              <dt>What should I watch for?</dt>
              <dd>{regionEvidenceCard.watchFor}</dd>
            </div>
            <div>
              <dt>What can I try?</dt>
              <dd className="gmap__ecard-actions">
                <Link
                  className="gmap__ozbtn"
                  to={`/mission?view=case&mode=guided&case=${encodeURIComponent(regionEvidenceCard.defaultCaseId)}`}
                >
                  Investigate a month with Professor Orez
                </Link>
                <Link
                  className="gmap__btn"
                  to={`/mission?view=case&mode=expert&case=${encodeURIComponent(regionEvidenceCard.defaultCaseId)}`}
                >
                  Open {regionEvidenceCard.defaultCaseLabel} in Expert
                </Link>
              </dd>
            </div>
          </dl>
        </section>
      )}

      {selectedCity && (
        <div className="gmap__citycard" role="region" aria-label={`${selectedCity.name} NASA extraction details`}>
          <div className="gmap__cityhead">
            <div>
              <strong>{selectedCity.name}</strong>{' '}
              <span>{globalCities?.monthlyVersion === 2 ? 'V2 monthly rates' : 'Historical V1 rates and calibration'} · </span>
              <span className={`gmap__tag ${selectedCity.status === 'calibrated_local' ? 'gmap__tag--city' : 'gmap__tag--raw'}`}>
                {selectedCity.status === 'calibrated_local' ? 'NASA Colab · Calibrated locally' : 'NASA Colab · Raw observations only'}
              </span>
              {selectedCity.eval_2022_2025.best_mae_method && (
                <>
                  {' '}
                  <span className="gmap__tag gmap__tag--eval">
                    Lowest 2022–2025 MAE: {CITY_METHOD_LABEL[selectedCity.eval_2022_2025.best_mae_method]}
                  </span>
                </>
              )}
              <small>
                {selectedCity.city_id} · {selectedCity.n_fp.toLocaleString('en-US')} 1 km sinusoidal cells · Tile{selectedCity.tiles.length > 1 ? 's' : ''} {selectedCity.tiles.join(', ')} · 2020–2021 sealed excluded
              </small>
              {selectedCity.january_rebuild_required && (
                <details className="gmap__datanotes">
                  <summary>Data notes</summary>
                  <p>The historical V1 rate chart excludes January because overlapping Aqua dates were ambiguous. The separate V2 audit uses repaired checkpoints.</p>
                </details>
              )}
            </div>
            <button type="button" className="gmap__btn" onClick={() => selectedCity.country === 'Morocco' ? fitCities('Morocco') : fitEvaluated()}>Close</button>
          </div>

          {selectedCity.status === 'calibrated_local' && selectedCity.calibration ? (
            <dl className="gmap__citykpis">
              <div>
                <dt>Local Stage A a_H (2016–2018)</dt>
                <dd>
                  <strong>{selectedCity.calibration.stage_a_variants.full_training.toFixed(3)}×</strong>
                  <small>LOYO [{selectedCity.calibration.stage_a_envelope[0].toFixed(2)}–{selectedCity.calibration.stage_a_envelope[1].toFixed(2)}×]</small>
                </dd>
              </div>
              <div>
                <dt>2016–2018 LOYO OOF MAE</dt>
                <dd>
                  <strong>{fmtNum(selectedCity.calibration.oof_mae_2016_2018, 5)}</strong>
                  <small>fold a_H recomputed</small>
                </dd>
              </div>
              <div>
                <dt>2022–2025 Eligible Months</dt>
                <dd>
                  <strong>{selectedCity.eval_2022_2025.n_paired_eligible} / {selectedCity.eval_2022_2025.n_months_total}</strong>
                  <small>
                    {selectedCity.eval_2022_2025.n_partial_withheld} withheld
                    {(selectedCity.eval_2022_2025.n_missing_tile_days_viirs ?? 0) > 0
                      ? ` (${selectedCity.eval_2022_2025.n_missing_tile_days_viirs} missing-tile VIIRS d)`
                      : ''}
                  </small>
                </dd>
              </div>
              <div>
                <dt>2022–2025 MAE (Raw / a_H / Seas / AI)</dt>
                <dd>
                  <strong>
                    {fmtNum(selectedCity.eval_2022_2025.raw_mae, 4)} / {fmtNum(selectedCity.eval_2022_2025.stage_a_mae, 4)} / {fmtNum(selectedCity.eval_2022_2025.seasonal_mae, 4)} / {fmtNum(selectedCity.eval_2022_2025.residual_ai_mae, 4)}
                  </strong>
                  <small>local model only (no CA/BC transfer)</small>
                </dd>
              </div>
            </dl>
          ) : (
            <p className="gmap__citynote">
              {selectedCity.raw_only_reason} Open 2022–2025 paired-eligible months: <strong>{selectedCity.eval_2022_2025.n_paired_eligible}/{selectedCity.eval_2022_2025.n_months_total}</strong> (Aqua fire cell-days: {selectedCity.eval_2022_2025.aqua_fire_cell_days}, VIIRS: {selectedCity.eval_2022_2025.viirs_fire_cell_days}).
            </p>
          )}

          {(() => {
            const months = selectedCity.monthly_2022_2025
            const maxR = Math.max(
              0.01,
              ...months.flatMap((m) => [m.r_aqua ?? 0, m.r_viirs ?? 0, m.r_ai ?? 0]),
            )
            return (
              <div className="gmap__sparkwrap">
                <div className="gmap__sparkhead">
                  <span>Open 2022–2025 monthly fire rate (Aqua vs VIIRS raw{selectedCity.status === 'calibrated_local' ? ' vs Residual AI' : ''})</span>
                  <span>Peak {maxR.toFixed(3)} / 1k cell-days</span>
                </div>
                <div className="gmap__spark" aria-label="Monthly fire activity rates 2022 to 2025">
                  {months.map((m) => (
                    <div
                      key={m.ym}
                      className={`gmap__sparkcol ${m.elig ? '' : 'is-partial'}`}
                      title={`${m.ym} (${m.elig ? 'eligible' : `partial: Aqua ${m.a_days}/${m.days}d, VIIRS ${m.v_days}/${m.days}d`}) · Aqua ${fmtNum(m.r_aqua, 4)} · VIIRS ${fmtNum(m.r_viirs, 4)}${m.r_ai !== null ? ` · AI ${fmtNum(m.r_ai, 4)}` : ''}`}
                    >
                      <i className="gmap__bar gmap__bar--aqua" style={{ height: `${Math.min(100, ((m.r_aqua ?? 0) / maxR) * 100)}%` }} />
                      <i className="gmap__bar gmap__bar--viirs" style={{ height: `${Math.min(100, ((m.r_viirs ?? 0) / maxR) * 100)}%` }} />
                      {m.r_ai !== null && (
                        <i className="gmap__bar gmap__bar--ai" style={{ height: `${Math.min(100, (m.r_ai / maxR) * 100)}%` }} />
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )
          })()}
        </div>
      )}

      {selectedTransfer && (() => {
        const excludedEntries = Object.values(selectedTransfer.excluded_months)
        const reasonCounts: Record<string, number> = {}
        for (const reasons of excludedEntries) {
          for (const r of reasons) reasonCounts[r] = (reasonCounts[r] ?? 0) + 1
        }
        const reasonSummary = Object.entries(reasonCounts)
          .sort((a, b) => b[1] - a[1])
          .map(([k, v]) => `${k.replace(/_/g, ' ')}: ${v}`)
          .join(' · ')
        const trainSummary = Object.entries(selectedTransfer.complete_training_weeks_by_year)
          .map(([y, w]) => `${y}: ${w}w`)
          .join(', ')
        const isEvaluated = selectedTransfer.status === 'evaluated' && !!selectedTransfer.methods
        const m = selectedTransfer.methods
        return (
          <div className={`gmap__citycard ${isEvaluated ? 'gmap__citycard--eval' : 'gmap__citycard--insuff'}`} role="region" aria-label={`${selectedTransfer.region.name} region evidence card`}>
            <div className="gmap__cityhead">
              <div>
                <strong>{selectedTransfer.region.name}</strong>{' '}
                <span className={`gmap__tag ${isEvaluated ? 'gmap__tag--eval' : 'gmap__tag--insuff'}`}>
                  {isEvaluated ? `Locally evaluated · ${selectedTransfer.eligible_evaluation_months}/48 complete months` : 'Insufficient overlap · Scores withheld'}
                </span>
                <small>
                  {selectedTransfer.region.id} · {selectedTransfer.footprint_cells.toLocaleString('en-US')} native 1 km cells · {selectedTransfer.products.aqua} + {selectedTransfer.products.viirs}{selectedTransfer.protocol_version ? ` · ${selectedTransfer.protocol_version}` : ''}
                </small>
              </div>
              <button type="button" className="gmap__btn" onClick={fitEvaluated}>Close</button>
            </div>
            <dl className="gmap__ecard-grid">
              <div>
                <dt>What did we test here?</dt>
                <dd>
                  <strong>{selectedTransfer.region.name}</strong> (2016–2018 overlap {trainSummary}; 2022–2025 open evaluation) using MODIS Aqua (<code>{selectedTransfer.products.aqua}</code>) and VIIRS SNPP (<code>{selectedTransfer.products.viirs}</code>) — <strong>{selectedTransfer.eligible_evaluation_months} of 48</strong> complete paired months.
                </dd>
              </div>
              <div>
                <dt>How reliable were the conclusions?</dt>
                <dd>
                  {isEvaluated && m ? (
                    <>
                      <strong>Local Residual AI: {m.local_residual.correct} correct, {m.local_residual.wrong} wrong, {m.local_residual.withheld} withheld</strong> (MAE <code>{m.local_residual.mae.toFixed(4)}</code> vs Direct VIIRS <code>{m.direct_viirs.mae.toFixed(4)}</code>). Shared CA+BC donors issued <strong>{m.shared_residual.correct} correct, {m.shared_residual.wrong} wrong</strong> (<code>{m.shared_residual.withheld}</code> withheld). Fixed conversion ({selectedTransfer.fixed_factor?.toFixed(2)}×) had the lowest raw MAE (<code>{m.fixed_conversion.mae.toFixed(4)}</code>) with {m.fixed_conversion.wrong} errors (including 1 unsupported claim).
                    </>
                  ) : (
                    <>
                      <strong>0 issued · scores withheld pre-scoring.</strong> {selectedTransfer.eligible_evaluation_months} eligible months fell below the preregistered minimum of 24, so 2022–2025 test metrics remain unopened.
                    </>
                  )}
                </dd>
              </div>
              <div>
                <dt>What should I watch for?</dt>
                <dd>
                  {isEvaluated && m ? (
                    <>
                      <strong>{excludedEntries.length} months excluded</strong> by real NASA archive gaps ({reasonSummary || 'partial coverage'}). Conservative gating withheld {m.local_residual.withheld} of {selectedTransfer.eligible_evaluation_months} months in this lower-intensity region, trading coverage for 0 false directional claims.
                    </>
                  ) : (
                    <>
                      <strong>{excludedEntries.length} months excluded</strong> by real NASA archive gaps ({reasonSummary || 'partial coverage'}). Training overlap met the 26-week/year gate, but evaluation overlap did not.
                    </>
                  )}
                </dd>
              </div>
              <div>
                <dt>What can I try?</dt>
                <dd className="gmap__ecard-actions">
                  <Link className="gmap__ozbtn" to="/mission?view=case&mode=guided&case=GAUL-826%3A2022-09">
                    Investigate a month with Professor Orez
                  </Link>
                  <button type="button" className="gmap__btn" onClick={fitEvaluated}>
                    Back to evaluated CA &amp; BC
                  </button>
                </dd>
              </div>
            </dl>
          </div>
        )
      })()}

      {pendingNotice && (
        <div className="gmap__notice" role="status">
          <div>
            <strong>{pendingNotice.name} ({pendingNotice.country}) — Pending Colab NASA Extraction (Uncalibrated)</strong>
            <small>
              {pendingNotice.note} California &amp; British Columbia factors are NEVER inherited here.
              {pendingNotice.bbox ? ` BBox [${pendingNotice.bbox.join(', ')}]` : ''} · Run{' '}
              <code>notebooks/THE_THIRD_EYE_Global_NASA_Colab.ipynb</code> to extract MYD14A1/VNP14A1 and export a verified bundle.
            </small>
          </div>
          <button type="button" className="gmap__btn" onClick={fitEvaluated}>Back to Evaluated Regions</button>
        </div>
      )}

      {compact && (<ul className="wb__arealist" aria-label="Evaluated regions">
        {areas.map((area) => (
          <li key={area.id}>
            <button
              type="button"
              aria-pressed={area.id === selected}
              onClick={() => focusArea(area.id)}
              data-access={area.access ?? 'none'}
            >
              <i aria-hidden="true" />
              <span>
                <b>{area.name}</b>
                <small>{area.role ? `${ROLE_TEXT[area.role]} · ` : ''}Evaluated (NASA LP DAAC verified)</small>
              </span>
            </button>
          </li>
        ))}
      </ul>)}

      {!compact && (
        <figcaption className="gmap__caption">
          <details>
            <summary>How to read this map</summary>
            <p>
              Green outlines are the three evaluated regions (California, British Columbia, and Northern Morocco Rif &amp; Middle Atlas). Cyan boxes ({globalCities?.auditSummary?.n_calibrated ?? globalCities?.progress.n_cities_calibrated ?? '—'})
              are cities calibrated on their own 2016–2018 overlap; amber dashed boxes ({globalCities?.auditSummary?.n_raw_only ?? globalCities?.progress.n_cities_raw_only ?? '—'}) had too few
              overlap fires and show raw data only. The rose box is the Northern Australia pilot, closed before scoring
              ({transferReports.find(r => r.region.id === 'AU-TOP-END-SAVANNA-V1')?.eligible_evaluation_months ?? 22} of 48 months eligible, minimum 24). No calibration is ever copied from one place to another.
            </p>
            {globalCities?.method_comparison_summary && (
              <p>
                In the {globalCities.monthlyVersion === 2 ? 'V2' : 'historical V1'} monthly archive, across the {globalCities.method_comparison_summary.n_calibrated_cities_scored} calibrated cities, the lowest error comes from raw VIIRS in{' '}
                {globalCities.method_comparison_summary.lowest_mae_winner_counts.raw_handover}, single-factor calibration in{' '}
                {globalCities.method_comparison_summary.lowest_mae_winner_counts.stage_a_point}, the seasonal baseline in{' '}
                {globalCities.method_comparison_summary.lowest_mae_winner_counts.seasonal_ratio} and Residual AI in{' '}
                {globalCities.method_comparison_summary.lowest_mae_winner_counts.residual_ai}. City boxes have few fires, so calibration often adds noise.
              </p>
            )}
          </details>
        </figcaption>
      )}
    </figure>
  )
}
