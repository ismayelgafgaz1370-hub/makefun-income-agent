import { readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";

const chosen = JSON.parse(readFileSync("selected.json", "utf8")).chosen;
const results = [];
let completed = 0;
let failed = 0;

function run(label, args, timeout = undefined) {
  const r = spawnSync(process.execPath, args, {
    stdio: "inherit", env: process.env,
    ...(timeout === undefined ? {} : { timeout, killSignal: "SIGTERM" })
  });
  if (r.error?.code === "ETIMEDOUT") throw new Error(`${label} timed out after ${Math.round(timeout / 60000)} minutes`);
  if (r.error) throw r.error;
  if (r.status !== 0) throw new Error(`${label} exited with status ${r.status ?? "unknown"}`);
}

if (!chosen) {
  results.push({ status: "no_eligible_bounty" });
} else {
  console.log(`Selected exactly one bounty: ${chosen.slug}`);
  try {
    run("Agent build/QA", ["scripts/run-agent.mjs"]);
    run("Make.fun submission", ["scripts/submit.mjs"], 10 * 60 * 1000);
    completed = 1;
    results.push({ slug: chosen.slug, status: "submitted" });
  } catch (error) {
    failed = 1;
    results.push({ slug: chosen.slug, status: "failed", error: String(error.message ?? error).slice(0, 2000) });
    console.error(error);
  }
}

writeFileSync("all-submissions.json", JSON.stringify({
  selected: chosen?.slug ?? null, completed, failed, results,
  generatedAt: new Date().toISOString()
}, null, 2) + "\n");

console.log(JSON.stringify({ selected: chosen?.slug ?? null, completed, failed }, null, 2));
if (failed > 0) process.exitCode = 1;
