# Pasli — Build Spec

**Winter Hacks 2026 (WeMakeDevs × AWS Builder Center) · Team winter-winners**

> A phone propped beside a sleeping baby counts her breaths from the rise and fall of the blanket, says in Hindi whether the breathing is fast for her age, and calls the village ASHA worker if it is.

"Pasli chalna" (the ribs moving) is how mothers in North India describe the chest pulling in when a baby has pneumonia.

---

## 1. The problem

- **Who:** a mother or father with a child under five; and the ASHA worker responsible for their village.
- **The moment:** 2 AM in January, the room is about 6°C, the baby is breathing fast under a razai, and the parent has to decide whether this can wait until morning.
- **Why it is hard today:** the official check is to count breaths for a full 60 seconds by eye on a bare chest. Parents are not taught it, the child cannot be undressed in a cold room, and even trained workers miscount on a restless child.
- **Why winter:** the Health Ministry's pneumonia campaign, SAANS, runs from 12 November to 28 February every year. Its 2025 guidance note attributes about 16% of under-five deaths in India to pneumonia.

## 2. What Pasli is, and what it is not

**It is** a breath counter with an age-based traffic light and a handoff to a health worker.

**It is not** a diagnosis, a replacement for a doctor, or a medical device. Every result screen says so. This wording must be consistent across the app, the README, the writeup and the video.

**No LLM is used anywhere.** The count comes from signal processing. This is a deliberate selling point: the result is explainable, runs offline, and cannot hallucinate.

## 3. Scope

### Must have (the one feature that has to work)

1. Contactless 30-second breath count from the phone camera, on the phone, offline.
2. A signal-quality gate that refuses to give a number when the video is not good enough.
3. Age-based result (green / yellow / red) with a Hindi voice line.
4. Danger-sign checklist that overrides the count.
5. Red result alerts the linked ASHA worker, with escalation if she does not acknowledge.
6. ASHA dashboard listing her alerts and follow-ups.

### Should have

7. Tap-along manual counter as the fallback when the camera refuses.
8. Breathing visualisation: the waveform and a heat overlay showing where on the blanket the motion was found.
9. Day-3 follow-up reminder.
10. Second language (English toggle; Telugu if time allows).

### Stretch

11. Amplified-motion replay (the 30-second clip with breathing exaggerated so the parent can see it).
12. Learned signal-quality model trained on SageMaker, replacing the rule-based gate.
13. Block-level view for the supervisor (alerts per village per week).

### Out of scope

- Chest indrawing detection from video (asked as a checklist question instead).
- Cough or audio analysis.
- Storing or uploading any video.
- Treatment advice of any kind.

## 4. User flows

### 4.1 Parent flow

1. Open the link (no install, no login). Pick language.
2. Enter the child's age: under 2 months / 2–11 months / 1–5 years.
3. Answer the danger-sign checklist (section 6.2). Any "yes" goes straight to red.
4. Setup screen with a picture: prop the phone about 30 cm away, camera facing the baby's chest or tummy, baby asleep or calm. Screen shows a live preview with a framing box.
5. Tap start. Three-second settle, then a 30-second count with a progress ring and a live waveform.
6. Result:
   - **Count given:** number, colour, Hindi voice line, and what to do next.
   - **Count refused:** the reason in plain words ("the phone moved", "too dark", "baby was moving"), then retry or the tap-along counter.
7. If the first count is fast, the app requires a second count a few minutes later before it shows red. If red, the app asks permission and alerts the ASHA.

### 4.2 ASHA flow

1. Signs in with her phone number (Cognito).
2. Shares her 6-character ASHA code or QR with families; parents enter it once to link.
3. Receives an alert (SMS and in-app) with the child's age band, both counts, checklist answers, and the waveform image.
4. Taps **Acknowledge**, then records an outcome after the visit: visited / referred to PHC / already at hospital / false alarm.
5. Sees a follow-up list: every red or yellow case gets a day-3 recheck reminder.

### 4.3 Escalation

- ASHA does not acknowledge within 30 minutes → alert goes to the ANM (nurse) on record.
- ANM does not acknowledge within 30 minutes → the parent's screen shows the 108 ambulance number and the nearest PHC.
- The parent always sees the current status ("ASHA didi has seen this").

## 5. Breath-counting algorithm

Everything in this section runs in the browser. Raw video never leaves the phone.

### 5.1 Capture

- `getUserMedia`, rear camera, 640×480 requested, processed at 15 frames per second.
- Light: turn on the torch at low power where the browser allows it (`applyConstraints({advanced:[{torch:true}]})`, Android Chrome). Otherwise fall back to the front camera with a full-white screen as the light.
- Duration: 3 s settle (discarded) + 30 s count.
- At the same time, record the phone's own motion with `DeviceMotionEvent` to detect whether the phone was bumped.

### 5.2 Signal extraction

1. Convert each frame to grayscale and downscale to 160×120.
2. Split the frame into a 16×12 grid of cells. For each cell, compute the mean intensity per frame, giving 192 time series.
   - Better alternative if time allows: dense optical flow between consecutive frames, taking the mean vertical displacement per cell.
3. Detrend each series (subtract a 2-second moving average) and band-pass it to 0.25–1.6 Hz (15–96 breaths per minute) with a 4th-order Butterworth filter, applied forward and backward.
4. For each cell, compute the power spectrum and its **band concentration**: the share of in-band power sitting within ±0.1 Hz of the strongest peak.
5. Keep the top 15% of cells by band concentration. Align their signs (flip any cell negatively correlated with the strongest one) and average them, weighted by concentration, into one breathing signal.

### 5.3 Rate estimation (two independent methods)

- **Frequency method:** the peak of the power spectrum of the combined signal, refined by parabolic interpolation, × 60.
- **Time method:** count peaks in the combined signal with a minimum spacing of 0.5 s and a prominence threshold of 0.4 × signal standard deviation; rate = (peaks − 1) ÷ time between first and last peak × 60.
- **Reported rate:** the mean of the two, rounded to the nearest whole number.

### 5.4 Signal-quality gate (when to refuse)

Refuse to give a number if any of these is true:

| Check | Refuse when | Message to parent |
|---|---|---|
| Phone moved | accelerometer variance above threshold for more than 2 s in total | "The phone moved. Rest it against something." |
| Too dark | mean frame brightness below threshold | "It is too dark. Turn on a dim light." |
| Baby moved | more than 20% of frames show a large whole-frame change | "Baby was moving. Try again when she settles." |
| No clear breathing | band concentration of the combined signal below 0.35 | "I could not see the breathing clearly. Move the phone closer." |
| Methods disagree | frequency and time methods differ by more than 4 breaths per minute | "I am not sure of the count. Please try again." |
| Implausible | result below 15 or above 95 | "Please try again." |

Thresholds marked "threshold" are tuned during validation (section 10) and recorded in `config/quality.json`.

### 5.5 Tap-along fallback

After two refusals, offer the manual counter: the parent taps the screen each time the tummy rises. The rate is taken from the median interval over at least 8 taps, and inconsistent tapping is rejected. This is the method used by the published RRate app and is credited as such.

### 5.6 Visualisation

- Live: the combined breathing waveform scrolling under the video preview.
- After: a translucent heat overlay on a still frame showing which cells carried the breathing signal. This is what makes the count believable to a parent and to a judge.
- Stretch: amplified replay. For each pixel of the downscaled clip, add back its band-passed signal multiplied by 15, and play the result.

## 6. Decision rules

### 6.1 Fast-breathing cut-offs (WHO IMCI)

| Age | Fast breathing |
|---|---|
| Under 2 months | 60 or more per minute |
| 2 to 11 months | 50 or more per minute |
| 12 to 59 months | 40 or more per minute |

### 6.2 Danger-sign checklist

Asked before counting, with a picture for each. Any "yes" is red, whatever the count:

- Cannot drink or breastfeed
- Had a fit (convulsion)
- Very sleepy or hard to wake
- Chest pulls in below the ribs with each breath ("pasli chal rahi hai")
- Grunting sound, or lips look blue

### 6.3 Result logic

| Situation | Result | What the app says |
|---|---|---|
| Any danger sign | **Red** | Go to the health centre now. ASHA didi is being told. |
| Under 2 months and fast on two counts | **Red** | Same as above. |
| Fast on two counts taken at least 5 minutes apart | **Red** | Same as above. |
| Fast on the first count only | **Yellow** | Calm the baby and count again in 5 minutes. |
| Within 5 breaths below the cut-off | **Yellow** | Count again in 2 hours. Tell ASHA didi in the morning. |
| Below that | **Green** | Breathing is not fast now. Count again if anything changes. |

The second count exists because crying, feeding and fever all raise the breathing rate.

Every result screen carries: "Pasli counts breaths. It does not diagnose illness. If you are worried, go to the health centre."

## 7. Architecture

```
Phone (PWA, offline-first)
  camera + motion sensors -> breath counter (Web Worker) -> result
        |  (only when online; only numbers and waveform, never video)
        v
Amplify Hosting  -- serves the PWA
API Gateway (HTTP API)  --  Cognito authoriser for ASHA routes
        |
     Lambda (Python 3.13)
        |-- DynamoDB           readings, links, alerts, follow-ups
        |-- S3                 waveform JSON + overlay PNG per reading
        |-- Step Functions     alert escalation (wait for acknowledgement)
        |-- SNS                SMS to ASHA / ANM
        |-- EventBridge Scheduler   day-3 follow-up reminders
Polly (build time)  -- Hindi voice clips, cached in the PWA
SageMaker (stretch) -- trains the signal-quality model
CloudWatch          -- logs, alarms, one dashboard
```

### 7.1 Where each AWS service fits

| Service | Job in Pasli | Notes |
|---|---|---|
| Amplify Hosting | Serves the PWA over HTTPS (camera access requires HTTPS) | Connect to the GitHub repo for auto-deploy |
| Cognito | ASHA and ANM sign-in by phone number | Parents are not asked to log in |
| API Gateway (HTTP API) | Public API | Throttle the anonymous routes |
| Lambda | All backend logic | One function per route group |
| DynamoDB | All application data | Single table, on-demand |
| S3 | Waveform and overlay per reading | Private bucket, 90-day expiry |
| Step Functions | Escalation with human acknowledgement | Standard workflow, task-token callback |
| SNS | SMS alerts | See the India SMS note below |
| EventBridge Scheduler | One-off day-3 reminders | One schedule per case |
| Polly | Hindi voice lines | `hi-IN`, voice Kajal (neural) or Aditi (standard); generated once at build time |
| SageMaker (stretch) | Train the quality classifier | Export the model to JSON, run it in the browser |
| CloudWatch | Logs and alarms | Alarm on escalation failures |
| SAM CLI | Infrastructure as code and local testing | `sam local start-api` for development |

**India SMS note:** sending SMS to Indian numbers through SNS needs a registered sender ID and DLT-approved templates; without them messages go by an international route that costs more and can be delayed. For the hackathon, send to the team's own numbers and state this limit in the README. Web push to the ASHA's installed PWA is the backup channel.

### 7.2 Escalation state machine

```
StartAlert
  -> NotifyASHA (SNS + in-app, waitForTaskToken, timeout 30 min)
       acknowledged -> RecordAck -> ScheduleFollowUp -> End
       timeout      -> NotifyANM (waitForTaskToken, timeout 30 min)
                         acknowledged -> RecordAck -> ScheduleFollowUp -> End
                         timeout      -> MarkUnanswered (parent sees 108 + nearest PHC) -> End
```

The acknowledge button calls `POST /alerts/{id}/ack`, whose Lambda calls `SendTaskSuccess` with the stored task token. For the demo, the timeouts are configurable and set to 30 seconds.

## 8. Data model (DynamoDB single table)

| Item | PK | SK | Main attributes |
|---|---|---|---|
| ASHA | `ASHA#<id>` | `PROFILE` | name, phone, village, code, anmId |
| Link | `ASHA#<id>` | `FAMILY#<familyId>` | linkedAt |
| Family | `FAMILY#<familyId>` | `PROFILE` | ashaId, contactPhone (optional) |
| Reading | `FAMILY#<familyId>` | `READING#<isoTime>` | ageBand, rate, method (camera/tap), quality, dangerSigns[], level, s3Key |
| Alert | `ASHA#<id>` | `ALERT#<isoTime>#<alertId>` | familyId, readings[], status, taskToken, ackBy, ackAt, outcome |
| Follow-up | `ASHA#<id>` | `FOLLOWUP#<dueDate>#<alertId>` | status |

- GSI1 (`code` → ASHA) for linking by code.
- GSI2 (`alertId` → Alert) for the acknowledge route.
- `familyId` is a random ID generated on the phone and kept in local storage. No child name, no date of birth, no photo.

## 9. API

| Method and path | Auth | Purpose |
|---|---|---|
| `POST /link` | none | Link a family to an ASHA by code |
| `POST /readings` | none | Save a reading (numbers, checklist, waveform) |
| `POST /alerts` | none | Raise an alert from a red result; starts the state machine |
| `GET /alerts/{id}/status` | none (ID is unguessable) | Parent polls for "seen by ASHA" |
| `GET /asha/alerts` | Cognito | ASHA's alert list |
| `POST /alerts/{id}/ack` | Cognito | Acknowledge |
| `POST /alerts/{id}/outcome` | Cognito | Record what happened |
| `GET /asha/followups` | Cognito | Due follow-ups |

Readings made offline are queued in IndexedDB and sent when the phone is back online.

## 10. Validation plan

The result of this section goes in the README as a table and a chart. It is the proof that the one feature works.

1. **Paced breathing test:** a volunteer lies under a blanket and breathes to a metronome at 20, 30, 40, 50 and 60 breaths per minute. Five recordings at each rate, in three conditions: bright room, dim room with torch, thick razai.
2. **Reference:** the metronome rate, cross-checked by a second person counting by hand.
3. **Report:** mean absolute error, the share of readings within ±2 breaths per minute, and the refusal rate, for each condition.
4. **Targets:** mean absolute error of 2 or less; no accepted reading more than 5 away from the reference; refusal rate under 25% in the dim-room condition.
5. **Deliberate failures:** shake the phone, cover the lens, have the volunteer roll over. All must be refused.
6. **Infant video check (if obtainable):** run the counter on a public infant-breathing video set such as AIR-125 and report the same numbers. Confirm the dataset's availability and licence before using it.

State plainly in the README: validated on adults and recorded video only, not on sick children, and that real use needs a clinical study with ethics approval.

## 11. Screens

| Screen | Key elements |
|---|---|
| Home | Language toggle, one large "Count breaths" button, link-to-ASHA entry |
| Age | Three large picture buttons |
| Danger signs | One question per screen, picture, Yes / No |
| Setup | Illustration of phone placement, live preview with framing box, light check |
| Counting | Progress ring, live waveform, "keep the phone still" |
| Result | Number, colour band, voice replay button, next step, disclaimer, heat overlay |
| Refused | Reason, retry, "count by tapping instead" |
| Alert status | "Sent to ASHA didi" → "Seen" → who to call if unanswered |
| ASHA dashboard | Open alerts first, then follow-ups due, then history |
| ASHA alert detail | Age band, counts, checklist, waveform, Acknowledge, Outcome |

Design rules: usable without reading (icons, colour, voice), one action per screen, large touch targets, dark theme by default because it is used at night.

### Hindi voice lines (generate with Polly, review with a native speaker)

- Green: "अभी साँस तेज़ नहीं है। कुछ बदले तो फिर गिनें।"
- Yellow: "साँस थोड़ी तेज़ है। बच्चे को शांत करें और पाँच मिनट बाद फिर गिनें।"
- Red: "साँस तेज़ है। अभी स्वास्थ्य केंद्र जाएँ। आशा दीदी को ख़बर भेजी जा रही है।"
- Refused: "मैं ठीक से गिन नहीं पाई। फ़ोन को टिकाकर रखें और फिर कोशिश करें।"

## 12. Repository layout

```
pasli/
  README.md
  web/                      PWA (React + Vite + TypeScript)
    src/counter/            capture, worker, filters, quality gate, tap counter
    src/screens/
    src/i18n/               hi.json, en.json
    public/audio/           Polly clips
  backend/
    template.yaml           SAM template
    functions/              readings, alerts, asha, escalation
    statemachine/escalation.asl.json
  validation/
    recordings/             test clips (adults only, with consent)
    analyse.ipynb           error and refusal tables, chart
    results.md
  config/quality.json
  docs/                     architecture diagram, screenshots
```

## 13. Build order

1. **Counter core** in a notebook on recorded clips: extraction, both rate methods, quality gate. Do not go further until paced-breathing clips give the right number.
2. **Port to the browser** in a Web Worker; live waveform; result screen.
3. **Decision rules**, checklist, second-count logic, voice.
4. **Backend:** SAM template, readings and link routes, DynamoDB.
5. **Escalation:** state machine, acknowledge route, SMS, alert status screen.
6. **ASHA dashboard** and follow-ups.
7. **Validation run**, tune thresholds, write results.
8. **Polish:** heat overlay, offline queue, tap fallback, English toggle.
9. **Demo video, README, writeup, submit.**

If time runs out, cut from the bottom of section 3. Never cut steps 1, 2, 7 or 9.

## 14. Demo video (under 3 minutes)

| Time | Shot | Line |
|---|---|---|
| 0:00–0:20 | Dark room, a wrapped doll or sleeping child's blanket | The 2 AM moment; pneumonia and the SAANS winter campaign in one sentence |
| 0:20–0:35 | A person trying to count by eye with a watch | Why the 60-second count fails |
| 0:35–1:20 | Phone propped, 30-second count on a volunteer under a razai, waveform live, heat overlay | "Nothing touches the baby." Count matches the metronome on screen |
| 1:20–1:40 | Phone bumped; app refuses | "It would rather say nothing than guess." |
| 1:40–2:15 | Red result, Hindi voice, ASHA's phone buzzes, she acknowledges; then the unanswered path escalating | The handoff |
| 2:15–2:40 | Architecture diagram | Where each AWS service fits |
| 2:40–2:55 | Validation table | Error and refusal numbers; honest limits |
| 2:55–3:00 | Close | Name and one line |

Do not film a real sick child. Use a volunteer, and say so.

## 15. Privacy and safety

- Video is processed on the phone and discarded. Only the count, the checklist answers and the waveform are sent.
- No child name, birth date or photo is collected. The family is a random ID.
- Sending an alert requires an explicit tap from the parent.
- A child's health data needs a parent's consent under India's data protection law; the link and alert steps show a short consent line.
- The app never tells a parent that the child is fine. Green says only that breathing is not fast right now.
- A refused count is never converted into a guess.

## 16. Risks

| Risk | Handling |
|---|---|
| Count is wrong under a thick razai | Quality gate refuses; tap fallback; validation table shows this condition separately |
| Judge sees it as an unproven medical claim | "Counter, not diagnosis" everywhere; validation numbers and limits shown up front |
| Torch control missing on the phone or browser | Front camera with white-screen light; ask for a dim room light |
| iPhone blocks motion sensors without permission | Request permission on the start tap; if denied, skip the phone-moved check and rely on whole-frame motion |
| SMS to Indian numbers is delayed or blocked | In-app alert and web push are the primary demo path; SMS is shown to a team number |
| False reassurance | Checklist overrides the count; green wording is limited; second count required before red, never before green is questioned |
| Someone else submits a similar idea late | Search GitHub again before submitting; the contactless method and the refusal gate remain the differentiators |

## 17. Submission checklist

- [ ] Public GitHub repo with README: problem, who it is for, how it works, architecture diagram, AWS services and why, setup steps, validation results, limits, prior art
- [ ] Prior art credited: RRate (tap counting), Shwaas, mPneumonia, video-based respiratory rate research
- [ ] Live link on Amplify
- [ ] Demo video under 3 minutes
- [ ] Writeup
- [ ] Every team member verified as a student on AWS Builder Center, with profile picture and bio
- [ ] Submitted before Sunday 20 December, midnight IST
