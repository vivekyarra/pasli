# Pasli

[![CI](https://github.com/vivekyarra/pasli/actions/workflows/ci.yml/badge.svg)](https://github.com/vivekyarra/pasli/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)
[![Built on AWS](https://img.shields.io/badge/built%20on-AWS-ff9900)](docs/architecture.md)

**Count a sleeping child's breaths without touching her.**

Every winter cough raises the same question at 2 AM: is this a cold, or do we need to go now? Pasli props a phone beside the child, counts her breaths from the rise and fall of the blanket, says in Hindi whether that is fast for her age, and alerts the family's nurse when it is.

Built for **Winter Hacks 2026** (WeMakeDevs × AWS Builder Center). A breath counter.

| | |
|---|---|
| **Demo video** | https://drive.google.com/file/d/1H9eV9wTggsvMoiod4WQnYkIBdS4svy6q/view?usp=sharing |
| **Live app** | https://main.drcqn8u9jalgh.amplifyapp.com (open on a phone) |
| **Try it in 30 seconds** | Count breaths → pick an age → **Practice run**, or tap **Video** to use a clip |
| **Nurse and doctor dashboard** | `/#/care` (Cognito sign-in) |
| **Accuracy reports** | [`validation/`](validation/) |

<p align="center">
  <img src="docs/images/home.jpg" width="24%" alt="Home screen" />
  <img src="docs/images/counting.jpg" width="24%" alt="Counting breaths" />
  <img src="docs/images/result-red.jpg" width="24%" alt="Fast breathing result" />
  <img src="docs/images/alert.jpg" width="24%" alt="Alert sent to the nurse" />
</p>

*"Pasli chalna"* (the ribs moving) is how mothers in North India describe a child working hard to breathe.

## Why

Fast breathing is the sign that separates an ordinary cold from pneumonia, and pneumonia is behind about **16% of under-five deaths in India** ([SAANS guidance note, NCDC](https://ncdc.mohfw.gov.in/uploads/pdf/SAANS%202025%20Guidance%20Note.pdf)). The country's pneumonia campaign runs every winter, from 12 November to 28 February.

| Who | The moment | Today |
|---|---|---|
| A parent | 2 AM, a cold room, a coughing child, a doctor an hour away | Guess, and wait for morning |
| A nurse or health worker | Dozens of coughing children across her area each week | Count breaths by eye for 60 seconds on a bare chest |

Counting by eye is hard even for trained workers ([Gavi](https://www.gavi.org/vaccineswork/how-app-built-diagnose-covid-19-finding-babies-pneumonia-rural-india)), and nobody undresses a baby in a 6°C room. Pasli needs neither.

## What it does

### Count, without touching
Prop the phone 30 cm away. Thirty seconds later there is a number, a colour and a spoken line in Hindi. Video never leaves the phone.

<p>
  <img src="docs/images/counting.jpg" width="30%" alt="Counting" />
  <img src="docs/images/result-yellow.jpg" width="30%" alt="A little fast" />
  <img src="docs/images/result-red.jpg" width="30%" alt="Fast" />
</p>

- **Age-aware.** WHO IMCI cut-offs: 60 per minute under 2 months, 50 at 2–11 months, 40 at 1–5 years.
- **Danger signs first.** Five picture questions. Any "yes" is red at once.
- **Two counts before red.** Crying raises the rate, so one fast count is yellow and asks for a second.
- **Answers only when sure.** If the phone moved or the room is too dark, Pasli says so and offers a tap-along counter.
- **Camera or video.** Count live, or pick a clip you already recorded. Either way it is read on the phone and never uploaded.
- **Share anywhere.** One tap sends a result card, and the video too if the parent chooses, through any app on the phone. Recent counts stay on the phone.

### Hand off to a person
Link to your nurse by her code for in-app alerts, or save her number and the doctor's to message or call in one tap. Red alerts the linked nurse. If she does not respond, the alert moves to the doctor. If nobody responds, the parent is told to call 108 and shown the nearest health centre. Every answered case gets a day-3 follow-up.

<p>
  <img src="docs/images/alert.jpg" width="30%" alt="Alert status" />
  <img src="docs/images/dashboard.jpg" width="30%" alt="Nurse dashboard" />
</p>

### Made for the night it is used
Dark by default, readable without reading (pictures, colour, voice), works offline, and dressed for the season.

## How it works

```mermaid
flowchart LR
  P["Phone PWA<br/>camera → motion tracking → count<br/>(on device, offline)"] -- "count, age band, wave" --> API["API Gateway<br/>HTTP API"]
  API --> L1["Lambda<br/>readings · alerts"]
  API -- "Cognito JWT" --> L2["Lambda<br/>nurse · doctor"]
  L1 --> DDB[("DynamoDB")]
  L1 --> S3[("S3<br/>breathing wave")]
  L1 -- "red" --> SFN["Step Functions<br/>nurse → wait → doctor → wait → 108"]
  SFN --> SNS["SNS<br/>SMS"]
  SFN --> EB["EventBridge Scheduler<br/>day-3 follow-up"]
  L2 -- "acknowledge" --> SFN
  AMP["Amplify Hosting"] --> P
```

More detail: [`docs/architecture.md`](docs/architecture.md).

### The count

It runs in a Web Worker on the phone (`web/src/counter/`), with no model to download.

1. **Motion tracking.** The frame is split into a 16×12 grid. Each cell measures how far its texture shifted and solves for brightness in the same fit, so a flickering lamp is never counted as a breath.
2. **Pooling.** Breathing is the one thing many cells share. Cells are combined with weights learned by cross-fitting, so the result reflects real, repeated motion.
3. **Two independent rates.** The spectral peak and a time-domain peak count must agree.
4. **Quality gate.** The phone was still, the room bright enough, the frame rate real, the breathing clear. Otherwise Pasli gives a reason, never a guess.

### AWS services and the job each one does

| Service | Job |
|---|---|
| Amplify Hosting | Serves the offline-first PWA over HTTPS |
| API Gateway (HTTP API) | Public routes for parents, JWT-protected routes for the nurse and doctor |
| Lambda (Python 3.13) | Readings, alerts, nurse and doctor dashboard, escalation steps |
| DynamoDB (on-demand) | Profiles, links, readings, alerts, follow-ups in one table |
| Step Functions (Standard) | The escalation: notify → wait for a tap → escalate → close |
| Amazon Cognito | Sign-in for the nurse and the doctor. Parents need no account |
| Amazon SNS | SMS to the nurse and the doctor (see Known limits) |
| EventBridge Scheduler | One day-3 follow-up reminder per case |
| Amazon Polly | The Hindi and English voice lines, cached for offline use |
| Amazon S3 | The breathing wave for each reading, private, 90-day expiry |
| CloudWatch | Logs and an alarm on the escalation workflow |
| AWS SAM | The whole backend as code, one deploy command |

## Results

**Real infants.** On [AIR-125](https://github.com/michaelwwan/air-400), a public research set of infant videos with every breath marked by hand, Pasli gave a count on 28 thirty-second windows. **All 28 were within 2 breaths per minute of the human annotators**, with a mean error of 0.6. Video that refreshes fewer than five times a second is declined by name. Report: [`validation/air125/results.md`](validation/air125/results.md).

**On a phone.** Run on an iPhone through the live site:

| | Pasli | Reference |
|---|---:|---:|
| Research clip of a sleeping infant, loaded through **Video** | 29 | 30 (human annotation) |
| A sleeping baby filmed with the parents' permission | 28 | 28 (hand count over the same half minute) |

<p><img src="docs/images/video-count.jpg" width="30%" alt="A video count on an iPhone" /></p>

**Bench test, optical scene model.** A textured blanket moving by a fraction of a pixel, with sensor noise and light flicker. Report: [`validation/scene-results.md`](validation/scene-results.md).

| | Runs | Counted | Mean error | Worst error |
|---|---:|---:|---:|---:|
| Paced breathing, 20–60 per minute, 8 conditions | 200 | 155 | 0.08 | 1 |
| Nobody breathing (flicker or noise only) | 50 | 0 | — | — |

**Bench test, signal model.** 75 of 75 paced runs within 1 breath per minute. Report: [`validation/results.md`](validation/results.md).

**Live on AWS.** The deployed escalation was exercised end to end: acknowledge → follow-up scheduled, and no answer → doctor → 108.

45 automated tests run on every pull request.

## Known limits

- **A breath counter, not a medical device.** It applies the WHO IMCI cut-offs to a count; it does not diagnose pneumonia.
- **SMS is not delivered yet.** AWS has not yet raised the SMS limit on our new account, so the SNS texts do not go out. Alerts still reach the nurse's dashboard, and the parent can message or call the saved nurse and doctor in one tap.
- **Tested, not trialled.** 28 research windows and two counts on a phone match the human references. That is evidence the counter works, not a clinical study.
- **Placement matters.** The phone goes beside the child, still, in a lit room. Placing it on the child is not supported.
- **The demo uses short waits.** The live stack escalates after 30 seconds (`EscalationMode=fast`) so the whole chain can be shown; a real deployment would wait longer.

## Repository

```
web/                 PWA (React, Vite, TypeScript)
  src/counter/       capture, motion tracking, DSP, worker, tap counter
  src/decision/      WHO IMCI rules
  src/screens/       parent flow, nurse and doctor dashboard
  src/components/    illustrations, winter scene
backend/             SAM template, Lambda handlers, state machine, tests
validation/          accuracy reports and the scripts that produce them
config/quality.json  every threshold the counter uses
docs/                architecture and screenshots
scripts/             build and deploy
```

## Quick start

Prerequisites: Node ≥ 20, Python 3.11+, AWS SAM CLI.

```bash
# App (runs fully on the device with no backend configured)
cd web && npm ci
npm test            # counter, scene model, IMCI rules, tap counter
npm run dev         # http://localhost:5173

# Backend
python -m pytest backend/tests -q
sam deploy -t backend/template.yaml --stack-name pasli --region ap-south-1 \
  --resolve-s3 --capabilities CAPABILITY_IAM CAPABILITY_NAMED_IAM

# Add a nurse and a doctor (your own phone numbers and a password of your choice)
python backend/scripts/add_workers.py --stack-name pasli --region ap-south-1 \
  --nurse-phone 98XXXXXXXX --doctor-phone 98XXXXXXXX --password '<choose one>'
```

`add_workers.py` prints the three values for `web/.env`. Then `npm run build` and publish `web/dist`, or run `scripts/deploy.ps1`.

## AI tools used

- **Claude (Claude Code)** for research, design, the counter, the app, the AWS backend, tests and editing the demo video.
- **Amazon Polly** to generate the Hindi and English voice lines, which the app caches for offline use. No AI model runs in the app; the breath count is signal processing on the phone.

## Credits

See [CREDITS.md](CREDITS.md). Licensed under the [MIT License](LICENSE).
