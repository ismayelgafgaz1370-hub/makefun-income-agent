import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { spawnSync } from "node:child_process";

const MAX_ATTEMPTS_PER_BOUNTY = Math.max(1, Number(process.env.MAX_BOUNTY_ATTEMPTS ?? "3"));
const AGENT_TIMEOUT_MS = Math.max(60_000, Number(process.env.AGENT_TIMEOUT_MS ?? String(8 * 60 * 1000)));
const SUBMIT_TIMEOUT_MS = Math.max(60_000, Number(process.env.SUBMIT_TIMEOUT_MS ?? String(5 * 60 * 1000)));
const results = [];
let completed = 0;
let failed = 0;
let totalAttempts = 0;
const FAILED_BOUNTIES_FILE = "failed-bounties.json";
function loadFailedSlugs() {
  try {
    const data = JSON.parse(readFileSync(FAILED_BOUNTIES_FILE, "utf8"));
    return new Set(Array.isArray(data.slugs) ? data.slugs : []);
  } catch { return new Set(); }
}
const failedSlugs = loadFailedSlugs();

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
function run(label, args, timeout, envExtra = {}) {
  const r = spawnSync(process.execPath, args, {
    stdio: "inherit", env: { ...process.env, ...envExtra },
    timeout, killSignal: "SIGTERM"
  });
  if (r.error?.code === "ETIMEDOUT") throw new Error(`${label} timed out after ${Math.round(timeout / 60000)} minutes`);
  if (r.error) throw r.error;
  if (r.status !== 0) throw new Error(`${label} exited with status ${r.status ?? "unknown"}`);
}
function rescanAndSelect() {
  console.log("Bounty exhausted; rescanning for the next eligible bounty...");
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
}

while (chosen && completed === 0) {
  const bounty = chosen;
  const slug = bounty.slug;
  const title = bounty.title ?? bounty.name ?? slug;
  let bountySucceeded = false;
  console.log(`Starting bounty ${slug}; up to ${MAX_ATTEMPTS_PER_BOUNTY} full attempts before moving on.`);

  for (let attempt = 1; attempt <= MAX_ATTEMPTS_PER_BOUNTY; attempt++) {
    totalAttempts += 1;
    publishStage("building", "در حال ساخت و آزمایش بونتی", {
      bounty_slug: slug, bounty_title: title, score: bounty.score ?? null,
      attempt, max_attempts: MAX_ATTEMPTS_PER_BOUNTY, total_attempts: totalAttempts
    });
    try {
      run("Agent build/QA", ["scripts/run-agent.mjs"], AGENT_TIMEOUT_MS);
      publishStage("qa", "ساخت انجام شد؛ در حال ارسال", {
        bounty_slug: slug, bounty_title: title, score: bounty.score ?? null,
        attempt, max_attempts: MAX_ATTEMPTS_PER_BOUNTY, total_attempts: totalAttempts
      });
      run("Make.fun submission", ["scripts/submit.mjs"], SUBMIT_TIMEOUT_MS);
      completed = 1;
      bountySucceeded = true;
      publishStage("submitted", "بونتی با موفقیت ارسال شد؛ منتظر داوری", {
        bounty_slug: slug, bounty_title: title, score: bounty.score ?? null,
        submission_at: new Date().toISOString(), attempt, max_attempts: MAX_ATTEMPTS_PER_BOUNTY
      });
      results.push({ slug, status: "submitted", attempt, total_attempts: totalAttempts });
      break;
    } catch (error) {
      failed += 1;
      const message = String(error.message ?? error).slice(0, 4000);
      console.error(`Bounty ${slug} failed on attempt ${attempt}/${MAX_ATTEMPTS_PER_BOUNTY}: ${message}`);
      results.push({ slug, status: "attempt_failed", error: message, attempt, max_attempts: MAX_ATTEMPTS_PER_BOUNTY });
      if (attempt < MAX_ATTEMPTS_PER_BOUNTY) {
        publishStage("retrying", `تلاش ${attempt} ناموفق بود؛ همان بونتی دوباره امتحان می‌شود`, {
          bounty_slug: slug, bounty_title: title, error: message,
          attempt, max_attempts: MAX_ATTEMPTS_PER_BOUNTY
        });
      }
    }
  }

  if (bountySucceeded) break;

  failedSlugs.add(slug);
  writeFileSync(FAILED_BOUNTIES_FILE, JSON.stringify({
    slugs: [...failedSlugs],
    updated_at: new Date().toISOString(),
    reason: "exhausted_max_attempts"
  }, null, 2) + "\n");
  results.push({ slug, status: "skipped_permanently_after_max_attempts", attempts: MAX_ATTEMPTS_PER_BOUNTY });
  publishStage("bounty_skipped", "سه تلاش ناموفق بود؛ در حال رفتن به بونتی بعدی", {
    bounty_slug: slug, bounty_title: title, attempts: MAX_ATTEMPTS_PER_BOUNTY,
    excluded_bounties: [...failedSlugs]
  });

  try {
    chosen = rescanAndSelect();
    if (!chosen) {
      publishStage("no_eligible_bounty", "بونتی واجد شرایط دیگری پیدا نشد", {
        last_failed_bounty: slug, excluded_bounties: [...failedSlugs]
      });
      break;
    }
    console.log(`Next bounty selected: ${chosen.slug}`);
  } catch (error) {
    const message = String(error.message ?? error).slice(0, 4000);
    console.error(`Rescan after exhausting ${slug} failed: ${message}`);
    publishStage("failed", "اسکن برای بونتی بعدی خطا داد", {
      bounty_slug: slug, error: message, failed_at: new Date().toISOString()
    });
    break;
  }
}

writeFileSync("all-submissions.json", JSON.stringify({
  selected: results.filter(x => x.status === "submitted").at(-1)?.slug ?? null,
  completed, failed, total_attempts: totalAttempts, results,
  generatedAt: new Date().toISOString()
}, null, 2) + "\n");
console.log(JSON.stringify({ completed, failed, total_attempts: totalAttempts, results }, null, 2));
if (completed === 0 && failed > 0) process.exitCode = 1;
