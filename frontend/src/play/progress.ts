export type Badge = 'cloud' | 'clock' | 'doubt' | 'steady'
export const BADGES: Badge[] = ['cloud', 'clock', 'doubt', 'steady']
export interface DailyResult { answer: string; confidence: number; points: number }
export interface Progress { badges: Badge[]; doubts: number; daily: Record<string, DailyResult> }

const KEY = 'the-third-eye-play-v1'
const EMPTY: Progress = { badges: [], doubts: 0, daily: {} }

/** Saved on this device only. */
export function readProgress(): Progress {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Progress> | null
    if (!saved || typeof saved !== 'object') return EMPTY
    return {
      badges: BADGES.filter((b) => Array.isArray(saved.badges) && saved.badges.includes(b)),
      doubts: Number.isInteger(saved.doubts) ? saved.doubts! : 0,
      daily: saved.daily && typeof saved.daily === 'object' ? saved.daily : {},
    }
  } catch { return EMPTY }
}

export function saveProgress(next: Progress): Progress {
  try { localStorage.setItem(KEY, JSON.stringify(next)) } catch { /* private mode: keep it for this visit only */ }
  return next
}

export const withBadge = (p: Progress, badge: Badge): Progress =>
  p.badges.includes(badge) ? p : { ...p, badges: [...p.badges, badge] }
