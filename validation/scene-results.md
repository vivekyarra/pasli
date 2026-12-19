# Pasli validation — optical scene model

_Generated 2026-12-19T06:48:17.353Z by `validation/scene.mjs` — re-run with `cd web && npm run analyse:scene`._

> **What this is.** A simulated camera view, not a recording of a person: a textured blanket whose chest region shifts by a fraction of a pixel per breath, per-pixel sensor noise, 8-bit quantisation and whole-frame light flicker, reduced to cell means exactly as the phone does and run through the in-app counter (`web/src/counter/dsp.ts`) with the shipped thresholds. It is harder and more honest than the first tier (`results.md`), which writes the breathing signal straight into the cells. It still does not replace recordings of real people.

## Paced breathing (20, 30, 40, 50, 60 per minute × 5 seeds per condition)

| Condition | Runs | Accepted | Refused | Mean abs error (accepted) | Within ±2 | Worst accepted error | Refusal reasons |
|---|---:|---:|---:|---:|---:|---:|---|
| Bright room, uncovered chest (2 px) | 25 | 25 | 0% | 0.00 | 100% | 0 | — |
| Bright room, light blanket (0.5 px) | 25 | 25 | 0% | 0.00 | 100% | 0 | — |
| Bright room, thick razai (0.15 px) | 25 | 19 | 24% | 0.00 | 100% | 0 | no_clear_breathing ×4, methods_disagree ×2 |
| Dim room, light blanket (0.5 px, noisy sensor) | 25 | 8 | 68% | 0.50 | 100% | 1 | no_clear_breathing ×16, methods_disagree ×1 |
| Dim room, thick razai (0.15 px, noisy sensor) | 25 | 1 | 96% | 6.00 | 0% | 6 | no_clear_breathing ×24 |
| Irregular breathing, rate wanders 15% | 25 | 15 | 40% | 0.13 | 100% | 2 | methods_disagree ×8, no_clear_breathing ×2 |
| Light blanket + 2% light flicker at 0.4 Hz | 25 | 25 | 0% | 0.00 | 100% | 0 | — |
| Thick razai + 5% light flicker at 0.7 Hz | 25 | 19 | 24% | 0.11 | 100% | 1 | no_clear_breathing ×4, methods_disagree ×2 |
| **All paced runs** | **200** | **137** | **32%** | **0.10** | **99%** | **6** | |

Errors are over accepted readings only. A refused run shows the parent a reason and never a number.

## Nothing to count — every run must be refused

| Condition | Runs | Refused | Falsely accepted | Reasons |
|---|---:|---:|---:|---|
| No breathing, 2% flicker at 0.4 Hz (would read 24/min) | 10 | 10 | 0 | no_clear_breathing ×10 |
| No breathing, 5% flicker at 0.7 Hz (would read 42/min) | 10 | 10 | 0 | no_clear_breathing ×10 |
| No breathing, 10% flicker at 1.1 Hz, dim | 10 | 10 | 0 | no_clear_breathing ×9, methods_disagree ×1 |
| No breathing, sensor noise only | 10 | 10 | 0 | no_clear_breathing ×10 |
| No breathing, sensor noise only, dim | 10 | 10 | 0 | no_clear_breathing ×10 |

**False acceptances: 0.**

## What this shows, and what it does not

- **Light flicker is rejected.** Before each cell is filtered it is divided by that frame's mean brightness, so auto-exposure hunting or a flickering bulb, which change the whole frame together, are not counted as breaths. An earlier build without this step reported the flicker rate (24 and 42 per minute) with no breathing present.
- **It degrades by refusing.** As motion shrinks under a thick razai or the sensor gets noisy, the share of refusals rises while accepted readings stay close to the reference. The parent is then offered the tap counter.
- **Limits.** The scene model has no rolling-shutter banding, no compression artefacts, no blanket folds that crease, and no child who stirs. Banding that differs from row to row would not be removed by whole-frame normalisation. Only recordings of real people can settle those; the in-app validation recorder (`#/validate`) exists for that.
