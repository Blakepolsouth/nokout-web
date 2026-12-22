// Lists (grocery, Target, hardware…). Private to each person, unless two people set the same household name
// in Settings: then they share one set of lists (a couple at home), and nobody else sees them.
// Spoken as: "add milk and eggs to the grocery list", "grocery list: bread, coffee", "we need paper towels on the grocery list".
import { store, newId } from "./core.mjs";

const LIST_WORD = "([a-z][a-z'&-]*(?:\\s+[a-z][a-z'&-]*)?)";            // one or two words before "list"
const OWN = "(?:the\\s+|my\\s+|our\\s+|a\\s+)?";
const PATTERNS = [
  // add / put / throw milk and eggs on the grocery list
  new RegExp(`\\b(?:and\\s+|also\\s+|then\\s+|please\\s+)*(?:add|put|throw|stick|toss|write|get)\\s+(.+?)\\s+(?:to|on|onto|in|into|for)\\s+${OWN}${LIST_WORD}\\s+list\\b`, "i"),
  // we need / we're out of milk (on / for) the grocery list
  new RegExp(`\\b(?:and\\s+)?(?:we|i)(?:(?:\\s+are|'re|\\s+am|'m)\\s+out\\s+of|\\s+ran\\s+out\\s+of|\\s+need(?:\\s+to\\s+get)?|\\s+gotta\\s+get)\\s+(.+?)\\s+(?:on|for|to)\\s+${OWN}${LIST_WORD}\\s+list\\b`, "i"),
  // for / on the grocery list: milk, eggs   |   grocery list: milk, eggs
  new RegExp(`\\b(?:and\\s+)?(?:(?:for|on|to)\\s+)?${OWN}${LIST_WORD}\\s+list\\s*(?:[:,-]|\\s+add\\b|\\s+we\\s+need\\b|\\s+needs\\b)?\\s+(.+)$`, "i"),
  // no verb, the whole thing is just items: "melatonin to grocery list", "batteries on the Target list"
  new RegExp(`^\\s*(?:(?:and|also|then|so|um+|uh+|okay|ok|oh|plus)[,\\s]+)*(?!.*\\b(?:remind|call|text|email|pay|meet|appointment)\\b)(.+?)\\s+(?:to|on|onto|for|in|into)\\s+${OWN}${LIST_WORD}\\s+list\\s*[.!]?\\s*$`, "i"),
];

/* Store talk without the word "list": "I need to get mayo at the grocery store", "grab milk from Publix",
   "pick up light bulbs at Home Depot". Anything with a time or day stays a to-do ("pick up meds at CVS at 3"). */
const STORES = "grocery(?:\\s+store)?|groceries|supermarket|(?:the\\s+)?store|publix|kroger|walmart|wal-mart|target|costco|aldi|sam'?s(?:\\s+club)?|home\\s+depot|lowe'?s|winn[- ]dixie|food\\s+lion|piggly\\s+wiggly|harris\\s+teeter|whole\\s+foods|trader\\s+joe'?s|dollar\\s+general|dollar\\s+tree|cvs|walgreens|tractor\\s+supply|bass\\s+pro|academy|ace(?:\\s+hardware)?|the\\s+hardware\\s+store|hardware\\s+store|farmers'?\\s+market";
const STORE_VIA = "(?:at|from|@|for|to)|(?:when|whenever|while|next\\s+time|the\\s+next\\s+time)\\s+(?:i|we)(?:'m|'re|\\s+am|\\s+are)?(?:\\s+(?:go|get|stop|run|swing|head))?(?:\\s+(?:by|in|over))?\\s+(?:at|to|by|in|into)?|on\\s+(?:my|the|our)\\s+way\\s+(?:to|home\\s+from)";
const STORE_RE = new RegExp(`\\b(?:and\\s+|also\\s+|then\\s+|so\\s+|um+\\s+|uh+\\s+|okay\\s+|ok\\s+)*(?:(?:i|we)\\s+)?(?:(?:need|have|got|gotta|want|wanna)\\s+(?:to\\s+)?|should\\s+|must\\s+|remember\\s+to\\s+|don'?t\\s+forget\\s+(?:to\\s+)?|remind\\s+me\\s+to\\s+)?(?:get|buy|grab|pick\\s+up|pickup|order|need|want)\\s+(.+?)\\s+(?:${STORE_VIA})\\s*(?:the\\s+)?(${STORES})\\b`, "i");
const STORE_RE2 = new RegExp(`\\b(?:when|whenever|while|next\\s+time|the\\s+next\\s+time)\\s+(?:i|we)(?:'m|'re|\\s+am|\\s+are)?(?:\\s+(?:go|get|stop|run|head))?\\s+(?:at|to|by|in)?\\s*(?:the\\s+)?(${STORES})\\b[,\\s]+(?:(?:i|we)\\s+(?:need|want|have|gotta|got)\\s+(?:to\\s+)?)?(?:get|buy|grab|pick\\s+up)?\\s*(.+)$`, "i");
const STORE_RE3 = new RegExp(`^\\s*([^,.]{1,40}?)\\s+(?:for|from|at)\\s+(?:the\\s+)?(${STORES})\\s*[.!]?\\s*$`, "i");
const TIMEY = /\b(?:today|tonight|tomorrow|tmrw|morning|afternoon|evening|monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tue|wed|thu|fri|sat|sun|noon|midnight|weekend|next\s+week|every|daily|\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)|at\s+\d{1,2}(?::\d{2})?\b|in\s+\d+\s+(?:min|hour))(?![a-z])/i;
const storeName = st => {
  const n = st.toLowerCase().replace(/^the\s+/, "");
  if (/^(?:grocery(?:\s+store)?|groceries|supermarket|store|publix|kroger|aldi|winn[- ]dixie|food\s+lion|piggly\s+wiggly|harris\s+teeter|whole\s+foods|trader\s+joe'?s)$/.test(n)) return "Grocery";
  if (/hardware/.test(n)) return "Hardware";
  return n.replace(/\b[a-z]/g, c => c.toUpperCase()).replace(/'S\b/g, "'s").replace(/^Cvs$/, "CVS");
};
const NOT_LIST = /^(?:to[- ]?do|todo|task|my|the|our|a|this|that|reminder)s?$/i;

/* Normalize a list name: "groceries", "shopping", "food" → "Grocery". */
export function listName(raw) {
  let n = String(raw || "").toLowerCase().replace(/^(?:the|my|our|a)\s+/, "").replace(/'s$/, "").trim();
  if (/^(?:groceries|grocery|shopping|food|grocery store|store|supermarket)$/.test(n)) return "Grocery";
  n = n.replace(/\s+(?:store|run)$/, "");
  return n.split(/\s+/).map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(" ").slice(0, 30);
}

/* "milk, eggs and a loaf of bread" → ["Milk", "Eggs", "A loaf of bread"] */
export function splitThings(s) {
  return String(s || "")
    .replace(/[.!?]+$/, "")
    .split(/\s*,\s*(?:and\s+|also\s+|plus\s+)?|\s+and\s+also\s+|\s+and\s+|\s+plus\s+|\s+also\s+|\s*;\s*/i)
    .map(x => x.replace(/^(?:some|a\s+couple(?:\s+of)?|more|another|an?|a\s+few|a\s+little)\s+(?=\S)/i, m => (/^(?:an?|some|more|a\s+little)\s+$/i.test(m) ? "" : m)).trim())
    .map(x => x.replace(/^(?:and|also|plus|then)\s+/i, "").replace(/\s+(?:too|as well)$/i, "").trim())
    .filter(x => x.length > 0 && x.length <= 80 && !/^(?:that'?s it|that is all|done)$/i.test(x))
    .map(x => x.charAt(0).toUpperCase() + x.slice(1));
}

/* Pull every list request out of what was said. Returns what's left (for to-dos) and the list adds. */
export function pullLists(text) {
  const adds = [];
  const sentences = String(text || "").split(/(?<=[.!?])\s+|\n+/);
  const left = [];
  for (let s of sentences) {
    let found = true, guard = 0;
    while (found && guard++ < 5) {
      found = false;
      for (const re of PATTERNS) {
        const m = s.match(re);
        if (!m) continue;
        // pattern 3 has the list word first, the others have items first
        const third = re === PATTERNS[2];
        const name = third ? m[1] : m[2], things = third ? m[2] : m[1];
        if (NOT_LIST.test(name.trim())) continue;
        if (TIMEY.test(things) || /\b(?:remind|check|look\s+at|review|update|make|finish|send|share)\b/i.test(s.slice(0, m.index + 1) + things)) {
          // "remind me to check the grocery list at 5" is a to-do about the list, not items for it
          if (re !== PATTERNS[0] && re !== PATTERNS[1]) continue;
          if (TIMEY.test(things)) continue;
        }
        const items = splitThings(things);
        if (!items.length) continue;
        adds.push({ list: listName(name), items });
        s = (s.slice(0, m.index) + " " + s.slice(m.index + m[0].length)).replace(/\s+/g, " ").replace(/^[\s,.;]+|[\s,;]+$/g, "");
        found = true;
        break;
      }
    }
    // store talk: "I need to get mayo at the grocery store"
    let sm, g2 = 0;
    while ((sm = s.match(STORE_RE)) && g2++ < 4) {
      if (TIMEY.test(sm[0]) || TIMEY.test(s.slice(sm.index + sm[0].length, sm.index + sm[0].length + 25))) break;
      const items = splitThings(sm[1]);
      if (!items.length) break;
      adds.push({ list: storeName(sm[2]), items });
      s = (s.slice(0, sm.index) + " " + s.slice(sm.index + sm[0].length)).replace(/\s+/g, " ").replace(/^[\s,.;]+|[\s,;]+$/g, "");
    }
    {   // "next time I'm at the store, I need mayo" and short "mayo for the grocery store"
      let m2;
      if ((m2 = s.match(STORE_RE2)) && !TIMEY.test(m2[0])) {
        const items = splitThings(m2[2]);
        if (items.length) { adds.push({ list: storeName(m2[1]), items }); s = s.slice(0, m2.index); }
      } else if ((m2 = s.match(STORE_RE3)) && !TIMEY.test(m2[0]) && m2[1].split(/\s+/).length <= 5) {
        const items = splitThings(m2[1]);
        if (items.length) { adds.push({ list: storeName(m2[2]), items }); s = ""; }
      }
    }
    const meat = s.replace(/\b(?:um+|uh+|okay|ok|so|and|also|then|like|well|alright|all\s+right|oh)\b/gi, " ").replace(/[^a-z0-9]/gi, "");
    if (meat.length > 2) left.push(s);
  }
  return { rest: left.join(" ").trim(), adds };
}

/* ---- storage: one document per person, or per household ---- */
export const cleanHouse = s => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 30);
export const listKey = p => (p.house ? "lists/h/" + p.house : "lists/p/" + p.id);
export const getLists = async p => (await store().get(listKey(p), { type: "json" })) || {};
export const saveLists = (p, lists) => store().setJSON(listKey(p), lists);

export async function addToLists(p, adds) {
  const who = p.name;
  if (!adds.length) return { lists: await getLists(p), added: [] };
  const lists = await getLists(p), added = [];
  for (const { list, items } of adds) {
    const L = lists[list] || (lists[list] = { name: list, items: [], created: Date.now() });
    for (const text of items) {
      const dupe = L.items.find(i => !i.done && i.text.toLowerCase() === text.toLowerCase());
      if (dupe) continue;
      const it = { id: newId(6), text, done: false, by: who, at: Date.now() };
      L.items.push(it); added.push({ list, text });
    }
    L.items = L.items.slice(-300);
    L.updated = Date.now();
  }
  await saveLists(p, lists);
  return { lists, added };
}
