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
- Recent counts kept on the phone, shareable with the ASHA or a doctor in one tap.

No LLM is involved. The count is motion tracking, filters, a spectrum and peak counting, so it is explainable, works offline, and cannot invent a result.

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

We broke our own counter three times, each time with a harder test:

1. **Light flicker.** The first counter passed every test we had written. A more realistic simulation (a textured blanket moving by a fraction of a pixel, sensor noise, a lamp that flickers slightly) made it report 24 and 42 breaths per minute with nobody breathing. Those were the flicker rates.
2. **Fitting noise.** To see through a thick razai we pooled the motion of hundreds of image cells. Pooling that many channels can build a convincing wave out of nothing, so each stretch of the wave now uses weights learned only from the rest of the recording.
3. **Real infants.** On AIR-125, a public research set of baby-monitor videos with every breath marked by hand, the counter reported about 19 per minute for three infants whatever their true rate. Those streams refresh the picture only a few times a second, and it was reading the refresh. It now drops repeated frames and refuses when too few real ones remain.

After those fixes, on 124 thirty-second windows of real infant video it gave a count for 28, all within 2 breaths per minute of the human annotators, and refused the rest with a reason. When conditions get hard it does not get less accurate; it answers less often and offers a tap-along counter. We think that is the right failure for this job.

## What we have not done

- The real-infant result is a small sample: the counted windows come from two infants, the videos are overhead monitors rather than a phone at 30 cm, and none of the infants is known to be ill. It is evidence the method works, not a clinical validation.
- We have not yet scored the phone flow itself against a reference. The app includes a validation recorder (`#/validate`) with an audio pacer for that.
- It is a counter, not a diagnosis, and it says so on every result.
- Reliable SMS to Indian numbers needs sender registration that a hackathon cannot complete.

## What we would do next

Run the paced-breathing protocol on adult volunteers, then seek an ethics-approved study with a paediatric unit, comparing Pasli against a trained counter. If it holds, the natural home is the ASHA's existing winter round during SAANS.
