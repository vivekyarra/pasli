# Recordings — not collected in this build

This folder is where consented **adult** paced-breathing test clips go. It is empty on
purpose: no infant, child or sick-patient video was recorded, requested or used for this
build, and no public infant-video dataset (such as AIR-125) was obtained or licence-checked.

## Current validation status

The numbers in `../results.md` and `../chart.svg` come from **synthetic paced-breathing
captures** run through the real in-app DSP and quality gate — not from recordings. The
notebook `../analyse.ipynb` reproduces them and states this limit up front.

## Protocol for the next step (adults only, with consent)

1. **Who:** healthy adult volunteers, each giving written consent for their video to be used
   only for this validation. No children, no patients.
2. **Setup:** volunteer lies under a blanket (or a thick razai) in a bright room, in a dim room
   with a torch, and under the thick razai. The phone is propped ~30 cm away, exactly as the
   app instructs.
3. **Pacing:** a metronome at 20, 30, 40, 50 and 60 breaths/min. Five 30-second clips at each
   rate in each condition (75 clips). The on-screen metronome rate is the reference, and a
   second person counts by hand to cross-check it.
4. **Deliberate failures:** for each of phone shaken, lens covered, volunteer rolls over and
   no-breathing/noise-only, record 5 clips (20 clips). Every one must be refused by the app.
5. **Handling:** clips stay on the test laptop, are never committed to the repo, and are
   deleted after the error tables are produced.
6. **Store here:** put clips in `validation/recordings/<condition>/<rate>-<rep>.webm` and add a
   row per clip to `manifest.csv` (id, condition, reference bpm, hand-check bpm, consent,
   seed/notes). If the capture format differs from the browser's 192-cell grid, convert or
   re-capture through the app's own 30-second capture screen so the same DSP path is tested.

Only after these clips exist should the README claim validation on adults and recorded video.
Real use on children still needs a clinical study with ethics approval.
