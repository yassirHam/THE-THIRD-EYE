import { StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Route, Routes, useSearchParams } from 'react-router-dom'
import gsap from 'gsap'
import { useGSAP } from '@gsap/react'

import '@fontsource/chakra-petch/400.css'
import '@fontsource/chakra-petch/500.css'
import '@fontsource/chakra-petch/600.css'
import '@fontsource/chakra-petch/700.css'
import '@fontsource/cormorant-garamond/500.css'
import '@fontsource/cormorant-garamond/600.css'
import '@fontsource/ibm-plex-sans/400.css'
import '@fontsource/ibm-plex-sans/500.css'
import './styles/global.css'

import { startLang } from './i18n'
import { LangFromUrl } from './i18n/LangSelect'
import { Intro, Lab, Landing, Methods, Mission, NotFound, PassportPage, Pilot, PlayPage, ScienceBriefing, StoryShell } from './routes'

gsap.registerPlugin(useGSAP)

function Home() {
  const [params] = useSearchParams()
  return params.get('mode') === 'lab' ? <Lab /> : <Landing />
}

void startLang().then(() => createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <LangFromUrl />
      {/* Each page loads on its own; Landing prefetches the others once it is showing. */}
      <Suspense fallback={null}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/story" element={<Intro />} />
          <Route path="/briefing" element={<ScienceBriefing />} />
          <Route path="/story/:chapter" element={<StoryShell />} />
          <Route path="/lab" element={<Lab />} />
          <Route path="/mission" element={<Mission />} />
          <Route path="/pilot" element={<Pilot />} />
          <Route path="/methods" element={<Methods />} />
          <Route path="/passport" element={<PassportPage />} />
          <Route path="/play" element={<PlayPage />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  </StrictMode>,
))
