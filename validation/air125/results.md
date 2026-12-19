# Pasli on real infant video — AIR-125 (full frame)

_Generated 2026-12-19T08:47:29.858Z by `validation/air125/score.mjs`._

> **Data.** AIR-125 (Manne et al., 2023; distributed with AIR-400, Song et al., WACV 2026, https://github.com/michaelwwan/air-400): videos of sleeping infants from baby monitors, with each breath marked by human annotators. 5 subjects with local video files, 99 videos, 124 thirty-second windows. Reference rates span 20–59 breaths per minute. No video from the dataset is stored in this repository.
>
> **Method.** Each video is reduced to 160×120 grayscale at 15 frames per second and cut into 30-second windows. Every window runs through the counter exactly as shipped (`motion.ts`, `dsp.ts`, `config/quality.json`). The reference for a window is the annotators' breath marks inside it.
>
> **What this data changed.** The first run on these videos was not clean: on three subjects the counter confidently reported about 19 breaths per minute whatever the true rate. Those monitor streams refresh the picture only a few times a second and repeat it in between, and the counter was reading the refresh pattern. A stale-frame check was added because of this (it drops repeated frames and refuses when fewer than 5 real frames per second remain). So that one rule was designed after seeing this data and the table below is not a blind test of it. No threshold was fitted to the reference rates.

| Subject | Windows | Accepted | Refused | Mean abs error | Within ±2 | Within ±5 | Worst error |
|---|---:|---:|---:|---:|---:|---:|---:|
| S01 | 32 | 3 | 91% | 0.6 | 100% | 100% | 0.8 |
| S02 | 20 | 0 | 100% | — | — | — | — |
| S03 | 19 | 0 | 100% | — | — | — | — |
| S04 | 25 | 0 | 100% | — | — | — | — |
| S05 | 28 | 25 | 11% | 0.6 | 100% | 100% | 2.0 |
| **All** | 124 | 28 | 77% | 0.6 | 100% | 100% | 2.0 |

Errors are over accepted windows, in breaths per minute. Refusal reasons: methods_disagree ×2, low_frame_rate ×93, no_clear_breathing ×1.

## Reading the table

- **Every number it gave was close.** 28 windows got a count; the worst was 2.0 from the annotators and 100% were within 2.
- **Most of what it refused was unusable video, and it said so.** 93 of 124 windows were refused as `low_frame_rate`. Of the 31 windows with a usable frame rate, it counted 28 and refused 3.
- **This is a small sample.** The accepted windows come from 2 infants, almost all from one. These are overhead baby-monitor videos of sleeping infants, not a phone propped 30 cm from a blanket, and none of the infants is known to be ill. It is evidence that the method works on real infants, not a clinical validation.
