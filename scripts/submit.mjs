import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const selected = JSON.parse(readFileSync("selected.json", "utf8")).chosen;
if (!selected) process.exit(0);

const slug = selected.slug;
const work = resolve("work", slug);
const kit = resolve("work", `${slug}-kit`);
const cli = resolve(kit, "cli/makefun.mjs");

function run(args, options = {}) {
  const r = spawnSync("node", [cli, ...args], {
    cwd: kit,
    stdio: "inherit",
    env: process.env,
    timeout: 10 * 60 * 1000,
    killSignal: "SIGTERM"
  });
  if (r.error?.code === "ETIMEDOUT") throw new Error(`make.fun CLI timed out: ${args[0]}`);
  if (r.error) throw r.error;
  if (r.status !== 0 && !options.allowFailure) {
    throw new Error(`make.fun CLI failed with ${r.status ?? "unknown"}: ${args.join(" ")}`);
  }
  return r.status;
}

// If this keypair already owns a separate make.fun account, merge that
// account into the authenticated account before submitting. The merge is
// signed by the same keypair; no private key leaves the runner.
run(["merge", "--keypair", process.env.MAKEFUN_KEYPAIR], { allowFailure: true });

// run-agent.mjs already performs the authoritative bundle + local check.
// Reuse that verified bundle for submission.
const bundle = resolve(kit, "transcripts.tar.gz");

const title = (selected.title ?? slug).replace(/[<>]/g, "").slice(0, 180);
run([
  "submit", "--competition", slug, "--source", work,
  "--commit", readFileSync("selected-commit.txt", "utf8").trim(),
  "--title", title, "--bundle", bundle, "--keypair", process.env.MAKEFUN_KEYPAIR
]);

console.log(JSON.stringify({ submitted: true, slug }));
