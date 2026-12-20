import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { useTexture } from '@react-three/drei'
import * as THREE from 'three'
import { mulberry32 } from '../lib/random'
import { tex } from '../three/texSize'
import type { OrbitalFeedbackEvent } from './CounterfactualSimulator'

// These textures are visual context only. No synthetic fire markers are plotted.
const surfaceVertex = /* glsl */ `
  varying vec2 coords;
  varying vec3 outward;
  varying vec3 eye;
  void main() {
    coords = uv;
    outward = mat3(modelMatrix) * normal;
    vec4 world = modelMatrix * vec4(position, 1.);
    eye = cameraPosition - world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`
const surfaceFragment = /* glsl */ `
  uniform sampler2D daylight, night, water;
  varying vec2 coords;
  varying vec3 outward;
  varying vec3 eye;
  void main() {
    vec3 n = normalize(outward);
    vec3 v = normalize(eye);
    vec3 sun = normalize(vec3(-.89, .38, -.16));
    float facing = dot(n, sun);
    float day = smoothstep(-.18, .32, facing);
    float rim = 1. - max(0., dot(n, v));
    float sea = smoothstep(.2, .7, texture2D(water, coords).r);
    vec3 land = texture2D(daylight, coords).rgb;
    vec3 base = mix(land * vec3(1.28, 1.38, 1.32), vec3(.006, .084, .226), sea * .78);
    vec3 color = base * (.09 + day * (.48 + max(facing, 0.)));
    float glint = pow(max(dot(n, normalize(v + sun)), 0.), 40.);
    color += sea * glint * vec3(.23, .35, .45);
    vec3 lights = texture2D(night, coords).rgb;
    color += pow(lights.r, 1.4) * vec3(2.25, 1.08, .39) * (1. - day);
    color += vec3(.27, .095, .034) * exp(-abs(facing) * 14.) * rim;
    vec3 sky = mix(vec3(.025,.15,.42), vec3(.19,.59,1.), day);
    color += sky * (pow(rim, 2.6) + 1.8 * pow(rim, 9.));
    gl_FragColor = vec4(color, 1.);
    #include <colorspace_fragment>
  }
`
const atmosphere = /* glsl */ `
  varying vec3 outward;
  varying vec3 eye;
  void main() {
    float edge = abs(dot(normalize(outward), normalize(eye)));
    float sunlight = smoothstep(-.8, .9, dot(normalize(outward), vec3(-.89,.38,-.16)));
    float glow = smoothstep(0., .42, edge);
    gl_FragColor = vec4(.12,.5,1., glow * (.32 + .62 * sunlight));
    #include <colorspace_fragment>
  }
`

export function OrbitalEarth({ still, california }: { still: boolean; california: boolean }) {
  const [water, night, day] = useTexture([tex('earth_specular'), tex('earth_lights'), tex('earth_atmos')])
  const uniforms = useMemo(() => {
    const daylight = day.clone()
    daylight.colorSpace = THREE.SRGBColorSpace
    return { daylight: { value: daylight }, water: { value: water }, night: { value: night } }
  }, [day, night, water])
  useEffect(() => () => uniforms.daylight.value.dispose(), [uniforms])
  const planet = useRef<THREE.Group>(null)
  const time = useRef(0)
  useFrame((_, dt) => {
    if (!planet.current) return
    if (!still) time.current += Math.min(dt, .08)
    planet.current.rotation.y = .56 + Math.sin(time.current * .08) * .14
  })
  return (
    <group ref={planet} rotation={[california ? .07 : .20, .56, -.12]}>
      <mesh>
        <sphereGeometry args={[1.29, 96, 64]} />
        <shaderMaterial vertexShader={surfaceVertex} fragmentShader={surfaceFragment} uniforms={uniforms} />
      </mesh>
      <mesh>
        <sphereGeometry args={[1.42, 96, 64]} />
        <shaderMaterial vertexShader={surfaceVertex} fragmentShader={atmosphere} side={THREE.BackSide}
          transparent blending={THREE.AdditiveBlending} depthWrite={false} />
      </mesh>
    </group>
  )
}

// One illuminated segment per calendar day. The seams distinguish a seven-day
// ISO week from a shorter or longer group of boundary dates.
export function DayInlays({ start, end, days, color }: { start: number; end: number; days: number; color: string }) {
  const span = (end - start) / days
  return (
    <group rotation={[-Math.PI / 2, 0, 0]} position={[0, .081, 0]}>
      <mesh>
        <ringGeometry args={[1.754, 1.774, 64, 1, start, end - start]} />
        <meshBasicMaterial color={color} />
      </mesh>
      {Array.from({ length: days }, (_, i) => (
        <group key={i} rotation={[0, 0, start + span * i]}>
          <mesh>
            <ringGeometry args={[2.095, 2.154, 10, 1, .012, span - .024]} />
            <meshBasicMaterial color={color} />
          </mesh>
          <mesh>
            <ringGeometry args={[1.81, 2.06, 2, 1, 0, .007]} />
            <meshBasicMaterial color="#54768c" />
          </mesh>
        </group>
      ))}
    </group>
  )
}

const pulseVertex = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`

const pulseFragment = /* glsl */ `
  uniform float uProgress;
  uniform vec3 uColor;
  uniform float uDouble;
  uniform float uAlpha;
  varying vec2 vUv;

  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    if (r > 1.0 || r < 0.34) discard;

    float angle = atan(p.y, p.x);
    float waveR = mix(0.38, 0.96, uProgress);
    float dist = r - waveR;
    float front = exp(-pow(dist * 34.0, 2.0));
    float trail = smoothstep(waveR - 0.19, waveR, r) * (1.0 - smoothstep(waveR, waveR + 0.025, r)) * 0.38;
    float ticks = 0.78 + 0.22 * sin(angle * 36.0 + uProgress * 7.5);
    float ring1 = (front + trail) * ticks;

    float p2 = clamp((uProgress - 0.15) / 0.85, 0.0, 1.0);
    float wave2R = mix(0.36, 0.86, p2);
    float dist2 = r - wave2R;
    float ring2 = uDouble * step(0.15, uProgress) * exp(-pow(dist2 * 38.0, 2.0)) * 0.85 * (0.8 + 0.2 * cos(angle * 24.0 - uProgress * 6.0));

    float edgeFade = smoothstep(0.34, 0.42, r) * (1.0 - smoothstep(0.92, 1.0, r));
    float intensity = (ring1 + ring2) * edgeFade * uAlpha;
    if (intensity < 0.004) discard;

    vec3 accent = mix(uColor, vec3(0.56, 0.91, 1.0), 0.36);
    vec3 col = mix(uColor, accent, clamp(ring2 / max(ring1 + ring2, 0.001), 0.0, 1.0));
    gl_FragColor = vec4(col * intensity * 1.35, clamp(intensity, 0.0, 1.0));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`

const PULSE_COLORS: Record<OrbitalFeedbackEvent['kind'], string> = {
  scan: '#66e8ff',
  discovery: '#f7cf89',
  correct: '#5ef0a3',
  wrong: '#ff4848',
  miss: '#ff4848',
}

export function OrbitalPulseWave({ feedbackEvent, still }: { feedbackEvent?: OrbitalFeedbackEvent | null; still: boolean }) {
  const meshRef = useRef<THREE.Mesh>(null)
  const lastSeqRef = useRef(0)
  const activeRef = useRef(false)
  const elapsedRef = useRef(0)
  const durationRef = useRef(0.85)

  const { geom, mat } = useMemo(() => {
    const g = new THREE.PlaneGeometry(6.8, 6.8)
    g.rotateX(-Math.PI / 2)
    const m = new THREE.ShaderMaterial({
      vertexShader: pulseVertex,
      fragmentShader: pulseFragment,
      uniforms: {
        uProgress: { value: 0 },
        uColor: { value: new THREE.Color('#66e8ff') },
        uDouble: { value: 0 },
        uAlpha: { value: 0 },
      },
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
    return { geom: g, mat: m }
  }, [])

  useEffect(() => () => {
    geom.dispose()
    mat.dispose()
  }, [geom, mat])

  useEffect(() => {
    if (!feedbackEvent || feedbackEvent.seq === lastSeqRef.current) return
    lastSeqRef.current = feedbackEvent.seq
    if (still) {
      activeRef.current = false
      if (meshRef.current) meshRef.current.visible = false
      return
    }
    const isMajor = feedbackEvent.kind === 'discovery' || feedbackEvent.kind === 'correct'
    durationRef.current = isMajor ? 1.25 : 0.85
    elapsedRef.current = 0
    activeRef.current = true
    mat.uniforms.uColor.value.set(PULSE_COLORS[feedbackEvent.kind])
    mat.uniforms.uDouble.value = isMajor ? 1.0 : 0.0
    mat.uniforms.uProgress.value = 0
    mat.uniforms.uAlpha.value = 0
    if (meshRef.current) meshRef.current.visible = true
  }, [feedbackEvent, still, mat])

  useFrame((_, dt) => {
    const mesh = meshRef.current
    if (!mesh) return
    if (still || !activeRef.current) {
      if (mesh.visible) mesh.visible = false
      return
    }
    elapsedRef.current += Math.min(dt, 0.06)
    const p = elapsedRef.current / durationRef.current
    if (p >= 1) {
      activeRef.current = false
      mesh.visible = false
      return
    }
    const eased = 1 - Math.pow(1 - p, 2.35)
    const rise = Math.sin(Math.min(1, p / 0.14) * Math.PI * 0.5)
    const fade = Math.pow(1 - p, 1.35)
    mat.uniforms.uProgress.value = eased
    mat.uniforms.uAlpha.value = rise * fade
  })

  return <mesh ref={meshRef} geometry={geom} material={mat} position={[0, 0.035, 0]} visible={false} renderOrder={4} />
}

const sparkVertex = /* glsl */ `
  attribute float aSize;
  attribute vec3 aColor;
  uniform float uAlpha;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vColor = aColor;
    vAlpha = uAlpha;
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize * (220.0 / max(1.0, -mvPos.z));
    gl_Position = projectionMatrix * mvPos;
  }
`

const sparkFragment = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float d = length(c) * 2.0;
    if (d > 1.0) discard;
    float core = exp(-d * d * 4.5);
    float glow = (1.0 - d) * 0.45;
    float alpha = (core + glow) * vAlpha;
    gl_FragColor = vec4(vColor * (1.25 * core + glow), clamp(alpha, 0.0, 1.0));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`

const SPARK_COUNT = 56
const SPARK_DURATION = 1.35

export function RewardSparkBurst({ feedbackEvent, still }: { feedbackEvent?: OrbitalFeedbackEvent | null; still: boolean }) {
  const pointsRef = useRef<THREE.Points>(null)
  const lastSeqRef = useRef(0)
  const activeRef = useRef(false)
  const elapsedRef = useRef(0)

  const { geom, mat, seeds } = useMemo(() => {
    const rand = mulberry32(9021)
    const positions = new Float32Array(SPARK_COUNT * 3)
    const colors = new Float32Array(SPARK_COUNT * 3)
    const sizes = new Float32Array(SPARK_COUNT)
    const palette = [new THREE.Color('#5ef0a3'), new THREE.Color('#f7cf89'), new THREE.Color('#8ed8ff')]
    const particleSeeds: Array<{ angle: number; r0: number; rSpeed: number; y0: number; vy: number; angVel: number }> = []

    for (let i = 0; i < SPARK_COUNT; i += 1) {
      const angle = (i / SPARK_COUNT) * Math.PI * 2 + (rand() - 0.5) * 0.18
      const r0 = 1.98 + rand() * 0.52
      const rSpeed = 0.45 + rand() * 0.85
      const y0 = 0.04 + rand() * 0.14
      const vy = 0.52 + rand() * 0.65
      const angVel = (rand() > 0.5 ? 1 : -1) * (0.28 + rand() * 0.45)
      particleSeeds.push({ angle, r0, rSpeed, y0, vy, angVel })

      positions[i * 3] = Math.cos(angle) * r0
      positions[i * 3 + 1] = y0
      positions[i * 3 + 2] = Math.sin(angle) * r0

      const c = palette[i % palette.length]
      colors[i * 3] = c.r
      colors[i * 3 + 1] = c.g
      colors[i * 3 + 2] = c.b
      sizes[i] = 0.08 + rand() * 0.09
    }

    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    g.setAttribute('aColor', new THREE.BufferAttribute(colors, 3))
    g.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1))
    const m = new THREE.ShaderMaterial({
      vertexShader: sparkVertex,
      fragmentShader: sparkFragment,
      uniforms: { uAlpha: { value: 0 } },
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
    return { geom: g, mat: m, seeds: particleSeeds }
  }, [])

  useEffect(() => () => {
    geom.dispose()
    mat.dispose()
  }, [geom, mat])

  useEffect(() => {
    if (!feedbackEvent || feedbackEvent.seq === lastSeqRef.current) return
    lastSeqRef.current = feedbackEvent.seq
    if (still || feedbackEvent.kind !== 'correct') return
    elapsedRef.current = 0
    activeRef.current = true
    if (pointsRef.current) pointsRef.current.visible = true
  }, [feedbackEvent, still])

  useFrame((_, dt) => {
    const pts = pointsRef.current
    if (!pts) return
    if (still || !activeRef.current) {
      if (pts.visible) pts.visible = false
      return
    }
    elapsedRef.current += Math.min(dt, 0.06)
    const t = elapsedRef.current
    if (t >= SPARK_DURATION) {
      activeRef.current = false
      pts.visible = false
      return
    }
    const p = t / SPARK_DURATION
    const posAttr = geom.getAttribute('position') as THREE.BufferAttribute
    const arr = posAttr.array as Float32Array
    const drag = 1 - Math.pow(1 - p, 1.8)
    for (let i = 0; i < SPARK_COUNT; i += 1) {
      const s = seeds[i]
      const r = Math.min(3.65, s.r0 + s.rSpeed * drag * 1.25)
      const a = s.angle + s.angVel * t
      const y = s.y0 + s.vy * t - 0.34 * t * t
      arr[i * 3] = Math.cos(a) * r
      arr[i * 3 + 1] = Math.max(0.02, y)
      arr[i * 3 + 2] = Math.sin(a) * r
    }
    posAttr.needsUpdate = true
    const rise = Math.min(1, p / 0.12)
    mat.uniforms.uAlpha.value = rise * Math.pow(1 - p, 1.45)
  })

  return <points ref={pointsRef} geometry={geom} material={mat} visible={false} renderOrder={6} />
}
