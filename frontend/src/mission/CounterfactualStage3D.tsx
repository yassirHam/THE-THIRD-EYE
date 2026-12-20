import { Component, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { OrbitControls } from '@react-three/drei'
import * as THREE from 'three'
import Globe, { type FireLevels } from '../three/Globe'
import Satellite from '../three/Satellite'
import { mulberry32, prefersReducedMotion } from '../lib/random'

export type ShardVisualStatus =
  | 'recorded'
  | 'partially_recorded'
  | 'intentionally_hidden'
  | 'genuinely_unavailable'

export interface OrbitalShard {
  id: string
  label: string
  dates: string
  weight: number
  status: ShardVisualStatus
  rate: number | null
  interactive: boolean
  isRecommended?: boolean
  impactPreview?: string
}

export interface CounterfactualStage3DProps {
  regionId: 'GAUL-3218' | 'GAUL-826'
  shards: OrbitalShard[]
  hoveredShardId: string | null
  onHoverShard: (id: string | null) => void
  onToggleShard: (id: string) => void
  verdictState: 'holds' | 'withheld' | 'false_alarm'
  coverageFrac: number
  effectRatio: number
  paused: boolean
  onTogglePause: () => void
  modeLabel: string
  verdictBadge: string
  missionPill?: string
}

/** Build a beveled 3D arc sector sitting in the XZ orbital plane. */
function createArcGeometry(innerR: number, outerR: number, startAngle: number, endAngle: number, depth = 0.092) {
  const span = Math.max(0.08, endAngle - startAngle)
  const steps = Math.max(12, Math.round(span * 28))
  const shape = new THREE.Shape()
  for (let i = 0; i <= steps; i += 1) {
    const a = startAngle + (span * i) / steps
    const x = Math.cos(a) * outerR
    const y = Math.sin(a) * outerR
    if (i === 0) shape.moveTo(x, y)
    else shape.lineTo(x, y)
  }
  for (let i = steps; i >= 0; i -= 1) {
    const a = startAngle + (span * i) / steps
    shape.lineTo(Math.cos(a) * innerR, Math.sin(a) * innerR)
  }
  shape.closePath()

  const geom = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.014,
    bevelSize: 0.014,
    bevelSegments: 2,
    curveSegments: 14,
  })
  geom.rotateX(-Math.PI / 2)
  geom.translate(0, -depth / 2, 0)
  geom.computeVertexNormals()
  return geom
}

function createGhostArcGeometry(innerR: number, outerR: number, startAngle: number, endAngle: number) {
  const geom = new THREE.RingGeometry(
    innerR + 0.03,
    outerR - 0.03,
    Math.max(10, Math.round((endAngle - startAngle) * 18)),
    1,
    startAngle,
    Math.max(0.08, endAngle - startAngle),
  )
  geom.rotateX(-Math.PI / 2)
  return geom
}

function Starfield() {
  const { geom, mat } = useMemo(() => {
    const rand = mulberry32(4173)
    const count = 280
    const pos = new Float32Array(count * 3)
    const col = new Float32Array(count * 3)
    for (let i = 0; i < count; i += 1) {
      const r = 15 + rand() * 16
      const theta = rand() * Math.PI * 2
      const phi = Math.acos(2 * rand() - 1)
      pos[i * 3] = r * Math.sin(phi) * Math.cos(theta)
      pos[i * 3 + 1] = r * Math.cos(phi)
      pos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta)
      const warm = rand() > 0.68
      col[i * 3] = warm ? 0.96 : 0.72
      col[i * 3 + 1] = warm ? 0.85 : 0.86
      col[i * 3 + 2] = warm ? 0.66 : 0.98
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    g.setAttribute('color', new THREE.BufferAttribute(col, 3))
    const m = new THREE.PointsMaterial({
      size: 0.075,
      vertexColors: true,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
      sizeAttenuation: true,
    })
    return { geom: g, mat: m }
  }, [])

  useEffect(() => () => { geom.dispose(); mat.dispose() }, [geom, mat])
  return <points geometry={geom} material={mat} />
}

/** Architectural 3D orbital coordinate grid & cardinal registration crosshairs for spatial depth. */
function OrbitalCoordinateGrid({ still }: { still: boolean }) {
  const gridRef = useRef<THREE.Group>(null)
  const { radialGeom, radialMat } = useMemo(() => {
    const pts: number[] = []
    for (let i = 0; i < 12; i += 1) {
      const a = (i / 12) * Math.PI * 2
      const r0 = 2.68
      const r1 = i % 3 === 0 ? 4.35 : 3.55
      pts.push(Math.cos(a) * r0, -0.02, Math.sin(a) * r0, Math.cos(a) * r1, -0.02, Math.sin(a) * r1)
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3))
    const m = new THREE.LineBasicMaterial({ color: '#476278', transparent: true, opacity: 0.24 })
    return { radialGeom: g, radialMat: m }
  }, [])

  useEffect(() => () => { radialGeom.dispose(); radialMat.dispose() }, [radialGeom, radialMat])

  useFrame((_, dt) => {
    if (gridRef.current && !still) gridRef.current.rotation.y -= dt * 0.008
  })

  return (
    <group ref={gridRef}>
      <lineSegments geometry={radialGeom} material={radialMat} />
      <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, -0.02, 0]}>
        <torusGeometry args={[3.45, 0.004, 8, 128]} />
        <meshBasicMaterial color="#4c6b82" transparent opacity={0.22} />
      </mesh>
      <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, -0.02, 0]}>
        <torusGeometry args={[4.25, 0.004, 8, 128]} />
        <meshBasicMaterial color="#7d6741" transparent opacity={0.16} />
      </mesh>
    </group>
  )
}

function AstrolabeTicks({ verdictState, effectRatio, still }: { verdictState: 'holds' | 'withheld' | 'false_alarm'; effectRatio: number; still: boolean }) {
  const haloRef = useRef<THREE.Mesh>(null)
  const haloMatRef = useRef<THREE.MeshBasicMaterial>(null)
  const vernierRef = useRef<THREE.Group>(null)
  const targetColor = useMemo(() => new THREE.Color(), [])

  const { tickGeom, tickMat } = useMemo(() => {
    const count = 60
    const pts: number[] = []
    for (let i = 0; i < count; i += 1) {
      const a = (i / count) * Math.PI * 2
      const major = i % 5 === 0
      const r0 = major ? 2.40 : 2.48
      const r1 = 2.58
      pts.push(Math.cos(a) * r0, 0, Math.sin(a) * r0, Math.cos(a) * r1, 0, Math.sin(a) * r1)
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3))
    const m = new THREE.LineBasicMaterial({ color: '#8f774d', transparent: true, opacity: 0.55 })
    return { tickGeom: g, tickMat: m }
  }, [])

  useEffect(() => () => { tickGeom.dispose(); tickMat.dispose() }, [tickGeom, tickMat])

  useFrame((_, dt) => {
    const hex = verdictState === 'holds' ? '#6be09a' : verdictState === 'false_alarm' ? '#eb665b' : '#e5a43b'
    targetColor.set(hex)
    if (haloMatRef.current) {
      haloMatRef.current.color.lerp(targetColor, still ? 1 : Math.min(1, dt * 6))
      const targetOp = verdictState === 'holds' ? 0.68 : verdictState === 'false_alarm' ? 0.74 : 0.44
      haloMatRef.current.opacity = THREE.MathUtils.damp(haloMatRef.current.opacity, targetOp, still ? 100 : 5, dt)
    }
    if (haloRef.current) {
      const targetScale = 1 + Math.min(0.075, effectRatio * 0.032)
      const s = THREE.MathUtils.damp(haloRef.current.scale.x, targetScale, still ? 100 : 5, dt)
      haloRef.current.scale.set(s, s, s)
    }
    if (vernierRef.current && !still) {
      vernierRef.current.rotation.y += dt * 0.02
    }
  })

  return (
    <group>
      <group ref={vernierRef}>
        <lineSegments geometry={tickGeom} material={tickMat} />
      </group>
      <mesh ref={haloRef} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[2.5, 0.016, 12, 112]} />
        <meshBasicMaterial ref={haloMatRef} color="#e5a43b" transparent opacity={0.5} />
      </mesh>
      <mesh rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[1.62, 0.007, 8, 96]} />
        <meshBasicMaterial color="#6e5a39" transparent opacity={0.42} />
      </mesh>
    </group>
  )
}

interface ShardMeshProps {
  shard: OrbitalShard
  startAngle: number
  endAngle: number
  isHovered: boolean
  still: boolean
  onHover: (id: string | null) => void
  onToggle: (id: string) => void
}

function OrbitalShardMesh({ shard, startAngle, endAngle, isHovered, still, onHover, onToggle }: ShardMeshProps) {
  const groupRef = useRef<THREE.Group>(null)
  const matRef = useRef<THREE.MeshStandardMaterial>(null)
  const midAngle = (startAngle + endAngle) / 2
  const { invalidate } = useThree()

  const dirX = Math.cos(midAngle)
  const dirZ = -Math.sin(midAngle)

  const geom = useMemo(() => createArcGeometry(1.72, 2.2, startAngle, endAngle, 0.092), [startAngle, endAngle])
  const ghostGeom = useMemo(() => createGhostArcGeometry(1.72, 2.2, startAngle, endAngle), [startAngle, endAngle])

  useEffect(() => () => {
    geom.dispose()
    ghostGeom.dispose()
  }, [geom, ghostGeom])

  const palette = useMemo(() => {
    switch (shard.status) {
      case 'recorded':
        return { color: '#1b5d8c', emissive: '#3593eb', emissiveInt: 0.44, metalness: 0.58, roughness: 0.25 }
      case 'partially_recorded':
        return { color: '#276b70', emissive: '#c28d38', emissiveInt: 0.36, metalness: 0.52, roughness: 0.32 }
      case 'intentionally_hidden':
        return { color: '#3b2814', emissive: '#a6681c', emissiveInt: 0.22, metalness: 0.35, roughness: 0.55 }
      case 'genuinely_unavailable':
        return { color: '#2b1619', emissive: '#6e2328', emissiveInt: 0.16, metalness: 0.2, roughness: 0.72 }
    }
  }, [shard.status])

  const targetColor = useMemo(() => new THREE.Color(), [])
  const targetEmissive = useMemo(() => new THREE.Color(), [])

  useEffect(() => {
    invalidate()
  }, [shard.status, isHovered, invalidate])

  useFrame((_, dt) => {
    const isHidden = shard.status === 'intentionally_hidden'
    const isUnavail = shard.status === 'genuinely_unavailable'
    const hoverLift = isHovered && shard.interactive ? 0.16 : 0
    const radialOut = isHidden ? 0.52 : isHovered && shard.interactive ? 0.09 : 0
    const targetY = isHidden ? -0.15 + hoverLift * 0.5 : isUnavail ? -0.09 : hoverLift
    const targetTilt = isHidden ? 0.21 : isHovered && shard.interactive ? -0.05 : 0

    if (groupRef.current) {
      const lambda = still ? 100 : 8.5
      groupRef.current.position.x = THREE.MathUtils.damp(groupRef.current.position.x, dirX * radialOut, lambda, dt)
      groupRef.current.position.z = THREE.MathUtils.damp(groupRef.current.position.z, dirZ * radialOut, lambda, dt)
      groupRef.current.position.y = THREE.MathUtils.damp(groupRef.current.position.y, targetY, lambda, dt)
      const tx = -dirZ * targetTilt
      const tz = dirX * targetTilt
      groupRef.current.rotation.x = THREE.MathUtils.damp(groupRef.current.rotation.x, tx, lambda, dt)
      groupRef.current.rotation.z = THREE.MathUtils.damp(groupRef.current.rotation.z, tz, lambda, dt)
    }

    if (matRef.current) {
      targetColor.set(palette.color)
      targetEmissive.set(palette.emissive)
      const k = still ? 1 : Math.min(1, dt * 8)
      matRef.current.color.lerp(targetColor, k)
      matRef.current.emissive.lerp(targetEmissive, k)
      const boost = isHovered && shard.interactive ? 0.5 : shard.isRecommended ? 0.16 : 0
      matRef.current.emissiveIntensity = THREE.MathUtils.damp(
        matRef.current.emissiveIntensity,
        palette.emissiveInt + boost,
        still ? 100 : 8,
        dt,
      )
    }
  })

  const isHidden = shard.status === 'intentionally_hidden'

  return (
    <group>
      {isHidden && (
        <mesh geometry={ghostGeom} position={[0, -0.01, 0]}>
          <meshBasicMaterial color="#e5a43b" transparent opacity={0.18} side={THREE.DoubleSide} wireframe />
        </mesh>
      )}
      <group ref={groupRef}>
        <mesh
          geometry={geom}
          onClick={(e) => {
            e.stopPropagation()
            if (shard.interactive) onToggle(shard.id)
          }}
          onPointerOver={(e) => {
            e.stopPropagation()
            onHover(shard.id)
            document.body.style.cursor = shard.interactive ? 'pointer' : 'not-allowed'
          }}
          onPointerOut={(e) => {
            e.stopPropagation()
            onHover(null)
            document.body.style.cursor = ''
          }}
        >
          <meshStandardMaterial
            ref={matRef}
            color={palette.color}
            emissive={palette.emissive}
            emissiveIntensity={palette.emissiveInt}
            metalness={palette.metalness}
            roughness={palette.roughness}
          />
        </mesh>
        {(isHidden || (isHovered && shard.interactive) || shard.isRecommended) && (
          <mesh geometry={geom} scale={[1.006, 1.06, 1.006]}>
            <meshBasicMaterial
              color={isHidden || shard.isRecommended ? '#f7c476' : '#8fd2ff'}
              wireframe
              transparent
              opacity={isHidden ? 0.42 : isHovered ? 0.34 : 0.22}
            />
          </mesh>
        )}
      </group>
    </group>
  )
}

function OrbitingSatellites({ coverageFrac, still }: { coverageFrac: number; still: boolean }) {
  const modisRef = useRef<THREE.Group>(null)
  const viirsRef = useRef<THREE.Group>(null)
  const beamMatRef = useRef<THREE.MeshBasicMaterial>(null)
  const clockRef = useRef(0.85)

  useFrame((_, dt) => {
    if (!still) clockRef.current += dt
    const t = clockRef.current
    if (modisRef.current) {
      const a = t * 0.2 + 0.7
      modisRef.current.position.set(Math.cos(a) * 2.95, Math.sin(a) * 0.78 + 0.18, Math.sin(a) * 2.95)
      modisRef.current.lookAt(0, 0, 0)
    }
    if (viirsRef.current) {
      const a = -t * 0.32 + 2.1
      viirsRef.current.position.set(Math.cos(a) * 2.38, Math.sin(a * 1.1) * 0.28 + 0.38, Math.sin(a) * 2.38)
      viirsRef.current.lookAt(0, 0, 0)
    }
    if (beamMatRef.current) {
      const targetOp = Math.max(0.03, coverageFrac * 0.2)
      beamMatRef.current.opacity = THREE.MathUtils.damp(beamMatRef.current.opacity, targetOp, still ? 100 : 5, dt)
    }
  })

  return (
    <group>
      <mesh rotation={[Math.PI / 2 - 0.25, 0.12, 0]}>
        <torusGeometry args={[2.95, 0.006, 8, 112]} />
        <meshBasicMaterial color="#e5a43b" transparent opacity={0.32} />
      </mesh>
      <group ref={modisRef}>
        <Satellite tone="modis" scale={0.36} />
      </group>
      <group ref={viirsRef}>
        <Satellite tone="viirs" scale={0.36} />
        <mesh position={[0, 0, 0.72]} rotation={[Math.PI / 2, 0, 0]}>
          <coneGeometry args={[0.25, 1.28, 16, 1, true]} />
          <meshBasicMaterial
            ref={beamMatRef}
            color="#4ea8ff"
            transparent
            opacity={0.16}
            side={THREE.DoubleSide}
            depthWrite={false}
            blending={THREE.AdditiveBlending}
          />
        </mesh>
      </group>
    </group>
  )
}

function GlobeFallback() {
  return (
    <mesh>
      <sphereGeometry args={[1.2, 32, 24]} />
      <meshStandardMaterial color="#182228" emissive="#2a2010" wireframe />
    </mesh>
  )
}

function SceneContent(props: CounterfactualStage3DProps & { still: boolean }) {
  const { regionId, shards, hoveredShardId, onHoverShard, onToggleShard, verdictState, coverageFrac, effectRatio, still } = props
  const planetMount = useRef<THREE.Group>(null)
  const firesRef = useRef<FireLevels>({ modis: 0.9, viirs: 0.9 })

  useEffect(() => {
    firesRef.current.modis = 0.85
    firesRef.current.viirs = Math.max(0.08, coverageFrac)
  }, [coverageFrac])

  useFrame((_, dt) => {
    if (planetMount.current) {
      const targetYaw = regionId === 'GAUL-3218' ? 0.35 : 0.78
      planetMount.current.rotation.y = THREE.MathUtils.damp(planetMount.current.rotation.y, targetYaw, still ? 100 : 3.5, dt)
    }
  })

  const shardArcs = useMemo(() => {
    const totalWeight = Math.max(1, shards.reduce((s, x) => s + Math.max(1, x.weight), 0))
    const gap = shards.length > 1 ? 0.068 : 0.02
    let cursor = Math.PI * 0.55
    return shards.map((sh) => {
      const span = (Math.max(1, sh.weight) / totalWeight) * (Math.PI * 2)
      const startAngle = cursor + gap / 2
      const endAngle = cursor + span - gap / 2
      cursor += span
      return { shard: sh, startAngle, endAngle }
    })
  }, [shards])

  return (
    <>
      <ambientLight intensity={0.72} />
      <directionalLight position={[-5, 6, 5]} intensity={1.8} color="#ffd89c" />
      <directionalLight position={[5, 2, -4]} intensity={1.1} color="#74bfff" />
      <pointLight position={[0, 3.4, 0]} intensity={0.7} color="#a4d8ff" distance={9} />

      <Starfield />
      <OrbitalCoordinateGrid still={still} />

      <group ref={planetMount}>
        <Suspense fallback={<GlobeFallback />}>
          <Globe radius={1.2} fires={firesRef.current} spin={still ? 0 : 0.024} sun={[-4.5, 2.2, 2.6]} />
        </Suspense>
      </group>

      <AstrolabeTicks verdictState={verdictState} effectRatio={effectRatio} still={still} />

      <group>
        {shardArcs.map(({ shard, startAngle, endAngle }) => (
          <OrbitalShardMesh
            key={shard.id}
            shard={shard}
            startAngle={startAngle}
            endAngle={endAngle}
            isHovered={hoveredShardId === shard.id}
            still={still}
            onHover={onHoverShard}
            onToggle={onToggleShard}
          />
        ))}
      </group>

      <OrbitingSatellites coverageFrac={coverageFrac} still={still} />

      <OrbitControls
        enableZoom={false}
        enablePan={false}
        enableDamping
        dampingFactor={0.075}
        rotateSpeed={0.5}
        minPolarAngle={Math.PI * 0.22}
        maxPolarAngle={Math.PI * 0.43}
      />
    </>
  )
}

class StageErrorBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() { return this.state.failed ? this.props.fallback : this.props.children }
}

function FallbackAstrolabe({ shards, onToggleShard, verdictState }: Pick<CounterfactualStage3DProps, 'shards' | 'onToggleShard' | 'verdictState'>) {
  const total = Math.max(1, shards.reduce((s, x) => s + Math.max(1, x.weight), 0))
  let angle = -Math.PI / 2
  const haloColor = verdictState === 'holds' ? '#6be09a' : verdictState === 'false_alarm' ? '#eb665b' : '#e5a43b'

  return (
    <div className="cf-stage__fallback">
      <svg viewBox="-150 -150 300 300" role="img" aria-label="Orbital calendar astrolabe">
        <circle cx="0" cy="0" r="118" fill="none" stroke={haloColor} strokeWidth="1.5" strokeOpacity="0.65" />
        <circle cx="0" cy="0" r="54" fill="#102028" stroke="#c89444" strokeWidth="1.2" />
        {shards.map((sh) => {
          const span = (Math.max(1, sh.weight) / total) * Math.PI * 2
          const a0 = angle + 0.04
          const a1 = angle + span - 0.04
          angle += span
          const isHidden = sh.status === 'intentionally_hidden'
          const rIn = isHidden ? 88 : 74
          const rOut = isHidden ? 108 : 96
          const large = a1 - a0 > Math.PI ? 1 : 0
          const d = [
            `M ${Math.cos(a0) * rOut} ${Math.sin(a0) * rOut}`,
            `A ${rOut} ${rOut} 0 ${large} 1 ${Math.cos(a1) * rOut} ${Math.sin(a1) * rOut}`,
            `L ${Math.cos(a1) * rIn} ${Math.sin(a1) * rIn}`,
            `A ${rIn} ${rIn} 0 ${large} 0 ${Math.cos(a0) * rIn} ${Math.sin(a0) * rIn}`,
            'Z',
          ].join(' ')
          const fill = sh.status === 'recorded'
            ? '#2473ad'
            : sh.status === 'partially_recorded'
              ? '#2e7d82'
              : sh.status === 'intentionally_hidden'
                ? '#4c3214'
                : '#3a1a1d'
          const stroke = sh.status === 'intentionally_hidden' ? '#f7c476' : sh.status === 'genuinely_unavailable' ? '#9e4747' : '#85cbff'
          return (
            <path
              key={sh.id}
              d={d}
              fill={fill}
              stroke={stroke}
              strokeWidth="1.4"
              style={{ cursor: sh.interactive ? 'pointer' : 'not-allowed' }}
              onClick={() => sh.interactive && onToggleShard(sh.id)}
            />
          )
        })}
      </svg>
    </div>
  )
}

export default function CounterfactualStage3D(props: CounterfactualStage3DProps) {
  const [reduced] = useState(prefersReducedMotion)
  const still = props.paused || reduced
  const hovered = props.shards.find((s) => s.id === props.hoveredShardId) ?? null

  useEffect(() => () => { document.body.style.cursor = '' }, [])

  return (
    <div className={`cf-stage cf-stage--${props.verdictState}`}>
      {/* Architectural corner registration crosshairs */}
      <span className="cf-stage__cross cf-stage__cross--tl" aria-hidden="true">+</span>
      <span className="cf-stage__cross cf-stage__cross--tr" aria-hidden="true">+</span>
      <span className="cf-stage__cross cf-stage__cross--bl" aria-hidden="true">+</span>
      <span className="cf-stage__cross cf-stage__cross--br" aria-hidden="true">+</span>

      <div className="cf-stage__hud cf-stage__hud--top">
        <div className="cf-stage__mode">
          <span className="cf-stage__dot" aria-hidden="true" />
          <span>{props.modeLabel}</span>
          {props.missionPill && <em className="cf-stage__mpill">{props.missionPill}</em>}
        </div>
        <div className="cf-stage__top-right">
          <span className={`cf-stage__verdict-pill is-${props.verdictState}`}>{props.verdictBadge}</span>
          <button
            type="button"
            className="cf-stage__pause"
            aria-pressed={props.paused}
            onClick={props.onTogglePause}
          >
            {props.paused ? 'Resume 3D' : 'Pause 3D'}
          </button>
        </div>
      </div>

      <div className="cf-stage__canvas">
        <StageErrorBoundary fallback={<FallbackAstrolabe shards={props.shards} onToggleShard={props.onToggleShard} verdictState={props.verdictState} />}>
          <Canvas
            frameloop={still ? 'demand' : 'always'}
            dpr={[1, 1.5]}
            camera={{ position: [0, 3.85, 6.25], fov: 35, near: 0.1, far: 65 }}
            gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
          >
            <SceneContent {...props} still={still} />
          </Canvas>
        </StageErrorBoundary>
      </div>

      <div className="cf-stage__hud cf-stage__hud--bottom">
        <div className="cf-stage__inspect" aria-live="polite">
          {hovered ? (
            <>
              <strong>{hovered.label}</strong>
              <span>
                {hovered.dates} · {hovered.rate !== null ? `VIIRS ${hovered.rate.toFixed(4)}` : 'No NASA file'}
                {hovered.impactPreview ? ` · ${hovered.impactPreview}` : ` · ${
                  hovered.status === 'genuinely_unavailable'
                    ? 'Locked archive gap'
                    : hovered.status === 'intentionally_hidden'
                      ? 'Ejected from orbit (click to restore)'
                      : hovered.status === 'partially_recorded'
                        ? 'Partial archive (click to hide recorded days)'
                        : 'Active in orbit (click to eject)'
                }`}
              </span>
            </>
          ) : (
            <span>Click any 3D orbital shard to knock it out of orbit · drag to tilt the astrolabe.</span>
          )}
        </div>
        <ul className="cf-stage__legend" aria-label="Orbital shard states">
          <li><i className="is-rec" aria-hidden="true" />Recorded</li>
          <li><i className="is-partial" aria-hidden="true" />Partial</li>
          <li><i className="is-hidden" aria-hidden="true" />Ejected</li>
          <li><i className="is-unavail" aria-hidden="true" />Archive gap</li>
        </ul>
      </div>
    </div>
  )
}
