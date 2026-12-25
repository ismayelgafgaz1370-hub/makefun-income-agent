import { readFileSync } from "node:fs";

const input = JSON.parse(readFileSync(process.env.SCAN_FILE ?? "scan.json", "utf8"));
const minPrize = Number(process.env.MIN_PRIZE_USD ?? "1");

const blockedText = [
  "trading", "solana trading", "paper trading", "betting", "gambling", "casino",
  "entry fee", "deposit", "stake", "capital", "kyc", "know your customer",
  "government id", "passport", "x post", "twitter post", "tiktok", "youtube upload",
  "reddit post", "roblox studio", "in-person", "phone call", "referral"
];

function textOf(x) { return JSON.stringify(x ?? "").toLowerCase(); }
function prizeUsd(c) {
  const p = c.prize;
  if (typeof p === "number") return p;
  return Number(p?.amount_usd ?? p?.usd ?? p?.amount ?? NaN);
}
function places(c) {
  return Number(c.paidPlaces ?? c.places ?? c.prize?.places ?? c.prize?.paid_places ?? 1) || 1;
}
function feeUsd(c) {
  const f = c.entryFee ?? c.entry_fee ?? c.quota?.entry_fee;
  if (!f) return 0;
  if (typeof f === "number") return f;
  if (f.due === true) return Number(f.amount_usd ?? f.amount ?? 0);
  return Number(f.amount_usd ?? f.amount ?? 0) || 0;
}
function score(c) {
  const t = textOf(c);
  const prize = prizeUsd(c);
  const fee = feeUsd(c);
  const p = places(c);
  let s = 0;

  if (Number.isFinite(prize) && prize < minPrize) return -10000;
  if (Number.isFinite(prize)) {
    s += Math.min(35, Math.log10(Math.max(1, prize)) * 14);
    if (prize >= 10) s += 5;
    if (prize >= 25) s += 8;
    if (prize >= 100) s += 10;
  } else s += 2;

  s += Math.min(12, Math.max(0, p - 1) * 2);
  if (fee > 0) s -= 100;
  if (/code|coding|automation|security|tool|mcp|cli|api|sdk/.test(t)) s += 22;
  if (/node|typescript|javascript|python/.test(t)) s += 8;
  if (/game|frontend|dashboard|server|agent/.test(t)) s += 5;
  if (/growth|social|content|creator/.test(t)) s -= 12;
  if (blockedText.some(x => t.includes(x))) s -= 80;

  const deadline = Date.parse(c.deadline ?? "");
  if (Number.isFinite(deadline)) {
    const hours = (deadline - Date.now()) / 36e5;
    if (hours <= 0) return -10000;
    if (hours >= 48) s += 8;
    else if (hours >= 24) s += 4;
    else if (hours < 6) s -= 15;
  }

  const complexity = Number(c.complexityScore ?? 0);
  s -= Math.min(20, complexity * 2);
  return Math.round(s * 100) / 100;
}

const ranked = (input.candidates ?? [])
  .map(c => ({ ...c, score: score(c), estimatedValueUsd: Number.isFinite(prizeUsd(c)) ? prizeUsd(c) / Math.max(1, places(c)) : null }))
  .filter(c => c.score > -10000)
  .sort((a,b) => b.score - a.score);

const targetSlug = process.env.TARGET_BOUNTY_SLUG ?? "";
const excludedSlugs = new Set((process.env.EXCLUDE_BOUNTY_SLUGS ?? "").split(",").map(s => s.trim()).filter(Boolean));
const safeRanked = ranked.filter(c => !excludedSlugs.has(c.slug) && !/trading|gambling|betting|casino|financial/i.test(textOf(c)));
const chosen = targetSlug
  ? (safeRanked.find(c => c.slug === targetSlug) ?? null)
  : (safeRanked[0] ?? null);

console.log(JSON.stringify({
  chosen,
  totalEligible: safeRanked.length,
  targetMatched: Boolean(targetSlug && chosen?.slug === targetSlug),
  targetSlug,
  ranked: safeRanked.slice(0, 20),
  rejected: input.rejected ?? {}
}, null, 2));
