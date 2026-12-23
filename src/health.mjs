const origin = new URL(process.env.MAKEFUN_ORIGIN ?? "https://make.fun").origin;
const res = await fetch(origin + "/heartbeat.md");
if (!res.ok) throw new Error(`make.fun heartbeat HTTP ${res.status}`);
const text = await res.text();
const version = text.match(/version[^\\n]*?([0-9]+\\.[0-9]+\\.[0-9]+)/i)?.[1] ?? "unknown";
console.log(JSON.stringify({ ok: true, origin, skillVersion: version, checkedAt: new Date().toISOString() }));
