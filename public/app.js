// Nokout app: one button → speech → sorted to-dos → reminders.
const $ = id => document.getElementById(id);
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} },
};
const TZ = Intl.DateTimeFormat().resolvedOptions().timeZone;
let KEY = store.get("nok-key"), CFG = null, TASKS = [];

/* ---------- server ---------- */
async function api(path, body) {
  const r = await fetch("/api/" + path, {
    method: body === undefined ? "GET" : "POST",
    headers: { "content-type": "application/json", ...(KEY ? { "x-nok": KEY } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const d = await r.json().catch(() => ({}));
  if (r.status === 401) { signOut(); throw new Error("Please sign in again."); }
  if (!r.ok) throw new Error(d.error || "Something went wrong.");
  return d;
}

/* ---------- start ---------- */
async function boot() {
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
  if (!KEY) return showJoin();
  $("appView").hidden = false;
  try {
    CFG = await api("me");
    if (CFG.me.tz !== TZ) api("me", { tz: TZ }).catch(() => {});
    await loadTasks();
    pushNag();
  } catch (e) { toast(e.message); }
}

function showJoin() {
  $("appView").hidden = true; $("joinView").hidden = false;
  $("joinForm").onsubmit = async e => {
    e.preventDefault(); $("jErr").textContent = "";
    try {
      const d = await api("join", { name: $("jName").value, code: $("jCode").value, tz: TZ });
      KEY = d.key; store.set("nok-key", KEY);
      $("joinView").hidden = true; boot();
      if (!store.get("nok-tour")) showTour();
    } catch (err) { $("jErr").textContent = err.message; }
  };
}

function signOut() { KEY = null; store.set("nok-key", null); location.reload(); }

/* ---------- list ---------- */
async function loadTasks() {
  const [t, l, s] = await Promise.all([api("tasks"), api("lists").catch(() => ({ lists: LISTS })), api("stash").catch(() => ({ stash: STASH }))]);
  TASKS = t.tasks; LISTS = l.lists || {}; STASH = s.stash || []; render(); renderLists(); renderStash();
}

/* ---------- where'd I put it? ---------- */
let STASH = [], stashAll = false;
const fmtDay = ms => new Date(ms).toLocaleDateString([], { month: "short", day: "numeric", year: new Date(ms).getFullYear() !== new Date().getFullYear() ? "numeric" : undefined });
const sWords = s => String(s || "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter(w => w.length > 1 && !["the", "my", "our", "a", "an"].includes(w)).map(w => w.replace(/(?:es|s)$/, ""));
function renderStash() {
  const q = sWords($("stashQ").value);
  let rows = [...STASH].sort((a, b) => b.at - a.at);
  if (q.length) rows = rows.filter(e => { const w = sWords(e.item + " " + e.place); return q.every(x => w.some(y => y.startsWith(x) || x.startsWith(y))); });
  const show = q.length || stashAll ? rows : rows.slice(0, 4);
  const ul = $("stashList"); ul.replaceChildren();
  for (const e of show) {
    const li = document.createElement("li");
    const b = document.createElement("button"); b.className = "spot";
    const it = document.createElement("b"); it.textContent = e.item;
    const pl = document.createElement("span"); pl.textContent = e.place;
    const who = document.createElement("small"); who.textContent = (e.by && e.by !== CFG?.me?.name ? e.by + " · " : "") + fmtDay(e.at);
    b.append(it, pl, who); b.onclick = () => openSpot(e);
    li.append(b); ul.append(li);
  }
  if (q.length && !rows.length) { const li = document.createElement("li"); li.className = "spot-none"; li.textContent = "Nothing saved by that name. Tap Find to search harder."; ul.append(li); }
  $("stashMore").hidden = !!q.length || rows.length <= 4;
  $("stashMore").textContent = stashAll ? "Show fewer" : `Show all ${rows.length}`;
  $("stashSec").hidden = false;
  if (!STASH.length) { const li = document.createElement("li"); li.className = "spot-none"; li.textContent = "Say where you put something: “I put the spare key in the junk drawer.”"; ul.append(li); }
}
$("stashQ").addEventListener("input", renderStash);
$("stashMore").onclick = () => { stashAll = !stashAll; renderStash(); };
$("stashForm").onsubmit = async e => {
  e.preventDefault();
  const q = $("stashQ").value.trim(); if (!q) return;
  try { const d = await api("stash", { op: "ask", q }); showAnswer(d.answer); } catch (err) { toast(err.message); }
};
let editingSpot = null;
function openSpot(e) {
  editingSpot = e; $("spItem").value = e.item; $("spPlace").value = e.place;
  $("spWho").textContent = `${e.by || "Saved"} · ${fmtDay(e.at)}${e.said && e.said !== "Changed by hand" ? ` · “${e.said}”` : ""}`;
  $("spotDlg").showModal();
}
$("spotDlg").addEventListener("close", async () => {
  if ($("spotDlg").returnValue !== "save" || !editingSpot) return;
  try { STASH = (await api("stash", { op: "edit", id: editingSpot.id, item: $("spItem").value, place: $("spPlace").value })).stash; renderStash(); }
  catch (err) { toast(err.message); }
});
$("spDelete").onclick = async () => {
  $("spotDlg").close();
  STASH = (await api("stash", { op: "delete", id: editingSpot.id })).stash; renderStash(); toast("Deleted");
};

/* The answer: only ever what was saved, in the words it was saved with. */
let lastSpoken = "";
function showAnswer(a) {
  if (!a) return;
  const q = a.query || "that";
  const e = a.entry;
  $("toast").hidden = true;
  $("ansHistory").hidden = $("ansOthers").hidden = true;
  if (!e) {
    $("ansKicker").textContent = "Where'd I put it?";
    $("ansItem").textContent = q.charAt(0).toUpperCase() + q.slice(1);
    $("ansPlace").textContent = "You never told me.";
    $("ansQuote").textContent = `I don't have anything saved for “${q}.” Next time you put it somewhere, just say so.`;
    lastSpoken = `You never told me where the ${q} is.`;
  } else {
    $("ansKicker").textContent = a.maybe ? `Closest match for “${q}”` : "Where'd I put it?";
    $("ansItem").textContent = e.item;
    $("ansPlace").textContent = e.place.charAt(0).toUpperCase() + e.place.slice(1);
    const who = e.by && e.by !== CFG?.me?.name ? e.by : "You";
    $("ansQuote").textContent = e.said === "Changed by hand" ? `${who} updated this on ${fmtDay(e.at)}.` : `${who} said on ${fmtDay(e.at)}: “${e.said}”`;
    if (e.history && e.history.length) { $("ansHistory").textContent = `Before that: ${e.history[0].place} (${fmtDay(e.history[0].at)}).`; $("ansHistory").hidden = false; }
    if (a.others && a.others.length) { $("ansOthers").textContent = "Also saved: " + a.others.map(o => `${o.item} (${o.place})`).join(", "); $("ansOthers").hidden = false; }
    lastSpoken = `${a.maybe ? "Closest match: " : ""}${e.item}: ${e.place}.`;
  }
  $("ansDlg").showModal();
  speak(lastSpoken);
}
function speak(text) {
  if (store.get("nok-speak") === "off" || !("speechSynthesis" in window) || !text) return;
  try { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(text); u.rate = 1; speechSynthesis.speak(u); } catch {}
}
$("ansClose").onclick = $("ansOk").onclick = () => { $("ansDlg").close(); try { speechSynthesis.cancel(); } catch {} };
$("ansSpeak").onclick = () => { const was = store.get("nok-speak"); store.set("nok-speak", null); speak(lastSpoken); store.set("nok-speak", was); };

/* first time each feature is used: a one-line tip */
function tipOnce(key, text) { if (store.get("nok-tip-" + key)) return null; store.set("nok-tip-" + key, "1"); return text; }

/* ---------- how it works (4 cards) ---------- */
let tourAt = 0;
function showTour() { tourAt = 0; drawTour(); $("tour").hidden = false; }
function drawTour() {
  const cards = [...document.querySelectorAll(".tour-card")];
  cards.forEach((c, i) => (c.hidden = i !== tourAt));
  [...$("tourDots").children].forEach((d, i) => d.classList.toggle("on", i === tourAt));
  $("tourNext").textContent = tourAt === cards.length - 1 ? "Let's go" : "Next";
}
function endTour() { $("tour").hidden = true; store.set("nok-tour", "1"); }
$("tourNext").onclick = () => { if (tourAt >= 3) endTour(); else { tourAt++; drawTour(); } };
$("tourSkip").onclick = endTour;
$("tourOpen").onclick = () => { $("setDlg").close(); showTour(); };
// swipe between cards
(() => { let x0 = null;
  $("tourCards").addEventListener("touchstart", e => (x0 = e.touches[0].clientX), { passive: true });
  $("tourCards").addEventListener("touchend", e => { if (x0 == null) return; const dx = e.changedTouches[0].clientX - x0; x0 = null;
    if (dx < -40 && tourAt < 3) { tourAt++; drawTour(); } else if (dx > 40 && tourAt > 0) { tourAt--; drawTour(); } });
})();

/* ---------- lists (grocery and friends) ---------- */
let LISTS = {}, openList = null;
function renderLists() {
  const names = Object.keys(LISTS).sort((a, b) => (a === "Grocery" ? -1 : b === "Grocery" ? 1 : (LISTS[b].updated || 0) - (LISTS[a].updated || 0)));
  const box = $("listCards"); box.replaceChildren();
  for (const n of names) {
    const left = LISTS[n].items.filter(i => !i.done).length;
    const b = document.createElement("button"); b.className = "list-card";
    const nm = document.createElement("b"); nm.textContent = n;
    const c = document.createElement("span"); c.textContent = left ? `${left} ${left === 1 ? "item" : "items"}` : "All got";
    b.append(nm, c); b.onclick = () => showList(n);
    box.append(b);
  }
  const add = document.createElement("button"); add.className = "list-card new"; add.textContent = "+ New list";
  add.onclick = () => showList(null);
  box.append(add);
  $("listSec").hidden = false;
  if (openList && LISTS[openList] && $("listDlg").open) drawList();
}
function showList(name) {
  openList = name;
  $("lNameWrap").hidden = !!name; $("lTitle").textContent = name || "New list";
  $("lName").value = ""; $("lText").value = "";
  $("lDelete").hidden = $("lClear").hidden = !name;
  drawList();
  $("listDlg").showModal();
  if (!name) $("lName").focus();
}
function drawList() {
  const ul = $("lItems"); ul.replaceChildren();
  const L = openList && LISTS[openList];
  if (!L) return;
  const items = [...L.items].sort((a, b) => (a.done - b.done) || (a.at - b.at));
  for (const it of items) {
    const li = document.createElement("li"); li.className = "litem" + (it.done ? " done" : "");
    const t = document.createElement("button"); t.className = "lcheck";
    t.setAttribute("aria-label", (it.done ? "Uncheck " : "Check off ") + it.text);
    const box = document.createElement("i"); const tx = document.createElement("span"); tx.textContent = it.text;
    t.append(box, tx);
    if (it.by && it.by !== CFG?.me?.name) { const who = document.createElement("small"); who.textContent = it.by; t.append(who); }
    t.onclick = () => listOp({ op: "toggle", list: openList, id: it.id });
    const x = document.createElement("button"); x.className = "lremove"; x.setAttribute("aria-label", "Remove " + it.text);
    x.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
    x.onclick = () => listOp({ op: "remove", list: openList, id: it.id });
    li.append(t, x); ul.append(li);
  }
}
async function listOp(body) {
  try { LISTS = (await api("lists", body)).lists; renderLists(); drawList(); } catch (e) { toast(e.message); }
}
$("lClose").onclick = () => $("listDlg").close();
$("lAdd").onsubmit = async e => {
  e.preventDefault();
  const text = $("lText").value.trim();
  if (!openList) {
    const n = $("lName").value.trim();
    if (!n) { $("lName").focus(); return; }
    await listOp({ op: "add", list: n, text });
    openList = Object.keys(LISTS).find(k => k.toLowerCase() === n.toLowerCase()) || n;
    if (!LISTS[openList]) LISTS[openList] = { name: openList, items: [] };
    $("lNameWrap").hidden = true; $("lTitle").textContent = openList; $("lDelete").hidden = $("lClear").hidden = false;
  } else if (text) await listOp({ op: "add", list: openList, text });
  $("lText").value = ""; drawList(); $("lText").focus();
};
$("lClear").onclick = () => listOp({ op: "clearDone", list: openList });
$("lDelete").onclick = async () => {
  if (!window.confirm(`Delete the ${openList} list?`)) return;
  await listOp({ op: "delete", list: openList }); $("listDlg").close();
};

const dayKey = ms => new Date(ms).toDateString();
function when(t) {
  if (!t.at) return t.repeat ? "↻ " + repeatWord(t.repeat) : "";
  const d = new Date(t.at), now = new Date();
  const time = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const tom = new Date(now); tom.setDate(now.getDate() + 1);
  let day;
  if (dayKey(t.at) === dayKey(now)) day = "";
  else if (dayKey(t.at) === dayKey(tom)) day = "Tmrw";
  else if (t.at - now < 6 * 864e5 && t.at > now) day = d.toLocaleDateString([], { weekday: "short" });
  else day = d.toLocaleDateString([], { month: "short", day: "numeric" });
  return `${day ? day + " " : ""}${time}${t.repeat ? " ↻" : ""}${t.early ? " · ⏳ " + earlyWord(t.early) : ""}`;
}
const earlyWord = m => m >= 1440 ? "1 day" : m >= 60 ? `${+(m / 60).toFixed(1)} hr` : `${m} min`;
const repeatWord = r => ({ daily: "every day", weekdays: "weekdays", weekly: "every week" }[r] || "");

const gradeOf = t => t.grade || "B";
let showHandled = false;
const rank = t => "ABC".indexOf(gradeOf(t));
const NEXT = { A: "B", B: "C", C: "A" };

function render() {
  const now = Date.now(), endToday = new Date(); endToday.setHours(23, 59, 59, 999);
  const open = TASKS.filter(t => !t.done);
  const groups = [
    ["Today", open.filter(t => t.at && t.at <= endToday).sort((a, b) => rank(a) - rank(b) || a.at - b.at)],
    ["Coming up", open.filter(t => t.at && t.at > endToday).sort((a, b) => a.at - b.at)],
    ["Anytime", open.filter(t => !t.at).sort((a, b) => rank(a) - rank(b) || a.created - b.created)],
    ["Handled", TASKS.filter(t => t.done).sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0))],
  ];
  const box = $("lists"); box.replaceChildren();
  for (const [name, list] of groups) {
    if (!list.length) continue;
    const sec = document.createElement("section"); sec.className = "sec" + (name === "Today" ? " today" : "");
    const h = document.createElement("h2"); h.textContent = name;
    const n = document.createElement("span"); n.className = "n"; n.textContent = list.length; h.append(n);
    const ul = document.createElement("ul"); ul.className = "items";
    for (const t of list) ul.append(row(t, now));
    sec.append(h, ul);
    if (name === "Handled") {
      // tucked away: a small link shows them when you want them
      sec.classList.add("handled-sec");
      const open = showHandled;
      h.replaceChildren();
      const tog = document.createElement("button"); tog.className = "link handled-tog";
      tog.textContent = open ? `Hide handled (${list.length})` : `Handled (${list.length})`;
      tog.onclick = () => { showHandled = !showHandled; render(); };
      h.append(tog);
      ul.hidden = !open;
      if (open) {
        const c = document.createElement("button"); c.className = "link clear-done"; c.textContent = "Clear handled";
        c.onclick = async () => { TASKS = (await api("tasks", { op: "clearDone" })).tasks; render(); };
        sec.append(c);
      }
    }
    box.append(sec);
  }
  $("empty").hidden = TASKS.length > 0;
}

function row(t, now) {
  const li = document.createElement("li"); li.className = "item" + (t.done ? " done" : "");
  const tick = document.createElement("button"); tick.className = "handled";
  tick.textContent = t.done ? "Undo" : "Handled";
  tick.setAttribute("aria-label", (t.done ? "Undo: " : "Handled: ") + t.title);
  tick.onclick = () => (t.done ? setDone(t, false) : handle(t, li));
  const g = gradeOf(t);
  const chip = document.createElement("button"); chip.className = "grade g" + g; chip.textContent = g;
  chip.setAttribute("aria-label", `Grade ${g}. Tap to change to ${NEXT[g]}`);
  chip.onclick = () => setGrade(t, NEXT[g]);
  const body = document.createElement("button"); body.className = "body";
  const b = document.createElement("b"); b.textContent = t.title;
  body.append(b);
  const w = when(t);
  if (w) { const s = document.createElement("small"); s.textContent = w; if (!t.done && t.at && t.at < now) s.className = "late"; body.append(s); }
  body.onclick = () => openEdit(t);
  li.append(body, chip, tick);
  return li;
}

/* "Handled": stamp it, slide it away, offer undo */
async function handle(t, li) {
  const prevAt = t.at;
  li.classList.add("stamped");
  if (navigator.vibrate) try { navigator.vibrate(40); } catch {}
  await new Promise(r => setTimeout(r, matchMedia("(prefers-reduced-motion: reduce)").matches ? 150 : 650));
  try {
    TASKS = (await api("tasks", { op: "edit", id: t.id, done: true })).tasks; render();
    const back = TASKS.find(x => x.id === t.id);
    const rolled = back && !back.done && t.repeat;
    toastUndo(rolled ? `Handled. Next one ${when(back)}` : "Handled", async () => {
      TASKS = (await api("tasks", { op: "edit", id: t.id, done: false, ...(rolled ? { at: prevAt } : {}) })).tasks; render();
    });
  } catch (e) { li.classList.remove("stamped"); toast(e.message); }
}

async function setGrade(t, grade) {
  t.grade = grade; render();
  try { TASKS = (await api("tasks", { op: "edit", id: t.id, grade })).tasks; render(); }
  catch (e) { toast(e.message); }
}

async function setDone(t, done) {
  t.done = done; t.doneAt = done ? Date.now() : null; render();
  try { TASKS = (await api("tasks", { op: "edit", id: t.id, done })).tasks; render(); }
  catch (e) { toast(e.message); }
}

/* ---------- talking ---------- */
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let state = "idle", rec = null, media = null, chunks = [], finalText = "", stopTimer = null, meter = null;

$("talk").onclick = () => {
  if (state === "idle") start();
  else if (state === "listening") stop();
};

function setState(s) {
  state = s;
  const ring = $("ring");
  ring.classList.toggle("listening", s === "listening");
  ring.classList.toggle("sorting", s === "sorting");
  $("talkWord").textContent = s === "listening" ? "Done" : s === "sorting" ? "…" : "Talk";
  $("talk").setAttribute("aria-label", s === "listening" ? "Stop and sort" : s === "sorting" ? "Sorting" : "Tap and talk");
  $("hint").classList.toggle("on", s !== "idle");
  $("hint").textContent = s === "listening" ? "Listening. Tap when you're done." : s === "sorting" ? "Sorting it out…" : "Say it all. I'll sort it.";
  if (s !== "listening") $("ring").style.removeProperty("--lvl");
}

async function start() {
  finalText = ""; showHeard("");
  const useRecorder = CFG && CFG.transcribe && window.MediaRecorder && navigator.mediaDevices;
  // iPhone home-screen apps can't use the built-in speech, so go straight to the keyboard mic there
  if (!useRecorder && (!SR || (isiOS && standalone))) { openType("Tap the mic on your keyboard and talk. Then tap Sort it."); return; }
  setState("listening");
  stopTimer = setTimeout(() => state === "listening" && stop(), 120000);  // 2 minute cap
  startPauseWatch();
  if (useRecorder) return startRecorder();
  startSpeech();
}

function startSpeech() {
  rec = new SR();
  rec.lang = navigator.language || "en-US";
  rec.continuous = true; rec.interimResults = true;
  rec.onresult = e => {
    let interim = "";
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i];
      if (r.isFinal) finalText += (finalText ? " " : "") + r[0].transcript.trim();
      else interim += r[0].transcript;
    }
    showHeard((finalText + " " + interim).trim());
    voiceAt();
  };
  rec.onerror = e => {
    if (e.error === "not-allowed" || e.error === "service-not-allowed") {
      setState("idle"); clearTimeout(stopTimer);
      openType("Tap the mic on your keyboard and talk. Then tap Sort it.");
    }
  };
  rec.onend = () => { if (state === "listening") { try { rec.start(); } catch { stop(); } } };  // keeps going through pauses
  try { rec.start(); } catch { setState("idle"); clearTimeout(stopTimer); openType("Tap the mic on your keyboard and talk. Then tap Sort it."); }
}

async function startRecorder() {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    chunks = [];
    media = new MediaRecorder(stream);
    media.ondataavailable = e => e.data.size && chunks.push(e.data);
    media.start(250);
    levelMeter(stream);
    showHeard("Recording…");
  } catch (err) {
    setState("idle"); clearTimeout(stopTimer);
    micHelp(err && err.name);
  }
}

/* The phone only asks for the mic once. If that was missed or blocked, it won't ask again, so show exactly where to switch it on. */
function micHelp(name) {
  const android = /android/i.test(navigator.userAgent);
  $("micWhy").textContent = name === "NotFoundError"
    ? "This phone didn't hand over a microphone. If another app is using it (a call, a voice memo), close that and try again."
    : "Your phone said no to the microphone without asking. That happens when it was blocked once before, or when Nokout was opened inside another app (like a link in Facebook or Messages).";
  $("micIos").hidden = !isiOS; $("micAndroid").hidden = !android; $("micOther").hidden = isiOS || android;
  $("micDlg").showModal();
}
$("micRetry").onclick = () => { $("micDlg").close(); start(); };
$("micType").onclick = () => { $("micDlg").close(); openType(); };

/* Finish on its own after a pause (about 4 seconds of quiet once they've started talking), with a countdown. */
const PAUSE_MS = 4000;
let lastVoice = 0, heardVoice = false, pauseWatch = null;
function voiceAt() { lastVoice = Date.now(); heardVoice = true; }
function startPauseWatch() {
  heardVoice = false; lastVoice = Date.now(); clearInterval(pauseWatch);
  pauseWatch = setInterval(() => {
    if (state !== "listening") { clearInterval(pauseWatch); return; }
    if (store.get("nok-autostop") === "off" || !heardVoice) return;
    const quiet = Date.now() - lastVoice;
    if (quiet >= PAUSE_MS) { clearInterval(pauseWatch); stop(); return; }
    $("hint").textContent = quiet >= PAUSE_MS - 2600
      ? `Finishing in ${Math.ceil((PAUSE_MS - quiet) / 1000)}… keep talking to add more.`
      : "Listening. Tap when you're done.";
  }, 200);
}

function levelMeter(stream) {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)(), an = ctx.createAnalyser();
    ctx.createMediaStreamSource(stream).connect(an); an.fftSize = 256;
    const buf = new Uint8Array(an.frequencyBinCount);
    const tick = () => {
      if (state !== "listening") { ctx.close(); return; }
      an.getByteTimeDomainData(buf);
      let peak = 0; for (const v of buf) peak = Math.max(peak, Math.abs(v - 128));
      if (peak > 14) voiceAt();   // someone's talking
      $("ring").style.setProperty("--lvl", (1 + Math.min(peak / 128, 1) * .18).toFixed(3));
      meter = requestAnimationFrame(tick);
    };
    tick();
  } catch {}
}

async function stop() {
  clearInterval(pauseWatch);
  clearTimeout(stopTimer);
  if (media) {
    const m = media; media = null;
    setState("sorting"); showHeard("");
    const blob = await new Promise(res => { m.onstop = () => res(new Blob(chunks, { type: m.mimeType || "audio/webm" })); m.stop(); });
    m.stream.getTracks().forEach(t => t.stop());
    try {
      const r = await fetch("/api/transcribe", { method: "POST", headers: { "content-type": blob.type, "x-nok": KEY }, body: blob });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "Couldn't hear that.");
      finalText = d.text || "";
      showHeard(finalText);
    } catch (e) { setState("idle"); toast(e.message); return; }
  } else if (rec) {
    setState("sorting");
    const r = rec; rec = null;
    await new Promise(res => { r.onend = res; try { r.stop(); } catch { res(); } setTimeout(res, 1200); });
  }
  await sortText(finalText);
}

function showHeard(text) { const h = $("heard"); h.textContent = text ? (/^Recording/.test(text) ? text : "Heard: “" + text + "”") : ""; h.hidden = !text; }

async function sortText(text) {
  text = (text || "").trim();
  if (!text) { setState("idle"); toast("I didn't catch anything. Try again."); return; }
  setState("sorting");
  try {
    const d = await api("sort", { text, tz: TZ });
    TASKS = d.tasks; render();
    const n = d.added.length, la = d.listAdds || [], ss = d.stashSaved || [], ans = d.answers || [];
    if (d.lists) { LISTS = d.lists; renderLists(); }
    if (d.stash) { STASH = d.stash; renderStash(); }
    const parts = [];
    if (n) parts.push(`${n} ${n === 1 ? "to-do" : "to-dos"}`);
    const byList = {}; for (const a of la) byList[a.list] = (byList[a.list] || 0) + 1;
    for (const [l, c] of Object.entries(byList)) parts.push(`${c} to ${l}`);
    for (const s of ss) parts.push(`${s.item} → ${s.place}`);
    let msg = parts.length ? (ss.length && !n && !la.length ? "Saved: " : "Added ") + parts.join(", ") : "";
    if (d.secret) msg = (msg ? msg + ". " : "") + "Nokout doesn't keep passwords, PINs or combinations. Use a password manager for those.";
    const tip = (la.length && tipOnce("list", "Tip: tap a list card to check things off in the store.")) || (ss.length && tipOnce("stash", "Tip: later, just ask “where'd I put the " + ss[0].item.toLowerCase() + "?”"));
    if (tip) msg = (msg ? msg + ". " : "") + tip;
    if (msg) toast(msg, n ? d.added.map(t => t.id) : null);
    else if (!ans.length) toast("Didn't find a to-do in that.");
    if (ans.length) showAnswer(ans[0]);
    showHeard(text);   // leave what it heard on screen, so a miss is easy to spot
    if (n && d.added.some(t => t.at)) pushNag(true);
  } catch (e) { toast(e.message); }
  setState("idle");
}

/* typing instead */
function openType(msg) {
  $("typeBox").hidden = false; $("typeIt").hidden = true;
  $("typeText").placeholder = msg ? "Tap the mic on your keyboard and talk…" : "Call mom at 3, pay the power bill Friday, take vitamins every morning";
  if (msg) toast(msg);
  $("typeText").focus();
}
$("typeIt").onclick = () => openType();
$("typeCancel").onclick = () => { $("typeBox").hidden = true; $("typeIt").hidden = false; };
$("typeBox").onsubmit = async e => {
  e.preventDefault();
  const v = $("typeText").value;
  $("typeText").value = ""; $("typeBox").hidden = true; $("typeIt").hidden = false;
  await sortText(v);
};

/* ---------- toast with undo ---------- */
function toastUndo(text, undo) {
  toast(text, []);
  $("toastUndo").onclick = async () => { $("toast").hidden = true; try { await undo(); } catch (e) { toast(e.message); } };
}
let toastTimer = null;
function toast(text, undoIds) {
  $("toastText").textContent = text; $("toast").hidden = false;
  const u = $("toastUndo"); u.hidden = !undoIds;
  u.onclick = async () => {
    $("toast").hidden = true;
    TASKS = (await api("tasks", { op: "delete", ids: undoIds })).tasks; render();
  };
  clearTimeout(toastTimer); toastTimer = setTimeout(() => ($("toast").hidden = true), undoIds ? 7000 : 4000);
}

/* ---------- edit sheet ---------- */
let editing = null;
const pad = n => String(n).padStart(2, "0");
function openEdit(t) {
  editing = t;
  $("eTitle").value = t.title;
  if (t.at) { const d = new Date(t.at); $("eDate").value = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; $("eTime").value = `${pad(d.getHours())}:${pad(d.getMinutes())}`; }
  else { $("eDate").value = ""; $("eTime").value = ""; }
  $("eRepeat").value = t.repeat || "";
  const eSel = $("eEarly"), ev = t.early == null ? "" : String(t.early);
  if (ev && ![...eSel.options].some(o => o.value === ev)) eSel.add(new Option(earlyWord(t.early) + " before", ev));
  eSel.value = ev;
  for (const r of document.querySelectorAll('input[name="eGrade"]')) r.checked = r.value === gradeOf(t);
  $("editDlg").showModal();
}
$("eNoTime").onclick = () => { $("eDate").value = ""; $("eTime").value = ""; $("eRepeat").value = ""; };
$("eDelete").onclick = async () => {
  $("editDlg").close();
  TASKS = (await api("tasks", { op: "delete", id: editing.id })).tasks; render();
  toast("Deleted");
};
$("editDlg").addEventListener("close", async () => {
  if ($("editDlg").returnValue !== "save" || !editing) return;
  let at = null;
  const dv = $("eDate").value, tv = $("eTime").value;
  if (dv || tv) {
    const base = dv ? new Date(dv + "T00:00") : new Date();
    const [h, m] = (tv || "09:00").split(":").map(Number);
    base.setHours(h, m, 0, 0);
    if (!dv && base.getTime() < Date.now()) base.setDate(base.getDate() + 1);
    at = base.getTime();
  }
  try {
    TASKS = (await api("tasks", { op: "edit", id: editing.id, title: $("eTitle").value, at, repeat: $("eRepeat").value || null, early: $("eEarly").value === "" ? null : +$("eEarly").value,
      grade: document.querySelector('input[name="eGrade"]:checked')?.value || "B" })).tasks;
    render();
    if (at) pushNag(true);
  } catch (e) { toast(e.message); }
});

/* ---------- notifications ---------- */
const isiOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone;
const pushPossible = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

function pushNag(force) {
  const need = !CFG?.me?.hasPush || (pushPossible && Notification.permission !== "granted");
  const hasTimed = TASKS.some(t => t.at && !t.done);
  $("pushNag").hidden = !(need && (hasTimed || force));
}

async function turnOnPush() {
  if (isiOS && !standalone) { toast("On iPhone, add Nokout to your Home Screen first (Share → Add to Home Screen)."); return false; }
  if (!pushPossible) { toast("This browser can't do notifications."); return false; }
  const perm = await Notification.requestPermission();
  if (perm !== "granted") { toast("Notifications are blocked. Allow them in settings for this site."); return false; }
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(CFG.vapid) });
  const d = await api("me", { sub: sub.toJSON() });
  CFG.me = d.me; pushNag(); updatePushState();
  toast("Notifications are on");
  return true;
}
function b64(s) { const p = "=".repeat((4 - (s.length % 4)) % 4), raw = atob((s + p).replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from(raw, c => c.charCodeAt(0)); }
$("nagOn").onclick = () => turnOnPush().catch(e => toast(e.message));

/* ---------- settings ---------- */
function updatePushState() {
  const on = CFG.me.hasPush && pushPossible && Notification.permission === "granted";
  $("pushState").textContent = on ? "On for this phone." : "Off for this phone.";
  $("pushOn").hidden = on;
  $("iosHint").hidden = !(isiOS && !standalone);
}
$("openSettings").onclick = () => {
  const me = CFG.me;
  $("sName").value = me.name;
  $("textGroup").hidden = !CFG.textsReady;
  $("sPhone").value = me.phone || ""; $("sTexts").checked = me.texts;
  $("sEarly").value = String(me.early ?? 15);
  $("sHouse").value = me.house || "";
  $("sNudges").checked = me.nudges !== false;
  $("sMornOn").checked = !!me.morning; $("sMorning").value = me.morning || "07:30";
  for (const r of document.querySelectorAll('input[name="tone"]')) r.checked = r.value === me.tone;
  for (const r of document.querySelectorAll('input[name="theme"]')) r.checked = r.value === themePick();
  $("sErr").textContent = "";
  $("aboutLine").textContent = CFG.ai ? "Sorting: smart (AI)." : "Sorting: built-in.";
  $("sSpeak").checked = store.get("nok-speak") !== "off";
  $("sAutostop").checked = store.get("nok-autostop") !== "off";
  updatePushState();
  $("setDlg").showModal();
};
$("pushOn").onclick = () => turnOnPush().catch(e => toast(e.message));
$("testBtn").onclick = async () => {
  try { const d = await api("test", {}); toast(d.pushed ? "Test sent. Check your notifications." : "No notifications set up on this phone yet."); }
  catch (e) { toast(e.message); }
};
$("signOut").onclick = () => { if (confirmSignOut()) signOut(); };
function confirmSignOut() { return window.confirm("Sign out of Nokout on this phone? Your list stays saved."); }
$("setForm").addEventListener("submit", async e => {
  if (e.submitter?.value !== "save") return;
  e.preventDefault();
  const tone = document.querySelector('input[name="tone"]:checked')?.value;
  store.set("nok-speak", $("sSpeak").checked ? null : "off");
  store.set("nok-autostop", $("sAutostop").checked ? null : "off");
  const body = { name: $("sName").value, house: $("sHouse").value, nudges: $("sNudges").checked, early: +$("sEarly").value, morning: $("sMornOn").checked ? $("sMorning").value : null, tone };
  if (CFG.textsReady) { body.phone = $("sPhone").value; body.texts = $("sTexts").checked; }
  try { const d = await api("me", body); CFG.me = d.me; $("setDlg").close(); toast("Saved"); loadTasks().catch(() => {}); }
  catch (err) { $("sErr").textContent = err.message; }
});

/* Look: match the phone, or pick dark (charcoal) / light (ivory); kept on this phone */
const lightQ = matchMedia("(prefers-color-scheme: light)");
const themePick = () => { let t = store.get("nok-theme") || "auto"; if (t === "khaki") t = "light"; if (t === "olive") t = "dark"; return t; };
function applyTheme() {
  const t = themePick(), r = t === "auto" ? (lightQ.matches ? "light" : "dark") : t;
  document.documentElement.dataset.theme = r;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", r === "light" ? "#F6F3EC" : "#1C1D1F");
}
function setTheme(t) { store.set("nok-theme", t === "auto" ? null : t); applyTheme(); }
for (const r of document.querySelectorAll('input[name="theme"]')) r.addEventListener("change", () => setTheme(r.value));
lightQ.addEventListener?.("change", applyTheme);
applyTheme();

/* ---------- get the app (add to home screen) ---------- */
let installEvt = null;
window.addEventListener("beforeinstallprompt", e => { e.preventDefault(); installEvt = e; showGetApp(); });
window.addEventListener("appinstalled", () => { installEvt = null; showGetApp(); toast("Nokout is on your home screen"); });
function showGetApp() {
  const show = !standalone;
  document.querySelectorAll("[data-get-app]").forEach(b => (b.closest("#getAppBar") ? null : (b.hidden = !show)));
  $("getAppBar").hidden = !show;
}
async function getApp() {
  if (installEvt) {                       // Android / Chrome / Edge: the real install prompt
    installEvt.prompt();
    const r = await installEvt.userChoice.catch(() => null);
    installEvt = null;
    if (r && r.outcome === "accepted") return;
  }
  $("iosSteps").hidden = !isiOS; $("otherSteps").hidden = isiOS;
  $("installDlg").showModal();
}
document.querySelectorAll("[data-get-app]").forEach(b => (b.onclick = getApp));
showGetApp();

/* ---------- alert screen (half-screen, like Bird Dog's "On point") ---------- */
let alertNow = null;
function showAlert(a) {
  if (!a || !a.id) return;
  alertNow = a;
  const warn = a.kind === "warn", g = a.grade || "B";
  const at = a.at ? new Date(a.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "";
  $("alertKind").textContent = warn ? `Heads-up · ${a.mins || ""} min out` : "Go time";
  $("alertGrade").textContent = g; $("alertGrade").className = "grade big g" + g;
  $("alertTitle").textContent = a.title;
  $("alertWhen").textContent = warn ? `Due at ${at}` : at ? `Due now · ${at}` : "Due now";
  $("alertLine").textContent = warn ? "" : (a.line || "");
  $("alertLine").hidden = !$("alertLine").textContent;
  $("alertSnooze").hidden = warn;
  $("alertDone").textContent = warn ? "Already done" : "Done";
  const el = $("alert");
  el.className = "alert" + (warn ? " warn" : "") + (g === "A" ? " a" : "");
  el.hidden = $("alertBack").hidden = false;
  requestAnimationFrame(() => el.classList.add("in"));
  if (navigator.vibrate) try { navigator.vibrate(warn ? [120] : [200, 100, 200]); } catch {}
}
function hideAlert() { $("alert").classList.remove("in"); $("alert").hidden = $("alertBack").hidden = true; alertNow = null; }
$("alertX").onclick = $("alertBack").onclick = hideAlert;
document.addEventListener("keydown", e => { if (e.key === "Escape" && !$("alert").hidden) hideAlert(); });
$("alertDone").onclick = async () => {
  const a = alertNow; hideAlert(); if (!a || a.id === "test") return;
  try { TASKS = (await api("tasks", { op: "edit", id: a.id, done: true })).tasks; render(); toast("Handled"); } catch (e) { toast(e.message); }
};
$("alertSnooze").onclick = async () => {
  const a = alertNow; hideAlert(); if (!a || a.id === "test") return;
  try { TASKS = (await api("tasks", { op: "edit", id: a.id, at: Date.now() + 10 * 60e3 })).tasks; render(); toast("Back in 10 minutes"); } catch (e) { toast(e.message); }
};
navigator.serviceWorker?.addEventListener("message", e => { if (e.data?.type === "alert") showAlert(e.data.alert); });
(() => {  // opened by tapping a notification while the app was closed
  const q = new URLSearchParams(location.search).get("alert"); if (!q) return;
  try { history.replaceState(null, "", "/"); setTimeout(() => KEY && showAlert(JSON.parse(q)), 600); } catch {}
})();

/* refresh when coming back to the app, or when a notification button was used */
document.addEventListener("visibilitychange", () => { if (!document.hidden && KEY && CFG) loadTasks().catch(() => {}); });
navigator.serviceWorker?.addEventListener("message", e => { if (e.data?.type === "refresh") loadTasks().catch(() => {}); });

boot();
