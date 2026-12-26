/** One name per page, in one order, in four groups. Used by the Home top menu, SiteHeader and SiteNav. */
export type SiteCorner = 'home' | 'story-scroll' | 'professor' | 'play' | 'passport' | 'mission' | 'lab' | 'pilot' | 'briefing' | 'methods'

export interface NavItem {
  id: SiteCorner
  label: string
  to: string
  hint: string
}

export interface NavGroup {
  id: 'discover' | 'check' | 'explore' | 'understand'
  label: string
  hint: string
  /** The first page is where the group link leads. */
  pages: NavItem[]
}

export const HOME: NavItem = { id: 'home', label: 'Home', to: '/', hint: 'All ways in' }

export const GROUPS: NavGroup[] = [
  {
    id: 'discover', label: 'Discover', hint: 'Stories and games',
    pages: [
      { id: 'story-scroll', label: 'Story', to: '/?mode=story', hint: 'Short scroll overview' },
      { id: 'professor', label: 'Professor Orez', to: '/story/third-eye', hint: 'Interactive guide' },
      { id: 'play', label: 'The Phantom Fire', to: '/play', hint: 'A five-minute investigation' },
    ],
  },
  {
    id: 'check', label: 'Check', hint: 'Test a fire headline',
    pages: [
      { id: 'passport', label: 'Trend Passport', to: '/passport', hint: 'Can you publish this headline?' },
      { id: 'mission', label: 'Fire Cases', to: '/mission?view=case', hint: 'Audit real months' },
    ],
  },
  {
    id: 'explore', label: 'Explore', hint: 'Maps and calendars',
    pages: [{ id: 'lab', label: 'Research Lab', to: '/lab', hint: 'Maps and calendars' }],
  },
  {
    id: 'understand', label: 'Understand', hint: 'Data, formulas and limits',
    pages: [
      { id: 'methods', label: 'Methods', to: '/methods', hint: 'Data, formulas, results, limits' },
      { id: 'briefing', label: 'Science Film', to: '/briefing', hint: '2-minute methods film' },
    ],
  },
]

/** Reached by invitation (Methods, Trend Passport and the story), so it is not in the menu. */
export const PILOT: NavItem = { id: 'pilot', label: 'Blind Pilot', to: '/pilot', hint: '8-case decision study' }

export const NAV: NavItem[] = [HOME, ...GROUPS.flatMap((g) => g.pages), PILOT]

export const groupOf = (id: SiteCorner | undefined): NavGroup | undefined =>
  GROUPS.find((g) => g.pages.some((p) => p.id === id))
