import { CityScores } from './CityAudit'
import { memo, useMemo, useState } from 'react'
import type { GlobalCitiesArtifact, RegionalTransferReport } from './globalCitiesLoader'
import type { SensorSwitchBenchmark } from '../mission/benchmarkLoader'
import { EvidenceScale } from './EvidenceLevel'
import { cityEvidence, evidenceLevel, regionalEvidence, transferEvidence, evidenceLabels, openYears, type LocationEvidence } from './locationEvidence'

function Profile({ profile }: { profile: LocationEvidence }) {
  return (
    <div className="gmap__profile">
      <div className="gmap__profile-title">
        <strong>{profile.name}</strong>
        <span className={`gmap__tag gmap__tag--${profile.kind}`}>{profile.calibration ?? evidenceLabels[profile.kind]}</span>
      </div>
      <p className="gmap__level">Evidence level <b>{evidenceLevel(profile.id, profile.kind === 'eval')}</b></p>
      <div className="gmap__years">
        {profile.byYear.map((count, index) => (
          <span key={openYears[index]}>
            {openYears[index]} <b>{count}/12</b>
            <i aria-hidden="true" style={{ width: `${100 * count / 12}%` }} />
          </span>
        ))}
      </div>
      {profile.calibration && <p>Evaluation scope · {evidenceLabels[profile.kind]}</p>}
      <p>{!profile.audit && <strong>{profile.eligible}/48 paired months. </strong>}{profile.detail}</p>
      {profile.audit && <CityScores audit={profile.audit} />}
      {profile.regimeNote && <p className="gmap__regime">{profile.regimeNote}</p>}
    </div>
  )
}

export default memo(function LocationEvidencePanel({ selected, benchmark, cities, transfers = [] }: {
  selected?: string
  benchmark: SensorSwitchBenchmark | null
  cities: GlobalCitiesArtifact | null
  transfers?: RegionalTransferReport[]
}) {
  const [other, setOther] = useState('')
  const profiles = useMemo(() => [
    ...(benchmark ? ['GAUL-3218', 'GAUL-826'].map(id => regionalEvidence(benchmark, id)) : []),
    ...transfers.map(transferEvidence),
    ...(cities?.cities.map(cityEvidence) ?? []),
  ].filter((p): p is LocationEvidence => p !== null), [benchmark, cities, transfers])
  const current = profiles.find(p => p.id === selected)
  const comparison = profiles.find(p => p.id === other && p.id !== selected)
  return (
    <section className="gmap__evidence" aria-label="Local evaluation evidence">
      <h2>What was tested here?</h2>
      <p>These labels describe the scope of local testing. They do not grade accuracy.</p>
      <div aria-live="polite" aria-atomic="true">
        {current ? <Profile profile={current} /> : <p>Local evidence unavailable for this selection.</p>}
      </div>
      {current && profiles.length > 1 && (
        <label>Compare evidence with
          <select value={comparison?.id ?? ''} onChange={e => setOther(e.target.value)}>
            <option value="">Choose another location</option>
            {profiles.filter(p => p !== current).map(p => <option key={p.id} value={p.id}>{p.name}{p.calibration && ` · ${p.calibration}`}</option>)}
          </select>
        </label>
      )}
      <div aria-live="polite" aria-atomic="true">
        {current && comparison && <Profile profile={comparison} />}
      </div>
      <details>
        <summary onFocus={e => {
          if (e.currentTarget.matches(':focus-visible')) e.currentTarget.scrollIntoView({ block: 'center' })
        }}>Evidence labels and map colors</summary>
        <p>Each month needs usable data from both satellites under the local coverage rules. A month without detections may still have had fires.</p>
        <ul>
          <li><b className="gmap__tag--eval">Locally evaluated</b> — regional rate and direction checks.</li>
          <li><b className="gmap__tag--city">Limited evaluation evidence</b> — city calibration without a validated uncertainty gate.</li>
          <li><b className="gmap__tag--raw">Calibration unavailable</b> — raw observations only.</li>
          <li><b className="gmap__tag--insuff">Insufficient observations</b> — no paired months or a failed coverage requirement.</li>
        </ul>
        <h3>Evidence levels</h3>
        <EvidenceScale />
        <p>A white ring marks the selected city. City colors always show calibration status. A city inside an evaluated region cannot inherit its results.</p>
      </details>
    </section>
  )
})
