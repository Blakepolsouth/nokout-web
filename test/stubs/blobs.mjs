// In-memory stand-in for Netlify Blobs, saved to a file so the server and the reminder check share it.
import fs from "node:fs";
const FILE = process.env.BLOB_FILE || "/tmp/nok-blobs.json";
const load = () => { try { return JSON.parse(fs.readFileSync(FILE, "utf8")); } catch { return {}; } };
const save = d => fs.writeFileSync(FILE, JSON.stringify(d));
export function getStore() {
  return {
    async get(k) { const d = load(); return k in d ? d[k] : null; },
    async setJSON(k, v) { const d = load(); d[k] = JSON.parse(JSON.stringify(v)); save(d); },
    async delete(k) { const d = load(); delete d[k]; save(d); },
    async list({ prefix = "" } = {}) { return { blobs: Object.keys(load()).filter(k => k.startsWith(prefix)).map(key => ({ key })) }; },
  };
}
