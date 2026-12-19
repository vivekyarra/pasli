#!/usr/bin/env node
/**
 * Pasli validation harness.
 *
 * Runs the real in-app DSP and quality gate (web/src/counter/dsp.ts) on
 * deterministic synthetic paced-breathing captures:
 *
 *   5 rates (20, 30, 40, 50, 60 bpm)
 *   x 3 conditions (bright room, dim room, thick razai)
 *   x 5 repetitions = 75 runs
 *
 *   + deliberate-failure runs (phone shaken, lens covered, rollover, no breathing)
 *
 * It writes validation/results.md, validation/results.json and validation/chart.svg.
 *
 * IMPORTANT: these are *synthetic* signals from web/src/counter/synthetic.ts,
 * not recordings from infants or sick children. See validation/recordings/README.md.
 *
 * Run:  cd web && npm run analyse      (or: npx tsx ../validation/analyse.mjs)
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyzeCapture, thresholdsFromConfig } from '../web/src/counter/dsp.ts';
import { generateSyntheticCapture } from '../web/src/counter/synthetic.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');

const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'config/quality.json'), 'utf8'));
const th = thresholdsFromConfig(cfg);

const RATES = [20, 30, 40, 50, 60];
const CONDITIONS = [
  { id: 'bright', label: 'Bright room' },
  { id: 'dim', label: 'Dim room' },
  { id: 'razai', label: 'Thick razai' },
];
const REPS = 5;

const FAILURES = [
  { id: 'shake', label: 'Phone shaken (accelerometer)', rate: 40 },
  { id: 'cover', label: 'Lens covered', rate: 40 },
  { id: 'rollover', label: 'Volunteer rolls over', rate: 40 },
  { id: 'apnea', label: 'No breathing pattern (apnoea / noise only)', rate: 0 },
];

function mean(xs) {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
}
function std(xs) {
  if (xs.length < 2) return null;
  const m = mean(xs);
  return Math.sqrt(xs.reduce((a, b) => a + (b - m) * (b - m), 0) / (xs.length - 1));
}
function pct(n, d) {
  return d > 0 ? (100 * n) / d : 0;
}
function fmt(x, digits = 2) {
  return x === null || x === undefined || Number.isNaN(x) ? '—' : Number(x).toFixed(digits);
}

// ---------------------------------------------------------------------------
// 1. Paced-breathing runs
// ---------------------------------------------------------------------------
const runs = [];
let seedCounter = 100;

for (const cond of CONDITIONS) {
  for (const rate of RATES) {
    for (let rep = 0; rep < REPS; rep++) {
      const seed = seedCounter++;
      const capture = generateSyntheticCapture({ rateBpm: rate, condition: cond.id, seconds: 30, seed });
      const t0 = performance.now();
      const res = analyzeCapture(capture, th);
      const ms = performance.now() - t0;
      runs.push({
        condition: cond.id,
        conditionLabel: cond.label,
        referenceBpm: rate,
        rep: rep + 1,
        seed,
        accepted: res.status === 'ok',
        measuredBpm: res.status === 'ok' ? res.rate : null,
        errorBpm: res.status === 'ok' && res.rate !== null ? res.rate - rate : null,
        reason: res.status === 'refused' ? res.reason : null,
        confidence: res.confidence,
        methodDiff: res.methodDiff,
        bandConcentration: res.bandConcentration,
        phaseCoherence: res.phaseCoherence,
        freqRate: res.freqRate,
        timeRate: res.timeRate,
        analyzeMs: +ms.toFixed(2),
      });
    }
  }
}

// ---------------------------------------------------------------------------
// 2. Deliberate-failure runs
// ---------------------------------------------------------------------------
const failureRuns = [];
for (const f of FAILURES) {
  for (let rep = 0; rep < REPS; rep++) {
    const seed = seedCounter++;
    const capture = generateSyntheticCapture({
      rateBpm: f.rate || 20,
      condition: f.id,
      seconds: 30,
      seed,
    });
    const res = analyzeCapture(capture, th);
    failureRuns.push({
      condition: f.id,
      conditionLabel: f.label,
      rep: rep + 1,
      seed,
      refused: res.status === 'refused',
      reason: res.status === 'refused' ? res.reason : null,
      measuredBpm: res.status === 'ok' ? res.rate : null,
      confidence: res.confidence,
    });
  }
}

// ---------------------------------------------------------------------------
// 3. Summaries
// ---------------------------------------------------------------------------
function summarise(rows) {
  const accepted = rows.filter((r) => r.accepted);
  const refused = rows.filter((r) => !r.accepted);
  const absErr = accepted.map((r) => Math.abs(r.errorBpm));
  const errs = accepted.map((r) => r.errorBpm);
  const reasonCounts = {};
  for (const r of refused) reasonCounts[r.reason] = (reasonCounts[r.reason] || 0) + 1;
  return {
    n: rows.length,
    accepted: accepted.length,
    refused: refused.length,
    refusalRate: pct(refused.length, rows.length),
    mae: mean(absErr),
    rmse: errs.length ? Math.sqrt(mean(errs.map((e) => e * e))) : null,
    bias: mean(errs),
    sdError: std(errs),
    maxAbsError: absErr.length ? Math.max(...absErr) : null,
    within2: accepted.length ? pct(absErr.filter((e) => e <= 2).length, accepted.length) : 0,
    within5: accepted.length ? pct(absErr.filter((e) => e <= 5).length, accepted.length) : 0,
    over5: absErr.filter((e) => e > 5).length,
    meanConfidence: mean(accepted.map((r) => r.confidence)),
    reasonCounts,
  };
}

const conditionSummaries = CONDITIONS.map((c) => ({
  ...c,
  ...summarise(runs.filter((r) => r.condition === c.id)),
}));

const rateSummaries = [];
for (const cond of CONDITIONS) {
  for (const rate of RATES) {
    const rows = runs.filter((r) => r.condition === cond.id && r.referenceBpm === rate);
    rateSummaries.push({ condition: cond.id, conditionLabel: cond.label, rate, ...summarise(rows) });
  }
}

const failureSummaries = FAILURES.map((f) => {
  const rows = failureRuns.filter((r) => r.condition === f.id);
  const refused = rows.filter((r) => r.refused);
  const reasonCounts = {};
  for (const r of refused) reasonCounts[r.reason] = (reasonCounts[r.reason] || 0) + 1;
  return {
    ...f,
    n: rows.length,
    refused: refused.length,
    refusalRate: pct(refused.length, rows.length),
    accepted: rows.length - refused.length,
    measured: rows.filter((r) => !r.refused).map((r) => r.measuredBpm),
    reasonCounts,
  };
});

const overall = summarise(runs);
const totalAnalyzeMs = runs.reduce((a, r) => a + r.analyzeMs, 0);
const meanAnalyzeMs = totalAnalyzeMs / runs.length;

// Targets from the spec (section 10.4).
const targets = {
  mae: { label: 'Mean absolute error ≤ 2 bpm', pass: conditionSummaries.every((c) => c.mae !== null && c.mae <= 2) },
  maxError: { label: 'No accepted reading more than 5 bpm from reference', pass: runs.every((r) => !r.accepted || Math.abs(r.errorBpm) <= 5) },
  dimRefusal: {
    label: 'Refusal rate under 25% in the dim-room condition',
    pass: (conditionSummaries.find((c) => c.id === 'dim')?.refusalRate ?? 100) < 25,
  },
  failures: { label: 'All deliberate-failure runs refused', pass: failureRuns.every((r) => r.refused) },
};
const allTargetsPass = Object.values(targets).every((t) => t.pass);

// ---------------------------------------------------------------------------
// 4. Chart (SVG): measured vs reference, one panel per condition
// ---------------------------------------------------------------------------
function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
function buildChart() {
  const W = 980;
  const H = 400;
  const padL = 62;
  const padR = 24;
  const padT = 58;
  const padB = 56;
  const gap = 26;
  const panelW = (W - padL - padR - gap * (CONDITIONS.length - 1)) / CONDITIONS.length;
  const panelH = H - padT - padB;
  const xMin = 15;
  const xMax = 65;
  const yMin = 15;
  const yMax = 65;
  const colors = { bright: '#34d399', dim: '#fbbf24', razai: '#fb923c' };
  const sx = (p, v) => padL + p * (panelW + gap) + ((v - xMin) / (xMax - xMin)) * panelW;
  const sy = (v) => padT + panelH - ((v - yMin) / (yMax - yMin)) * panelH;

  let s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="Segoe UI, Helvetica, Arial, sans-serif" role="img" aria-label="Pasli validation: measured versus reference breathing rate by condition">`;
  s += `<rect width="${W}" height="${H}" rx="16" fill="#0b1220"/>`;
  s += `<text x="${padL}" y="26" fill="#e8eef8" font-size="17" font-weight="700">Measured vs reference breathing rate — synthetic paced-breathing runs</text>`;
  s += `<text x="${padL}" y="45" fill="#8fa1ba" font-size="11.5">5 rates × 3 conditions × 5 repetitions = 75 runs · dots = accepted readings, red × = refused · shaded band = ±2 bpm target</text>`;

  CONDITIONS.forEach((c, p) => {
    const x0 = padL + p * (panelW + gap);
    const sum = conditionSummaries[p];
    s += `<rect x="${x0}" y="${padT}" width="${panelW}" height="${panelH}" rx="10" fill="#111c31" stroke="#22314b"/>`;
    // ±2 bpm target band around y=x (clipped to panel box)
    let band = '';
    for (let v = xMin; v <= xMax; v += 1) {
      const lo = sy(Math.min(yMax, v + 2));
      const hi = sy(Math.max(yMin, v - 2));
      band += `${v === xMin ? 'M' : 'L'}${sx(p, v).toFixed(1)} ${lo.toFixed(1)} L${sx(p, v).toFixed(1)} ${hi.toFixed(1)} `;
    }
    // Instead polygon along x: band between y=x-2 and y=x+2
    let topPts = [];
    let botPts = [];
    for (let v = xMin; v <= xMax; v += 1) {
      topPts.push(`${sx(p, v).toFixed(1)},${sy(Math.min(yMax, v + 2)).toFixed(1)}`);
      botPts.push(`${sx(p, v).toFixed(1)},${sy(Math.max(yMin, v - 2)).toFixed(1)}`);
    }
    s += `<polygon points="${topPts.join(' ')} ${botPts.reverse().join(' ')}" fill="rgba(94,234,212,0.12)"/>`;
    // y = x reference line
    s += `<line x1="${sx(p, xMin)}" y1="${sy(xMin)}" x2="${sx(p, xMax)}" y2="${sy(yMax)}" stroke="#5eead4" stroke-opacity="0.55" stroke-width="1.5" stroke-dasharray="5 4"/>`;
    // Add title above each panel
    s += `<text x="${x0 + panelW / 2}" y="${padT - 12}" text-anchor="middle" fill="#e8eef8" font-size="13.5" font-weight="700">${esc(c.label)}</text>`;
    // Ticks
    for (const v of [20, 30, 40, 50, 60]) {
      s += `<line x1="${sx(p, v)}" y1="${padT + panelH}" x2="${sx(p, v)}" y2="${padT + panelH + 4}" stroke="#4b5d78"/>`;
      s += `<text x="${sx(p, v)}" y="${padT + panelH + 18}" text-anchor="middle" fill="#8fa1ba" font-size="10.5">${v}</text>`;
      s += `<line x1="${x0}" y1="${sy(v)}" x2="${x0 + 4}" y2="${sy(v)}" stroke="#4b5d78"/>`;
      if (p === 0) s += `<text x="${x0 - 10}" y="${sy(v) + 3.5}" text-anchor="end" fill="#8fa1ba" font-size="10.5">${v}</text>`;
    }
    s += `<text x="${x0 + panelW / 2}" y="${padT + panelH + 38}" text-anchor="middle" fill="#8fa1ba" font-size="11">Reference metronome rate (breaths/min)</text>`;
    if (p === 0) {
      s += `<text x="16" y="${padT + panelH / 2}" fill="#8fa1ba" font-size="11" transform="rotate(-90 16 ${padT + panelH / 2})" text-anchor="middle">Measured rate (breaths/min)</text>`;
    }

    // Data points
    for (const r of runs.filter((x) => x.condition === c.id && x.accepted)) {
      const jx = ((r.seed % 5) - 2) * 1.6; // tiny deterministic jitter so overlapping dots stay visible
      s += `<circle cx="${(sx(p, r.referenceBpm) + jx).toFixed(1)}" cy="${sy(r.measuredBpm).toFixed(1)}" r="3.6" fill="${colors[c.id]}" fill-opacity="0.88" stroke="#0b1220" stroke-width="0.8"><title>ref ${r.referenceBpm} → measured ${r.measuredBpm} (seed ${r.seed})</title></circle>`;
    }
    for (const r of runs.filter((x) => x.condition === c.id && !x.accepted)) {
      const jx = ((r.seed % 5) - 2) * 4;
      const cx = sx(p, r.referenceBpm) + jx;
      const cy = padT + panelH - 11;
      s += `<path d="M${(cx - 4).toFixed(1)} ${(cy - 4).toFixed(1)} l8 8 m0 -8 l-8 8" stroke="#f87171" stroke-width="2" stroke-linecap="round"><title>ref ${r.referenceBpm}: refused (${esc(r.reason)})</title></path>`;
    }
    // Panel footer stats
    s += `<text x="${x0 + 10}" y="${padT + 18}" fill="#cbd8ea" font-size="11">MAE ${fmt(sum.mae)} bpm · within ±2: ${fmt(sum.within2, 0)}% · refused: ${fmt(sum.refusalRate, 0)}%</text>`;
    s += `<text x="${x0 + panelW - 10}" y="${padT + 18}" text-anchor="end" fill="#8fa1ba" font-size="10.5">n=${sum.accepted}/${sum.n}</text>`;
  });

  s += `<text x="${padL}" y="${H - 10}" fill="#6f84a0" font-size="10.5">Synthetic paced-breathing model (adult-proxy signal, deterministic seeds). Not recordings from infants or sick children. Where the gate is unsure it refuses rather than guessing; red × marks refused runs.</text>`;
  s += `</svg>`;
  return s;
}
const chartSvg = buildChart();

// ---------------------------------------------------------------------------
// 5. Write outputs
// ---------------------------------------------------------------------------
const resultsJson = {
  generatedAt: new Date().toISOString(),
  engine: 'web/src/counter/dsp.ts analyzeCapture',
  configVersion: cfg.version,
  thresholds: th,
  syntheticModel: 'web/src/counter/synthetic.ts generateSyntheticCapture',
  disclaimer:
    'Synthetic paced-breathing signals only (adult-proxy model). Not recorded from infants, children or sick patients.',
  rates: RATES,
  conditions: CONDITIONS.map((c) => c.id),
  reps: REPS,
  overall,
  conditionSummaries,
  rateSummaries,
  targets,
  allTargetsPass,
  failureSummaries,
  failureRuns,
  runs,
  meanAnalyzeMs: +meanAnalyzeMs.toFixed(2),
};
fs.writeFileSync(path.join(HERE, 'results.json'), JSON.stringify(resultsJson, null, 2));
fs.writeFileSync(path.join(HERE, 'chart.svg'), chartSvg + '\n');

const reasonText = (counts) => {
  const entries = Object.entries(counts);
  return entries.length ? entries.map(([k, v]) => `${k} ×${v}`).join(', ') : '—';
};
const targetLine = (t) => `| ${t.label} | ${t.pass ? 'PASS' : 'FAIL'} |`;

let md = '';
md += `# Pasli validation results\n\n`;
md += `_Generated ${new Date().toISOString()} by \`validation/analyse.mjs\` — do not edit by hand; re-run \`cd web && npm run analyse\`._\n\n`;
md += `> **What this is.** These runs feed deterministic **synthetic paced-breathing captures** (the adult-proxy signal model in \`web/src/counter/synthetic.ts\`) through the exact in-app signal processing and quality gate (\`web/src/counter/dsp.ts\`, thresholds in \`config/quality.json\`). They are **not** recordings from infants, children or sick patients. No human or infant recordings were collected for this build. Real use needs a clinical study with ethics approval.\n>\n`;
md += `> **Why synthetic.** A synthetic metronome gives an exact reference rate, so error can be measured without a second human counter. The failure modes it does not cover (real blanket folds, lighting changes, a baby waking) are why the product refuses when unsure and why the app is a counter, not a diagnosis.\n\n`;
md += `## Method\n\n`;
md += `- **Rates:** ${RATES.join(', ')} breaths/min.\n`;
md += `- **Conditions:** bright room, dim room, thick razai (each simulated as its own amplitude, noise, drift and brightness profile; 30 s at 15 fps).\n`;
md += `- **Repetitions:** ${REPS} per rate × condition (distinct deterministic seeds) → ${runs.length} paced runs.\n`;
md += `- **Deliberate failures:** ${FAILURES.length} conditions × ${REPS} seeds (phone shaken, lens covered, rollover, no breathing / noise only) → ${failureRuns.length} runs.\n`;
md += `- **Engine:** \`analyzeCapture\` run in Node via tsx — the same file the browser Web Worker runs. Zero LLM calls anywhere.\n`;
md += `- **Per-run analysis time (Node 24, desktop):** mean ${meanAnalyzeMs.toFixed(1)} ms for 30 s of 15 fps capture at 192 cells.\n\n`;

md += `## Headline\n\n`;
md += `| Condition | Runs | Accepted | Refused (rate) | MAE (accepted) | Within ±2 | Within ±5 | Worst accepted error | Mean confidence |\n`;
md += `|---|---:|---:|---:|---:|---:|---:|---:|---:|\n`;
for (const c of conditionSummaries) {
  md += `| ${c.label} | ${c.n} | ${c.accepted} | ${c.refused} (${fmt(c.refusalRate, 0)}%) | ${fmt(c.mae)} | ${fmt(c.within2, 0)}% | ${fmt(c.within5, 0)}% | ${fmt(c.maxAbsError)} | ${fmt(c.meanConfidence)} |\n`;
}
md += `| **All** | **${overall.n}** | **${overall.accepted}** | **${overall.refused} (${fmt(overall.refusalRate, 0)}%)** | **${fmt(overall.mae)}** | **${fmt(overall.within2, 0)}%** | **${fmt(overall.within5, 0)}%** | **${fmt(overall.maxAbsError)}** | **${fmt(overall.meanConfidence)}** |\n\n`;
md += `MAE, bias and within-X are computed over **accepted** readings only; refused runs never produce a number and are never guessed. Refusal rate is refused ÷ all runs in that condition.\n\n`;

md += `## Targets (spec §10.4)\n\n`;
md += `| Target | Result |\n|---|---|\n`;
for (const t of Object.values(targets)) md += targetLine(t) + `\n`;
md += `\n**All targets met: ${allTargetsPass ? 'yes' : 'no'}** (on synthetic paced-breathing runs; see limits below).\n\n`;

md += `## By reference rate and condition\n\n`;
md += `| Condition | Reference (bpm) | Accepted / runs | MAE | Max abs error | Refusal rate | Refusal reasons |\n|---|---:|---:|---:|---:|---:|---|\n`;
for (const r of rateSummaries) {
  md += `| ${r.conditionLabel} | ${r.rate} | ${r.accepted}/${r.n} | ${fmt(r.mae)} | ${fmt(r.maxAbsError)} | ${fmt(r.refusalRate, 0)}% | ${reasonText(r.reasonCounts)} |\n`;
}
md += `\n`;

md += `## Deliberate failures — the gate must refuse\n\n`;
md += `| Failure | Runs | Refused | Refusal rate | Accepted (must be 0) | Reasons |\n|---|---:|---:|---:|---:|---|\n`;
for (const f of failureSummaries) {
  md += `| ${f.label} | ${f.n} | ${f.refused} | ${fmt(f.refusalRate, 0)}% | ${f.accepted}${f.accepted ? ` (${f.measured.join(', ')} bpm)` : ''} | ${reasonText(f.reasonCounts)} |\n`;
}
md += `\n`;

md += `## Chart\n\n`;
md += `![Measured vs reference breathing rate by condition](chart.svg)\n\n`;
md += `The chart is regenerated with the results (\`validation/chart.svg\`). Dots are accepted readings; red × marks refused runs; the shaded diagonal band is the ±2 bpm target.\n\n`;

md += `## What each refusal reason means\n\n`;
md += `| Reason | Gate | Threshold (\`config/quality.json\`) |\n|---|---|---|\n`;
md += `| \`phone_moved\` | accelerometer variance above threshold for more than 2 s in total | accelVarianceThreshold ${th.phoneMoved.accelVarianceThreshold}, window ${th.phoneMoved.windowSeconds}s, total ${th.phoneMoved.totalMovedSeconds}s |\n`;
md += `| \`too_dark\` | mean frame brightness below threshold | meanBrightnessMin ${th.tooDark.meanBrightnessMin} |\n`;
md += `| \`baby_moved\` | more than 20% of frames show a large whole-frame change | frameDiffThreshold ${th.babyMoved.frameDiffThreshold}, fractionMax ${th.babyMoved.fractionMax} |\n`;
md += `| \`no_clear_breathing\` | band concentration or cross-cell phase coherence too low | bandConcentrationMin ${th.noClearBreathing.bandConcentrationMin}, phaseCoherenceMin ${th.noClearBreathing.phaseCoherenceMin} |\n`;
md += `| \`methods_disagree\` | frequency-domain and time-domain rates differ by more than 4 bpm | maxBpm ${th.methodsDisagree.maxBpm} |\n`;
md += `| \`implausible\` | accepted rate outside the physiological window | minBpm ${th.implausible.minBpm}, maxBpm ${th.implausible.maxBpm} |\n\n`;

md += `## Limits (read this before quoting the numbers)\n\n`;
md += `- **Synthetic, not clinical.** All ${runs.length} paced runs and ${failureRuns.length} failure runs use a synthetic signal model. They show the DSP recovers known rates and refuses deliberate failures; they do **not** establish accuracy on real babies, real blankets or sick children.\n`;
md += `- **Near-zero error is expected here.** The generator drives a clean metronome-synchronised signal with noise, drift, lighting and motion artefacts layered on top, so the deterministic estimator recovers the known rate almost exactly. Perfect agreement on synthetic data is not evidence of clinical accuracy — the adult/recorded-clip protocol is what would test that.\n`;
md += `- **No infant video dataset was used.** The AIR-125 video set mentioned in the spec was not obtained or checked for licence in this build.\n`;
md += `- **Adults and recorded video only** is the intended next step: paced breathing by consented adult volunteers under a blanket, 5 recordings per rate per condition, cross-checked by a second human counter.\n`;
md += `- **It is a counter, not a diagnosis.** Every result screen says so. A green result means only that the breathing counted now is not fast for the age band.\n`;
md += `- **Hindi voice lines** were generated at build time and need review by a native speaker.\n`;

fs.writeFileSync(path.join(HERE, 'results.md'), md);

// Also copy the chart into docs/ for the README (best effort).
try {
  const docsDir = path.join(ROOT, 'docs');
  fs.mkdirSync(docsDir, { recursive: true });
  fs.copyFileSync(path.join(HERE, 'chart.svg'), path.join(docsDir, 'validation-chart.svg'));
} catch {
  /* docs copy is optional */
}

// Console summary
console.log('Pasli validation — synthetic paced-breathing runs');
for (const c of conditionSummaries) {
  console.log(
    `  ${c.label.padEnd(12)} accepted ${c.accepted}/${c.n}  refusal ${fmt(c.refusalRate, 0)}%  MAE ${fmt(c.mae)}  within±2 ${fmt(c.within2, 0)}%  worst ${fmt(c.maxAbsError)}`,
  );
}
for (const f of failureSummaries) {
  console.log(`  FAILURE ${f.id.padEnd(9)} refused ${f.refused}/${f.n} (${fmt(f.refusalRate, 0)}%)`);
}
console.log('Targets:', Object.entries(targets).map(([k, t]) => `${k}=${t.pass ? 'PASS' : 'FAIL'}`).join(' '));
console.log('Wrote validation/results.md, validation/results.json, validation/chart.svg, docs/validation-chart.svg');
