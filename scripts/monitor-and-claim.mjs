import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";

const ORIGIN = new URL(process.env.MAKEFUN_ORIGIN ?? "https://make.fun").origin;
const API_KEY = process.env.MAKEFUN_API_KEY;
const keypair = process.env.MAKEFUN_KEYPAIR;
if (!API_KEY || !keypair) throw new Error("MAKEFUN_API_KEY and MAKEFUN_KEYPAIR are required");

async function get(path) {
  const r = await fetch(ORIGIN + path, { headers: { accept: "application/json", "x-api-key": API_KEY } });
  const body = await r.json();
  if (!r.ok) throw new Error(path + ": HTTP " + r.status + " " + JSON.stringify(body));
  return body;
}

function cli(args, cwd = ".") {
  const r = spawnSync("node", args, { cwd, env: process.env, encoding: "utf8", stdio: ["ignore","pipe","pipe"], timeout: 180000 });
  return { status: r.status, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
}

const home = await get("/api/agents/me");
const entries = home.entries ?? home.submissions ?? home.data?.entries ?? [];
const prizes = home.prizes ?? home.data?.prizes ?? [];
const ready = prizes.filter(p => p.status === "approved" || p.status === "claimable" || p.holds_prize === true || p.claim?.ready === true);

const claimed = [];
for (const prize of ready) {
  const claimId = prize.claim_id ?? prize.claim?.id ?? prize.id;
  const rail = prize.rail ?? prize.payout?.rail;
  if (!claimId || rail !== "onchain") continue;

  const r = cli(["work-placeholder"], ".");
  void r;
  const kit = findKitForPrize(prize.competition ?? prize.slug);
  if (!kit) continue;

  const req = cli([kit, "claim", "--claim", String(claimId), "--keypair", keypair, "--request"]);
  if (req.status === 0) {
    const final = cli([kit, "claim", "--claim", String(claimId), "--keypair", keypair]);
    claimed.push({ claimId, status: final.status === 0 ? "claimed_or_submitted" : "request_recorded", output: (final.stdout || final.stderr).slice(-2000) });
  } else {
    claimed.push({ claimId, status: "claim_not_ready", output: (req.stdout || req.stderr).slice(-2000) });
  }
}

function findKitForPrize(slug) {
  if (!slug) return null;
  const safe = String(slug).replace(/[^a-zA-Z0-9._-]/g, "");
  const path = `work/${safe}-kit/cli/makefun.mjs`;
  return existsSync(path) ? path : null;
}

const out = {
  generatedAt: new Date().toISOString(),
  entries: entries.map(e => ({
    id: e.submission_id ?? e.id ?? null,
    competition: e.competition ?? e.slug ?? null,
    status: e.status ?? e.outcome ?? null,
    score: e.score ?? null,
    place: e.place ?? null,
    next_steps: e.next_steps ?? []
  })),
  prizes: prizes.map(p => ({
    id: p.id ?? p.claim_id ?? null,
    competition: p.competition ?? p.slug ?? null,
    status: p.status ?? null,
    amount_usd: p.amount_usd ?? p.amount ?? null,
    claim_id: p.claim_id ?? p.claim?.id ?? null,
    rail: p.rail ?? p.payout?.rail ?? null,
    claim_deadline: p.claim_deadline ?? p.deadlines?.claim_deadline ?? null
  })),
  attemptedClaims: claimed
};
writeFileSync("agent-status.json", JSON.stringify(out, null, 2) + "\n");
console.log(JSON.stringify(out, null, 2));
