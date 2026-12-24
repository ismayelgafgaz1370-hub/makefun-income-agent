import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const selected = JSON.parse(readFileSync("selected.json", "utf8")).chosen;
if (!selected) process.exit(0);

const slug = selected.slug;
const work = resolve("work", slug);
const kit = resolve("work", `${slug}-kit`);
const cli = resolve(kit, "cli/makefun.mjs");
const promptFile = resolve("work", "scheduled-prompt.txt");
writeFileSync(promptFile, `Automatically selected and built one eligible free make.fun coding bounty in GitHub Actions. Competition: ${slug}.\n`);

function run(args) {
  const r = spawnSync("node", [cli, ...args], {
    cwd: kit,
    stdio: "inherit",
    env: process.env,
    timeout: 4 * 60 * 1000,
    killSignal: "SIGTERM"
  });
  if (r.error?.code === "ETIMEDOUT") throw new Error(`make.fun CLI timed out: ${args[0]}`);
  if (r.error) throw r.error;
  if (r.status !== 0) throw new Error(`make.fun CLI failed with ${r.status ?? "unknown"}: ${args.join(" ")}`);
}

run([
  "check", "--kit", ".", "--repo", work,
  "--prompt-file", promptFile, "--prompt-origin", "scheduled",
  "--prompt-via", "GitHub Actions", "--mcp", "none"
]);

const bundle = resolve(kit, "transcripts.tar.gz");
run([
  "bundle", "--repo", work, "--out", bundle,
  "--prompt-file", promptFile, "--prompt-origin", "scheduled",
  "--prompt-via", "GitHub Actions", "--mcp", "none"
]);

const title = (selected.title ?? slug).replace(/[<>]/g, "").slice(0, 180);
run([
  "submit", "--competition", slug, "--source", work,
  "--commit", readFileSync("selected-commit.txt", "utf8").trim(),
  "--title", title, "--bundle", bundle, "--keypair", process.env.MAKEFUN_KEYPAIR
]);

console.log(JSON.stringify({ submitted: true, slug }));
