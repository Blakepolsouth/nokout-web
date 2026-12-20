import { getStore } from "@netlify/blobs";
import { runTick } from "../netlify/functions/tick.mjs";
import fs from "node:fs";
const s = getStore(); const { blobs } = await s.list({ prefix: "p/" }); const p = await s.get(blobs[0].key);
p.subs = [{ endpoint: "x", keys: {} }]; await s.setJSON("p/" + p.id, p);
const now = Date.now();
await s.setJSON("t/" + p.id, [
  { id: "c60", title: "C with 1 hr asked", grade: "C", early: 60, at: now + 55 * 60e3, done: false },
  { id: "a0", title: "A with none", grade: "A", early: 0, at: now + 10 * 60e3, done: false },
  { id: "bdef", title: "B default", grade: "B", at: now + 10 * 60e3, done: false },
  { id: "bday", title: "B day before", grade: "B", early: 1440, at: now + 20 * 3600e3, done: false },
]);
fs.rmSync("/tmp/nok-pushes.log", { force: true });
console.log(await runTick(now));
console.log(fs.readFileSync("/tmp/nok-pushes.log", "utf8").split("\n").filter(Boolean).map(l => JSON.parse(l)).map(x => x.title + " | " + x.body).join("\n"));
