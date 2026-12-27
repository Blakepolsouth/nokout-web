// Everything the app talks to lives here: /api/join, /api/me, /api/tasks, /api/sort, /api/test, /api/act, /api/transcribe
import { pickStash, aiReady, earlyOk, nextRepeat, gradeOk, json, newId, sameSecret, person, savePerson, publicPerson, tzOf, getTasks, saveTasks, sortSpeech, makeTask,
  vapidKeys, pushTo, textTo, textsReady, cleanPhone, store } from "../lib/core.mjs";
import { validTz } from "../lib/when.mjs";
import { pullStash, addStash, getStash, saveStash, answer, isSecret } from "../lib/stash.mjs";
import { pullLists, addToLists, getLists, saveLists, listName, cleanHouse } from "../lib/lists.mjs";

export const config = { path: "/api/*" };

export default async (req) => {
  const route = new URL(req.url).pathname.replace(/^\/api\//, "").replace(/\/$/, "");
  const body = req.method === "POST" && route !== "transcribe" ? await req.json().catch(() => ({})) : {};
  try {
    switch (route) {
      case "join": return join(body);
      case "act": return act(body);
    }
    const p = await person(req);
    if (!p) return json({ error: "signin" }, 401);
    switch (route) {
      case "me": return req.method === "POST" ? setMe(p, body) : getMe(p);
      case "tasks": return req.method === "POST" ? editTasks(p, body) : json({ tasks: await getTasks(p.id) });
      case "sort": return sort(p, body);
      case "stash": return req.method === "POST" ? editStash(p, body) : json({ stash: await getStash(p) });
      case "lists": return req.method === "POST" ? editLists(p, body) : json({ lists: await getLists(p) });
      case "test": return test(p);
      case "transcribe": return transcribe(req);
    }
    return json({ error: "not found" }, 404);
  } catch (e) {
    console.log(route, e);
    return json({ error: "Something went wrong. Try again." }, 500);
  }
};

async function join({ code, name, tz }) {
  const want = process.env.ACCESS_CODE;
  if (!want) return json({ error: "The app owner hasn't set a clearance code yet (ACCESS_CODE in Netlify)." }, 400);
  if (!sameSecret(String(code || "").trim().toLowerCase(), want.trim().toLowerCase())) return json({ error: "Clearance denied. Check the code with whoever brought you in." }, 403);
  const p = { id: newId(9), token: newId(24), actKey: newId(12), name: String(name || "").trim().slice(0, 40) || "Friend",
    tz: validTz(tz) ? tz : "America/New_York", subs: [], phone: "", texts: false, morning: "07:30", tone: "friendly", joined: Date.now() };
  await savePerson(p);
  return json({ key: p.id + "." + p.token, me: publicPerson(p) });
}

async function getMe(p) {
  const k = await vapidKeys();
  return json({ me: publicPerson(p), vapid: k.publicKey, textsReady: textsReady(),
    ai: aiReady(), transcribe: !!process.env.OPENAI_API_KEY });
}

async function setMe(p, b) {
  if (typeof b.name === "string") p.name = b.name.trim().slice(0, 40) || p.name;
  if (b.tz && validTz(b.tz)) p.tz = b.tz;
  if (b.tone && ["friendly", "coach", "plain"].includes(b.tone)) p.tone = b.tone;
  if ("house" in b) {
    const h = cleanHouse(b.house);
    if (h !== (p.house || "")) {
      // joining a household: bring my own lists along so nothing is lost
      const mine = await getLists(p), myStash = await getStash(p), oldHouse = p.house;
      p.house = h || null;
      if (!oldHouse && myStash.length) {
        const theirs = await getStash(p);
        for (const e of myStash) if (!theirs.some(x => x.item.toLowerCase() === e.item.toLowerCase())) theirs.push(e);
        await saveStash(p, theirs);
      }
      if (!oldHouse && Object.keys(mine).length) {
        const theirs = await getLists(p);
        for (const [n, L] of Object.entries(mine)) {
          const T = theirs[n] || (theirs[n] = { name: n, items: [], created: L.created });
          for (const it of L.items) if (!T.items.some(x => !x.done && x.text.toLowerCase() === it.text.toLowerCase())) T.items.push(it);
        }
        await saveLists(p, theirs);
      }
    }
  }
  if ("nudges" in b) p.nudges = !!b.nudges;
  if ("early" in b) p.early = [0, 5, 10, 15, 30, 60].includes(+b.early) ? +b.early : 15;
  if ("morning" in b) p.morning = b.morning && /^\d{2}:\d{2}$/.test(b.morning) ? b.morning : null;
  if ("phone" in b) {
    if (!b.phone) p.phone = "";
    else { const ph = cleanPhone(b.phone); if (!ph) return json({ error: "That phone number doesn't look right. Use 10 digits." }, 400); p.phone = ph; }
  }
  if ("texts" in b) p.texts = !!b.texts && !!p.phone;
  if (b.sub && b.sub.endpoint) {
    p.subs = (p.subs || []).filter(s => s.endpoint !== b.sub.endpoint);
    p.subs.push({ endpoint: b.sub.endpoint, keys: b.sub.keys });
    p.subs = p.subs.slice(-5);
  }
  if (b.unsub) p.subs = (p.subs || []).filter(s => s.endpoint !== b.unsub);
  await savePerson(p);
  return json({ me: publicPerson(p) });
}

async function sort(p, { text, tz }) {
  text = String(text || "").trim();
  if (!text) return json({ error: "I didn't catch anything. Try again." }, 400);
  if (tz && validTz(tz) && tz !== p.tz) { p.tz = tz; await savePerson(p); }
  const zone = tzOf(p), now = Date.now();
  // 1. "where I put it" notes and "where'd I put it?" questions come out first
  const st = pullStash(text);
  let secret = st.secret;
  // 2. then anything for a list ("add milk to the grocery list")
  const { rest, adds } = pullLists(st.rest);
  let by = "basic", added = [];
  const saves = [...st.saves], asks = [...st.asks];
  const list = await getTasks(p.id);
  if (rest) {
    // 3. the rest is to-dos (the smart sorter may also spot list items, hiding spots or a question)
    const r = await sortSpeech(rest, now, zone);
    by = r.by; added = r.items.map(i => makeTask(i, zone, now));
    for (const l of r.lists || []) adds.push({ list: listName(l.list), items: l.items });
    for (const s of r.stash || []) { if (isSecret(s.item) || isSecret(s.place)) secret = true; else saves.push(s); }
    if (r.ask && !asks.length) asks.push(r.ask);
    // a question or a hiding spot isn't a to-do
    if (asks.length || saves.length) added = added.filter(t => !/^where\b/i.test(t.title) && !saves.some(s => t.title.toLowerCase().includes(s.item.toLowerCase())));
    list.push(...added);
    await saveTasks(p.id, list);
  }
  const L = await addToLists(p, adds);
  const S = await addStash(p, saves);
  const answers = [];
  for (const q of asks.slice(0, 3)) answers.push(await answer(p, q, pickStash));
  return json({ by, added, tasks: list, listAdds: L.added, lists: L.lists, stashSaved: S.saved, stash: S.stash, answers, secret });
}

async function editStash(p, b) {
  if (b.op === "ask") return json({ answer: await answer(p, String(b.q || "").slice(0, 80), pickStash) });
  let list = await getStash(p);
  if (b.op === "delete") list = list.filter(e => e.id !== b.id);
  else if (b.op === "edit") {
    const e = list.find(x => x.id === b.id); if (!e) return json({ error: "That one's gone." }, 404);
    if (isSecret(b.item) || isSecret(b.place)) return json({ error: "Nokout doesn't keep passwords, PINs or combinations." }, 400);
    if (b.place && b.place !== e.place) { e.history = [{ place: e.place, said: e.said, by: e.by, at: e.at }, ...(e.history || [])].slice(0, 5); e.place = String(b.place).slice(0, 160); e.said = "Changed by hand"; e.by = p.name; e.at = Date.now(); }
    if (b.item) e.item = String(b.item).slice(0, 80);
  } else return json({ error: "Unknown change." }, 400);
  await saveStash(p, list);
  return json({ stash: list });
}

async function editLists(p, b) {
  const lists = await getLists(p);
  const name = b.list && (lists[b.list] ? b.list : listName(b.list));
  const L = name && lists[name];
  switch (b.op) {
    case "add": {
      const r = await addToLists(p, [{ list: listName(b.list), items: [String(b.text || "").trim().slice(0, 80)].filter(Boolean) }]);
      return json({ lists: r.lists });
    }
    case "toggle": { const it = L && L.items.find(i => i.id === b.id); if (it) { it.done = !it.done; it.doneBy = it.done ? p.name : null; } break; }
    case "remove": if (L) L.items = L.items.filter(i => i.id !== b.id); break;
    case "clearDone": if (L) L.items = L.items.filter(i => !i.done); break;
    case "delete": if (L) delete lists[name]; break;
    default: return json({ error: "Unknown change." }, 400);
  }
  await saveLists(p, lists);
  return json({ lists });
}

async function editTasks(p, b) {
  let list = await getTasks(p.id);
  const find = id => list.find(t => t.id === id);
  const now = Date.now();
  switch (b.op) {
    case "add": {
      const title = String(b.title || "").trim().slice(0, 200);
      if (!title) return json({ error: "Give it a name." }, 400);
      list.push({ id: newId(6), title, at: num(b.at), repeat: rep(b.repeat), grade: gradeOk(b.grade), early: earlyOk(b.early), done: false, created: now, sent: null, warned: null });
      break;
    }
    case "edit": {
      const t = find(b.id); if (!t) return json({ error: "That to-do is gone." }, 404);
      if (typeof b.title === "string" && b.title.trim()) t.title = b.title.trim().slice(0, 200);
      if ("at" in b) { const at = num(b.at); if (at !== t.at) { t.at = at; t.sent = null; t.warned = null; } }
      if ("grade" in b) t.grade = gradeOk(b.grade);
      if ("early" in b) { t.early = earlyOk(b.early); t.warned = null; }
      if ("repeat" in b) t.repeat = rep(b.repeat);
      if ("done" in b) {
        if (b.done && t.repeat && t.at) {
          // a routine: handled for this time, so roll it to the next one instead of putting it away
          let n = nextRepeat(t, tzOf(p)); while (n && n <= now) n = nextRepeat({ ...t, at: n }, tzOf(p));
          t.lastDone = now; t.at = n; t.sent = null; t.warned = null; t.done = false;
        } else { t.done = !!b.done; t.doneAt = t.done ? now : null; }
      }
      break;
    }
    case "delete": list = list.filter(t => t.id !== b.id && !(b.ids || []).includes(t.id)); break;
    case "clearDone": list = list.filter(t => !t.done); break;
    default: return json({ error: "Unknown change." }, 400);
  }
  // done items older than 3 days drop off
  list = list.filter(t => !t.done || !t.doneAt || now - t.doneAt < 3 * 86400e3);
  await saveTasks(p.id, list);
  return json({ tasks: list });
}
const num = v => (v == null || v === "" ? null : Number.isFinite(+v) ? +v : null);
const rep = v => (["daily", "weekdays", "weekly"].includes(v) ? v : null);

async function test(p) {
  const n = await pushTo(p, { title: "👊 A · Test run", body: "This is what a reminder looks like.", tag: "test", stay: true,
    alert: { kind: "due", id: "test", title: "Test run", grade: "A", at: Date.now(), line: "This is what a reminder looks like." } });
  const t = await textTo(p, "Nokout: texts are working. Reply STOP to stop texts.");
  return json({ pushed: n, texted: t });
}

/* Buttons on a notification (Done / Snooze) come here from the service worker. */
async function act({ u, k, id, a }) {
  if (!u || !/^[\w-]{6,20}$/.test(u)) return json({ error: "bad" }, 400);
  const p = await store().get("p/" + u, { type: "json" });
  if (!p || !sameSecret(p.actKey, k)) return json({ error: "bad" }, 403);
  const list = await getTasks(p.id), t = list.find(x => x.id === id);
  if (!t) return json({ ok: true });
  if (a === "done") {
    const now = Date.now();
    if (t.repeat && t.at) { let n = nextRepeat(t, tzOf(p)); while (n && n <= now) n = nextRepeat({ ...t, at: n }, tzOf(p)); t.lastDone = now; t.at = n; t.sent = null; t.warned = null; }
    else { t.done = true; t.doneAt = now; }
  }
  else if (a === "snooze") { t.at = Date.now() + 10 * 60e3; t.sent = null; t.warned = t.at; t.done = false; }
  await saveTasks(p.id, list);
  return json({ ok: true });
}

/* Optional: recorded audio → text with OpenAI (only when OPENAI_API_KEY is set). Better on iPhone than the browser's own. */
async function transcribe(req) {
  const key = process.env.OPENAI_API_KEY;
  if (!key) return json({ error: "off" }, 501);
  const type = req.headers.get("content-type") || "audio/webm";
  const buf = await req.arrayBuffer();
  if (!buf.byteLength || buf.byteLength > 20e6) return json({ error: "That recording didn't come through." }, 400);
  const ext = type.includes("mp4") ? "mp4" : type.includes("ogg") ? "ogg" : type.includes("wav") ? "wav" : "webm";
  const fd = new FormData();
  fd.append("file", new Blob([buf], { type }), "speech." + ext);
  fd.append("model", process.env.TRANSCRIBE_MODEL || "whisper-1");
  const r = await fetch("https://api.openai.com/v1/audio/transcriptions", { method: "POST", headers: { authorization: "Bearer " + key }, body: fd });
  if (!r.ok) { console.log("transcribe", r.status, (await r.text()).slice(0, 200)); return json({ error: "Couldn't turn that into words. Try again." }, 502); }
  const d = await r.json();
  return json({ text: d.text || "" });
}
