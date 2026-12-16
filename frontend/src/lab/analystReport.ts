import { CSV_HEADER, METHOD, MODEL_NOTE, RATE_UNIT, gaps, type Analysis } from './analystCsv.ts'

function escape(value: string) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;')
}

export function evidenceReport(data: Analysis) {
  const { months, region, footprint, sha256, rows, example } = data
  const paired = months.filter(m => m.eligible).length
  const ledger = months.map(m => `
  <section>
    <h3>${m.ym} <span>${m.eligible ? 'Paired raw rates' : 'Incomplete · paired comparison withheld'}</span></h3>
    <table><thead><tr><th>Sensor</th><th>Days</th><th>D</th><th>O</th><th>P</th><th>Rate</th></tr></thead><tbody>
    ${m.totals.map(r => `<tr><th scope="row">${r.sensor}</th><td>${r.supplied}/${m.days}</td>
    <td>${r.supplied ? r.d : '—'}</td><td>${r.supplied ? r.o : '—'}</td><td>${r.supplied ? r.p : '—'}</td>
    <td>${r.rate?.toFixed(6) ?? '—'}</td></tr>`).join('')}
    </tbody></table>
    ${m.totals.filter(r => r.missing.length || r.partial.length || r.noSupport.length)
      .map(r => `<p class="gaps"><b>${r.sensor}</b> · ${gaps(r)}</p>`).join('')}
  </section>`).join('')
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Evidence report · ${escape(region)}</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#e4e8e8;color:#192a30;font:16px/1.5 system-ui,sans-serif}
main{max-width:940px;margin:auto;background:#fff;padding:clamp(14px,5vw,56px);overflow-wrap:anywhere}
header{border-top:5px solid #805209;border-bottom:1px solid #a6b5b6;padding:20px 0 14px}
strong,span{color:#704608}header b{font-size:.8em;letter-spacing:.13em}
h1,h2{font:normal 2.5em/1.15 Georgia,serif;margin:.35em 0}h2{font-size:1.7em;margin-top:1em}
h3{font-size:1em;margin:1em 0 .5em}h3 span{margin-left:1em;font-size:.9em}
p{margin:.6em 0}code{font-size:.9em}table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums}
th,td{padding:6px;text-align:right;border-bottom:1px solid #cfd8d8}th:first-child{text-align:left}
thead th{background:#edf3f2}.gaps,footer{font-size:.88em}section,footer{break-inside:avoid}
footer{margin-top:24px;border-top:2px solid #315156}h2,h3{break-after:avoid}
@media(max-width:630px){table{font-size:.74em}td,th{padding:4px 2px}h1{font-size:2em}}
@page{size:auto;margin:13mm}@media print{
body,main{background:white;padding:0;margin:0;max-width:none;font-size:10pt;line-height:1.35}
header{padding:12px 0 8px}h2{margin-top:.65em}p{margin:.4em 0}footer{margin-top:16px}
.print{display:none}}
</style></head>
<body><main>
<header><b>THE THIRD EYE &nbsp; / &nbsp; RESEARCH LAB</b>
<h1>${escape(region)}</h1><strong>${example ? 'Synthetic demonstration' : 'User-supplied data · provenance unverified'}</strong>
<p>${months[0].ym} to ${months.at(-1)!.ym} UTC · ${rows} sensor-day rows · ${footprint} declared footprint cells</p>
<p><b>Paired raw-rate comparisons</b> · ${paired} of ${months.length} months eligible · ${months.length - paired} withheld</p>
<p class="print">Use your browser’s Print command and choose Save as PDF.</p></header>
<h2>Scope and method</h2>
<p>${MODEL_NOTE}</p>
<p>For each sensor and UTC calendar month, rate = 1,000 × sum(D) / sum(O), in ${RATE_UNIT}. D counts detected fire cells, O counts usable land cells, and P counts processed land cells. These detections cannot establish individual wildfire counts or burned area.</p>
<p>Pair only when both sensors report every date, P equals the declared footprint each day and both monthly O totals are positive. Sensor totals and rates on incomplete months describe available records only. The two sensors may observe different cells even on complete dates.</p>
<h2>Monthly coverage ledger</h2>
<p>Dates below are UTC day numbers. Missing rows remain absent. A dash means unavailable. Zero detections with usable observations give a zero rate. Cloud and missing data can bias the sample.</p>
${ledger}
<footer><h2>Reproduce this report</h2>
<p><b>${METHOD}</b> · Input SHA-256<br><code>${escape(sha256)}</code></p>
<p>Keep the original CSV separately. Compare its SHA-256 fingerprint byte for byte, then open Research Lab → Expert → Analyze CSV and load it again. The fingerprint identifies file contents, without verifying their origin.</p>
<p><code>${CSV_HEADER}</code></p>
<p>Use UTF-8, one region and one row per UTC day per product, MYD14A1.061 (Aqua) or VNP14A1.002 (Suomi NPP), in cell-days. Check 0 ≤ D ≤ O ≤ P ≤ footprint. Rebuild every calendar month from the first supplied month through the last. Divide only after summing, then round displayed rates to six decimal places.</p>
</footer></main></body></html>`
}
