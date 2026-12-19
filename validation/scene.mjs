// Second validation tier: optical scene model (see web/src/counter/scene.ts).
// Run with: cd web && npm run analyse:scene
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { analyzeCapture, thresholdsFromConfig } from '../web/src/counter/dsp.ts';
import { generateSceneCapture } from '../web/src/counter/scene.ts';
import cfg from '../config/quality.json' with { type: 'json' };

const here = dirname(fileURLToPath(import.meta.url));
const th = thresholdsFromConfig(cfg);
const RATES = [20, 30, 40, 50, 60];
const SEEDS = 5;

const PACED = [
  ['Bright room, uncovered chest (2 px)', { ampPx: 2, noise: 3, contrast: 14, mean: 120 }],
  ['Bright room, light blanket (0.5 px)', { ampPx: 0.5, noise: 3, contrast: 14, mean: 120 }],
  ['Bright room, thick razai (0.15 px)', { ampPx: 0.15, noise: 3, contrast: 14, mean: 120 }],
  ['Dim room, light blanket (0.5 px, noisy sensor)', { ampPx: 0.5, noise: 8, contrast: 5, mean: 40 }],
  ['Dim room, thick razai (0.15 px, noisy sensor)', { ampPx: 0.15, noise: 8, contrast: 5, mean: 40 }],
  ['Irregular breathing, rate wanders 15%', { ampPx: 0.5, noise: 3, contrast: 14, mean: 120, irregular: 0.15 }],
  ['Light blanket + 2% light flicker at 0.4 Hz', { ampPx: 0.5, noise: 3, contrast: 14, mean: 120, flickerAmp: 0.02, flickerHz: 0.4 }],
  ['Thick razai + 5% light flicker at 0.7 Hz', { ampPx: 0.15, noise: 3, contrast: 14, mean: 120, flickerAmp: 0.05, flickerHz: 0.7 }],
];
const NONE = [
  ['No breathing, 2% flicker at 0.4 Hz (would read 24/min)', { ampPx: 0, noise: 3, contrast: 14, mean: 120, flickerAmp: 0.02, flickerHz: 0.4 }],
  ['No breathing, 5% flicker at 0.7 Hz (would read 42/min)', { ampPx: 0, noise: 3, contrast: 14, mean: 120, flickerAmp: 0.05, flickerHz: 0.7 }],
  ['No breathing, 10% flicker at 1.1 Hz, dim', { ampPx: 0, noise: 8, contrast: 5, mean: 40, flickerAmp: 0.1, flickerHz: 1.1 }],
  ['No breathing, sensor noise only', { ampPx: 0, noise: 3, contrast: 14, mean: 120 }],
  ['No breathing, sensor noise only, dim', { ampPx: 0, noise: 8, contrast: 5, mean: 40 }],
];

function tally(base, rates, seeds) {
  const errs = [];
  const reasons = {};
  let total = 0;
  for (const bpm of rates) {
    for (let s = 1; s <= seeds; s++) {
      total++;
      const r = analyzeCapture(generateSceneCapture({ ...base, rateBpm: bpm, seed: bpm * 100 + s }), th);
      if (r.status === 'ok') errs.push(Math.abs(r.rate - bpm));
      else reasons[r.reason] = (reasons[r.reason] ?? 0) + 1;
    }
  }
  return { total, errs, reasons };
}
const pct = (a, b) => (b ? `${Math.round((100 * a) / b)}%` : '—');
const fmtReasons = (r) => Object.entries(r).map(([k, v]) => `${k} ×${v}`).join(', ') || '—';

let md = `# Pasli validation — optical scene model\n\n_Generated ${new Date().toISOString()} by \`validation/scene.mjs\` — re-run with \`cd web && npm run analyse:scene\`._\n\n`;
md += `> **What this is.** A simulated camera view, not a recording of a person: a textured blanket whose chest region shifts by a fraction of a pixel per breath, per-pixel sensor noise, 8-bit quantisation and whole-frame light flicker, reduced to cell means exactly as the phone does and run through the in-app counter (\`web/src/counter/dsp.ts\`) with the shipped thresholds. It is harder and more honest than the first tier (\`results.md\`), which writes the breathing signal straight into the cells. It still does not replace recordings of real people.\n\n`;
md += `## Paced breathing (${RATES.join(', ')} per minute × ${SEEDS} seeds per condition)\n\n| Condition | Runs | Accepted | Refused | Mean abs error (accepted) | Within ±2 | Worst accepted error | Refusal reasons |\n|---|---:|---:|---:|---:|---:|---:|---|\n`;
const all = { total: 0, errs: [] };
for (const [label, base] of PACED) {
  const t = tally(base, RATES, SEEDS);
  all.total += t.total;
  all.errs.push(...t.errs);
  const mae = t.errs.length ? (t.errs.reduce((a, b) => a + b, 0) / t.errs.length).toFixed(2) : '—';
  md += `| ${label} | ${t.total} | ${t.errs.length} | ${pct(t.total - t.errs.length, t.total)} | ${mae} | ${pct(t.errs.filter((e) => e <= 2).length, t.errs.length)} | ${t.errs.length ? Math.max(...t.errs) : '—'} | ${fmtReasons(t.reasons)} |\n`;
  console.log(label, t.errs.length, '/', t.total);
}
const maeAll = (all.errs.reduce((a, b) => a + b, 0) / Math.max(1, all.errs.length)).toFixed(2);
md += `| **All paced runs** | **${all.total}** | **${all.errs.length}** | **${pct(all.total - all.errs.length, all.total)}** | **${maeAll}** | **${pct(all.errs.filter((e) => e <= 2).length, all.errs.length)}** | **${Math.max(...all.errs)}** | |\n\n`;
md += `Errors are over accepted readings only. A refused run shows the parent a reason and never a number.\n\n`;
md += `## Nothing to count — every run must be refused\n\n| Condition | Runs | Refused | Falsely accepted | Reasons |\n|---|---:|---:|---:|---|\n`;
let falseAccepts = 0;
for (const [label, base] of NONE) {
  const t = tally(base, [0], 10);
  falseAccepts += t.errs.length;
  md += `| ${label} | ${t.total} | ${t.total - t.errs.length} | ${t.errs.length} | ${fmtReasons(t.reasons)} |\n`;
  console.log(label, 'false accepts', t.errs.length);
}
md += `\n**False acceptances: ${falseAccepts}.**\n\n`;
md += `## What this shows, and what it does not\n\n- **Light flicker is rejected.** Before each cell is filtered it is divided by that frame's mean brightness, so auto-exposure hunting or a flickering bulb, which change the whole frame together, are not counted as breaths. An earlier build without this step reported the flicker rate (24 and 42 per minute) with no breathing present.\n- **It degrades by refusing.** As motion shrinks under a thick razai or the sensor gets noisy, the share of refusals rises while accepted readings stay close to the reference. The parent is then offered the tap counter.\n- **Limits.** The scene model has no rolling-shutter banding, no compression artefacts, no blanket folds that crease, and no child who stirs. Banding that differs from row to row would not be removed by whole-frame normalisation. Only recordings of real people can settle those; the in-app validation recorder (\`#/validate\`) exists for that.\n`;
writeFileSync(join(here, 'scene-results.md'), md);
console.log('wrote validation/scene-results.md; false accepts', falseAccepts);
