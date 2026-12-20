// Runs every minute: sends reminders that are due, and each person's morning rundown.
import { people, getTasks, saveTasks, savePerson, pushTo, textTo, tzOf, nextRepeat, nudge } from "../lib/core.mjs";
import { partsAt, sameDay } from "../lib/when.mjs";

export const config = { schedule: "* * * * *" };

const fmtTime = (ms, tz) => new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" }).format(ms);

export async function runTick(now = Date.now()) {
  const out = { reminders: 0, mornings: 0 };
  for (const p of await people()) {
    const tz = tzOf(p);
    let list = await getTasks(p.id), changed = false;

    // 1. reminders that are due (up to 30 min late, e.g. after a hiccup; older ones are skipped, not spammed)
    for (const t of list) {
      if (t.done || !t.at || t.sent === t.at || t.at > now) continue;
      if (now - t.at <= 30 * 60e3) {
        const line = nudge(p, now);
        await pushTo(p, { title: "👊 " + t.title, body: line || "Reminder", tag: "t-" + t.id, task: t.id, u: p.id, k: p.actKey });
        await textTo(p, `Nokout: ${t.title}${line ? " — " + line : ""}`);
        out.reminders++;
      }
      t.sent = t.at; changed = true;
      // repeating: roll forward to the next time
      if (t.repeat) { let n = nextRepeat(t, tz); while (n && n <= now) n = nextRepeat({ ...t, at: n }, tz); if (n) { t.at = n; t.sent = null; } }
    }

    // 2. morning rundown at the time they picked
    if (p.morning) {
      const lp = partsAt(now, tz), [mh, mm] = p.morning.split(":").map(Number);
      const key = `${lp.y}-${lp.m}-${lp.d}`;
      if (lp.h === mh && lp.mi >= mm && lp.mi < mm + 5 && p.lastMorning !== key) {
        const todays = list.filter(t => !t.done && t.at && t.at >= now - 60e3 && sameDay(partsAt(t.at, tz), lp)).sort((a, b) => a.at - b.at);
        const anytime = list.filter(t => !t.done && !t.at).length;
        const leftover = list.filter(t => !t.done && t.at && t.at < now - 60e3).length;
        if (todays.length || anytime || leftover) {
          const first = todays.slice(0, 3).map(t => `${fmtTime(t.at, tz)} ${t.title}`).join("\n");
          const more = todays.length > 3 ? `\n+${todays.length - 3} more` : "";
          const body = (first || "Nothing timed today.") + more
            + (leftover ? `\n${leftover} left over from before` : "") + (anytime ? `\n${anytime} on the anytime list` : "");
          await pushTo(p, { title: `☀️ Today: ${todays.length} ${todays.length === 1 ? "thing" : "things"}`, body, tag: "morning" });
          out.mornings++;
        }
        p.lastMorning = key; await savePerson(p);
      }
    }
    if (changed) await saveTasks(p.id, list);
  }
  return out;
}

export default async () => { await runTick(); };
