# Demo video script (under 3 minutes)

Record on a phone held upright, or screen-record the phone. Do not film a sick child. Use an adult volunteer under a blanket and say so on screen.

| Time | What is on screen | What to say |
|---|---|---|
| 0:00–0:18 | Dark room, a wrapped doll or a blanket rising and falling. Title: "Pasli" | "It's 2 AM in January. Her baby has a cough and is breathing fast. Is it a cold, or do they need to go now? Every family asks this several times each winter." |
| 0:18–0:32 | Someone trying to count breaths by eye with a watch, losing count | "The real check is a 60-second breath count on a bare chest. Parents aren't taught it, and you can't undress a baby in a freezing room." |
| 0:32–0:50 | Home screen, age picker, two danger-sign questions | "Pasli asks the child's age and five danger signs. Any yes is red straight away." |
| 0:50–1:25 | Phone propped 30 cm from the volunteer under a razai. Metronome app visible at 50. Count runs; wave is live; result shows about 50 with the heat overlay | "Prop the phone. Nothing touches the child. Thirty seconds. Our volunteer is breathing with a metronome at 50, and Pasli reads it from the blanket. The video never leaves the phone." |
| 1:25–1:40 | Nudge the phone mid-count. Refusal screen | "Bump the phone, and it refuses. It would rather say nothing than guess." |
| 1:40–1:55 | First fast result is yellow; second is red. Hindi voice plays | "One fast count is yellow, because crying raises the rate. Fast twice is red, spoken in Hindi." |
| 1:55–2:20 | Tap "Alert ASHA didi". Second phone: ASHA dashboard shows the alert; she acknowledges. Then show the unanswered path reaching 108 | "The ASHA worker gets the alert. If she doesn't answer, it goes to the nurse. If nobody answers, the parent is told to call 108." |
| 2:20–2:40 | Architecture diagram from the README | "The count runs on the phone, offline. AWS carries the handoff: Step Functions waits for each person, Lambda and DynamoDB store it, Cognito, SNS and EventBridge handle sign-in, SMS and the day-3 follow-up, and Polly made the Hindi voice. Amplify hosts it." |
| 2:40–2:55 | Validation table from the README | "On real infant videos with every breath marked by hand, each count it gave was within two breaths of the annotators, and it refused the videos it could not read. It is a small sample and a counter, not a diagnosis." |
| 2:55–3:00 | Home screen with the snowy scene | "Pasli. Every little breath matters." |

## Before recording

- Use the live site so the AWS path is real. Seed an ASHA first (README, "Deploy your own").
- The stack is in demo mode, so each escalation step waits 30 seconds, not 30 minutes.
- If the camera count refuses in your room, add light or use the torch. For a guaranteed take, the Setup screen has a labelled demo signal; it shows a "demo" banner, so say that it is a demo if you use it.
- Keep the whole video under three minutes; the form rejects longer ones.
