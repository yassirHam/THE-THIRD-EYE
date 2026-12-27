import { useEffect, useState } from 'react'
import { useT } from '../i18n'
import { prefersReducedMotion } from '../lib/random'

interface Frame {
  src: string
  label: string
  /** The picture holds text: show all of it instead of filling the card. */
  whole?: boolean
}

const STORY_FRAMES: Frame[] = [
  { src: '/previews/story-1-park.webp', label: 'The park' },
  { src: '/previews/story-2-finger.webp', label: 'Parallax' },
  { src: '/previews/story-3-two-eyes.webp', label: 'Two eyes' },
  { src: '/previews/story-4-third-eye.webp', label: 'Third eye' },
]

const MISSION_FRAMES: Frame[] = [
  { src: '/previews/check-1-passport.webp', label: 'Trend Passport', whole: true },
  { src: '/previews/check-2-headline.webp', label: 'A headline to test', whole: true },
  { src: '/previews/check-3-days.webp', label: 'Missing days', whole: true },
]

const LAB_FRAMES: Frame[] = [
  { src: '/previews/lab-1-map.webp', label: 'City map' },
  { src: '/previews/lab-2-morocco.webp', label: 'Morocco' },
  { src: '/previews/lab-3-calendar.webp', label: 'Months since 2002' },
]

function ReelPreview({ frames, offsetMs = 0 }: { frames: Frame[]; offsetMs?: number }) {
  const t = useT()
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
          className={`${n === i ? 'is-on' : ''} ${f.whole ? 'is-whole' : ''}`}
          loading={n === 0 ? 'eager' : 'lazy'}
          decoding="async"
        />
      ))}
      <span className="preview__steps" aria-hidden="true">
        {frames.map((f, n) => (
          <span key={f.label} className={n === i ? 'is-on' : n < i ? 'is-past' : ''} />
        ))}
      </span>
      <span className="preview__tag">{t(frames[i].label)}</span>
    </span>
  )
}

export function StoryPreview() {
  return <ReelPreview frames={STORY_FRAMES} offsetMs={0} />
}

export function MissionPreview() {
  return <ReelPreview frames={MISSION_FRAMES} offsetMs={900} />
}

export function LabPreview() {
  return <ReelPreview frames={LAB_FRAMES} offsetMs={1800} />
}
