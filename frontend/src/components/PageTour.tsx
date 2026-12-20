import { useState } from 'react'
import SpotlightTour, { type SpotlightTourProps } from './SpotlightTour'
import './page-tour.css'

type Props = Omit<SpotlightTourProps, 'replayNonce'> & { onReplay?: () => void }

export default function PageTour({ onReplay, ...props }: Props) {
  const [nonce, setNonce] = useState(0)
  return (
    <>
      <button
        type="button"
        className="stour__replaybtn"
        title="Replay interactive walkthrough"
        disabled={props.ready === false}
        onClick={() => {
          onReplay?.()
          setNonce((n) => n + 1)
        }}
      >? Tour</button>
      <SpotlightTour key={props.tourKey} {...props} replayNonce={nonce} />
    </>
  )
}
