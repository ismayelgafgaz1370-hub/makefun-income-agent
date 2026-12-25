import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { spawnSync } from "node:child_process";

const chosen = JSON.parse(readFileSync("selected.json", "utf8")).chosen;
const results = [];
let completed = 0;
let failed = 0;

function publishStage(stage, stage_fa, extra = {}) {
  try {
    mkdirSync("dashboard", { recursive: true });
    const current = {
      run_id: process.env.GITHUB_RUN_ID ?? null,
      stage,
      stage_fa,
      bounty_slug: chosen?.slug ?? null,
      bounty_title: chosen?.title ?? chosen?.name ?? chosen?.slug ?? null,
      score: chosen?.score ?? null,
      updated_at: new Date().toISOString(),
      ...extra
    };
    writeFileSync("dashboard/agent-status.json", JSON.stringify(current, null, 2) + "\n");
  } catch (e) {
    console.log(`Dashboard stage update skipped: ${e.message}`);
  }
}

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
  publishStage("no_eligible_bounty", "هیچ بونتی واجد شرایط نبود");
  results.push({ status: "no_eligible_bounty" });
} else {
  console.log(`Selected exactly one bounty: ${chosen.slug}`);
  publishStage("building", "در حال ساخت راه‌حل");

  try {
    run("Agent build/QA", ["scripts/run-agent.mjs"]);
    publishStage("qa", "ساخت اولیه انجام شد؛ در حال آزمایش و کنترل کیفیت");
    run("Make.fun submission", ["scripts/submit.mjs"], 10 * 60 * 1000);
    completed = 1;
    publishStage("submitted", "بونتی با موفقیت ارسال شد؛ منتظر داوری", {
      submission_at: new Date().toISOString()
    });
    results.push({ slug: chosen.slug, status: "submitted" });
  } catch (error) {
    failed = 1;
    const message = String(error.message ?? error).slice(0, 4000);
    publishStage("failed", "اجرای بونتی متوقف شد؛ خطا باید بررسی شود", {
      error: message,
      failed_at: new Date().toISOString()
    });
    results.push({ slug: chosen.slug, status: "failed", error: message });
    console.error(error);
  }
}

writeFileSync("all-submissions.json", JSON.stringify({
  selected: chosen?.slug ?? null, completed, failed, results,
  generatedAt: new Date().toISOString()
}, null, 2) + "\n");

console.log(JSON.stringify({ selected: chosen?.slug ?? null, completed, failed }, null, 2));
if (failed > 0) process.exitCode = 1;
