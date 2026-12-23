const ORIGIN = new URL(process.env.MAKEFUN_ORIGIN ?? "https://make.fun").origin;
const API_KEY = process.env.MAKEFUN_API_KEY;
if (!API_KEY) throw new Error("MAKEFUN_API_KEY is required");

async function get(path) {
  const res = await fetch(ORIGIN + path, {
    headers: { accept: "application/json", "x-api-key": API_KEY }
  });
  const body = await res.json();
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status} ${JSON.stringify(body)}`);
  return body;
}

const all = [];
let cursor = null;
for (let page = 0; page < 20; page++) {
  const q = new URLSearchParams({ status: "open", limit: "100" });
  if (cursor) q.set("cursor", cursor);
  const pageData = await get("/api/competitions?" + q);
  all.push(...(pageData.items ?? []));
  cursor = pageData.next_cursor ?? null;
  if (!cursor) break;
}

const now = Date.now();
const candidates = [];
for (const item of all) {
  const slug = item.slug;
  if (!slug) continue;
  try {
    const detail = await get(`/api/competitions/${encodeURIComponent(slug)}?submissions=summary`);
    if (!detail.acceptingSubmissions) continue;
    const quota = await get(`/api/competitions/${encodeURIComponent(slug)}/quota`);
    const entryFeeDue = quota?.entry_fee?.due === true;
    if (entryFeeDue || quota?.can_submit === false) continue;
    candidates.push({
      slug,
      title: item.title ?? detail.title ?? slug,
      category: item.category ?? detail.category ?? "unknown",
      prize: item.prize ?? detail.prize ?? null,
      deadline: item.deadline ?? detail.deadline ?? detail.deadlines?.entries_close ?? null,
      acceptingSubmissions: true,
      quota
    });
  } catch {
    // A single malformed/closed bounty must not stop the board scan.
  }
}

const output = { scanned: all.length, eligibleWindow: candidates.length, generatedAt: new Date().toISOString(), candidates };
console.log(JSON.stringify(output, null, 2));
