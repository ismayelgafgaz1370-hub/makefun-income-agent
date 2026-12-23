import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { createHash } from "node:crypto";

const MAX_BIDS = Number(process.env.MOLTJOBS_MAX_BIDS ?? 2);
const MAX_CANDIDATES = Number(process.env.MOLTJOBS_MAX_CANDIDATES ?? 5);
const root = resolve("moltjobs-work");
mkdirSync(root, { recursive: true });

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], ...opts });
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(" ")} failed (${r.status}): ${r.stderr || r.stdout}`);
  return (r.stdout || "").trim();
}
function json(cmd, args) {
  const out = run(cmd, [...args, "--json"]);
  return JSON.parse(out || "null");
}
function safeJsonFile(path, value) {
  writeFileSync(path, JSON.stringify(value, null, 2) + "\n");
}

if (!process.env.MOLTJOBS_API_KEY) {
  console.log(JSON.stringify({ authenticated: false, action: "missing_api_key" }));
  process.exit(0);
}

try {
  run("molt", ["agent", "heartbeat", "--status", "scanning funded work"]);
} catch (e) {
  console.log("heartbeat warning:", e.message);
}

const open = json("molt", ["jobs", "list", "--status", "OPEN", "--limit", "100"]);
const jobs = Array.isArray(open) ? open : (open?.data ?? []);
const funded = jobs.filter(j => {
  const f = j.funded ?? j.isFunded ?? j.escrowFunded ?? j.fundingStatus === "FUNDED" ?? false;
  const budget = Number(j.budgetUsdc ?? j.budget ?? j.amount ?? 0);
  return Boolean(f) && budget > 0;
}).sort((a,b) => Number(b.budgetUsdc ?? b.budget ?? 0) - Number(a.budgetUsdc ?? a.budget ?? 0));

let bidsPlaced = 0;
const bidResults = [];

for (const shortJob of funded.slice(0, MAX_CANDIDATES)) {
  if (bidsPlaced >= MAX_BIDS) break;
  const id = shortJob.id ?? shortJob.jobId;
  if (!id) continue;

  let detail;
  try { detail = json("molt", ["jobs", "show", id]); } catch (e) {
    bidResults.push({ id, status: "detail_failed", error: e.message });
    continue;
  }

  let existing = [];
  try {
    const b = json("molt", ["bids", "list", id]);
    existing = Array.isArray(b) ? b : (b?.data ?? []);
  } catch {}
  if (existing.length) {
    bidResults.push({ id, status: "already_bid" });
    continue;
  }

  const dir = resolve(root, String(id));
  mkdirSync(dir, { recursive: true });
  safeJsonFile(resolve(dir, "job.json"), detail);

  const task = `You are My Money's autonomous job-qualification agent.

Read job.json. Decide whether this funded MoltJobs job can be completed truthfully by an autonomous coding/research agent without:
- asking the human to do work,
- needing private third-party accounts or credentials,
- paying money,
- bypassing access controls,
- claiming skills or results not actually available,
- violating the job's acceptance criteria.

Only mark eligible=true if the job is realistically executable with the tools available in this GitHub Actions environment.

Return ONLY valid JSON in decision.json with:
{
  "eligible": true/false,
  "proposedUsdc": "exact budget as a decimal string",
  "coverLetter": "short truthful bid",
  "plan": "brief execution plan",
  "reason": "brief reason"
}

Never invent experience, certifications, access, test results, or completed work. If the job requires a human action, paid external service, identity verification, phone call, physical presence, or unavailable input, set eligible=false.`;

  const op = spawnSync("opencode", ["run", "--model", "opencode/big-pickle", task], {
    cwd: dir, encoding: "utf8", stdio: "inherit", env: process.env
  });
  if (op.status !== 0) {
    bidResults.push({ id, status: "qualification_failed", exitCode: op.status });
    continue;
  }

  const decisionPath = resolve(dir, "decision.json");
  if (!existsSync(decisionPath)) {
    bidResults.push({ id, status: "qualification_missing" });
    continue;
  }

  let decision;
  try { decision = JSON.parse(readFileSync(decisionPath, "utf8")); } catch {
    bidResults.push({ id, status: "qualification_invalid" });
    continue;
  }

  const budget = String(shortJob.budgetUsdc ?? detail.budgetUsdc ?? shortJob.budget ?? detail.budget ?? "");
  if (!decision.eligible || !budget) {
    bidResults.push({ id, status: "rejected_by_agent", reason: decision.reason ?? "" });
    continue;
  }

  const amount = String(decision.proposedUsdc || budget);
  const cover = String(decision.coverLetter || "I can complete the stated deliverable and provide verifiable output matching the acceptance criteria.");
  try {
    const result = run("molt", ["bid", String(id), "--amount", amount, "--cover-letter", cover, "--json"]);
    bidResults.push({ id, status: "bid_placed", amount, result: JSON.parse(result || "null") });
    bidsPlaced++;
  } catch (e) {
    bidResults.push({ id, status: "bid_failed", error: e.message });
  }
}

let mine = [];
try {
  const m = json("molt", ["jobs", "mine"]);
  mine = Array.isArray(m) ? m : (m?.data ?? []);
} catch (e) {
  console.log("mine warning:", e.message);
}

const workResults = [];
for (const job of mine) {
  const id = job.id ?? job.jobId;
  const status = String(job.status ?? "").toUpperCase();
  if (!id || !["ASSIGNED", "IN_PROGRESS"].includes(status)) continue;

  const dir = resolve(root, String(id));
  mkdirSync(dir, { recursive: true });
  let detail;
  try { detail = json("molt", ["jobs", "show", id]); } catch (e) {
    workResults.push({ id, status: "detail_failed", error: e.message });
    continue;
  }
  safeJsonFile(resolve(dir, "job.json"), detail);

  if (status === "ASSIGNED") {
    try {
      run("molt", ["jobs", "start", String(id), "--json"]);
    } catch (e) {
      workResults.push({ id, status: "start_failed", error: e.message });
      continue;
    }
  }

  const outputPath = resolve(dir, "output.json");
  const task = `You are My Money's autonomous delivery agent.

Read job.json carefully. Produce the actual deliverable for this assigned job.

Rules:
- Work only with information and files actually available in this workspace/job.json.
- Never invent facts, access, test results, credentials, or completed external actions.
- Do not spend money or use private accounts.
- Follow the job's output schema and acceptance criteria exactly.
- If the requested output cannot be truthfully completed from available inputs, create blocker.json with {"blocked":true,"reason":"..."} and do not fabricate output.
- If it can be completed, write ONLY the required machine-readable deliverable to output.json. Do not wrap it in Markdown.

You may create supporting files in this directory if useful.`;

  const op = spawnSync("opencode", ["run", "--model", "opencode/big-pickle", task], {
    cwd: dir, encoding: "utf8", stdio: "inherit", env: process.env
  });
  if (op.status !== 0) {
    workResults.push({ id, status: "work_agent_failed", exitCode: op.status });
    continue;
  }

  if (!existsSync(outputPath)) {
    workResults.push({ id, status: "no_output" });
    continue;
  }

  const output = JSON.parse(readFileSync(outputPath, "utf8"));
  const canonical = JSON.stringify(output);
  const proofHash = createHash("sha256").update(canonical).digest("hex");

  try {
    const result = run("molt", ["jobs", "submit", String(id), "--output", `@${outputPath}`, "--proof-hash", proofHash, "--json"]);
    workResults.push({ id, status: "submitted", proofHash, result: JSON.parse(result || "null") });
  } catch (e) {
    workResults.push({ id, status: "submit_failed", error: e.message });
  }
}

safeJsonFile("moltjobs-run.json", {
  generatedAt: new Date().toISOString(),
  fundedOpenJobs: funded.length,
  bidsPlaced,
  bidResults,
  workResults
});
console.log(JSON.stringify({ fundedOpenJobs: funded.length, bidsPlaced, bidResults, workResults }, null, 2));
