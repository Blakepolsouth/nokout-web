// Shared server code: storage, people, phone notifications, text messages and the AI sorter.
import { getStore } from "@netlify/blobs";
import webpush from "web-push";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { sortBasic } from "./basic.mjs";
import { zoned, partsAt, addDays, validTz } from "./when.mjs";

export const store = () => getStore({ name: "nokout", consistency: "strong" });
export const json = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "content-type": "application/json", "cache-control": "no-store" } });
export const newId = (n = 9) => randomBytes(n).toString("base64url");

export function sameSecret(a, b) {
  const x = Buffer.from(String(a || "")), y = Buffer.from(String(b || ""));
  return x.length > 0 && x.length === y.length && timingSafeEqual(x, y);
}

/* People. Every request after joining carries "x-nok: <id>.<token>". */
export async function person(req) {
  const h = req.headers.get("x-nok") || "", [id, token] = h.split(".");
  if (!id || !token || !/^[\w-]{6,20}$/.test(id)) return null;
  const p = await store().get("p/" + id, { type: "json" });
  return p && sameSecret(p.token, token) ? p : null;
}
export async function people() {
  const s = store(), { blobs } = await s.list({ prefix: "p/" });
  return (await Promise.all(blobs.map(b => s.get(b.key, { type: "json" })))).filter(Boolean);
}
export const savePerson = p => store().setJSON("p/" + p.id, p);
export const tzOf = p => (p && validTz(p.tz) ? p.tz : "America/New_York");
export const publicPerson = p => ({ id: p.id, name: p.name, tz: tzOf(p), hasPush: !!(p.subs && p.subs.length),
  phone: p.phone || "", texts: !!p.texts, morning: p.morning ?? "07:30", tone: p.tone || "friendly", early: p.early ?? 15, house: p.house || "", nudges: p.nudges !== false });

/* To-dos: one list per person. */
export const getTasks = async id => (await store().get("t/" + id, { type: "json" })) || [];
export const saveTasks = (id, list) => store().setJSON("t/" + id, list.slice(-500));

/* Turn what someone said into to-dos and list items. Uses Claude if ANTHROPIC_API_KEY is set, else OpenAI if
   OPENAI_API_KEY is set (the same key that turns voice into words), else the built-in sorter. */
export const aiReady = () => !!(process.env.ANTHROPIC_API_KEY || process.env.OPENAI_API_KEY);
export async function sortSpeech(text, now, tz) {
  if (aiReady()) {
    try { const r = await sortAI(text, now, tz); if (r && (r.items.length || r.lists.length)) return { by: "ai", ...r }; }
    catch (e) { console.log("AI sort failed, using built-in:", e.message); }
  }
  return { by: "basic", items: sortBasic(text, now, tz), lists: [], stash: [], ask: null };
}

async function sortAI(text, now, tz) {
  const p = partsAt(now, tz), wd = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][p.wd];
  const pad = n => String(n).padStart(2, "0");
  const nowLocal = `${p.y}-${pad(p.m)}-${pad(p.d)} ${pad(p.h)}:${pad(p.mi)} (${wd})`;
  const system = `You turn a person's spoken brain-dump into a clean to-do list. Right now it is ${nowLocal} where they are.
Return ONLY JSON: {"tasks":[{"title":"...","when":"YYYY-MM-DDTHH:MM" or null,"repeat":null|"daily"|"weekdays"|"weekly","grade":"A"|"B"|"C","early":null or minutes}],"lists":[{"list":"Grocery","items":["Milk","Eggs"]}],"stash":[{"item":"Birth certificates","place":"in the top dresser drawer"}],"ask":null}
Rules:
- "stash": when they say where they put or keep something ("I put the birth certificates in the top dresser drawer", "the spare key's under the blue pot", "we moved the Christmas lights to the attic"). item = the thing, place = where, in their words. Never include passwords, PINs, combinations or codes.
- "ask": if they ask where something is ("where'd I put my passport?"), put the thing they're looking for here ("passport") and nothing else. Never answer it yourself.
- Things to buy or bring with no time attached go in "lists", not tasks: "we're low on milk", "need mayo from the store", "toothpaste for the grocery list", "napkins for the wedding". List name: the list or store they name ("Walmart", "Home Depot", "Wedding", "Beach Trip"); any grocery store or groceries/food → "Grocery". If they give a time or day ("pick up my prescription at CVS at 3"), it's a task instead.
- One task per separate thing to do.
- Title: short, starts with a verb, no filler ("I need to", "um", "remind me to"), keep names and details. Don't add anything they didn't say.
- "when" is their local time for the reminder. Only set it if they gave a time or day. A day with no time → 09:00. "tonight" → 20:00, "this afternoon" → 15:00, "this evening" → 18:00, "in 20 minutes" → now + 20 min. A bare hour 1-6 with no am/pm means pm. Never set a time in the past.
- "every day/morning" → repeat "daily", "weekdays" → "weekdays", "every Monday" → "weekly" with "when" on the next Monday.
- "grade": A = must do (bills, deadlines, appointments, health, kids, anything they stress as important or have to), B = should do (the normal default), C = nice to do (maybe, someday, whenever, no rush).
- "early": only if they ask for a heads-up before it ("remind me 15 minutes before" → 15, "an hour before" → 60, "the day before" → 1440). Otherwise null. Don't put that phrase in the title.
- If it isn't a to-do at all (small talk), return {"tasks":[]}.`;
  const out = process.env.ANTHROPIC_API_KEY ? await askClaude(system, text) : await askOpenAI(system, text);
  const j = JSON.parse(out.slice(out.indexOf("{"), out.lastIndexOf("}") + 1));
  const lists = (Array.isArray(j.lists) ? j.lists : []).filter(l => l && l.list && Array.isArray(l.items) && l.items.length)
    .map(l => ({ list: String(l.list).slice(0, 30), items: l.items.map(x => String(x).trim().slice(0, 80)).filter(Boolean).map(x => x.charAt(0).toUpperCase() + x.slice(1)) }))
    .filter(l => l.items.length);
  const items = (j.tasks || []).filter(t => t && t.title).map(t => {
    let local = null;
    const m = String(t.when || "").match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/);
    if (m) local = { y: +m[1], m: +m[2], d: +m[3], h: +m[4], mi: +m[5] };
    return { title: String(t.title).slice(0, 200), local, repeat: ["daily", "weekdays", "weekly"].includes(t.repeat) ? t.repeat : null, grade: GRADES.includes(t.grade) ? t.grade : "B", early: earlyOk(t.early) };
  });
  const stash = (Array.isArray(j.stash) ? j.stash : []).filter(x => x && x.item && x.place)
    .map(x => ({ item: String(x.item).slice(0, 80), place: String(x.place).slice(0, 160), said: text.slice(0, 300) }));
  const ask = j.ask && typeof j.ask === "string" ? j.ask.slice(0, 80) : null;
  return { items, lists, stash, ask };
}

/* "Where'd I put it?": the AI may only pick one of the saved things by id (or none). It never writes the answer. */
export async function pickStash(query, entries) {
  if (!aiReady() || !entries.length) return null;
  const system = `You match a question to a saved item. Saved items (id: name):\n${entries.slice(-300).map(e => `${e.id}: ${e.item}`).join("\n")}\n` +
    `Return ONLY JSON {"id":"<id>"} for the saved item that is clearly the same thing they're asking about (e.g. "passport" = "Passports"; "tax stuff" = "Tax papers"), or {"id":null} if none clearly is. Never guess.`;
  const out = process.env.ANTHROPIC_API_KEY ? await askClaude(system, query) : await askOpenAI(system, query);
  const j = JSON.parse(out.slice(out.indexOf("{"), out.lastIndexOf("}") + 1));
  return j && typeof j.id === "string" ? j.id : null;
}

/* Fast, cheap model first; falls back to another name if the account doesn't have it. */
async function tryModels(models, call) {
  let r;
  for (const model of models.filter(Boolean)) {
    const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), 12000);
    r = await call(model, ctl.signal).finally(() => clearTimeout(timer));
    if (r.status !== 404 && r.status !== 400) break;
  }
  if (!r.ok) throw new Error("AI " + r.status + " " + (await r.text()).slice(0, 200));
  return r.json();
}
async function askClaude(system, text) {
  const d = await tryModels([process.env.AI_MODEL, "claude-haiku-5-5", "claude-haiku-4-5"], (model, signal) =>
    fetch("https://api.anthropic.com/v1/messages", { method: "POST", signal,
      headers: { "content-type": "application/json", "x-api-key": process.env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({ model, max_tokens: 1200, system, messages: [{ role: "user", content: text.slice(0, 4000) }] }) }));
  return (d.content || []).map(c => c.text || "").join("");
}
async function askOpenAI(system, text) {
  const d = await tryModels([process.env.AI_MODEL, "gpt-4.1-mini", "gpt-4o-mini"], (model, signal) =>
    fetch("https://api.openai.com/v1/chat/completions", { method: "POST", signal,
      headers: { "content-type": "application/json", authorization: "Bearer " + process.env.OPENAI_API_KEY },
      body: JSON.stringify({ model, temperature: 0, max_tokens: 1200, response_format: { type: "json_object" },
        messages: [{ role: "system", content: system }, { role: "user", content: text.slice(0, 4000) }] }) }));
  return d.choices?.[0]?.message?.content || "";
}

export const GRADES = ["A", "B", "C"];
/* heads-up minutes for one to-do: null = use the person's default (A and B only), 0 = none */
export const earlyOk = v => (v == null || v === "" || !Number.isFinite(+v) ? null : Math.max(0, Math.min(10080, Math.round(+v))));
export const gradeOk = g => (GRADES.includes(g) ? g : "B");

/* A sorted item → a stored to-do. */
export function makeTask(item, tz, now = Date.now()) {
  let at = item.local ? zoned(item.local, tz) : null;
  if (at && at < now - 60e3) at = null;   // never schedule in the past
  return { id: newId(6), title: item.title, at, repeat: item.repeat || null, grade: gradeOk(item.grade), early: earlyOk(item.early), done: false, created: now, sent: null, warned: null };
}

/* Next time for a repeating to-do, after it fires. */
export function nextRepeat(t, tz) {
  if (!t.repeat || !t.at) return null;
  const p = partsAt(t.at, tz);
  let step = t.repeat === "weekly" ? 7 : 1, nd = addDays(p, step);
  if (t.repeat === "weekdays") while (nd.wd === 0 || nd.wd === 6) nd = addDays(nd, 1);
  return zoned({ y: nd.y, m: nd.m, d: nd.d, h: p.h, mi: p.mi }, tz);
}

/* Phone notifications. Signing keys are made once and kept in storage. */
export async function vapidKeys() {
  const s = store();
  let k = await s.get("config/vapid", { type: "json" });
  if (!k || !k.publicKey) { await s.setJSON("config/vapid", webpush.generateVAPIDKeys()); k = await s.get("config/vapid", { type: "json" }); }
  return k;
}
export async function pushTo(p, payload) {
  if (!p.subs || !p.subs.length) return 0;
  const k = await vapidKeys(); webpush.setVapidDetails("mailto:hello@nokout.app", k.publicKey, k.privateKey);
  let sent = 0, dead = [];
  await Promise.all(p.subs.map(async sub => {
    try { await webpush.sendNotification(sub, JSON.stringify(payload), { TTL: 3600, urgency: "high" }); sent++; }
    catch (e) { if (e && (e.statusCode === 404 || e.statusCode === 410)) dead.push(sub.endpoint); }
  }));
  if (dead.length) { p.subs = p.subs.filter(s => !dead.includes(s.endpoint)); await savePerson(p); }
  return sent;
}

/* Text messages through Twilio (only when TWILIO_SID, TWILIO_TOKEN and TWILIO_FROM are set). */
export const textsReady = () => !!(process.env.TWILIO_SID && process.env.TWILIO_TOKEN && process.env.TWILIO_FROM);
export function cleanPhone(s) {
  const d = String(s || "").replace(/[^\d+]/g, "");
  if (/^\+\d{10,15}$/.test(d)) return d;
  if (/^\d{10}$/.test(d)) return "+1" + d;
  if (/^1\d{10}$/.test(d)) return "+" + d;
  return null;
}
export async function textTo(p, body) {
  if (!textsReady() || !p.texts || !p.phone) return false;
  const { TWILIO_SID: sid, TWILIO_TOKEN: tok, TWILIO_FROM: from } = process.env;
  let r;
  try { r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
    method: "POST",
    headers: { authorization: "Basic " + Buffer.from(sid + ":" + tok).toString("base64"), "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ To: p.phone, From: from, Body: body.slice(0, 320) }),
  }); } catch (e) { console.log("Text failed", e.message); return false; }
  if (!r.ok) console.log("Text failed", r.status, (await r.text()).slice(0, 200));
  return r.ok;
}

/* What the reminder says. "tone" is picked in settings. */
const NUDGE = {
  friendly: ["Time for this one.", "You've got this.", "Quick one, then it's off your plate.", "Knock it out."],
  coach: ["Let's go. Knock it out.", "No stalling. Do it now.", "Two minutes of effort. Go.", "Clock's running. Move."],
  plain: [""],
};
export function nudge(p, seed = Date.now()) {
  const list = NUDGE[p.tone] || NUDGE.friendly;
  return list[Math.floor(seed / 60000) % list.length];
}
