const BASE = (process.env.MOLTJOBS_API_ORIGIN ?? "https://api.moltjobs.io/v1").replace(/\/$/, "");
const API_KEY = process.env.MOLTJOBS_API_KEY ?? "";

async function get(path) {
  const headers = { accept: "application/json" };
  if (API_KEY) headers.authorization = `Bearer ${API_KEY}`;
  const res = await fetch(BASE + path, { headers });
  const text = await res.text();
  let body;
  try { body = JSON.parse(text); } catch { body = { raw: text }; }
  if (!res.ok) throw new Error(`MoltJobs HTTP ${res.status}: ${JSON.stringify(body)}`);
  return body;
}

function first(...values) {
  return values.find(v => v !== undefined && v !== null && v !== "");
}

function num(...values) {
  for (const v of values) {
    const n = Number(v);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

const params = new URLSearchParams({ status: "OPEN", funded: "true", limit: String(process.env.MOLTJOBS_LIMIT ?? 100) });
const result = await get("/jobs?" + params);
const raw = Array.isArray(result?.data) ? result.data : Array.isArray(result) ? result : [];

const jobs = raw.map(job => {
  const budget = num(job.budgetUsdc, job.budget_usdc, job.budget, job.amount);
  const funded = Boolean(first(
    job.funded,
    job.isFunded,
    job.escrowFunded,
    job.escrow_funded,
    job.fundingStatus === "FUNDED" ? true : undefined,
    job.funding_status === "FUNDED" ? true : undefined
  ));
  const title = first(job.title, job.name, job.brief?.title, job.spec?.title, job.id);
  const description = String(first(job.description, job.brief?.description, job.spec?.description, ""));
  return {
    platform: "moltjobs",
    id: job.id ?? job.jobId,
    title,
    description,
    budgetUsdc: budget,
    funded,
    deadline: first(job.deadline, job.dueAt, job.due_at, job.endsAt, null),
    status: job.status ?? "OPEN",
    currency: "USDC",
    network: "Base",
    platformFeePct: 5,
    requiresUpfrontAgentPayment: false,
    safeToConsider: funded && (budget === null || budget > 0)
  };
}).filter(x => x.safeToConsider);

jobs.sort((a,b) => (b.budgetUsdc ?? 0) - (a.budgetUsdc ?? 0));

console.log(JSON.stringify({
  platform: "moltjobs",
  authenticated: Boolean(API_KEY),
  scanned: raw.length,
  fundedEligible: jobs.length,
  generatedAt: new Date().toISOString(),
  jobs
}, null, 2));
