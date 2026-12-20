const map = { "@netlify/blobs": new URL("./blobs.mjs", import.meta.url).href, "web-push": new URL("./webpush.mjs", import.meta.url).href };
export async function resolve(spec, ctx, next) { return map[spec] ? { url: map[spec], shortCircuit: true } : next(spec, ctx); }
