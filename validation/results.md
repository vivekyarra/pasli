# Pasli validation results

_Generated 2026-12-19T06:55:44.760Z by `validation/analyse.mjs` — do not edit by hand; re-run `cd web && npm run analyse`._

> **What this is.** These runs feed deterministic **synthetic paced-breathing captures** (the adult-proxy signal model in `web/src/counter/synthetic.ts`) through the exact in-app signal processing and quality gate (`web/src/counter/dsp.ts`, thresholds in `config/quality.json`). They are **not** recordings from infants, children or sick patients. No human or infant recordings were collected for this build. Real use needs a clinical study with ethics approval.
>
> **Why synthetic.** A synthetic metronome gives an exact reference rate, so error can be measured without a second human counter. The failure modes it does not cover (real blanket folds, lighting changes, a baby waking) are why the product refuses when unsure and why the app is a counter, not a diagnosis.

## Method

- **Rates:** 20, 30, 40, 50, 60 breaths/min.
- **Conditions:** bright room, dim room, thick razai (each simulated as its own amplitude, noise, drift and brightness profile; 30 s at 15 fps).
- **Repetitions:** 5 per rate × condition (distinct deterministic seeds) → 75 paced runs.
- **Deliberate failures:** 4 conditions × 5 seeds (phone shaken, lens covered, rollover, no breathing / noise only) → 20 runs.
- **Engine:** `analyzeCapture` run in Node via tsx — the same file the browser Web Worker runs. Zero LLM calls anywhere.
- **Per-run analysis time (Node 24, desktop):** mean 29.8 ms for 30 s of 15 fps capture at 192 cells.

## Headline

| Condition | Runs | Accepted | Refused (rate) | MAE (accepted) | Within ±2 | Within ±5 | Worst accepted error | Mean confidence |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Bright room | 25 | 25 | 0 (0%) | 0.00 | 100% | 100% | 0.00 | 1.00 |
| Dim room | 25 | 25 | 0 (0%) | 0.00 | 100% | 100% | 0.00 | 1.00 |
| Thick razai | 25 | 25 | 0 (0%) | 0.00 | 100% | 100% | 0.00 | 1.00 |
| **All** | **75** | **75** | **0 (0%)** | **0.00** | **100%** | **100%** | **0.00** | **1.00** |

MAE, bias and within-X are computed over **accepted** readings only; refused runs never produce a number and are never guessed. Refusal rate is refused ÷ all runs in that condition.

## Targets (spec §10.4)

| Target | Result |
|---|---|
| Mean absolute error ≤ 2 bpm | PASS |
| No accepted reading more than 5 bpm from reference | PASS |
| Refusal rate under 25% in the dim-room condition | PASS |
| All deliberate-failure runs refused | PASS |

**All targets met: yes** (on synthetic paced-breathing runs; see limits below).

## By reference rate and condition

| Condition | Reference (bpm) | Accepted / runs | MAE | Max abs error | Refusal rate | Refusal reasons |
|---|---:|---:|---:|---:|---:|---|
| Bright room | 20 | 5/5 | 0.00 | 0.00 | 0% | — |
| Bright room | 30 | 5/5 | 0.00 | 0.00 | 0% | — |
| Bright room | 40 | 5/5 | 0.00 | 0.00 | 0% | — |
| Bright room | 50 | 5/5 | 0.00 | 0.00 | 0% | — |
| Bright room | 60 | 5/5 | 0.00 | 0.00 | 0% | — |
| Dim room | 20 | 5/5 | 0.00 | 0.00 | 0% | — |
| Dim room | 30 | 5/5 | 0.00 | 0.00 | 0% | — |
| Dim room | 40 | 5/5 | 0.00 | 0.00 | 0% | — |
| Dim room | 50 | 5/5 | 0.00 | 0.00 | 0% | — |
| Dim room | 60 | 5/5 | 0.00 | 0.00 | 0% | — |
| Thick razai | 20 | 5/5 | 0.00 | 0.00 | 0% | — |
| Thick razai | 30 | 5/5 | 0.00 | 0.00 | 0% | — |
| Thick razai | 40 | 5/5 | 0.00 | 0.00 | 0% | — |
| Thick razai | 50 | 5/5 | 0.00 | 0.00 | 0% | — |
| Thick razai | 60 | 5/5 | 0.00 | 0.00 | 0% | — |

## Deliberate failures — the gate must refuse

| Failure | Runs | Refused | Refusal rate | Accepted (must be 0) | Reasons |
|---|---:|---:|---:|---:|---|
| Phone shaken (accelerometer) | 5 | 5 | 100% | 0 | phone_moved ×5 |
| Lens covered | 5 | 5 | 100% | 0 | too_dark ×5 |
| Volunteer rolls over | 5 | 5 | 100% | 0 | baby_moved ×5 |
| No breathing pattern (apnoea / noise only) | 5 | 5 | 100% | 0 | no_clear_breathing ×5 |

## Chart

![Measured vs reference breathing rate by condition](chart.svg)

The chart is regenerated with the results (`validation/chart.svg`). Dots are accepted readings; red × marks refused runs; the shaded diagonal band is the ±2 bpm target.

## What each refusal reason means

| Reason | Gate | Threshold (`config/quality.json`) |
|---|---|---|
| `phone_moved` | accelerometer variance above threshold for more than 2 s in total | accelVarianceThreshold 1.5, window 0.5s, total 2s |
| `too_dark` | mean frame brightness below threshold | meanBrightnessMin 22 |
| `baby_moved` | more than 20% of frames show a large whole-frame change | frameDiffThreshold 9, fractionMax 0.2 |
| `no_clear_breathing` | band concentration or cross-cell phase coherence too low | bandConcentrationMin 0.35, phaseCoherenceMin 0.6 |
| `methods_disagree` | frequency-domain and time-domain rates differ by more than 4 bpm | maxBpm 4 |
| `implausible` | accepted rate outside the physiological window | minBpm 15, maxBpm 95 |

## Limits (read this before quoting the numbers)

- **Synthetic, not clinical.** All 75 paced runs and 20 failure runs use a synthetic signal model. They show the DSP recovers known rates and refuses deliberate failures; they do **not** establish accuracy on real babies, real blankets or sick children.
- **Near-zero error is expected here.** The generator drives a clean metronome-synchronised signal with noise, drift, lighting and motion artefacts layered on top, so the deterministic estimator recovers the known rate almost exactly. Perfect agreement on synthetic data is not evidence of clinical accuracy — the adult/recorded-clip protocol is what would test that.
- **No infant video dataset was used.** The AIR-125 video set mentioned in the spec was not obtained or checked for licence in this build.
- **Adults and recorded video only** is the intended next step: paced breathing by consented adult volunteers under a blanket, 5 recordings per rate per condition, cross-checked by a second human counter.
- **It is a counter, not a diagnosis.** Every result screen says so. A green result means only that the breathing counted now is not fast for the age band.
- **Hindi voice lines** were generated at build time and need review by a native speaker.
