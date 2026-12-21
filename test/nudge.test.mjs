import { getStore } from "@netlify/blobs";
import { runTick } from "../netlify/functions/tick.mjs";
import fs from "node:fs";
const s = getStore(); const { blobs } = await s.list({ prefix: "p/" }); const p = await s.get(blobs[0].key);
p.subs = [{ endpoint: "x", keys: {} }]; await s.setJSON("p/" + p.id, p);
const t0 = Date.now() + 60e3;
await s.setJSON("t/" + p.id, [
  { id: "a", title: "A thing", grade: "A", early: 0, at: t0, done: false },
  { id: "b", title: "B thing", grade: "B", early: 0, at: t0, done: false },
  { id: "c", title: "C thing", grade: "C", at: t0, done: false },
]);
fs.rmSync("/tmp/nok-pushes.log", { force: true });
for (let m = 1; m <= 120; m++) {
  if (m === 50) { const l = await s.get("t/" + p.id); l.find(x => x.id === "b").done = true; await s.setJSON("t/" + p.id, l); }  // B handled at +49 min
  await runTick(t0 + (m - 1) * 60e3 + 5e3);
}
const lines = fs.readFileSync("/tmp/nok-pushes.log", "utf8").split("\n").filter(Boolean).map(l => JSON.parse(l));
console.log(lines.map(x => x.title + " | " + x.body).join("\n"));
