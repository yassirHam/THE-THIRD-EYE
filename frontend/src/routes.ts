import { lazy } from 'react'

// Every page is its own chunk: the home page needs three.js, the reading pages do not.
const loadLanding = () => import('./pages/Landing')
const loadIntro = () => import('./story/Intro')
const loadScienceBriefing = () => import('./story/ScienceBriefing')
const loadStory = () => import('./story/StoryShell')
const loadMission = () => import('./mission/Mission')
const loadPilot = () => import('./mission/Pilot')
const loadLab = () => import('./pages/Lab')
const loadMethods = () => import('./pages/Methods')
const loadPassport = () => import('./passport/PassportPage')
const loadPlay = () => import('./play/PlayPage')
const loadNotFound = () => import('./pages/NotFound')

export const Landing = lazy(loadLanding)
export const Intro = lazy(loadIntro)
export const ScienceBriefing = lazy(loadScienceBriefing)
export const StoryShell = lazy(loadStory)
export const Mission = lazy(loadMission)
export const Pilot = lazy(loadPilot)
export const Lab = lazy(loadLab)
export const Methods = lazy(loadMethods)
export const PassportPage = lazy(loadPassport)
export const PlayPage = lazy(loadPlay)
export const NotFound = lazy(loadNotFound)

// The home page must not wait for the router before it starts downloading.
if (window.location.pathname === '/') void loadLanding()

// Fetch the page chunks in the background, so moving on from the gate does not wait on the network.
export function prefetchRoutes() {
  void loadIntro(); void loadScienceBriefing(); void loadStory(); void loadMission(); void loadPilot(); void loadLab(); void loadMethods(); void loadPassport(); void loadPlay()
}
