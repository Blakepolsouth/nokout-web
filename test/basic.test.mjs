import { sortBasic } from "../netlify/lib/basic.mjs";
import { zoned, partsAt } from "../netlify/lib/when.mjs";
const tz = "America/New_York";
const now = zoned({ y: 2026, m: 12, d: 20, h: 10, mi: 7 }, tz); // Sun 10:07
const show = t => t.map(x => `${x.title} | ${x.local ? `${x.local.m}/${x.local.d} ${String(x.local.h).padStart(2,"0")}:${String(x.local.mi).padStart(2,"0")}` : "—"}${x.repeat ? " ↻" + x.repeat : ""}`).join("\n");
const cases = [
 "I need to call mom at 3 and pick up the dry cleaning tomorrow, also pay the electric bill on friday",
 "remind me to take the chicken out in 20 minutes. Then email Coach about Saturday",
 "buy milk eggs and bread",
 "um okay so I gotta mow the yard this afternoon and then text Sarah tonight",
 "take my vitamins every morning",
 "dentist appointment December 28th at 9:30am",
 "call mom and dad at 8",
 "put the trash out every monday night",
 "finish the report by noon tomorrow and send it to Mike",
 "renew car tag next week",
 "workout every weekday at 6am",
 "go to the bank at 9",
];
for (const c of cases) console.log("» " + c + "\n" + show(sortBasic(c, now, tz)) + "\n");
