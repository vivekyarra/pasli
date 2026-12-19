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
5. **Recent counts.** The last few results stay on the phone, so a parent can see whether the breathing is settling and share the numbers with the ASHA or a doctor in one tap. No name, nothing uploaded.
6. **Handoff.** Red alerts the linked ASHA. If she does not acknowledge, it goes to the ANM (nurse); if she does not either, the parent is shown 108 and the nearest health centre. Acknowledged cases get a day-3 follow-up.

The interface is dark for night use, readable without reading (pictures, colour, voice), and dressed for the season: snowfall, fairy lights and a lit window on a snowy hill. Decorations never use green, yellow or red, so an ornament cannot be mistaken for a result.

## How the count works

All of this runs in the browser, in a Web Worker (`web/src/counter/`). **Video never leaves the phone**; each frame is reduced to a few hundred numbers and discarded.

1. **Capture** (`capture.ts`): rear camera at 15 frames per second, torch if available, exposure locked for the count where the browser allows; the phone's motion sensor is recorded to detect bumps. 3 s settle + 30 s count.
2. **Motion tracking** (`motion.ts`): the 160×120 frame is split into a 16×12 grid, and each cell estimates how far its texture has shifted, up-down and left-right, against a slowly updating reference image. Brightness gain and offset are solved in the same fit, so a flickering lamp or auto-exposure is absorbed there and does not register as motion. (An earlier version averaged the brightness of each cell, which cancels most of a blanket's movement.)
3. **Stale frames** (`dsp.ts`): frames that repeat the previous picture (a camera slowed by low light, a compressed stream) are dropped, and the count is refused if fewer than 5 real frames per second remain.
4. **Filtering:** 4 s detrend and a 4th-order zero-phase Butterworth band-pass, 0.25–1.6 Hz (15–96 breaths per minute).
5. **Pooling with cross-fitting:** breathing is the one thing many cells share, so the channels are combined with weights that favour it. Fitting hundreds of weights can build a tidy wave out of pure noise, so the recording is cut into five stretches and each stretch of the wave uses weights learned only from the other four. Real breathing survives that; fitted noise does not.
6. **Two independent rates:** the centre of the spectral peak, and time-domain peak counting. The reported rate is their mean.
7. **Quality gate** (`config/quality.json`) refuses when: the phone moved; it is too dark; the child moved; too few real frames arrived; breathing is not clear or cells disagree in phase; the two methods differ by more than 4; or the rate is outside 15–95.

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

Four tiers, in increasing order of honesty. The first three are in this repo with the scripts that produce them.

**Tier 1: signal model** (`validation/results.md`, `npm run analyse`). A breathing sinusoid written straight into the cells, with noise and drift. 75 of 75 paced runs within ±1; all 20 deliberate failures refused. This only shows the arithmetic is right.

**Tier 2: optical scene model** (`validation/scene-results.md`, `npm run analyse:scene`). A simulated camera view: a textured blanket shifting by a fraction of a pixel per breath, per-pixel sensor noise, 8-bit quantisation and whole-frame light flicker, run through the shipped tracker, counter and thresholds.

| Condition | Runs | Accepted | Refused | Mean abs error | Worst error |
|---|---:|---:|---:|---:|---:|
| Bright room, uncovered chest (2 px) | 25 | 25 | 0% | 0.00 | 0 |
| Bright room, light blanket (0.5 px) | 25 | 25 | 0% | 0.00 | 0 |
| Bright room, thick razai (0.15 px) | 25 | 24 | 4% | 0.00 | 0 |
| Dim room, light blanket (0.5 px, noisy sensor) | 25 | 7 | 72% | 0.14 | 1 |
| Dim room, thick razai (0.15 px, noisy sensor) | 25 | 0 | 100% | — | — |
| Irregular breathing, rate wanders 15% | 25 | 25 | 0% | 0.44 | 1 |
| Light blanket + 2% light flicker at 0.4 Hz | 25 | 25 | 0% | 0.00 | 0 |
| Thick razai + 5% light flicker at 0.7 Hz | 25 | 24 | 4% | 0.00 | 0 |
| **All paced runs** | **200** | **155** | **23%** | **0.08** | **1** |
| **No breathing at all (flicker or noise only)** | **50** | **0** | **100%** | — | — |

Accuracy holds while conditions get harder; what gives way is how often it is willing to answer. This tier caught two real bugs: an early build counted light flicker as breathing (24 and 42 per minute with nobody breathing), and a later pooling step could fit a wave to pure noise until cross-fitting was added.

**Tier 3: real infants** (`validation/air125/results.md`). [AIR-125](https://github.com/michaelwwan/air-400) is a public research set of baby-monitor videos of sleeping infants in which human annotators marked every breath. We cut the 99 videos with local files into 124 thirty-second windows and ran the shipped counter on each.

| Infant | 30 s windows | Counted | Refused | Mean abs error | Within ±2 | Worst error |
|---|---:|---:|---:|---:|---:|---:|
| S01 | 32 | 3 | 91% | 0.6 | 100% | 0.8 |
| S02 | 20 | 0 | 100% | — | — | — |
| S03 | 19 | 0 | 100% | — | — | — |
| S04 | 25 | 0 | 100% | — | — | — |
| S05 | 28 | 25 | 11% | 0.6 | 100% | 2.0 |
| **All** | 124 | 28 | 77% | 0.6 | 100% | 2.0 |

- **Every number it gave was close:** 28 windows got a count, all within 2 breaths per minute of the annotators.
- **It refused what it could not read, and said why:** 93 windows were refused as `low_frame_rate`. Those monitor streams refresh the picture only a few times a second. On the 31 windows with a usable frame rate it counted 28.
- **This data changed the product.** The first run was not clean: on three infants the counter reported about 19 per minute whatever the truth, because it was reading the stream's refresh pattern. The stale-frame check exists because of that, so the table is not a blind test of that one rule.
- **It is a small sample:** the counted windows come from two infants, nearly all from one; these are overhead monitor videos, not a phone 30 cm from a blanket; and none of the infants is known to be ill.

**Tier 4: your own phone.** Not done yet. The app has a validation recorder at `#/validate`: an audio pacer, a 30-second run, and a log of pacer rate against measured rate with CSV export.

### Honest limits

- Tier 3 is evidence that the method works on real infants. It is not a clinical validation, and real use needs an ethics-approved study against a trained counter.
- The phone flow (propped at 30 cm, in a dim room, through a browser camera) has not yet been scored against a reference.
- Dim rooms with a noisy sensor are the weak spot in simulation, and they are also the main use case. The torch, the stale-frame refusal and the tap fallback exist because of that.
- The Hindi wording needs review by native speakers from the regions it would be used in.

## Run it

```bash
cd web
npm install
npm test            # 37 tests: DSP, optical scene model, stale frames, IMCI rules, tap counter, share text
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
  src/counter/       capture, motion tracking, DSP, worker, tap counter, signal model, optical scene model
  src/decision/      IMCI rules
  src/screens/       parent flow, ASHA dashboard, validation recorder
  src/components/    illustrations, winter decorations
backend/             SAM template, Lambda handlers, state machine, seed script, tests
validation/          the three validation reports and the scripts that generate them
config/quality.json  every threshold the counter uses
docs/                architecture diagram, writeup, demo video script
```

## Prior art

- **RRate** (BC Children's Hospital): tap-per-breath rate estimation; our tap fallback follows its median-interval idea.
- **Shwaas** (Jan Swasthya Sahyog, Chhattisgarh) and **mPneumonia** (PATH): breath counters and decision support for trained health workers.
- **Video-based respiratory rate research**: region-based motion signals from a camera.
- **AIR-125 / AIR-400** (Manne et al. 2023; Song et al., WACV 2026): the public annotated infant videos used for Tier 3.

Those tools need a trained worker watching the chest. Pasli's difference is that a parent can use it without touching or undressing the child, and that it says nothing rather than guess.
