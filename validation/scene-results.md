# Pasli validation — optical scene model

_Generated 2026-12-19T08:45:43.381Z by `validation/scene.mjs` — re-run with `cd web && npm run analyse:scene`._

> **What this is.** A simulated camera view, not a recording of a person: a textured blanket whose chest region shifts by a fraction of a pixel per breath, per-pixel sensor noise, 8-bit quantisation and whole-frame light flicker, reduced to per-cell motion exactly as the phone does and run through the in-app counter (`web/src/counter/dsp.ts`) with the shipped thresholds. It is harder and more honest than the first tier (`results.md`), which writes the breathing signal straight into the cells. It still does not replace recordings of real people.

## Paced breathing (20, 30, 40, 50, 60 per minute × 5 seeds per condition)

| Condition | Runs | Accepted | Refused | Mean abs error (accepted) | Within ±2 | Worst accepted error | Refusal reasons |
|---|---:|---:|---:|---:|---:|---:|---|
| Bright room, uncovered chest (2 px) | 25 | 25 | 0% | 0.00 | 100% | 0 | — |
| Bright room, light blanket (0.5 px) | 25 | 25 | 0% | 0.00 | 100% | 0 | — |
| Bright room, thick razai (0.15 px) | 25 | 24 | 4% | 0.00 | 100% | 0 | no_clear_breathing ×1 |
| Dim room, light blanket (0.5 px, noisy sensor) | 25 | 7 | 72% | 0.14 | 100% | 1 | methods_disagree ×5, no_clear_breathing ×13 |
| Dim room, thick razai (0.15 px, noisy sensor) | 25 | 0 | 100% | — | — | — | no_clear_breathing ×25 |
| Irregular breathing, rate wanders 15% | 25 | 25 | 0% | 0.44 | 100% | 1 | — |
| Light blanket + 2% light flicker at 0.4 Hz | 25 | 25 | 0% | 0.00 | 100% | 0 | — |
| Thick razai + 5% light flicker at 0.7 Hz | 25 | 24 | 4% | 0.00 | 100% | 0 | no_clear_breathing ×1 |
| **All paced runs** | **200** | **155** | **23%** | **0.08** | **100%** | **1** | |

Errors are over accepted readings only. A refused run shows the parent a reason and never a number.

## Nothing to count — every run must be refused

| Condition | Runs | Refused | Falsely accepted | Reasons |
|---|---:|---:|---:|---|
| No breathing, 2% flicker at 0.4 Hz (would read 24/min) | 10 | 10 | 0 | no_clear_breathing ×8, methods_disagree ×2 |
| No breathing, 5% flicker at 0.7 Hz (would read 42/min) | 10 | 10 | 0 | no_clear_breathing ×10 |
| No breathing, 10% flicker at 1.1 Hz, dim | 10 | 10 | 0 | no_clear_breathing ×10 |
| No breathing, sensor noise only | 10 | 10 | 0 | no_clear_breathing ×9, methods_disagree ×1 |
| No breathing, sensor noise only, dim | 10 | 10 | 0 | no_clear_breathing ×9, methods_disagree ×1 |

**False acceptances: 0.**

## What this shows, and what it does not

- **Light flicker is rejected.** Each cell tracks how far its texture has shifted, and solves for brightness gain and offset in the same fit, so auto-exposure hunting or a flickering bulb is absorbed there and is not counted as breaths. An early build that averaged cell brightness reported the flicker rate (24 and 42 per minute) with no breathing present.
- **It degrades by refusing.** As motion shrinks under a thick razai or the sensor gets noisy, the share of refusals rises while accepted readings stay close to the reference. The parent is then offered the tap counter.
- **Limits.** The scene model has no rolling-shutter banding, no compression artefacts, no blanket folds that crease, and no child who stirs. Only recordings of real people can settle those; the in-app validation recorder (`#/validate`) exists for that.
