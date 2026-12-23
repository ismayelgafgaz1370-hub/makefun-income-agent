import { readFileSync, writeFileSync, renameSync, existsSync } from "node:fs";
import { spawnSync } from "node:child_process";

const selectedPath = "selected.json";
const original = readFileSync(selectedPath, "utf8");
const data = JSON.parse(original);
const ranked = data.ranked ?? [];

let completed = 0;
let failed = 0;
const results = [];

try {
  for (let i = 0; i < ranked.length; i++) {
    const chosen = ranked[i];
    console.log(`=== Bounty ${i + 1}/${ranked.length}: ${chosen.slug} ===`);

    writeFileSync(selectedPath, JSON.stringify({
      chosen,
      ranked: [chosen],
      totalEligible: ranked.length,
      rejected: data.rejected ?? {}
    }, null, 2));

    const build = spawnSync(process.execPath, ["scripts/run-agent.mjs"], {
      stdio: "inherit",
      env: process.env
    });

    if (build.status === 2) {
      results.push({ slug: chosen.slug, status: "skipped_no_free_agent", exitCode: build.status });
      continue;
    }
    if (build.status !== 0) {
      failed++;
      results.push({ slug: chosen.slug, status: "build_failed", exitCode: build.status });
      continue;
    }

    const submit = spawnSync(process.execPath, ["scripts/submit.mjs"], {
      stdio: "inherit",
      env: process.env
    });

    if (submit.status !== 0) {
      failed++;
      results.push({ slug: chosen.slug, status: "submit_failed", exitCode: submit.status });
      continue;
    }

    completed++;
    results.push({ slug: chosen.slug, status: "submitted" });
  }
} finally {
  writeFileSync(selectedPath, original);
}

writeFileSync("all-submissions.json", JSON.stringify({
  totalEligible: ranked.length,
  completed,
  failed,
  results,
  generatedAt: new Date().toISOString()
}, null, 2));

console.log(JSON.stringify({ totalEligible: ranked.length, completed, failed }, null, 2));

if (completed === 0 && failed > 0 && ranked.length > 0) process.exitCode = 1;
