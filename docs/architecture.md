# Architecture

![Architecture diagram](architecture.svg)

## Two halves

**On the phone.** Camera capture, motion tracking, the count and the decision rules all run in the browser, in a Web Worker. The app is an installable PWA that keeps working with no signal. Readings made offline are queued and sent when the phone reconnects. Video is reduced to a few hundred numbers per frame and discarded on the spot.

**On AWS.** Everything after the count: storing readings, alerting a person, waiting for her to respond, escalating, and scheduling the follow-up.

## Request flow

| Step | Route | Handler | What happens |
|---|---|---|---|
| Link a family | `POST /link` | `readings` | Looks up the nurse by her 6-character code and stores the link |
| Save a reading | `POST /readings` | `readings` | Count, age band and checklist to DynamoDB; breathing wave to S3 |
| Raise an alert | `POST /alerts` | `alerts` | Stores the alert and starts the escalation workflow |
| Parent status | `GET /alerts/{id}/status` | `alerts` | "Sent", "Seen", or who to call |
| Worker dashboard | `GET /asha/alerts`, `/asha/followups` | `asha` | Cognito-protected; the nurse sees her alerts, the doctor sees escalated ones |
| Acknowledge | `POST /alerts/{id}/ack` | `asha` | Marks the alert seen and resumes the workflow |
| Outcome | `POST /alerts/{id}/outcome` | `asha` | Visited, referred, at hospital |

## Escalation workflow (Step Functions)

```mermaid
stateDiagram-v2
  [*] --> NotifyASHA
  NotifyASHA --> RecordAck: acknowledged
  NotifyASHA --> NotifyANM: no response
  NotifyANM --> RecordAck: acknowledged
  NotifyANM --> MarkUnanswered: no response
  RecordAck --> ScheduleFollowUp
  ScheduleFollowUp --> [*]
  MarkUnanswered --> [*]
```

Each notify step sends an SMS, stores a task token on the alert, and waits. The acknowledge route returns the token to Step Functions. The wait is 30 minutes per step in standard mode and 30 seconds in fast mode (`EscalationMode`), which makes the whole path easy to show.

## Data model (one DynamoDB table)

In code and keys, the nurse is `asha` and the doctor is `anm`.

| Item | PK | SK |
|---|---|---|
| Nurse profile | `ASHA#<id>` | `PROFILE` |
| Doctor profile | `ANM#<id>` | `PROFILE` |
| Family link | `ASHA#<id>` | `FAMILY#<familyId>` |
| Family | `FAMILY#<familyId>` | `PROFILE` |
| Reading | `FAMILY#<familyId>` | `READING#<time>` |
| Alert | `ASHA#<id>` | `ALERT#<time>#<alertId>` |
| Follow-up | `ASHA#<id>` | `FOLLOWUP#<dueDate>#<alertId>` |

`GSI1` finds a nurse by her code; `GSI2` finds an alert by its id. A family is a random id generated on the phone: no name, no date of birth, no photo.

## Privacy

- Video never leaves the phone.
- A reading is a count, an age band, checklist answers and a breathing wave.
- Sending an alert needs an explicit tap from the parent.
- The S3 bucket is private, encrypted, and expires objects after 90 days.
