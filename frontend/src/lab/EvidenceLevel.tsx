import { evidenceLevels, type Level } from './locationEvidence'

/** One line saying how strictly a place was tested, with the whole scale one click away. */
export default function EvidenceLevel({ level }: { level: Level }) {
  return (
    <details className="wb__level">
      <summary><b className={`wb__levelmark is-${level}`}>{level}</b> <span>Evidence level {level} · {evidenceLevels[level].title}</span></summary>
      <EvidenceScale />
    </details>
  )
}

export function EvidenceScale() {
  return (
    <>
      <ul className="wb__levels">
        {(Object.keys(evidenceLevels) as Level[]).map((key) => (
          <li key={key}><b className={`wb__levelmark is-${key}`}>{key}</b> <span><strong>{evidenceLevels[key].title}.</strong> {evidenceLevels[key].detail}</span></li>
        ))}
      </ul>
      <p>The level says how strict the test was. It does not say that the correction worked.</p>
    </>
  )
}
