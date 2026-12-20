import { getStore } from "@netlify/blobs";
import { runTick } from "../netlify/functions/tick.mjs";
import { zoned } from "../netlify/lib/when.mjs";
import fs from "node:fs";
const s = getStore();
const { blobs } = await s.list({ prefix: "p/" });
const p = await s.get(blobs[0].key);
p.subs = [{ endpoint: "https://push.example/1", keys: {} }]; await s.setJSON("p/" + p.id, p);
const tz = "America/New_York";
const now = zoned({ y: 2026, m: 12, d: 21, h: 7, mi: 31 }, tz);   // Monday 7:31am
let list = await s.get("t/" + p.id);
list.push({ id: "due1", title: "Move the car", at: now - 30e3, repeat: null, done: false, created: 0, sent: null });
list.push({ id: "old1", title: "Ancient", at: now - 3 * 3600e3, repeat: null, done: false, created: 0, sent: null });
list.push({ id: "rep1", title: "Feed the dogs", at: now - 10e3, repeat: "weekdays", done: false, created: 0, sent: null });
await s.setJSON("t/" + p.id, list);
fs.rmSync("/tmp/nok-pushes.log", { force: true });
console.log("run 1", await runTick(now));
console.log("run 2 (same minute, nothing new)", await runTick(now + 20e3));
console.log(fs.readFileSync("/tmp/nok-pushes.log", "utf8"));
const after = await s.get("t/" + p.id);
const rep = after.find(t => t.id === "rep1");
console.log("repeat moved to", new Date(rep.at).toLocaleString("en-US", { timeZone: tz }), "sent:", rep.sent);
// Friday repeat should skip to Monday
const fri = zoned({ y: 2026, m: 12, d: 25, h: 7, mi: 0 }, tz);
rep.at = fri; rep.sent = null; await s.setJSON("t/" + p.id, after);
await runTick(fri + 5e3);
const a2 = (await s.get("t/" + p.id)).find(t => t.id === "rep1");
console.log("weekday repeat after Friday →", new Date(a2.at).toLocaleString("en-US", { timeZone: tz }));
