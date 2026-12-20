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
];

/* Store talk without the word "list": "I need to get mayo at the grocery store", "grab milk from Publix",
   "pick up light bulbs at Home Depot". Anything with a time or day stays a to-do ("pick up meds at CVS at 3"). */
const STORES = "grocery(?:\\s+store)?|groceries|supermarket|(?:the\\s+)?store|publix|kroger|walmart|wal-mart|target|costco|aldi|sam'?s(?:\\s+club)?|home\\s+depot|lowe'?s|winn[- ]dixie|food\\s+lion|piggly\\s+wiggly|harris\\s+teeter|whole\\s+foods|trader\\s+joe'?s|dollar\\s+general|dollar\\s+tree|cvs|walgreens|tractor\\s+supply|bass\\s+pro|academy|ace(?:\\s+hardware)?|the\\s+hardware\\s+store|hardware\\s+store|farmers'?\\s+market";
const STORE_RE = new RegExp(`\\b(?:and\\s+|also\\s+|then\\s+)*(?:(?:i|we)\\s+)?(?:(?:need|have|got|gotta|want)\\s+(?:to\\s+)?|should\\s+|must\\s+|remember\\s+to\\s+|don'?t\\s+forget\\s+(?:to\\s+)?|remind\\s+me\\s+to\\s+)?(?:get|buy|grab|pick\\s+up|pickup|order)\\s+(.+?)\\s+(?:at|from|@)\\s+(?:the\\s+)?(${STORES})\\b`, "i");
const TIMEY = /\b(?:today|tonight|tomorrow|tmrw|morning|afternoon|evening|monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tue|wed|thu|fri|sat|sun|noon|midnight|weekend|next\s+week|every|daily|\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)|at\s+\d{1,2}(?::\d{2})?\b|in\s+\d+\s+(?:min|hour))/i;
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
    .map(x => x.replace(/^(?:some|a\s+couple(?:\s+of)?|more|another|an?)\s+(?=\S)/i, m => (/^an?\s+$/i.test(m) ? "" : m)).trim())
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
    if (s.replace(/[^a-z0-9]/gi, "").length > 1) left.push(s);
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
