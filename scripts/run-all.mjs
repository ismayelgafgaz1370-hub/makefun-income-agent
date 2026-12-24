import { readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";

const selectedPath = "selected.json";
const original = readFileSync(selectedPath, "utf8");
const data = JSON.parse(original);
const chosen = data.chosen ?? null;
const results = [];
let completed = 0;
let failed = 0;

function run(label, args, timeout) {
  const result = spawnSync(process.execPath, args, {
    stdio: "inherit",
    env: process.env,
    ...(timeout ? { timeout } : {}),
    killSignal: "SIGTERM"
  });
  if (result.error?.code === "ETIMEDOUT") {
    throw new Error(`${label} timed out after ${Math.round(timeout / 60000)} minutes`);
  }
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`${label} exited with status ${result.status ?? "unknown"}`);
  }
}

if (!chosen) {
  console.log("No eligible paid bounty selected; nothing will be built or submitted.");
  writeFileSync("all-submissions.json", JSON.stringify({
    selected: null,
    completed: 0,
    failed: 0,
    results: [{ status: "no_eligible_bounty" }],
    generatedAt: new Date().toISOString()
  }, null, 2));
} else {
  console.log(`Selected exactly one bounty: ${chosen.slug}`);
  try {
    // Keep the selector output intact: run-agent and submit both consume chosen.
    run("Agent build", ["scripts/run-agent.mjs"], undefined);
    run("Make.fun submission", ["scripts/submit.mjs"], 4 * 60 * 1000);
    completed = 1;
    results.push({ slug: chosen.slug, status: "submitted" });
  } catch (error) {
    failed = 1;
    results.push({
      slug: chosen.slug,
      status: "failed",
      error: String(error.message ?? error).slice(0, 1000)
    });
    console.error(error);
  }
  writeFileSync("all-submissions.json", JSON.stringify({
    selected: chosen.slug,
    completed,
    failed,
    results,
    generatedAt: new Date().toISOString()
  }, null, 2));
}

console.log(JSON.stringify({ selected: chosen?.slug ?? null, completed, failed }, null, 2));
if (failed > 0) process.exitCode = 1;
