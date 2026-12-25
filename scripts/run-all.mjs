import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { spawnSync } from "node:child_process";

const MAX_ATTEMPTS = Number(process.env.MAX_BOUNTY_ATTEMPTS ?? "3");
const results = [];
let completed = 0;
let failed = 0;
const failedSlugs = new Set();

function readChosen() {
  try { return JSON.parse(readFileSync("selected.json", "utf8")).chosen ?? null; } catch { return null; }
}
function publishStage(stage, stage_fa, extra = {}) {
  try {
    mkdirSync("dashboard", { recursive: true });
    writeFileSync("dashboard/agent-status.json", JSON.stringify({
      run_id: process.env.GITHUB_RUN_ID ?? null, stage, stage_fa,
      bounty_slug: extra.bounty_slug ?? null, bounty_title: extra.bounty_title ?? null,
      score: extra.score ?? null, updated_at: new Date().toISOString(), ...extra
    }, null, 2) + "\n");
  } catch (e) { console.log(`Dashboard stage update skipped: ${e.message}`); }
}
function run(label, args, timeout = undefined, envExtra = {}) {
  const r = spawnSync(process.execPath, args, {
    stdio: "inherit", env: { ...process.env, ...envExtra },
    ...(timeout === undefined ? {} : { timeout, killSignal: "SIGTERM" })
  });
  if (r.error?.code === "ETIMEDOUT") throw new Error(`${label} timed out after ${Math.round(timeout / 60000)} minutes`);
  if (r.error) throw r.error;
  if (r.status !== 0) throw new Error(`${label} exited with status ${r.status ?? "unknown"}`);
}
function rescanAndSelect() {
  console.log("Bounty attempt failed; immediately rescanning for the next eligible bounty...");
  const scan = spawnSync("npm", ["run", "scan", "--silent"], { encoding: "utf8", env: process.env });
  if (scan.error) throw scan.error;
  if (scan.status !== 0) throw new Error(`Bounty rescan exited with status ${scan.status ?? "unknown"}`);
  writeFileSync("scan.json", scan.stdout);
  const select = spawnSync("npm", ["run", "select", "--silent"], {
    encoding: "utf8", env: { ...process.env, EXCLUDE_BOUNTY_SLUGS: [...failedSlugs].join(",") }
  });
  if (select.error) throw select.error;
  if (select.status !== 0) throw new Error(`Bounty reselection exited with status ${select.status ?? "unknown"}`);
  writeFileSync("selected.json", select.stdout);
  return readChosen();
}

let chosen = readChosen();
if (!chosen) {
  publishStage("no_eligible_bounty", "هیچ بونتی واجد شرایط نبود");
  results.push({ status: "no_eligible_bounty" });
} else {
  for (let attempt = 1; attempt <= MAX_ATTEMPTS && chosen; attempt++) {
    console.log(`Selected bounty attempt ${attempt}/${MAX_ATTEMPTS}: ${chosen.slug}`);
    publishStage("building", "در حال ساخت راه‌حل", {
      bounty_slug: chosen.slug, bounty_title: chosen.title ?? chosen.name ?? chosen.slug,
      score: chosen.score ?? null, attempt, max_attempts: MAX_ATTEMPTS
    });
    try {
      run("Agent build/QA", ["scripts/run-agent.mjs"]);
      publishStage("qa", "ساخت اولیه انجام شد؛ در حال آزمایش و کنترل کیفیت", {
        bounty_slug: chosen.slug, bounty_title: chosen.title ?? chosen.name ?? chosen.slug,
        score: chosen.score ?? null, attempt, max_attempts: MAX_ATTEMPTS
      });
      run("Make.fun submission", ["scripts/submit.mjs"], 10 * 60 * 1000);
      completed = 1;
      publishStage("submitted", "بونتی با موفقیت ارسال شد؛ منتظر داوری", {
        bounty_slug: chosen.slug, bounty_title: chosen.title ?? chosen.name ?? chosen.slug,
        score: chosen.score ?? null, submission_at: new Date().toISOString(), attempt
      });
      results.push({ slug: chosen.slug, status: "submitted", attempt });
      break;
    } catch (error) {
      failed += 1;
      const message = String(error.message ?? error).slice(0, 4000);
      failedSlugs.add(chosen.slug);
      results.push({ slug: chosen.slug, status: "failed", error: message, attempt });
      console.error(`Bounty failed on attempt ${attempt}: ${message}`);
      if (attempt >= MAX_ATTEMPTS) {
        publishStage("failed", "اجرای بونتی متوقف شد؛ همه تلاش‌های جایگزین هم ناموفق بودند", {
          bounty_slug: chosen.slug, bounty_title: chosen.title ?? chosen.name ?? chosen.slug,
          error: message, failed_at: new Date().toISOString(), attempts: attempt
        });
        break;
      }
      try {
        chosen = rescanAndSelect();
        if (!chosen) {
          publishStage("no_eligible_bounty", "بعد از خطا بونتی جایگزین واجد شرایط پیدا نشد", {
            failed_bounty: results.at(-1)?.slug ?? null, failed_at: new Date().toISOString()
          });
          break;
        }
        console.log(`Next bounty selected immediately: ${chosen.slug}`);
      } catch (rescanError) {
        const rescanMessage = String(rescanError.message ?? rescanError).slice(0, 4000);
        console.error(`Immediate rescan failed: ${rescanMessage}`);
        publishStage("failed", "اسکن مجدد بونتی‌ها هم خطا داد", {
          bounty_slug: chosen.slug, error: rescanMessage, failed_at: new Date().toISOString()
        });
        break;
      }
    }
  }
}
writeFileSync("all-submissions.json", JSON.stringify({
  selected: results.at(-1)?.slug ?? null, completed, failed, attempts: results.length, results,
  generatedAt: new Date().toISOString()
}, null, 2) + "\n");
console.log(JSON.stringify({ completed, failed, attempts: results.length, results }, null, 2));
if (completed === 0 && failed > 0) process.exitCode = 1;
