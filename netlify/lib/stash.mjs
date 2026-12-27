// "Where'd I put it?" Remember where things are, in the person's own words, and answer only from what they said.
// Shared the same way as lists: by household name, else private.
import { store, newId } from "./core.mjs";

/* Never store secrets. Cards and papers are fine ("social security card"), numbers and codes are not. */
const SECRET = /\b(?:passwords?|passcodes?|pins?|pin\s+numbers?|combinations?|combo|safe\s+code|code\s+(?:to|for)\s+the\s+\w+|(?:garage|alarm|door|gate|lock|wifi|wi-fi)\s+code|social\s+security\s+number|ssn|(?:credit|debit)\s+card\s+number|account\s+number|routing\s+number|security\s+code|cvv)\b/i;
export const isSecret = s => SECRET.test(String(s || ""));

const PREP = "in\\s+the\\s+back\\s+of|in\\s+the\\s+bottom\\s+of|on\\s+top\\s+of|in\\s+front\\s+of|next\\s+to|underneath|inside|behind|beside|between|above|below|under|into|onto|in|on|at|by|to|with";
const VERB = "put|placed|stuck|stored|left|hid|hidden|keep|kept|moved|stashed|tucked|set|parked|packed|filed|locked";
// "I put the birth certificates in the top dresser drawer", "we moved the Christmas lights to the attic"
const SAID = new RegExp(`^(?:okay|ok|so|um+|uh+|hey|just\\s+so\\s+you\\s+know|for\\s+the\\s+record|note|remember)?[,\\s]*(?:i|we|my\\s+wife|my\\s+husband|\\w+)\\s+(?:just\\s+|finally\\s+|already\\s+)?(?:have\\s+|had\\s+|'ve\\s+)?(${VERB})\\s+(?:the\\s+|my\\s+|our\\s+|his\\s+|her\\s+|a\\s+|an\\s+|all\\s+the\\s+|all\\s+of\\s+the\\s+)?(.+?)\\s+((?:${PREP}))\\s+(.+)$`, "i");
// "The spare key is under the blue flower pot"
const IS = new RegExp(`^(?:the\\s+|my\\s+|our\\s+)(.+?)\\s+(?:is|are)\\s+(?:now\\s+|still\\s+|kept\\s+|stored\\s+|hidden\\s+)?((?:in\\s+the\\s+back\\s+of|in\\s+the\\s+bottom\\s+of|on\\s+top\\s+of|next\\s+to|underneath|inside|behind|under|in))\\s+(?:the|my|our|a)\\s+(.+)$`, "i");
// "Where'd I put the birth certificates?", "where are the Christmas lights", "do you know where my passport is"
const ASK = /^(?:hey[,\s]+|okay[,\s]+|so[,\s]+|um+[,\s]+)*(?:where(?:'d|\s+did|\s+do|\s+does|\s+have|\s+has|'ve)?\s+(?:i|we|you|he|she|they|\w+)\s+(?:put|leave|left|hide|hid|keep|kept|store|stored|stash|stashed|park|parked)|where(?:'s|\s+is|\s+are|\s+were|\s+was|'re)|do\s+you\s+know\s+where|where\s+can\s+i\s+find|where\s+did\s+(?:i|we)\s+(?:put|leave)|what\s+did\s+i\s+do\s+with|remind\s+me\s+where)\s+(?:the\s+|my\s+|our\s+|i\s+put\s+(?:the\s+|my\s+|our\s+)?)?(.+?)(?:\s+(?:is|are|at|again|went|go|was|were))*\s*[?.!]*$/i;
const TIMEY = /\b(?:today|tonight|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday|noon|midnight|o'?clock|a\.?m\.?|p\.?m\.?|minutes?|hours?|every|remind\s+me\s+to)\b|\bat\s+\d/i;
const NOT_THING = /^(?:it|that|this|them|those|these|things?|stuff|mine)$/i;
const NOT_PLACE = /\b(?:list|calendar|to-?do|schedule|agenda|reminders?|tab|budget|account|card\s+on\s+file)\b/i;   // "I put milk on the grocery list" is a list, not a hiding spot

const tidy = s => String(s || "").replace(/^[\s,]+|[\s,.!?]+$/g, "").replace(/\s+/g, " ").trim();
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);

/* One sentence → a saved location, a question, a refused secret, or nothing. */
export function readStash(sentence) {
  const s = tidy(sentence);
  if (!s) return null;
  let m;
  if ((m = s.match(ASK))) {
    const what = tidy(m[1]).replace(/\s+(?:is|are)$/i, "");
    if (what && !NOT_THING.test(what)) return { ask: what };
  }
  if ((m = s.match(SAID)) && !TIMEY.test(s) && !NOT_PLACE.test(m[4])) {
    const verb = m[1].toLowerCase(), item = tidy(m[2]), prep = m[3].toLowerCase().replace(/\s+/g, " "), rest = tidy(m[4]);
    if (!item || NOT_THING.test(item) || item.split(" ").length > 8) return null;
    if (isSecret(item) || isSecret(rest)) return { secret: true };
    // "moved X to the attic" → "the attic"; otherwise keep the preposition: "in the top dresser drawer"
    const place = prep === "to" ? rest : `${prep} ${rest}`;
    return { item, place, said: s, moved: verb === "moved" };
  }
  if ((m = s.match(IS)) && !TIMEY.test(s)) {
    const item = tidy(m[1]); if (!item || item.split(" ").length > 6 || NOT_THING.test(item)) return null;
    if (isSecret(item) || isSecret(m[3])) return { secret: true };
    return { item, place: `${m[2].toLowerCase()} the ${tidy(m[3])}`, said: s, moved: false };
  }
  return null;
}

/* Pull location notes and questions out of a whole brain-dump. What's left goes on to lists and to-dos. */
export function pullStash(text) {
  const saves = [], asks = [], left = [];
  let secret = false;
  for (const raw of String(text || "").split(/(?<=[.!?])\s+|\n+/)) {
    // a sentence can hold "…and I put the keys in the drawer" after a to-do
    const parts = raw.split(/,?\s+(?:and|also|then)\s+(?=(?:i|we)\s+(?:just\s+)?(?:put|placed|stuck|stored|left|hid|kept|moved|stashed|tucked|set|parked)\b)/i);
    for (const p of parts) {
      const r = readStash(p);
      if (!r) { left.push(p); continue; }
      if (r.secret) secret = true;
      else if (r.ask) asks.push(r.ask);
      else saves.push(r);
    }
  }
  return { saves, asks, secret, rest: left.join(" ").trim() };
}

/* ---- matching a question to what was saved: words only, never invented ---- */
const STOP = new Set("the a an my our his her their of for to and in on at is are was were where did i we put".split(" "));
const stem = w => w.replace(/'s$/, "").replace(/(?:ies)$/, "y").replace(/(?:es|s)$/, "");
const words = s => String(s || "").toLowerCase().replace(/[^a-z0-9' ]+/g, " ").split(/\s+/).filter(w => w && !STOP.has(w)).map(stem);
export function bestMatches(query, entries) {
  const q = words(query); if (!q.length) return [];
  const scored = entries.map(e => {
    const w = new Set(words(e.item));
    const hit = q.filter(x => w.has(x) || [...w].some(y => y.length > 3 && x.length > 3 && (y.startsWith(x) || x.startsWith(y)))).length;
    return { e, score: hit / q.length, cover: hit / Math.max(1, w.size) };
  }).filter(x => x.score >= 0.5).sort((a, b) => b.score - a.score || b.cover - a.cover || b.e.at - a.e.at);
  return scored.map(x => x.e);
}

/* ---- storage ---- */
const key = p => (p.house ? "stash/h/" + p.house : "stash/p/" + p.id);
export const getStash = async p => (await store().get(key(p), { type: "json" })) || [];
export const saveStash = (p, list) => store().setJSON(key(p), list.slice(-1000));

export async function addStash(p, saves) {
  if (!saves.length) return { stash: await getStash(p), saved: [] };
  const list = await getStash(p), saved = [];
  for (const s of saves) {
    const now = Date.now();
    // same thing said again (or moved) → update it and keep where it used to be
    const same = bestMatches(s.item, list).find(e => words(e.item).join(" ") === words(s.item).join(" "));
    if (same) {
      same.history = [{ place: same.place, said: same.said, by: same.by, at: same.at }, ...(same.history || [])].slice(0, 5);
      Object.assign(same, { place: s.place, said: s.said, by: p.name, at: now });
      saved.push({ ...same, updated: true });
    } else {
      const e = { id: newId(6), item: cap(s.item), place: s.place, said: s.said, by: p.name, at: now, history: [] };
      list.push(e); saved.push(e);
    }
  }
  await saveStash(p, list);
  return { stash: list, saved };
}

/* Answer a question. Uses only saved entries; `pick` (optional, the AI) may only choose one of them by id. */
export async function answer(p, query, pick) {
  const list = await getStash(p);
  let found = bestMatches(query, list);
  if (!found.length && pick && list.length) {
    try {
      const id = await pick(query, list.map(e => ({ id: e.id, item: e.item })));
      const hit = list.find(e => e.id === id);
      if (hit) return { query, entry: hit, maybe: true };
    } catch (e) { console.log("stash pick failed", e.message); }
  }
  if (!found.length) return { query, entry: null };
  return { query, entry: found[0], others: found.slice(1, 3) };
}
