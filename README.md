# Nokout (web)

Tap one button, say everything on your mind, and Nokout turns it into a sorted to-do list with reminders.
Runs on Netlify. Works as an app on iPhone and Android (Add to Home Screen).

## What it does
- **One button.** Tap, talk, tap again. It splits what you said into separate to-dos and picks out times
  ("call mom at 3", "pay the power bill Friday", "take vitamins every morning", "in 20 minutes").
- **Lists:** Today, Coming up, Anytime, Done. Tap a to-do to change it; tap the circle to check it off.
- **Reminders** as phone notifications at the right time (with Done / 10 more min buttons on Android).
- **Morning rundown** each day at the time you pick.
- **Texts** (optional) for each reminder, if Twilio is set up.
- Private: people join with a family code.

## Netlify settings (Site configuration → Environment variables)
| Name | Needed? | What it is |
|---|---|---|
| `ACCESS_CODE` | Yes | The family code people type to join (not case-sensitive). |
| `ANTHROPIC_API_KEY` | Recommended | Smarter sorting with Claude. Without it, the built-in sorter is used. |
| `OPENAI_API_KEY` | Optional | Turns recordings into text on the server. More reliable on iPhone than the browser's own speech. |
| `TWILIO_SID`, `TWILIO_TOKEN`, `TWILIO_FROM` | Optional | Text messages. `TWILIO_FROM` is your Twilio number like +12295550123. |

Notification keys are created automatically the first time.

## Files
- `public/` the app (index.html, app.css, app.js, sw.js)
- `netlify/functions/api.mjs` join, settings, to-dos, sorting, test, notification buttons, speech-to-text
- `netlify/functions/tick.mjs` runs every minute: sends reminders and morning rundowns
- `netlify/lib/basic.mjs` the built-in sorter (no AI)
- `test/` local tests (`node test/basic.test.mjs`)
