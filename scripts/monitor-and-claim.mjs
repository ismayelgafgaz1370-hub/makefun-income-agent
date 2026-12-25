import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { Keypair } from "@solana/web3.js";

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

function runCli(cliPath, args) {
  return spawnSync("node", [cliPath, ...args], {
    env: process.env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 180000
  });
}

function walletAddress() {
  const raw = JSON.parse(readFileSync(keypair, "utf8"));
  const bytes = Array.isArray(raw) ? Uint8Array.from(raw) : Uint8Array.from(raw.secretKey || raw);
  return Keypair.fromSecretKey(bytes).publicKey.toBase58();
}

const home = await get("/api/agents/me");
const entries = home.entries ?? home.submissions ?? home.data?.entries ?? [];
const prizes = home.prizes ?? home.data?.prizes ?? [];
const referralClaim = home.referrals?.claim ?? home.claim ?? null;
const address = walletAddress();

const kits = [];
for (const e of entries) {
  const slug = e.competition?.slug ?? e.slug ?? e.competition ?? null;
  if (!slug) continue;
  const safe = String(slug).replace(/[^a-zA-Z0-9._-]/g, "");
  const cli = `work/${safe}-kit/cli/makefun.mjs`;
  if (existsSync(cli) && !kits.includes(cli)) kits.push(cli);
}

const claimed = [];
for (const prize of prizes) {
  const claimId = prize.claim_id ?? prize.claim?.id ?? prize.id;
  const rail = prize.rail ?? prize.payout?.rail;
  const status = prize.status ?? prize.payout?.status;
  if (!claimId || rail !== "onchain" || !["approved","claimable","ready"].includes(String(status))) continue;

  const cli = kits[0];
  if (!cli) continue;
  const req = runCli(cli, ["claim", "--claim", String(claimId), "--keypair", keypair, "--request"]);
  if (req.status === 0) {
    const final = runCli(cli, ["claim", "--claim", String(claimId), "--keypair", keypair]);
    claimed.push({
      claimId,
      status: final.status === 0 ? "claimed_or_submitted" : "request_recorded",
      output: (final.stdout || final.stderr).slice(-2000)
    });
  } else {
    claimed.push({ claimId, status: "not_claimed", output: (req.stdout || req.stderr).slice(-2000) });
  }
}

let referralClaimResult = null;
if (referralClaim?.ready && kits[0]) {
  const r = runCli(kits[0], ["referrals", "claim", "--destination", address]);
  referralClaimResult = {
    status: r.status === 0 ? "claimed_or_submitted" : "not_claimed",
    output: (r.stdout || r.stderr).slice(-2000)
  };
}

const out = {
  generatedAt: new Date().toISOString(),
  wallet: address,
  entries: entries.map(e => ({
    id: e.submission_id ?? e.id ?? null,
    competition: e.competition?.slug ?? e.slug ?? e.competition ?? null,
    status: e.status ?? e.outcome ?? null,
    score: e.score ?? null,
    place: e.place ?? null,
    next_steps: e.next_steps ?? []
  })),
  prizes: prizes.map(p => ({
    id: p.id ?? p.claim_id ?? null,
    competition: p.competition?.slug ?? p.slug ?? p.competition ?? null,
    status: p.status ?? p.payout?.status ?? null,
    amount_usd: p.amount_usd ?? p.amount ?? null,
    claim_id: p.claim_id ?? p.claim?.id ?? null,
    rail: p.rail ?? p.payout?.rail ?? null,
    claim_deadline: p.claim_deadline ?? p.deadlines?.claim_deadline ?? null
  })),
  referralClaim: referralClaimResult,
  attemptedClaims: claimed
};
writeFileSync("agent-status.json", JSON.stringify(out, null, 2) + "\n");
writeFileSync("dashboard/submissions-status.json", JSON.stringify(out, null, 2) + "\n");
console.log(JSON.stringify(out, null, 2));

