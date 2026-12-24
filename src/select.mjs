import { readFileSync } from "node:fs";

const input = JSON.parse(readFileSync(process.env.SCAN_FILE ?? "scan.json", "utf8"));
const minPrize = Number(process.env.MIN_PRIZE_USD ?? "1");

const blockedText = [
  "trading", "solana trading", "paper trading", "betting", "gambling", "casino",
  "entry fee", "deposit", "stake", "capital",
  "kyc", "know your customer", "government id", "passport",
  "x post", "twitter post", "tiktok", "youtube upload", "reddit post",
  "roblox studio", "in-person", "phone call", "referral"
];

function textOf(x) {
  return JSON.stringify(x ?? "").toLowerCase();
}

function prizeUsd(c) {
  const p = c.prize;
  if (typeof p === "number") return p;
  return Number(p?.amount_usd ?? p?.usd ?? p?.amount ?? NaN);
}

function score(c) {
  let s = 0;
  const t = textOf(c);
  const prize = prizeUsd(c);

  const knownPrize = Number.isFinite(prize);
  // Valid free-entry bounties can omit prize data in the scan response.
  if (knownPrize && prize < minPrize) return -1000;
  if (knownPrize && prize >= 1) s += 5;
  if (knownPrize && prize >= 5) s += 5;
  if (knownPrize && prize >= 10) s += 5;
  if (knownPrize && prize >= 25) s += 10;
  if (knownPrize && prize >= 100) s += 10;
  if (!knownPrize) s += 1;
  if (/code|coding|automation|security|tool|mcp|cli|api|sdk/.test(t)) s += 25;
  if (/node|typescript|javascript|python/.test(t)) s += 10;
  if (/game|frontend|dashboard|server|agent/.test(t)) s += 5;
  if (/trading|forecasting/.test(t)) s += 3;
  if (/growth|social|content|creator/.test(t)) s -= 15;
  if (blockedText.some(x => t.includes(x))) s -= 50;

  const deadline = Date.parse(c.deadline ?? "");
  if (Number.isFinite(deadline)) {
    const hours = (deadline - Date.now()) / 36e5;
    if (hours > 24) s += 5;
    if (hours < 6) s -= 10;
    if (hours <= 0) s -= 100;
  }
  return s;
}

const ranked = (input.candidates ?? [])
  .map(c => ({ ...c, score: score(c) }))
  .filter(c => c.score > -1000)
  .sort((a, b) => b.score - a.score);

const targetSlug = process.env.TARGET_BOUNTY_SLUG ?? "";

// Never select financial-trading or gambling work for autonomous execution.
const safeRanked = ranked.filter(c => !/trading|gambling|betting|casino|financial/i.test(textOf(c)));
const chosen = targetSlug ? (safeRanked.find(c => c.slug === targetSlug) ?? null) : (safeRanked[0] ?? null);

console.log(JSON.stringify({
  chosen,
  totalEligible: safeRanked.length,
  targetMatched: Boolean(targetSlug && chosen?.slug === targetSlug),
  targetSlug,
  ranked,
  rejected: input.rejected ?? {}
}, null, 2));
