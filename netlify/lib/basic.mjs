// The built-in sorter: no AI needed. Splits what you said into separate to-dos and picks out times
// ("at 3", "tomorrow morning", "in 20 minutes", "friday", "every monday").
import { partsAt, zoned, addDays } from "./when.mjs";

const VERBS = "call|text|email|e-mail|message|buy|get|grab|pick|go|take|pay|send|finish|clean|book|schedule|make|write|check|order|cancel|return|drop|mow|wash|fix|meet|start|submit|review|renew|feed|walk|read|study|practice|work|clear|set|file|sign|print|ship|mail|post|cook|bake|vacuum|sweep|fold|load|unload|empty|change|charge|water|plant|trim|look|find|ask|tell|remind|text|ping|follow|reply|respond|update|prepare|prep|pack|bring|move|put|hang|install|download|upload|backup|back|run|jog|lift|stretch|meditate|journal|call|visit|see|watch|listen|research|plan|organize|sort|throw|toss|recycle|donate|sell|list|post|apply|register|sign|refill|fill|wrap|deliver|drive|park|shower|shave|cut|wrap|thank|invite|rsvp|confirm|double|need|have|gotta|should|must|don't|dont|do|also";
const VERB_RE = new RegExp(`^(?:${VERBS})\\b`, "i");

const FILLER = [
  /^(?:okay|ok|so|um+|uh+|alright|all right|and|also|then|plus|oh|well|like)\b[\s,]*/i,
  /^(?:i\s+(?:need|have|got|gotta|want|wanna|should|must|ought)\s+(?:to\s+)?)/i,
  /^(?:i've\s+got\s+to|i\s+have\s+got\s+to|i'm\s+going\s+to|im\s+going\s+to|i'm\s+gonna|im\s+gonna|i\s+gotta|i\s+got\s+to)\s*/i,
  /^(?:we\s+(?:need|have|should|gotta)\s+(?:to\s+)?)/i,
  /^(?:remind\s+me\s+(?:to\s+)?|reminder\s+(?:to\s+)?|don'?t\s+(?:let\s+me\s+)?forget\s+(?:to\s+)?|make\s+sure\s+(?:i\s+|to\s+)?|remember\s+to\s+|need\s+to\s+|have\s+to\s+|gotta\s+|got\s+to\s+|must\s+)/i,
];

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
const DAYS = { sunday: 0, sun: 0, monday: 1, mon: 1, tuesday: 2, tue: 2, tues: 2, wednesday: 3, wed: 3, thursday: 4, thu: 4, thur: 4, thurs: 4, friday: 5, fri: 5, saturday: 6, sat: 6 };
const NUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, "forty-five": 45, fortyfive: 45, a: 1, an: 1 };
const num = s => (s in NUM ? NUM[s] : parseFloat(s));

/* Finds a heads-up request anywhere in a phrase. Returns the minutes and the phrase with that part (and its wrapper words) taken out. */
const HU_N = "(half\\s+an?|\\d+(?:\\.\\d+)?|an?|one|two|three|four|five|ten|fifteen|twenty|thirty|forty-five|forty|sixty|ninety)";
const HU_U = "(min(?:ute)?s?|hours?|hrs?|hr)";
const HU_TAIL = "(?:\\s+(?:before(?:hand)?|ahead(?:\\s+of\\s+(?:time|it|that|this))?|early|prior(?:\\s+to\\s+(?:it|that|this))?|first))?(?:\\s+(?:that|it|this|then))?";
const HU_A = new RegExp(`\\b(?:a\\s+|an\\s+)?${HU_N}[\\s-]*${HU_U}(?:'s)?\\s+(?:heads[- ]?up|warning|notice|reminder|alert|ping|nudge)${HU_TAIL}`, "i");
const HU_B = new RegExp(`\\b${HU_N}[\\s-]*${HU_U}\\s+(?:before(?:hand)?|ahead(?:\\s+of\\s+(?:time|it|that|this))?|early|prior(?:\\s+to\\s+(?:it|that|this))?)(?:\\s+(?:that|it|this|then))?`, "i");
const HU_DAY = /\b(?:the\s+)?(?:day|night)\s+before(?:\s+(?:that|it|this))?\b/i;
const HU_WRAP = /\b(?:and\s+)?(?:(?:i\s+(?:want|need|would\s+like)|i'?d\s+like|please|also)\s+)*(?:(?:remind|notify|alert|warn|ping|text|tell|nudge)\s+me|(?:send|give|get)\s+me|set\s+(?:a\s+)?(?:reminder|alert)|with)?\s*(?:(?:a|an)\s+)?(?:heads[- ]?up|reminder|warning|notice|alert|nudge)?\s*$/i;
export function headsUp(str) {
  let early = null, m, rest = " " + str + " ";
  const cut = mm => { const i = rest.indexOf(mm[0]); const before = rest.slice(0, i), after = rest.slice(i + mm[0].length);
    rest = before.replace(HU_WRAP, " ") + " " + after.replace(/^\s*(?:that|it|this)\b/i, " "); };
  const mins = (n, u) => { const half = /half/i.test(n); const v = half ? 0.5 : num(n.toLowerCase()); const r = /^h/i.test(u) || half ? v * 60 : v; return Math.round(half && /^m/i.test(u) ? 30 : r); };
  if ((m = rest.match(HU_A)) || (m = rest.match(HU_B))) { early = mins(m[1], m[2]); cut(m); }
  else if ((m = rest.match(HU_DAY))) { early = 1440; cut(m); }
  if (early != null) rest = rest.replace(/\b(?:remind|notify|alert|warn|ping)\s+me\s*$/i, " ").replace(/\s+/g, " ");
  return { early: early || early === 0 ? early : null, rest };
}

/* 1. Split a ramble into separate to-dos. */
export function splitItems(text) {
  const out = [];
  const chunks = String(text || "")
    .replace(/\s+/g, " ")
    .split(/(?<=[.!?;])\s+|\n+|[.!?;]$/);
  for (let c of chunks) {
    c = c.replace(/[.!?;]+$/, "").trim();
    if (!c) continue;
    // split on joining words; keep the pieces that start like a new to-do
    const parts = c.split(/,\s*(?:and\s+)?(?:then\s+)?|\s+and\s+then\s+|\s+and\s+also\s+|\s+also\s+|\s+then\s+|\s+plus\s+|\s+and\s+/i);
    let cur = "";
    const seps = c.match(/,\s*(?:and\s+)?(?:then\s+)?|\s+and\s+then\s+|\s+and\s+also\s+|\s+also\s+|\s+then\s+|\s+plus\s+|\s+and\s+/gi) || [];
    parts.forEach((p, i) => {
      const piece = p.trim();
      if (i === 0) { cur = piece; return; }
      const sep = seps[i - 1] || " ";
      const stripped = cleanFront(piece);
      const words = stripped.split(/\s+/).filter(Boolean).length;
      const startsNew = VERB_RE.test(piece) || VERB_RE.test(stripped) || /^(?:i|we|maybe)\b/i.test(piece) || /^(?:remind|don'?t)\b/i.test(piece)
        || (sep.includes(",") && words >= 3);   // after a comma, a longer phrase is its own to-do; "eggs, milk" stays together
      // "at 3 and 4" or "mom and dad" stay together
      if (startsNew && cur) { out.push(cur); cur = piece; }
      else cur = cur + sep + piece;
    });
    if (cur) out.push(cur);
  }
  // "…, remind me 15 minutes before" or "I want a 30 minute heads up" belongs to the to-do just before it
  const merged = [];
  for (const x of out.map(x => x.trim()).filter(x => x.length > 1)) {
    const hu = headsUp(x);
    const leftover = hu.rest.replace(/[^a-z0-9]+/gi, " ").trim();
    if (merged.length && hu.early != null && !leftover) merged[merged.length - 1] += " " + x;
    else merged.push(x);
  }
  return merged;
}

function cleanFront(s) {
  let prev;
  do { prev = s; for (const r of FILLER) s = s.replace(r, ""); s = s.trim(); } while (s !== prev);
  return s;
}

/* 2. Pull a time out of one to-do. Returns { title, local: {y,m,d,h,mi} | null, repeat }. */
export function readOne(raw, now, tz) {
  const today = partsAt(now, tz);
  let s = " " + raw + " ";
  let day = null, h = null, mi = 0, ampm = null, rel = null, repeat = null, partOfDay = null;
  const take = re => { const m = s.match(re); if (m) s = s.replace(m[0], " "); return m; };

  // repeats
  let m;
  if ((m = take(/\b(?:every\s*day|everyday|daily|each\s+day)\b/i))) repeat = "daily";
  else if ((m = take(/\b(?:every\s+weekday|weekdays|each\s+weekday)\b/i))) repeat = "weekdays";
  else if ((m = take(/\bevery\s+(morning|afternoon|evening|night)\b/i))) { repeat = "daily"; partOfDay = m[1].toLowerCase(); }
  else if ((m = take(/\bevery\s+(sunday|monday|tuesday|wednesday|thursday|friday|saturday|sun|mon|tues?|wed|thu(?:rs?)?|fri|sat)\b(?:\s+(morning|afternoon|evening|night))?/i))) {
    repeat = "weekly"; const want = DAYS[m[1].toLowerCase()]; if (m[2]) partOfDay = m[2].toLowerCase();
    let n = (want - today.wd + 7) % 7; day = addDays(today, n); day.__weekly = true;
  }
  else if ((m = take(/\b(?:every\s+week|weekly)\b/i))) repeat = "weekly";

  // heads-up asked for: "remind me 15 minutes before", "an hour before", "the day before", "30 min ahead of time"
  // heads-up asked for ("remind me 30 minutes before", "a 30 minute heads up", "an hour's notice", "the day before")
  const hu = headsUp(s);
  const early = hu.early;
  s = hu.rest;

  // relative: in 20 minutes / in an hour / in half an hour / in 2 days
  if ((m = take(/\bin\s+(?:about\s+)?half\s+an?\s+hour\b/i))) rel = 30 * 60e3;
  else if ((m = take(/\bin\s+(?:about\s+)?(\d+(?:\.\d+)?|an?|one|two|three|four|five|six|seven|eight|nine|ten|fifteen|twenty|thirty|forty|forty-five)\s*(min(?:ute)?s?|hours?|hrs?|days?|weeks?)\b/i))) {
    const n = num(m[1].toLowerCase()), u = m[2].toLowerCase();
    rel = u.startsWith("min") ? n * 60e3 : u.startsWith("h") ? n * 3600e3 : u.startsWith("d") ? n * 86400e3 : n * 7 * 86400e3;
    if (/^d|^w/.test(u)) { const t = partsAt(now + rel, tz); day = { y: t.y, m: t.m, d: t.d }; rel = null; }
  }

  // days
  if (!day) {
    if ((m = take(/\b(?:the\s+)?day\s+after\s+tomorrow\b/i))) day = addDays(today, 2);
    else if ((m = take(/\btomorrow(?:\s+(morning|afternoon|evening|night))?\b|\btmrw\b/i))) { day = addDays(today, 1); if (m[1]) partOfDay = m[1].toLowerCase(); }
    else if ((m = take(/\btonight\b/i))) { day = today; partOfDay = "night"; }
    else if ((m = take(/\b(?:this\s+)?(morning|afternoon|evening)\b/i))) { day = today; partOfDay = m[1].toLowerCase(); }
    else if ((m = take(/\btoday\b/i))) day = today;
    else if ((m = take(/\b(?:this\s+)?weekend\b/i))) { day = addDays(today, (6 - today.wd + 7) % 7 || (today.wd === 6 ? 0 : 7)); }
    else if ((m = take(/\bnext\s+week\b/i))) { day = addDays(today, ((1 - today.wd + 7) % 7) || 7); }
    else if ((m = take(/(?<!\b(?:about|for|after|before|until|since|from)\s+)\b(?:on\s+)?(next\s+|this\s+)?(sunday|monday|tuesday|wednesday|thursday|friday|saturday|sun|mon|tues?|wed|thu(?:rs?)?|fri|sat)\b(?:\s+(morning|afternoon|evening|night))?/i))) {
      const want = DAYS[m[2].toLowerCase()];
      let n = (want - today.wd + 7) % 7; if (n === 0) n = 7;
      day = addDays(today, n); if (m[3]) partOfDay = m[3].toLowerCase();
    }
    else if ((m = take(/\b(?:on\s+)?(jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b/i))) {
      const mo = MONTHS[m[1].toLowerCase().slice(0, m[1].toLowerCase().startsWith("sept") ? 4 : 3)] || MONTHS[m[1].toLowerCase().slice(0, 3)];
      let y = today.y; if (mo < today.m || (mo === today.m && +m[2] < today.d)) y++;
      day = { y, m: mo, d: +m[2] };
    }
    else if ((m = take(/\b(?:on\s+)?the\s+(\d{1,2})(?:st|nd|rd|th)\b/i))) {
      let y = today.y, mo = today.m; const d = +m[1];
      if (d < today.d) { mo++; if (mo > 12) { mo = 1; y++; } }
      day = { y, m: mo, d };
    }
  }

  // clock time
  if ((m = take(/\b(?:at\s+|by\s+|around\s+)?noon\b/i))) { h = 12; ampm = "pm"; }
  else if ((m = take(/\b(?:at\s+|by\s+)?midnight\b/i))) { h = 23; mi = 59; ampm = "pm"; }
  else if ((m = take(/\b(?:at|by|around|@)\s+(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?|o'?clock)?(?=[\s,.;!?]|$)/i))
        || (m = take(/\b(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)(?=[\s,.;!?]|$)/i))
        || (m = take(/\b(\d{1,2}):(\d{2})\b()/))) {
    h = +m[1]; mi = m[2] ? +m[2] : 0;
    const ap = (m[3] || "").toLowerCase().replace(/\./g, "");
    if (ap === "am" || ap === "pm") ampm = ap;
    if (h > 23 || mi > 59) { h = null; mi = 0; }
  }

  // build the local time
  let local = null;
  if (rel != null) {
    const t = partsAt(now + rel, tz); local = { y: t.y, m: t.m, d: t.d, h: t.h, mi: t.mi };
  } else if (h != null || day || partOfDay || repeat) {
    const base = day || today;
    let hh = h, mm = mi;
    if (hh == null) {
      hh = { morning: 9, afternoon: 15, evening: 18, night: 20 }[partOfDay] ?? 9; mm = 0;
    } else if (ampm === "pm" && hh < 12) hh += 12;
    else if (ampm === "am" && hh === 12) hh = 0;
    else if (!ampm && hh >= 1 && hh <= 11) {
      // no am/pm said: use the part of day if given, else guess (1-6 → afternoon, 7-11 → morning)
      if (partOfDay && partOfDay !== "morning") hh += 12;
      else if (!partOfDay && hh <= 6) hh += 12;
    }
    local = { y: base.y, m: base.m, d: base.d, h: hh, mi: mm };
    // a time with no day that already passed today → if we guessed morning try the evening, else tomorrow
    if (!day) {
      let at = zoned(local, tz);
      if (at <= now) {
        if (!ampm && h != null && hh < 12 && hh + 12 <= 23 && zoned({ ...local, h: hh + 12 }, tz) > now) local.h = hh + 12;
        else { const nd = addDays(today, 1); local = { ...local, y: nd.y, m: nd.m, d: nd.d }; }
      }
    }
    // weekdays repeat that lands on a weekend → move to Monday
    if (repeat === "weekdays") {
      const wd = new Date(Date.UTC(local.y, local.m - 1, local.d)).getUTCDay();
      const add = wd === 6 ? 2 : wd === 0 ? 1 : 0;
      if (add) { const nd = addDays(local, add); local = { ...local, y: nd.y, m: nd.m, d: nd.d }; }
    }
  }

  // tidy the title
  let title = s.replace(/\s+/g, " ").trim();
  title = cleanFront(title)
    .replace(/\s+(?:on|at|by|around|for|in)\s*$/i, "")
    .replace(/^(?:to|on|at|by)\s+/i, "")
    .replace(/\s+(?:please|thanks|thank you)$/i, "")
    .replace(/^(?:maybe|urgent:?|important:?)\s+/i, "")
    .replace(/\s+(?:sometime|someday|some day|eventually|whenever|at some point|no rush)$/i, "")
    .replace(/\s+,/g, ",").replace(/^[,\s]+|[,\s]+$/g, "")
    .trim();
  if (!title) title = raw.trim();
  title = title.charAt(0).toUpperCase() + title.slice(1);
  return { title, local, repeat, grade: gradeOf(raw, local, now, tz), early };
}

/* A = must, B = should, C = could. Guessed from the words used; anything unclear is B. */
const A_WORDS = /\b(?:must|urgent|asap|important|critical|deadline|due|don'?t forget|can'?t forget|make sure|bill|pay|rent|appointment|dentist|doctor|meds?|medicine|pick up (?:the )?kids?|court|tax(?:es)?)\b/i;
const C_WORDS = /\b(?:maybe|might|sometime|some ?day|eventually|when i get a chance|if i (?:can|have time)|would be nice|could|whenever|no rush|at some point|think about)\b/i;
export function gradeOf(raw, local, now, tz) {
  const s = " " + raw + " ";
  if (C_WORDS.test(s)) return "C";
  if (A_WORDS.test(s)) return "A";
  return "B";
}

export function sortBasic(text, now, tz) {
  return splitItems(text).map(x => readOne(x, now, tz)).filter(x => x.title.length > 1);
}
