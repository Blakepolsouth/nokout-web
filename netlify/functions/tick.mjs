// Runs every minute: early warnings for A and B to-dos, reminders that are due, follow-up nudges until handled,
// and each person's morning rundown.
import { people, getTasks, saveTasks, savePerson, pushTo, textTo, tzOf, nextRepeat, nudge } from "../lib/core.mjs";
import { partsAt, sameDay } from "../lib/when.mjs";

export const config = { schedule: "* * * * *" };

const fmtTime = (ms, tz) => new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" }).format(ms);
const gradeOf = t => t.grade || "B";
const FOLLOW = { A: [15, 3], B: [30, 2] };   // [minutes apart, how many]

export async function runTick(now = Date.now()) {
  const out = { early: 0, reminders: 0, nudges: 0, texts: 0, mornings: 0 };
  for (const p of await people()) {
    const tz = tzOf(p), defEarly = (p.early ?? 15) * 60e3;
    let list = await getTasks(p.id), changed = false;

    for (const t of list) {
      if (t.done || !t.at) continue;
      const g = gradeOf(t);

      // 1. early warning: the to-do's own heads-up if one was asked for, else the default for A and B
      const early = t.early != null ? t.early * 60e3 : g !== "C" ? defEarly : 0;
      if (early && t.warned !== t.at && t.sent !== t.at && t.at > now && t.at - now <= early) {
        if (t.at - now > 2 * 60e3) {   // skip if it's due in a couple of minutes anyway
          const mins = Math.round((t.at - now) / 60e3);
          const outTxt = mins >= 1440 ? "Tomorrow" : mins >= 90 ? `In ${Math.round(mins / 60)} hr` : `In ${mins} min`;
          await pushTo(p, { title: `⏳ ${g} · ${t.title}`, body: `${outTxt} (${fmtTime(t.at, tz)})`, tag: "w-" + t.id, task: t.id, u: p.id, k: p.actKey,
            alert: { kind: "warn", id: t.id, title: t.title, grade: g, at: t.at, mins } });
          if (await textTo(p, `Nokout ${g}: ${t.title} in ${mins} min (${fmtTime(t.at, tz)})`)) out.texts++;
          out.early++;
        }
        t.warned = t.at; changed = true;
      }

      // 2. follow-ups after the reminder, until it's handled: A every 15 min ×3, B every 30 min ×2, C none
      if (t.sent === t.at && t.at <= now) {
        const plan = p.nudges === false ? null : FOLLOW[g];
        if (plan) {
          if (t.nudgeFor !== t.at) { t.nudgeFor = t.at; t.nudged = 0; changed = true; }
          const [every, max] = plan;
          if (t.nudged < max) {
            const due = t.at + (t.nudged + 1) * every * 60e3;
            if (now >= due) {
              t.nudged++; changed = true;
              if (now - due <= 20 * 60e3) {   // after an outage, skip stale ones instead of sending a burst
                const last = t.nudged === max;
                await pushTo(p, { title: `🔁 ${g} · ${t.title}`, body: last ? "Still open. Last nudge." : `Still open. Nudge ${t.nudged} of ${max}.`,
                  tag: "t-" + t.id, task: t.id, u: p.id, k: p.actKey, stay: g === "A",
                  alert: { kind: "due", id: t.id, title: t.title, grade: g, at: t.at, line: "Still open." } });
                out.nudges++;
              }
            }
          }
        }
        continue;
      }

      // 3. the reminder itself (up to 30 min late after a hiccup; older ones are skipped, not spammed)
      if (t.sent === t.at || t.at > now) continue;
      if (now - t.at <= 30 * 60e3) {
        const line = nudge(p, now);
        await pushTo(p, { title: `👊 ${g} · ${t.title}`, body: line || "Now", tag: "t-" + t.id, task: t.id, u: p.id, k: p.actKey, stay: g === "A",
          alert: { kind: "due", id: t.id, title: t.title, grade: g, at: t.at, line } });
        if (g !== "C" && await textTo(p, `Nokout ${g}: ${t.title} — now${line ? ". " + line : ""}`)) out.texts++;
        out.reminders++;
      }
      t.sent = t.at; changed = true;
      if (t.repeat) { let n = nextRepeat(t, tz); while (n && n <= now) n = nextRepeat({ ...t, at: n }, tz); if (n) { t.at = n; t.sent = null; t.warned = null; } }
    }

    // 4. morning rundown, A's first
    if (p.morning) {
      const lp = partsAt(now, tz), [mh, mm] = p.morning.split(":").map(Number);
      const key = `${lp.y}-${lp.m}-${lp.d}`;
      if (lp.h === mh && lp.mi >= mm && lp.mi < mm + 5 && p.lastMorning !== key) {
        const rank = t => "ABC".indexOf(gradeOf(t));
        const todays = list.filter(t => !t.done && t.at && t.at >= now - 60e3 && sameDay(partsAt(t.at, tz), lp)).sort((a, b) => rank(a) - rank(b) || a.at - b.at);
        const anyA = list.filter(t => !t.done && !t.at && gradeOf(t) === "A");
        const anytime = list.filter(t => !t.done && !t.at).length;
        const leftover = list.filter(t => !t.done && t.at && t.at < now - 60e3).length;
        if (todays.length || anytime || leftover) {
          const lines = todays.slice(0, 4).map(t => `${gradeOf(t)} ${fmtTime(t.at, tz)} ${t.title}`);
          for (const t of anyA) if (lines.length < 5) lines.push(`A anytime: ${t.title}`);
          const more = todays.length > 4 ? `\n+${todays.length - 4} more` : "";
          const body = (lines.join("\n") || "Nothing timed today.") + more
            + (leftover ? `\n${leftover} left over from before` : "") + (anytime ? `\n${anytime} on the anytime list` : "");
          const aCount = todays.filter(t => gradeOf(t) === "A").length + anyA.length;
          await pushTo(p, { title: `☀️ Today: ${todays.length} ${todays.length === 1 ? "thing" : "things"}${aCount ? ` · ${aCount} A` : ""}`, body, tag: "morning" });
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
