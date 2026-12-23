import { readFileSync } from "node:fs";

const input = JSON.parse(readFileSync(process.env.SCAN_FILE ?? "scan.json", "utf8"));
const minPrize = Number(process.env.MIN_PRIZE_USD ?? "25");

const blockedText = [
  "entry fee", "deposit", "buy", "purchase", "pay", "stake", "capital",
  "kyc", "know your customer", "government id", "passport",
  "x post", "twitter post", "tiktok", "youtube upload", "reddit post",
  "roblox studio", "in-person", "phone call"
];

function textOf(x) {
  return JSON.stringify(x ?? "").toLowerCase();
}

function score(c) {
  let s = 0;
  const t = textOf(c);
  const prize = Number(c.prize?.amount_usd ?? c.prize?.usd ?? c.prize ?? 0);
  if (prize >= minPrize) s += 20;
  if (prize >= 100) s += 10;
  if (/code|automation|security|tool|mcp|cli/.test(t)) s += 25;
  if (/api|node|typescript|javascript|python/.test(t)) s += 10;
  if (/trading|forecasting/.test(t)) s += 3;
  if (/growth|social|content|creator/.test(t)) s -= 15;
  if (blockedText.some(x => t.includes(x))) s -= 50;
  if (c.quota?.entry_fee?.due) s -= 100;
  const deadline = Date.parse(c.deadline ?? "");
  if (Number.isFinite(deadline)) {
    const hours = (deadline - Date.now()) / 36e5;
    if (hours > 24) s += 5;
    if (hours < 6) s -= 10;
  }
  return s;
}

const ranked = input.candidates
  .map(c => ({ ...c, score: score(c) }))
  .sort((a, b) => b.score - a.score);

const chosen = ranked.find(c => c.score >= 20) ?? null;
console.log(JSON.stringify({ chosen, ranked: ranked.slice(0, 20) }, null, 2));
