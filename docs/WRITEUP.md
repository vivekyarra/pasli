# Pasli — project writeup

**Winter Hacks 2026 · Team winter-winners**
**Live:** https://main.drcqn8u9jalgh.amplifyapp.com

## One line

A phone propped beside a sleeping child counts her breaths from the movement of the blanket, tells the parent in Hindi whether that is fast for her age, and alerts the village health worker if it is.

## The person and the moment

It is 2 AM in January. The room is about 6°C. A ten-month-old has had a cough for two days and is now breathing fast under a razai. The nearest doctor is an hour away and costs a day's wage. Her mother has to decide whether this can wait until morning.

Every small child gets several coughs each winter, and nearly all are ordinary colds. The sign health workers use to tell a cold from pneumonia is fast breathing, counted for a full minute on a bare chest. Parents are not taught that count, and a baby cannot be undressed in a freezing room. So families wait, and waiting is the danger. India's own pneumonia campaign, SAANS, runs from 12 November to 28 February for this reason.

## What we built

- A web app that needs no install and no login for parents.
- A contactless 30-second breath count from the phone camera, computed on the phone. Video is never uploaded.
- A quality gate that refuses to give a number when it is not sure, and says why in plain words.
- WHO age cut-offs, a five-question danger-sign checklist that overrides the count, and a required second count before anything turns red.
- A handoff: the ASHA worker is alerted, then the nurse if she does not respond, then the parent is told to call 108. Acknowledged cases get a day-3 follow-up.
- A dashboard for the ASHA with her alerts, follow-ups and a QR code for families to link to her.

No LLM is involved. The count is filters, a spectrum and peak counting, so it is explainable, works offline, and cannot invent a result.

## Where AWS fits

The count itself deliberately does not need the cloud, because a village at 2 AM may not have a signal. AWS carries everything after the count:

- **Step Functions** runs each alert as a workflow that waits for a human: the ASHA's acknowledgement, then the ANM's, then marks it unanswered. This is the centre of the backend.
- **Lambda + API Gateway + DynamoDB** store readings, links and alerts.
- **Cognito** signs in ASHAs and ANMs. **SNS** sends them an SMS. **EventBridge Scheduler** creates the day-3 reminder.
- **Polly** generated the Hindi and English voice lines, which the app caches so they play offline.
- **S3** keeps each reading's waveform for 90 days. **Amplify Hosting** serves the app. **SAM** defines all of it.

Readings made offline are queued on the phone and sent when it reconnects.

## The hard part

Telling breathing from everything else that changes in a video, and knowing when to say nothing.

Our first counter passed every test we had written for it. Then we built a more realistic simulation (a textured blanket moving by a fraction of a pixel, with sensor noise and a lamp that flickers slightly) and it failed badly: with nobody breathing at all, it reported 24 and 42 breaths per minute, which were the flicker rates. The fix was to divide every cell by the brightness of the whole frame before filtering, because a lamp changes the whole picture together and a chest does not. After that, all 50 no-breathing runs were refused.

The same simulation showed what the counter does when conditions get hard: it does not get less accurate, it answers less often. In a dim room under a thick razai it refuses almost every time and offers a tap-along counter instead. We think that is the right failure for this job.

## What we have not done

- We have not yet scored the counter on recordings of real people, and never on a child. The app includes a validation recorder (`#/validate`) with an audio pacer for exactly that, and the README separates simulated results from real ones.
- It is a counter, not a diagnosis, and it says so on every result.
- Reliable SMS to Indian numbers needs sender registration that a hackathon cannot complete.

## What we would do next

Run the paced-breathing protocol on adult volunteers, then seek an ethics-approved study with a paediatric unit, comparing Pasli against a trained counter. If it holds, the natural home is the ASHA's existing winter round during SAANS.
