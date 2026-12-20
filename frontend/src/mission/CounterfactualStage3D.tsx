import { Component, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Edges, OrbitControls, Trail } from '@react-three/drei'
import * as THREE from 'three'
import { DayInlays, OrbitalEarth, OrbitalPulseWave, RewardSparkBurst } from './OrbitalWorld'
import type { OrbitalFeedbackEvent } from './CounterfactualSimulator'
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
  inspectedShardId?: string | null
  onHoverShard: (id: string | null) => void
  onToggleShard: (id: string) => void
  verdictState: 'holds' | 'withheld' | 'false_alarm'
  coverageFrac: number
  effectRatio: number
  paused: boolean
  onTogglePause: () => void
  modeLabel: string
  verdictBadge: string
  cleared: boolean
  daysObserved: number
  daysInMonth: number
  complete: boolean
  feedbackEvent?: OrbitalFeedbackEvent | null
  shields?: number
  masteryTier?: string | null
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
    const count = 6800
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
      size: 0.039,
      vertexColors: true,
      transparent: true,
      opacity: 0.54,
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

function AstrolabeTicks({
  verdictState,
  effectRatio,
  still,
  feedbackEvent,
}: {
  verdictState: 'holds' | 'withheld' | 'false_alarm'
  effectRatio: number
  still: boolean
  feedbackEvent?: OrbitalFeedbackEvent | null
}) {
  const haloRef = useRef<THREE.Mesh>(null)
  const haloMatRef = useRef<THREE.MeshBasicMaterial>(null)
  const vernierRef = useRef<THREE.Group>(null)
  const targetColor = useMemo(() => new THREE.Color(), [])
  const flashColor = useMemo(() => new THREE.Color(), [])
  const lastSeqRef = useRef(0)
  const flashTimerRef = useRef(0)
  const flashDurRef = useRef(0.65)
  const flashKindRef = useRef<OrbitalFeedbackEvent['kind'] | null>(null)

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

  useEffect(() => {
    if (!feedbackEvent || feedbackEvent.seq === lastSeqRef.current) return
    lastSeqRef.current = feedbackEvent.seq
    if (still) return
    if (feedbackEvent.kind === 'wrong' || feedbackEvent.kind === 'miss' || feedbackEvent.kind === 'correct' || feedbackEvent.kind === 'discovery') {
      flashKindRef.current = feedbackEvent.kind
      flashDurRef.current = feedbackEvent.kind === 'correct' ? 0.95 : 0.65
      flashTimerRef.current = flashDurRef.current
    }
  }, [feedbackEvent, still])

  useFrame((_, dt) => {
    const hex = verdictState === 'holds' ? '#6be09a' : verdictState === 'false_alarm' ? '#eb665b' : '#e5a43b'
    targetColor.set(hex)
    let flashWeight = 0
    if (!still && flashTimerRef.current > 0) {
      flashTimerRef.current = Math.max(0, flashTimerRef.current - Math.min(dt, 0.06))
      const t = flashTimerRef.current / flashDurRef.current
      flashWeight = Math.sin(Math.min(1, t) * Math.PI * 0.5)
      if (flashKindRef.current === 'wrong' || flashKindRef.current === 'miss') {
        flashColor.set('#ff4b4b')
      } else if (flashKindRef.current === 'correct') {
        flashColor.set(t > 0.45 ? '#6be09a' : '#f7cf89')
      } else {
        flashColor.set('#f7cf89')
      }
      targetColor.lerp(flashColor, flashWeight * 0.92)
    }
    if (haloMatRef.current) {
      haloMatRef.current.color.lerp(targetColor, still ? 1 : Math.min(1, dt * 10))
      const baseOp = verdictState === 'holds' ? 0.68 : verdictState === 'false_alarm' ? 0.74 : 0.44
      const targetOp = Math.min(0.96, baseOp + flashWeight * 0.36)
      haloMatRef.current.opacity = THREE.MathUtils.damp(haloMatRef.current.opacity, targetOp, still ? 100 : 8, dt)
    }
    if (haloRef.current) {
      const targetScale = 1 + Math.min(0.075, effectRatio * 0.032) + flashWeight * (flashKindRef.current === 'correct' ? 0.045 : 0.025)
      const s = THREE.MathUtils.damp(haloRef.current.scale.x, targetScale, still ? 100 : 8, dt)
      haloRef.current.scale.set(s, s, s)
    }
    if (vernierRef.current && !still) {
      vernierRef.current.rotation.y += dt * (0.02 + (flashKindRef.current === 'correct' ? flashWeight * 0.14 : 0))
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
  inspected: boolean
  still: boolean
  onHover: (id: string | null) => void
  onToggle: (id: string) => void
}

function OrbitLabel({ shard, hovered, inspected, x, z }: { shard: OrbitalShard; hovered: boolean; inspected: boolean; x: number; z: number }) {
  const height = useThree((state) => state.size.height)
  const width = useThree((state) => state.size.width)
  const hidden = shard.status === 'intentionally_hidden'
  const texture = useMemo(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 192
    canvas.height = 88
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = inspected ? '#a5fff3' : hovered ? '#ffe2a8' : hidden ? '#261909' : '#0b1b2c'
    ctx.strokeStyle = inspected ? '#fff' : hidden ? '#ffc165' : '#99d4ff'
    ctx.lineWidth = 4
    ctx.beginPath()
    ctx.roundRect(3, 3, 186, 82, 16)
    ctx.fill()
    ctx.stroke()
    ctx.fillStyle = inspected || hovered ? '#101318' : '#fff5e1'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.font = 'bold 44px Arial'
    const label = shard.label.startsWith('Boundary') ? 'Edge' : shard.label.replace(/^\d{4}-/, '').replace(/^Days? /i, '')
    ctx.fillText(label, 96, 46, 166)
    const map = new THREE.CanvasTexture(canvas)
    map.colorSpace = THREE.SRGBColorSpace
    return map
  }, [shard.label, hidden, hovered, inspected])
  useEffect(() => () => texture.dispose(), [texture])
  const scale = (width < 460 ? 37 : 46) / Math.max(1, Math.min(height, width * 0.81))
  return (
    <sprite position={[x, 0.09, z]} scale={[scale * 0.7, scale * 0.32, 1]} renderOrder={10}>
      <spriteMaterial map={texture} sizeAttenuation={false} depthTest={false} depthWrite={false} toneMapped={false} />
    </sprite>
  )
}

function OrbitalShardMesh({ shard, startAngle, endAngle, isHovered, inspected, still, onHover, onToggle }: ShardMeshProps) {
  const groupRef = useRef<THREE.Group>(null)
  const matRef = useRef<THREE.MeshStandardMaterial>(null)
  const midAngle = (startAngle + endAngle) / 2
  const { invalidate } = useThree()

  const dirX = Math.cos(midAngle)
  const dirZ = -Math.sin(midAngle)

  const geom = useMemo(() => createArcGeometry(1.72, 2.2, startAngle, endAngle, 0.13), [startAngle, endAngle])
  const ghostGeom = useMemo(() => createGhostArcGeometry(1.72, 2.2, startAngle, endAngle), [startAngle, endAngle])

  useEffect(() => () => {
    geom.dispose()
    ghostGeom.dispose()
  }, [geom, ghostGeom])

  const palette = useMemo(() => {
    switch (shard.status) {
      case 'recorded':
        return { color: '#254563', emissive: '#155886', emissiveInt: 0.16, metalness: 0.56, roughness: 0.25 }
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
  }, [shard.status, isHovered, inspected, invalidate])

  useFrame((_, dt) => {
    const isHidden = shard.status === 'intentionally_hidden'
    const isUnavail = shard.status === 'genuinely_unavailable'
    const hoverLift = inspected ? 0.105 : isHovered && shard.interactive ? 0.04 : 0
    const radialOut = isHidden ? 0.36 : 0
    const targetY = isHidden ? -0.22 + hoverLift * 0.5 : isUnavail ? -0.09 : hoverLift
    const targetTilt = isHidden ? 0.09 : 0

    if (groupRef.current) {
      const lambda = 8.5
      groupRef.current.position.x = still ? dirX * radialOut : THREE.MathUtils.damp(groupRef.current.position.x, dirX * radialOut, lambda, dt)
      groupRef.current.position.z = still ? dirZ * radialOut : THREE.MathUtils.damp(groupRef.current.position.z, dirZ * radialOut, lambda, dt)
      groupRef.current.position.y = still ? targetY : THREE.MathUtils.damp(groupRef.current.position.y, targetY, lambda, dt)
      const tx = -dirZ * targetTilt
      const tz = dirX * targetTilt
      groupRef.current.rotation.x = still ? tx : THREE.MathUtils.damp(groupRef.current.rotation.x, tx, lambda, dt)
      groupRef.current.rotation.z = still ? tz : THREE.MathUtils.damp(groupRef.current.rotation.z, tz, lambda, dt)
    }

    if (matRef.current) {
      targetColor.set(palette.color)
      targetEmissive.set(palette.emissive)
      const k = still ? 1 : Math.min(1, dt * 8)
      matRef.current.color.lerp(targetColor, k)
      matRef.current.emissive.lerp(targetEmissive, k)
      const boost = inspected ? 0.63 : isHovered && shard.interactive ? 0.5 : shard.isRecommended ? 0.16 : 0
      matRef.current.emissiveIntensity = still ? palette.emissiveInt + boost : THREE.MathUtils.damp(
        matRef.current.emissiveIntensity,
        palette.emissiveInt + boost,
        8,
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
            if (e.delta <= 5 && shard.interactive) onToggle(shard.id)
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
          <Edges threshold={24} color={isHidden || shard.isRecommended ? '#ffd188' : '#85cdfd'} />
        </mesh>
        {inspected && (
          <group rotation={[0, midAngle, 0]}>
            {/* The bracket stays attached to a selected arc as the camera orbits. */}
            {[-1, 1].map(side => (
              <group key={side} position={[2, .1, side * .19]}>
                <mesh>
                  <boxGeometry args={[.68, .02, .023]} />
                  <meshBasicMaterial color="#a5fff3" toneMapped={false} />
                </mesh>
                {[-.33, .33].map(x => (
                  <mesh key={x} position={[x, 0, -side * .05]}>
                    <boxGeometry args={[.024, .02, .12]} />
                    <meshBasicMaterial color="#a5fff3" toneMapped={false} />
                  </mesh>
                ))}
              </group>
            ))}
          </group>
        )}
        <DayInlays start={startAngle} end={endAngle} days={shard.weight}
          color={isHovered ? '#fff5b8' : isHidden ? '#ffb040' : shard.status === 'partially_recorded' ? '#70f6e0' : shard.interactive ? '#59c9ff' : '#625868'} />
        {shard.interactive && (
          <OrbitLabel shard={shard} hovered={isHovered} inspected={inspected} x={dirX * 2} z={dirZ * 2} />
        )}
      </group>
    </group>
  )
}

const beamVertex = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`

const beamFragment = /* glsl */ `
  uniform float uTime;
  uniform vec3 uColor;
  varying vec2 vUv;
  void main() {
    float axial = smoothstep(0.0, 0.14, vUv.y) * smoothstep(1.0, 0.72, vUv.y);
    float scan = 0.65 + 0.35 * sin(vUv.y * 22.0 + uTime * 6.5);
    float alpha = axial * scan * 0.44;
    if (alpha < 0.01) discard;
    gl_FragColor = vec4(uColor * (0.95 + 0.35 * scan), alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`

function ScannerBeam({
  target,
  still,
}: {
  target: { x: number; y: number; z: number; color: string } | null
  still: boolean
}) {
  const { invalidate } = useThree()
  const beamRef = useRef<THREE.Mesh>(null)
  const reticleRef = useRef<THREE.Group>(null)
  const curTargetRef = useRef(new THREE.Vector3(0, 0.14, 1.96))
  const hadTargetRef = useRef(false)
  const apex = useMemo(() => new THREE.Vector3(0, 2.65, 0), [])
  const upVec = useMemo(() => new THREE.Vector3(0, 1, 0), [])
  const dirVec = useMemo(() => new THREE.Vector3(), [])
  const midVec = useMemo(() => new THREE.Vector3(), [])
  const quat = useMemo(() => new THREE.Quaternion(), [])
  const targetColor = useMemo(() => new THREE.Color('#8ed8ff'), [])

  const { beamGeom, beamMat, reticleGeom, reticleMat, tickGeom, tickMat, apexGeom, apexMat } = useMemo(() => {
    const bg = new THREE.CylinderGeometry(0.016, 0.075, 1, 14, 1, true)
    const bm = new THREE.ShaderMaterial({
      vertexShader: beamVertex,
      fragmentShader: beamFragment,
      uniforms: {
        uTime: { value: 0 },
        uColor: { value: new THREE.Color('#8ed8ff') },
      },
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
    const rg = new THREE.RingGeometry(0.21, 0.255, 36)
    rg.rotateX(-Math.PI / 2)
    const rm = new THREE.MeshBasicMaterial({
      color: '#a5fff3',
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    })
    const pts: number[] = []
    for (let i = 0; i < 4; i += 1) {
      const a = (i / 4) * Math.PI * 2
      pts.push(Math.cos(a) * 0.16, 0, Math.sin(a) * 0.16, Math.cos(a) * 0.31, 0, Math.sin(a) * 0.31)
    }
    const tg = new THREE.BufferGeometry()
    tg.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3))
    const tm = new THREE.LineBasicMaterial({ color: '#8ed8ff', transparent: true, opacity: 0.85 })
    const ag = new THREE.OctahedronGeometry(0.065, 0)
    const am = new THREE.MeshBasicMaterial({ color: '#8ed8ff', transparent: true, opacity: 0.82, toneMapped: false })
    return { beamGeom: bg, beamMat: bm, reticleGeom: rg, reticleMat: rm, tickGeom: tg, tickMat: tm, apexGeom: ag, apexMat: am }
  }, [])

  useEffect(() => () => {
    beamGeom.dispose()
    beamMat.dispose()
    reticleGeom.dispose()
    reticleMat.dispose()
    tickGeom.dispose()
    tickMat.dispose()
    apexGeom.dispose()
    apexMat.dispose()
  }, [beamGeom, beamMat, reticleGeom, reticleMat, tickGeom, tickMat, apexGeom, apexMat])

  useEffect(() => {
    if (target && !hadTargetRef.current) {
      curTargetRef.current.set(target.x, target.y, target.z)
      beamMat.uniforms.uColor.value.set(target.color)
      reticleMat.color.set(target.color)
    }
    hadTargetRef.current = !!target
    invalidate()
  }, [target, beamMat, reticleMat, invalidate])

  useFrame((state, dt) => {
    if (!target) return
    const lambda = still ? 100 : 12
    curTargetRef.current.x = THREE.MathUtils.damp(curTargetRef.current.x, target.x, lambda, dt)
    curTargetRef.current.y = THREE.MathUtils.damp(curTargetRef.current.y, target.y, lambda, dt)
    curTargetRef.current.z = THREE.MathUtils.damp(curTargetRef.current.z, target.z, lambda, dt)

    targetColor.set(target.color)
    beamMat.uniforms.uColor.value.lerp(targetColor, still ? 1 : Math.min(1, dt * 10))
    if (!still) beamMat.uniforms.uTime.value += Math.min(dt, 0.06)

    if (beamRef.current) {
      dirVec.subVectors(apex, curTargetRef.current)
      const len = Math.max(0.1, dirVec.length())
      midVec.addVectors(apex, curTargetRef.current).multiplyScalar(0.5)
      beamRef.current.position.copy(midVec)
      beamRef.current.scale.set(1, len, 1)
      dirVec.normalize()
      quat.setFromUnitVectors(upVec, dirVec)
      beamRef.current.quaternion.copy(quat)
    }

    if (reticleRef.current) {
      reticleRef.current.position.set(curTargetRef.current.x, curTargetRef.current.y + 0.09, curTargetRef.current.z)
      if (!still) {
        reticleRef.current.rotation.y += dt * 0.7
        const pulse = 1 + Math.sin(state.clock.elapsedTime * 4.2) * 0.075
        reticleRef.current.scale.set(pulse, 1, pulse)
      } else {
        reticleRef.current.scale.set(1, 1, 1)
      }
      reticleMat.color.lerp(targetColor, still ? 1 : Math.min(1, dt * 10))
    }
  })

  if (!target) return null

  return (
    <group renderOrder={5}>
      <mesh geometry={apexGeom} material={apexMat} position={[0, 2.65, 0]} />
      <mesh ref={beamRef} geometry={beamGeom} material={beamMat} />
      <group ref={reticleRef}>
        <mesh geometry={reticleGeom} material={reticleMat} />
        <lineSegments geometry={tickGeom} material={tickMat} />
      </group>
    </group>
  )
}

function OrbitingSatellites({
  coverageFrac,
  still,
  feedbackEvent,
}: {
  coverageFrac: number
  still: boolean
  feedbackEvent?: OrbitalFeedbackEvent | null
}) {
  const modisRef = useRef<THREE.Group>(null!)
  const viirsRef = useRef<THREE.Group>(null!)
  const beamMatRef = useRef<THREE.MeshBasicMaterial>(null)
  const clockRef = useRef(0.85)
  const boostRef = useRef(0)
  const lastSeqRef = useRef(0)

  useEffect(() => {
    if (!feedbackEvent || feedbackEvent.seq === lastSeqRef.current) return
    lastSeqRef.current = feedbackEvent.seq
    if (!still && feedbackEvent.kind === 'correct') {
      boostRef.current = 1.0
    }
  }, [feedbackEvent, still])

  useFrame((_, dt) => {
    if (!still) {
      if (boostRef.current > 0) {
        boostRef.current = Math.max(0, boostRef.current - Math.min(dt, 0.06) / 1.4)
      }
      const speedMult = 1 + boostRef.current * boostRef.current * 2.5
      clockRef.current += dt * speedMult
    }
    const t = clockRef.current
    if (modisRef.current) {
      const a = t * 0.2 + 0.7
      modisRef.current.position.set(Math.cos(a) * 2.95, Math.sin(a) * 0.78 + 0.18, Math.sin(a) * 2.95)
      modisRef.current.lookAt(0, 0, 0)
      modisRef.current.rotateX(0.45)
    }
    if (viirsRef.current) {
      const a = -t * 0.32 + 2.1
      viirsRef.current.position.set(Math.cos(a) * 2.38, Math.sin(a * 1.1) * 0.28 + 0.38, Math.sin(a) * 2.38)
      viirsRef.current.lookAt(0, 0, 0)
      viirsRef.current.rotateZ(0.4)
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
        <meshBasicMaterial color="#ffbc64" transparent opacity={0.53} />
      </mesh>
      {!still && <>
        <Trail target={modisRef} width={1.7} length={5} color="#ffad45" attenuation={(t) => t * t} />
        <Trail target={viirsRef} width={1.5} length={4} color="#62dcff" attenuation={(t) => t * t} />
      </>}
      <group ref={modisRef}>
        <Satellite tone="modis" fillLight scale={0.48} />
      </group>
      <group ref={viirsRef}>
        <Satellite tone="viirs" fillLight scale={0.48} />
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

function calendarArcs(shards: OrbitalShard[]) {
  const total = Math.max(1, shards.reduce((sum, item) => sum + item.weight, 0))
  const gap = shards.length > 1 ? 0.034 : 0.01
  let cursor = Math.PI * 0.55
  const arcs = []
  for (const shard of shards) {
    const startAngle = cursor + gap
    cursor += shard.weight / total * Math.PI * 2
    arcs.push({ shard, startAngle, endAngle: cursor - gap })
  }
  return arcs
}

function SceneContent(props: CounterfactualStage3DProps & { still: boolean }) {
  const { regionId, shards, hoveredShardId, inspectedShardId, onHoverShard, onToggleShard, verdictState, coverageFrac, effectRatio, feedbackEvent, still } = props
  // Let the camera settle after entry. Any interaction immediately gives control to the player.
  const entry = useRef(0)
  const held = useRef(false)
  const rigRef = useRef<THREE.Group>(null)
  const tremorRef = useRef(0)
  const lastFeedbackSeqRef = useRef(0)
  const canvas = useThree(state => state.gl.domElement)
  useEffect(() => {
    const stop = () => { held.current = true }
    canvas.addEventListener('pointerdown', stop)
    return () => canvas.removeEventListener('pointerdown', stop)
  }, [canvas])

  useEffect(() => {
    if (!feedbackEvent || feedbackEvent.seq === lastFeedbackSeqRef.current) return
    lastFeedbackSeqRef.current = feedbackEvent.seq
    if (!still && (feedbackEvent.kind === 'wrong' || feedbackEvent.kind === 'miss')) {
      tremorRef.current = 0.36
    }
  }, [feedbackEvent, still])

  // Keep the full orbit inside narrow canvases, including ejected blocks.
  useFrame(({ camera, size }, dt) => {
    if (rigRef.current) {
      if (!still && tremorRef.current > 0) {
        tremorRef.current = Math.max(0, tremorRef.current - Math.min(dt, 0.05))
        const progress = 1 - tremorRef.current / 0.36
        const decay = Math.pow(1 - progress, 2)
        const amp = 0.064 * decay
        const t = progress * 0.36
        rigRef.current.position.set(
          Math.sin(t * 72) * amp,
          Math.cos(t * 54) * amp * 0.35,
          Math.sin(t * 63 + 1.1) * amp * 0.6,
        )
      } else if (rigRef.current.position.lengthSq() > 0) {
        rigRef.current.position.set(0, 0, 0)
      }
    }
    if (!(camera instanceof THREE.PerspectiveCamera) || !size.width) return
    if (still) held.current = true
    if (!held.current && entry.current < 1) {
      entry.current = Math.min(1, entry.current + Math.min(dt, .06) / 1.6)
      const ease = Math.pow(1 - entry.current, 3)
      camera.position.setFromSphericalCoords(7.44 + 1.1 * ease, .843 + ease * .185, -.62 * ease)
      camera.lookAt(0, 0, 0)
    }
    const fov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.max(0.327, 0.45 * size.height / size.width)))
    if (camera.fov !== fov) {
      camera.fov = fov
      camera.updateProjectionMatrix()
    }
  })

  const shardArcs = useMemo(() => calendarArcs(shards), [shards])

  const scannerTarget = useMemo(() => {
    const activeId = inspectedShardId !== undefined ? inspectedShardId : hoveredShardId
    if (!activeId) return null
    const found = shardArcs.find(a => a.shard.id === activeId && a.shard.interactive)
    if (!found) return null
    const midAngle = (found.startAngle + found.endAngle) / 2
    const dirX = Math.cos(midAngle)
    const dirZ = -Math.sin(midAngle)
    const isHidden = found.shard.status === 'intentionally_hidden'
    const radius = isHidden ? 2.32 : 1.96
    const y = isHidden ? -0.10 : 0.14
    const color = isHidden ? '#f7cf89' : found.shard.status === 'partially_recorded' ? '#70f6e0' : '#8ed8ff'
    return { x: dirX * radius, y, z: dirZ * radius, color }
  }, [inspectedShardId, hoveredShardId, shardArcs])

  return (
    <>
      <ambientLight intensity={0.95} />
      <directionalLight position={[-5, 6, 5]} intensity={1.8} color="#ffd89c" />
      <directionalLight position={[5, 2, -4]} intensity={1.1} color="#74bfff" />
      <pointLight position={[0, 3.4, 0]} intensity={0.7} color="#a4d8ff" distance={9} />

      <Starfield />
      <OrbitalCoordinateGrid still={still} />

      <group ref={rigRef}>
        <Suspense fallback={<GlobeFallback />}>
          <OrbitalEarth still={still} california={regionId === 'GAUL-3218'} />
        </Suspense>

        <AstrolabeTicks verdictState={verdictState} effectRatio={effectRatio} still={still} feedbackEvent={feedbackEvent} />
        <OrbitalPulseWave feedbackEvent={feedbackEvent} still={still} />
        <RewardSparkBurst feedbackEvent={feedbackEvent} still={still} />
        <ScannerBeam target={scannerTarget} still={still} />

        <group>
          {shardArcs.map(({ shard, startAngle, endAngle }) => (
            <OrbitalShardMesh
              key={shard.id}
              shard={inspectedShardId !== undefined && shard.isRecommended ? { ...shard, isRecommended: false } : shard}
              startAngle={startAngle}
              endAngle={endAngle}
              inspected={inspectedShardId === shard.id}
              isHovered={hoveredShardId === shard.id}
              still={still}
              onHover={onHoverShard}
              onToggle={onToggleShard}
            />
          ))}
        </group>

        <OrbitingSatellites coverageFrac={coverageFrac} still={still} feedbackEvent={feedbackEvent} />
      </group>

      <OrbitControls
        enableZoom={false}
        enablePan={false}
        enableDamping
        dampingFactor={0.075}
        rotateSpeed={0.5}
        minPolarAngle={Math.PI * 0.245}
        maxPolarAngle={Math.PI * 0.335}
      />
    </>
  )
}

class StageErrorBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() { return this.state.failed ? this.props.fallback : this.props.children }
}

function FallbackAstrolabe({ shards, onToggleShard, verdictState, inspectedShardId }: Pick<CounterfactualStage3DProps, 'shards' | 'onToggleShard' | 'verdictState' | 'inspectedShardId'>) {
  const haloColor = verdictState === 'holds' ? '#6be09a' : verdictState === 'false_alarm' ? '#eb665b' : '#e5a43b'

  return (
    <div className="cf-stage__fallback">
      <svg viewBox="-122 -122 244 244" role="group" aria-label="Orbital calendar">
        <circle cx="0" cy="0" r="118" fill="none" stroke={haloColor} strokeWidth="1.5" strokeOpacity="0.65" />
        <circle cx="0" cy="0" r="54" fill="#102028" stroke="#c89444" strokeWidth="1.2" />
        {calendarArcs(shards).map(({ shard: sh, startAngle, endAngle }) => {
          // The SVG y-axis points down, opposite the camera's orbital projection.
          const a0 = -endAngle
          const a1 = -startAngle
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
          const selected = inspectedShardId === sh.id
          const mid = (a0 + a1) / 2
          const radius = (rIn + rOut) / 2
          return (
            <g key={sh.id}>
            <path
              role={sh.interactive ? 'button' : undefined}
              tabIndex={sh.interactive ? 0 : undefined}
              aria-label={sh.interactive ? sh.label : undefined}
              aria-pressed={sh.interactive && inspectedShardId !== undefined ? selected : undefined}
              onKeyDown={event => {
                if (sh.interactive && (event.key === 'Enter' || event.key === ' ')) {
                  event.preventDefault()
                  onToggleShard(sh.id)
                }
              }}
              d={d}
              fill={fill}
              stroke={selected ? "#a5fff3" : stroke}
              strokeWidth={selected ? 3 : 1.4}
              style={{ cursor: sh.interactive ? 'pointer' : 'not-allowed' }}
              onClick={() => sh.interactive && onToggleShard(sh.id)}
            />
            {sh.interactive && <g pointerEvents="none" aria-hidden="true" transform={`translate(${Math.cos(mid) * radius} ${Math.sin(mid) * radius})`}>
              <rect x="-23" y="-11" width="46" height="22" rx="3" fill={selected ? '#a5fff3' : '#081627'} />
              <text y="4" textAnchor="middle" fontSize="13" fill={selected ? '#081627' : '#fff'}>
                {sh.label.startsWith('Boundary') ? 'Edge' : sh.label.replace(/^\d{4}-/, '').replace(/^Days? /i, '')}
              </text>
            </g>}
            </g>
          )
        })}
      </svg>
    </div>
  )
}

export default function CounterfactualStage3D(props: CounterfactualStage3DProps) {
  const [reduced] = useState(prefersReducedMotion)
  const [stagePulse, setStagePulse] = useState<'hit' | 'reward' | 'discovery' | null>(null)
  const still = props.paused || reduced
  const investigating = props.inspectedShardId !== undefined
  const inspected = props.shards.find(s => s.id === props.inspectedShardId)
  const hovered = inspected ?? props.shards.find((s) => s.id === props.hoveredShardId) ?? null

  useEffect(() => () => { document.body.style.cursor = '' }, [])

  useEffect(() => {
    const ev = props.feedbackEvent
    if (!ev || reduced) return
    const nextPulse = ev.kind === 'wrong' || ev.kind === 'miss'
      ? 'hit'
      : ev.kind === 'correct'
        ? 'reward'
        : ev.kind === 'discovery'
          ? 'discovery'
          : null
    if (!nextPulse) return
    setStagePulse(nextPulse)
    const timer = window.setTimeout(() => setStagePulse(null), nextPulse === 'hit' ? 680 : 1050)
    return () => window.clearTimeout(timer)
  }, [props.feedbackEvent, reduced])

  return (
    <div className={`cf-stage cf-stage--${props.verdictState}${stagePulse ? ` cf-stage--${stagePulse}` : ''}`}>
      {/* Architectural corner registration crosshairs */}
      <span className="cf-stage__cross cf-stage__cross--tl" aria-hidden="true">+</span>
      <span className="cf-stage__cross cf-stage__cross--tr" aria-hidden="true">+</span>
      <span className="cf-stage__cross cf-stage__cross--bl" aria-hidden="true">+</span>
      <span className="cf-stage__cross cf-stage__cross--br" aria-hidden="true">+</span>

      <div className="cf-stage__hud cf-stage__hud--top">
        <div className="cf-stage__mode">
          <span className="cf-stage__dot" aria-hidden="true" />
          <span>{props.modeLabel}</span>
          <span className="cf-stage__days">{props.daysObserved}/{props.daysInMonth} days</span>
        </div>
        <div className="cf-stage__top-right">
          <span className={`cf-stage__verdict-pill is-${props.verdictState}`}>{props.verdictBadge}{!props.complete && ' · withheld'}</span>
          {!reduced && <button
            type="button"
            className="cf-stage__pause"
            aria-pressed={props.paused}
            onClick={props.onTogglePause}
          >
            {props.paused ? 'Resume 3D' : 'Pause 3D'}
          </button>}
        </div>
      </div>

      <div className="cf-stage__canvas">
        <StageErrorBoundary fallback={<FallbackAstrolabe inspectedShardId={props.inspectedShardId} shards={props.shards} onToggleShard={props.onToggleShard} verdictState={props.verdictState} />}>
          <Canvas
            frameloop={still ? 'demand' : 'always'}
            dpr={[1, 1.5]}
            camera={{ position: [0, 4.95, 5.55], fov: 35, near: 0.1, far: 65 }}
            gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
          >
            <SceneContent {...props} still={still} />
          </Canvas>
        </StageErrorBoundary>
      </div>

      {props.cleared && <div className="cf-clear" aria-hidden="true">
        <svg viewBox="0 0 32 32" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="2">
          <circle cx="16" cy="16" r="14" /><path d="m9 16 5 5 10-11" />
        </svg>
        <span className="cf-clear__copy">
          <strong className="cf-clear__title">Checkpoint cleared</strong>
          {props.masteryTier && <span className="cf-clear__tier">{props.masteryTier}</span>}
        </span>
      </div>}
      <div className="cf-stage__hud cf-stage__hud--bottom">
        <div className="cf-stage__inspect" aria-live="polite">
          {investigating ? (
            inspected ? <span className="cf-stage__selection">
              <strong>Inspecting {inspected.label}</strong> · {inspected.dates}
              {inspected.status === 'intentionally_hidden' && ' · Rate hidden'}
            </span> : <span>Select an arc or a block to inspect it.</span>
          ) : hovered ? (
            <>
              <strong>{hovered.label}</strong>
              <span>
                {hovered.dates} · {hovered.status === 'intentionally_hidden' ? 'Rate hidden' : hovered.rate !== null ? `VIIRS ${hovered.rate.toFixed(4)}` : 'No NASA file'}
                {hovered.impactPreview && hovered.status !== 'intentionally_hidden' ? ` · ${hovered.impactPreview}` : ` · ${
                  hovered.id === '__visible_base__' ? 'Fixed observations' : hovered.status === 'genuinely_unavailable'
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
            <span>Select an arc to change its observations. Drag to rotate.</span>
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
