import { useEffect, useState } from 'react'
import { prefersReducedMotion } from '../lib/random'

interface Frame {
  src: string
  label: string
}

const STORY_FRAMES: Frame[] = [
  { src: '/previews/story-1-park.webp', label: 'The park' },
  { src: '/previews/story-2-finger.webp', label: 'Parallax' },
  { src: '/previews/story-3-two-eyes.webp', label: 'Two eyes' },
  { src: '/previews/story-4-third-eye.webp', label: 'Third eye' },
]

const MISSION_FRAMES: Frame[] = [
  { src: '/previews/mission-1-orbit.webp', label: '3D Arena' },
  { src: '/previews/mission-2-guided.webp', label: 'Guided case' },
  { src: '/previews/mission-3-missing.webp', label: 'Missing days' },
  { src: '/previews/mission-4-scores.webp', label: 'Benchmarks' },
]

const LAB_FRAMES: Frame[] = [
  { src: '/previews/lab-1-map.webp', label: 'Global map' },
  { src: '/previews/lab-2-morocco.webp', label: 'Morocco' },
  { src: '/previews/lab-3-calendar.webp', label: '23-yr archive' },
  { src: '/previews/lab-4-csv.webp', label: 'Analyze CSV' },
]

function ReelPreview({ frames, tag, offsetMs = 0 }: { frames: Frame[]; tag: string; offsetMs?: number }) {
  const [i, setI] = useState(0)
  useEffect(() => {
    if (prefersReducedMotion()) return
    let intervalId: number | undefined
    const timeoutId = window.setTimeout(() => {
      intervalId = window.setInterval(() => setI((n) => (n + 1) % frames.length), 2800)
    }, offsetMs)
    return () => {
      window.clearTimeout(timeoutId)
      if (intervalId !== undefined) window.clearInterval(intervalId)
    }
  }, [frames.length, offsetMs])

  return (
    <span className="preview preview--story">
      {frames.map((f, n) => (
        <img
          key={f.src}
          src={f.src}
          alt=""
          className={n === i ? 'is-on' : ''}
          loading={n === 0 ? 'eager' : 'lazy'}
          decoding="async"
        />
      ))}
      <span className="preview__steps" aria-hidden="true">
        {frames.map((f, n) => (
          <span key={f.label} className={n === i ? 'is-on' : n < i ? 'is-past' : ''}>{f.label}</span>
        ))}
      </span>
      <span className="preview__tag">{tag}</span>
    </span>
  )
}

export function StoryPreview() {
  return <ReelPreview frames={STORY_FRAMES} tag="From the story" offsetMs={0} />
}

export function MissionPreview() {
  return <ReelPreview frames={MISSION_FRAMES} tag="From fire cases" offsetMs={900} />
}

export function LabPreview() {
  return <ReelPreview frames={LAB_FRAMES} tag="From the lab" offsetMs={1800} />
}
