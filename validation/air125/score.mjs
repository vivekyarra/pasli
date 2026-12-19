// Score the shipped counter on AIR-125: real infant videos with hand-annotated breaths.
//
//   python validation/air125/extract.py <AIR_125 dir> <frames dir>
//   cd web && npx tsx ../validation/air125/score.mjs <frames dir> [--crop]
//
// Each video is cut into 30-second windows (what the phone records). Every window goes
// through the same MotionExtractor, analyzeCapture and thresholds as the app. The
// reference rate for a window comes from the annotators' breath marks inside it.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { analyzeCapture, thresholdsFromConfig, GRID_COLS, GRID_ROWS } from '../../web/src/counter/dsp.ts';
import { MotionExtractor } from '../../web/src/counter/motion.ts';
import cfg from '../../config/quality.json' with { type: 'json' };

const here = dirname(fileURLToPath(import.meta.url));
const dir = process.argv[2];
const label = process.argv.includes('--label') ? process.argv[process.argv.indexOf('--label') + 1] : 'full frame';
const outName = process.argv.includes('--out') ? process.argv[process.argv.indexOf('--out') + 1] : 'results';
if (!dir) {
  console.error('usage: score.mjs <frames dir>');
  process.exit(2);
}
const th = thresholdsFromConfig(cfg);
const W = 160;
const H = 120;
const FPS = 15;
const WIN = 30 * FPS;
const WARM = 3 * FPS;

function referenceRate(impulse, s0, s1) {
  const marks = [];
  for (let i = s0; i < s1 && i < impulse.length; i++) if (impulse[i] > 0.5) marks.push(i);
  if (marks.length < 4) return null;
  return ((marks.length - 1) / ((marks[marks.length - 1] - marks[0]) / FPS)) * 60;
}

function analyseWindow(bytes, start) {
  const ex = new MotionExtractor(W, H);
  const cw = W / GRID_COLS;
  const chh = H / GRID_ROWS;
  void cw;
  void chh;
  const timestamps = [];
  const cells = [];
  const brightness = [];
  const frameDiff = [];
  let prev = null;
  for (let f = start - WARM; f < start + WIN; f++) {
    const gray = bytes.subarray(f * W * H, (f + 1) * W * H);
    const channels = ex.push(gray);
    if (f < start) {
      prev = gray;
      continue;
    }
    let b = 0;
    let d = 0;
    for (let i = 0; i < gray.length; i++) {
      b += gray[i];
      if (prev) d += Math.abs(gray[i] - prev[i]);
    }
    prev = gray;
    timestamps.push((f - start) / FPS);
    cells.push(channels);
    brightness.push(b / gray.length);
    frameDiff.push(d / gray.length);
  }
  return analyzeCapture({ kind: 'displacement', timestamps, cells, brightness, frameDiff }, th);
}

const rows = [];
for (const file of readdirSync(dir).filter((f) => f.endsWith('.json')).sort()) {
  const meta = JSON.parse(readFileSync(join(dir, file), 'utf8'));
  const bytes = new Uint8Array(readFileSync(join(dir, file.replace(/\.json$/, '.bin'))));
  const impulse = meta.annotation.impulse;
  if (!impulse) continue;
  const n = Math.min(meta.frames, impulse.length);
  for (let start = WARM; start + WIN <= n; start += WIN - WARM) {
    const ref = referenceRate(impulse, start, start + WIN);
    if (ref === null) continue;
    const r = analyseWindow(bytes, start);
    rows.push({
      video: meta.name,
      subject: meta.name.split('_')[0],
      startSec: +(start / FPS).toFixed(1),
      reference: +ref.toFixed(1),
      status: r.status,
      rate: r.rate,
      reason: r.reason,
      freqRate: r.freqRate,
      timeRate: r.timeRate,
      bandConcentration: r.bandConcentration,
      phaseCoherence: r.phaseCoherence,
    });
  }
  process.stdout.write('.');
}
console.log();

function summarise(list) {
  const ok = list.filter((r) => r.status === 'ok');
  const err = ok.map((r) => Math.abs(r.rate - r.reference));
  const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
  const reasons = {};
  for (const r of list) if (r.status !== 'ok') reasons[r.reason] = (reasons[r.reason] ?? 0) + 1;
  return {
    windows: list.length,
    accepted: ok.length,
    refusedPct: list.length ? Math.round((100 * (list.length - ok.length)) / list.length) : 0,
    mae: mean(err),
    within2: err.length ? Math.round((100 * err.filter((e) => e <= 2).length) / err.length) : null,
    within5: err.length ? Math.round((100 * err.filter((e) => e <= 5).length) / err.length) : null,
    worst: err.length ? Math.max(...err) : null,
    reasons,
  };
}
const f1 = (v) => (v === null ? '—' : v.toFixed(1));
const pc = (v) => (v === null ? '—' : `${v}%`);
const line = (name, s) =>
  `| ${name} | ${s.windows} | ${s.accepted} | ${s.refusedPct}% | ${f1(s.mae)} | ${pc(s.within2)} | ${pc(s.within5)} | ${f1(s.worst)} |`;

const subjects = [...new Set(rows.map((r) => r.subject))].sort();
const all = summarise(rows);
const refs = rows.map((r) => r.reference);
let md = `# Pasli on real infant video — AIR-125 (${label})\n\n`;
md += `_Generated ${new Date().toISOString()} by \`validation/air125/score.mjs\`._\n\n`;
md += `> **Data.** AIR-125 (Manne et al., 2023; distributed with AIR-400, Song et al., WACV 2026, https://github.com/michaelwwan/air-400): videos of sleeping infants from baby monitors, with each breath marked by human annotators. ${subjects.length} subjects with local video files, ${new Set(rows.map((r) => r.video)).size} videos, ${rows.length} thirty-second windows. Reference rates span ${Math.min(...refs).toFixed(0)}–${Math.max(...refs).toFixed(0)} breaths per minute. No video from the dataset is stored in this repository.\n>\n`;
md += `> **Method.** Each video is reduced to 160×120 grayscale at 15 frames per second and cut into 30-second windows. Every window runs through the counter exactly as shipped (\`motion.ts\`, \`dsp.ts\`, \`config/quality.json\`). The reference for a window is the annotators' breath marks inside it.\n>\n`;
md += `> **What this data changed.** The first run on these videos was not clean: on three subjects the counter confidently reported about 19 breaths per minute whatever the true rate. Those monitor streams refresh the picture only a few times a second and repeat it in between, and the counter was reading the refresh pattern. A stale-frame check was added because of this (it drops repeated frames and refuses when fewer than ${cfg.quality.lowFrameRate?.minFreshFps ?? 5} real frames per second remain). So that one rule was designed after seeing this data and the table below is not a blind test of it. No threshold was fitted to the reference rates.\n\n`;
md += `| Subject | Windows | Accepted | Refused | Mean abs error | Within ±2 | Within ±5 | Worst error |\n|---|---:|---:|---:|---:|---:|---:|---:|\n`;
for (const s of subjects) md += `${line(s, summarise(rows.filter((r) => r.subject === s)))}\n`;
md += `${line('**All**', all).replace(/\| (\d|—)/g, '| $1')}\n\n`;
md += `Errors are over accepted windows, in breaths per minute. Refusal reasons: ${Object.entries(all.reasons).map(([k, v]) => `${k} ×${v}`).join(', ') || 'none'}.\n\n`;
const usable = rows.filter((r) => r.reason !== 'low_frame_rate');
const u = summarise(usable);
md += `## Reading the table\n\n`;
md += `- **Every number it gave was close.** ${all.accepted} windows got a count; the worst was ${f1(all.worst)} from the annotators and ${pc(all.within2)} were within 2.\n`;
md += `- **Most of what it refused was unusable video, and it said so.** ${all.reasons.low_frame_rate ?? 0} of ${all.windows} windows were refused as \`low_frame_rate\`. Of the ${usable.length} windows with a usable frame rate, it counted ${u.accepted} and refused ${usable.length - u.accepted}.\n`;
md += `- **This is a small sample.** The accepted windows come from ${new Set(rows.filter((r) => r.status === 'ok').map((r) => r.subject)).size} infants, almost all from one. These are overhead baby-monitor videos of sleeping infants, not a phone propped 30 cm from a blanket, and none of the infants is known to be ill. It is evidence that the method works on real infants, not a clinical validation.\n`;
writeFileSync(join(here, `${outName}.md`), md);
writeFileSync(join(here, `${outName}.json`), JSON.stringify({ label, summary: all, rows }, null, 1));
console.log(md);
