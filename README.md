# Pasli — a contactless breath counter for winter coughs

**Winter Hacks 2026 (WeMakeDevs × AWS Builder Center) · Team winter-winners**

> Every winter cough raises the same question at 2 AM: is this an ordinary cold, or do we need to go now?
> Pasli props a phone beside a sleeping child, counts her breaths from the rise and fall of the blanket, says in Hindi whether that is fast for her age, and alerts the village ASHA worker if it is.

**Live app:** https://main.drcqn8u9jalgh.amplifyapp.com (open on a phone; the labelled demo signal works without a baby)

*"Pasli chalna"* (the ribs moving) is how mothers in North India describe the chest pulling in when a child struggles to breathe.

> [!IMPORTANT]
> **Pasli counts breaths. It does not diagnose illness. If you are worried, go to the health centre.**
> Every result screen says this. Pasli is not a medical device.
> **No LLM is used anywhere.** The count comes from signal processing on the phone: explainable, offline, and unable to hallucinate.

---

## Who it is for, and why winter

- **A parent** with a child under five who has a cough or fever, in a cold room at night, far from a doctor.
- **The ASHA worker** who checks many coughing children across her village all winter.
- **Why it is hard today:** the standard check is a 60-second breath count by eye on a bare chest. Parents are not taught it, a child cannot be undressed in a 6°C room, and trained workers miscount on a restless child.
- **Why winter:** children catch several coughs and colds every winter; fast breathing is the sign that separates a cold from pneumonia. India's SAANS pneumonia campaign runs 12 November to 28 February each year, and its guidance note attributes about 16% of under-five deaths to pneumonia.

## What it does

1. **Age and danger signs.** Three age buttons, then five picture questions (cannot drink, fit, hard to wake, chest pulling in, grunting or blue lips). Any "yes" is red immediately.
2. **Contactless count.** Prop the phone about 30 cm away. Nothing touches the child. Thirty seconds, with a live breathing wave.
3. **A result that refuses to guess.** A number, a colour, and a Hindi voice line; or a plain reason why it could not count ("the phone moved", "too dark") and a tap-along fallback.
4. **Two counts before red.** Crying, feeding and fever raise the rate, so a first fast count is yellow and asks for a second count five minutes later.
5. **Handoff.** Red alerts the linked ASHA. If she does not acknowledge, it goes to the ANM (nurse); if she does not either, the parent is shown 108 and the nearest health centre. Acknowledged cases get a day-3 follow-up.

The interface is dark for night use, readable without reading (pictures, colour, voice), and dressed for the season: snowfall, fairy lights and a lit window on a snowy hill. Decorations never use green, yellow or red, so an ornament cannot be mistaken for a result.

## How the count works

All of this runs in the browser, in a Web Worker (`web/src/counter/`). **Video never leaves the phone**; each frame is reduced to 192 numbers and discarded.

1. **Capture** (`capture.ts`): rear camera at 15 frames per second, torch if available, exposure locked for the count where the browser allows; the phone's motion sensor is recorded to detect bumps. 3 s settle + 30 s count.
2. **Extraction** (`dsp.ts`): 160×120 grayscale → 16×12 grid of cell means → **each cell divided by the frame's mean brightness** (rejects light flicker and auto-exposure) → 2 s detrend → 4th-order zero-phase Butterworth band-pass, 0.25–1.6 Hz (15–96 breaths per minute).
3. **Cell selection:** the 15% of cells whose in-band power is most concentrated around one peak, sign-aligned and averaged into one breathing wave.
4. **Two independent rates:** the spectral peak, and time-domain peak counting. The reported rate is their mean.
5. **Quality gate** (`config/quality.json`) refuses when: the phone moved; it is too dark; the whole frame changed (judged against that recording's own noise floor); breathing is not clear or cells disagree in phase; the two methods differ by more than 4; or the rate is outside 15–95.

Decision rules (`web/src/decision/rules.ts`) use the WHO IMCI fast-breathing cut-offs: under 2 months ≥ 60, 2–11 months ≥ 50, 12–59 months ≥ 40.

## Where AWS fits

![Pasli architecture diagram](docs/architecture.svg)

| Service | Job in Pasli |
|---|---|
| **Amplify Hosting** | Serves the offline-first PWA over HTTPS (the camera needs HTTPS) |
| **API Gateway (HTTP API)** | Public routes for parents, JWT-protected routes for health workers, throttled |
| **Lambda (Python 3.13)** | `readings`, `alerts`, `asha`, `escalation` |
| **DynamoDB** | One on-demand table: profiles, links, readings, alerts, follow-ups |
| **S3** | Waveform per reading, private, encrypted, 90-day expiry. Never video |
| **Step Functions** | The human-in-the-loop escalation: wait for the ASHA's tap, then the ANM's, then give up loudly |
| **Cognito** | Sign-in for ASHA and ANM. Parents never need an account |
| **SNS** | SMS to the ASHA and ANM |
| **EventBridge Scheduler** | One-off day-3 follow-up reminder per case |
| **Polly** | Generated the Hindi and English voice lines at build time; the clips are cached for offline use |
| **CloudWatch** | Logs, and an alarm on failed escalations |
| **SAM CLI** | Infrastructure as code (`backend/template.yaml`) |

Step Functions is the piece that earns its place: an alert is a workflow that waits up to an hour for two different people, and it must survive restarts and never lose a child between steps.

Voice lines were generated with Amazon Polly and are cached by the service worker so they play offline.

> **SMS in India:** SNS needs a registered sender ID and DLT-approved templates to deliver reliably to Indian numbers. Until then the in-app dashboard is the primary channel and SMS is best-effort.

## Validation

There are three tiers, in increasing order of honesty. The first two are in this repo; the third needs people.

**Tier 1: signal model** (`validation/results.md`, `npm run analyse`). A breathing sinusoid written straight into the cells, with noise and drift. 75 of 75 paced runs within ±1; all 20 deliberate failures refused. This only shows the arithmetic is right.

**Tier 2: optical scene model** (`validation/scene-results.md`, `npm run analyse:scene`). A simulated camera view: a textured blanket shifting by a fraction of a pixel per breath, per-pixel sensor noise, 8-bit quantisation and whole-frame light flicker, run through the shipped counter and thresholds.

| Condition | Runs | Accepted | Refused | Mean abs error | Worst error |
|---|---:|---:|---:|---:|---:|
| Bright room, uncovered chest | 25 | 25 | 0% | 0.00 | 0 |
| Bright room, light blanket | 25 | 25 | 0% | 0.00 | 0 |
| Bright room, thick razai | 25 | 19 | 24% | 0.00 | 0 |
| Dim room, light blanket, noisy sensor | 25 | 8 | 68% | 0.50 | 1 |
| Dim room, thick razai, noisy sensor | 25 | 1 | 96% | 6.00 | 6 |
| Irregular breathing (rate wanders 15%) | 25 | 15 | 40% | 0.13 | 2 |
| Light blanket + 2% light flicker | 25 | 25 | 0% | 0.00 | 0 |
| Thick razai + 5% light flicker | 25 | 19 | 24% | 0.11 | 1 |
| **All paced runs** | **200** | **137** | **32%** | **0.10** | **6** |
| **No breathing at all (flicker or noise only)** | **50** | **0** | **100%** | — | — |

What this shows: accuracy holds while conditions get harder, and what gives way is the share of runs it is willing to answer. In a dim room under a thick razai it almost always refuses and offers the tap counter, and one accepted reading there was 6 off. An earlier build counted light flicker as breathing (reporting 24 and 42 per minute with nobody breathing); this tier found it and the brightness normalisation fixed it.

**Tier 3: real people.** Not done yet. The app includes a validation recorder at `#/validate`: an audio pacer, a 30-second run, and a log of pacer rate against measured rate with CSV export. The protocol is a consenting adult under a blanket at 20–60 breaths per minute in three lighting conditions.

### Honest limits

- No recording of a real person has been scored yet, and none of a child. Real use needs an ethics-approved clinical study.
- The scene model has no rolling-shutter banding, compression artefacts, creasing folds or stirring child. Row-by-row light banding would not be removed by whole-frame normalisation.
- Dim rooms are the weak spot, and they are also the main use case. The torch and the tap fallback exist because of that.
- The Hindi wording needs review by native speakers from the regions it would be used in.

## Run it

```bash
cd web
npm install
npm test            # 33 tests: DSP, optical scene model, IMCI rules, tap counter
npm run dev         # http://localhost:5173
```

With no `web/.env`, the app runs against a local stand-in backend (`web/src/api/demoBackend.ts`) so the whole flow, including escalation, can be tried offline. Sign in at `#/asha` with the demo account shown on that screen.

### Deploy your own

```bash
python -m pytest backend/tests -q
sam deploy -t backend/template.yaml --stack-name pasli --region ap-south-1 \
  --resolve-s3 --capabilities CAPABILITY_IAM CAPABILITY_NAMED_IAM \
  --parameter-overrides EscalationMode=demo        # demo = 30 s windows, production = 30 min

# one ASHA and her ANM (use your own phone numbers; choose a password)
python backend/scripts/seed.py --stack-name pasli --region ap-south-1 \
  --asha-phone 98XXXXXXXX --anm-phone 98XXXXXXXX --password '<choose one>'
```

The seed script prints the three values for `web/.env`. Then `npm run build` and host `web/dist` on Amplify Hosting. `scripts/deploy.ps1` does the build-and-host step.

## Repository

```
web/                 PWA (React, Vite, TypeScript)
  src/counter/       capture, DSP, worker, tap counter, signal model, optical scene model
  src/decision/      IMCI rules
  src/screens/       parent flow, ASHA dashboard, validation recorder
  src/components/    illustrations, winter decorations
backend/             SAM template, Lambda handlers, state machine, seed script, tests
validation/          both validation reports and the scripts that generate them
config/quality.json  every threshold the counter uses
docs/                architecture diagram, writeup, demo video script
```

## Prior art

- **RRate** (BC Children's Hospital): tap-per-breath rate estimation; our tap fallback follows its median-interval idea.
- **Shwaas** (Jan Swasthya Sahyog, Chhattisgarh) and **mPneumonia** (PATH): breath counters and decision support for trained health workers.
- **Video-based respiratory rate research**: region-based motion and intensity signals from a camera.

Those tools need a trained worker watching the chest. Pasli's difference is that a parent can use it without touching or undressing the child, and that it says nothing rather than guess.
