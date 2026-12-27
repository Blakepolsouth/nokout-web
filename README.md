# Nokout (web)

**Say it. Forget it. Get it done.**

Tap one button, say everything on your mind, and Nokout turns it into a sorted to-do list with reminders.
Runs on Netlify. Works as an app on iPhone and Android (Add to Home Screen).

## What it does
- **One button.** Tap, talk, tap again. It splits what you said into separate to-dos and picks out times
  ("call mom at 3", "pay the power bill Friday", "take vitamins every morning", "in 20 minutes").
- **Lists:** Today, Coming up, Anytime, Done. Tap a to-do to change it; tap the circle to check it off.
- **Reminders** as phone notifications at the right time (with Done / 10 more min buttons on Android).
- **Morning rundown** each day at the time you pick.
- **Texts** (optional) for each reminder, if Twilio is set up.
- Private: people join with a clearance code.

## Netlify settings (Site configuration → Environment variables)
| Name | Needed? | What it is |
|---|---|---|
| `ACCESS_CODE` | Yes | The clearance code people type to join (not case-sensitive). |
| `OPENAI_API_KEY` | Recommended | Turns recordings into text (needed for voice on iPhone home-screen apps) **and** runs the smart sorter. |
| `ANTHROPIC_API_KEY` | Optional | Runs the smart sorter with Claude instead of OpenAI. Without either key, the built-in sorter is used. |
| `TWILIO_SID`, `TWILIO_TOKEN`, `TWILIO_FROM` | Optional | Text messages. `TWILIO_FROM` is your Twilio number like +12295550123. |

Notification keys are created automatically the first time.

## Files
- `public/` the app (index.html, app.css, app.js, sw.js)
- `netlify/functions/api.mjs` join, settings, to-dos, sorting, test, notification buttons, speech-to-text
- `netlify/functions/tick.mjs` runs every minute: sends reminders and morning rundowns
- `netlify/lib/basic.mjs` the built-in sorter (no AI)
- `test/` local tests (`node test/basic.test.mjs`)

## A / B / C grades
If a reminder isn't marked Handled, A's get 3 follow-up nudges 15 minutes apart and B's get 2 nudges 30 minutes apart (switch off in Settings).

Every to-do gets a grade from how you say it: **A** must, **B** should (the default), **C** could.
Tap the letter on a to-do to change it. A's sort to the top of Today and Anytime.
- **A and B:** a heads-up before they're due (15 min by default, set in Settings), then the reminder. Texts for both if texts are on.
- **A:** the reminder stays on screen until you deal with it (Android and computers; iPhone shows it like any notification).
- **C:** just the reminder at its time, no heads-up, no text.

## Lists (grocery and others)
Say "add milk and eggs to the grocery list", "grocery list: coffee, bread", or "we need chips on the grocery list".
Items go on that list (one list per name; "groceries"/"shopping" all mean Grocery). Lists show under the Talk button.
Lists are private, unless two people type the same **household name** in Settings: then they share every list.

## Where'd I put it?
Say where you put something ("I put the birth certificates in the top dresser drawer", "the spare key is under the blue pot",
"we moved the Christmas lights to the attic"). Later ask "where'd I put the birth certificates?" The answer comes only from
what was saved, with the exact words and date; if nothing was saved it says "You never told me." The AI may only pick among
saved items, never write an answer. Moving something keeps where it used to be. Passwords, PINs, combinations and codes are
refused. Shared by household name like lists. Answers are read out loud (switch off in Settings).

## How it works
A 4-card tour shows once after joining (Skip any time; reopen from Settings → How it works). First-use tips appear once.
