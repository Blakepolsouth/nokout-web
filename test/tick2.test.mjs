import { getStore } from "@netlify/blobs";
import { runTick } from "../netlify/functions/tick.mjs";
import fs from "node:fs";
const s = getStore(); const { blobs } = await s.list({ prefix: "p/" }); const p = await s.get(blobs[0].key);
p.subs = [{ endpoint: "x", keys: {} }]; await s.setJSON("p/" + p.id, p);
const now = Date.now();
await s.setJSON("t/" + p.id, [
  { id: "a1", title: "Pay power bill", grade: "A", at: now + 12 * 60e3, done: false },
  { id: "b1", title: "Call mom", grade: "B", at: now + 14 * 60e3, done: false },
  { id: "c1", title: "Clean garage", grade: "C", at: now + 10 * 60e3, done: false },
]);
fs.rmSync("/tmp/nok-pushes.log", { force: true });
console.log("now:", await runTick(now));
console.log("again:", await runTick(now + 60e3));
console.log("at A due:", await runTick(now + 12 * 60e3 + 5e3));
console.log(fs.readFileSync("/tmp/nok-pushes.log", "utf8"));
