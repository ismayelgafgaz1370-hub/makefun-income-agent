import fs from "node:fs";
import { execSync } from "node:child_process";

const current = process.argv[2] || "نامشخص";
const runId = process.env.GITHUB_RUN_ID || "";
const stages = [
  ["Set up job","راه‌اندازی کار"],
  ["Checkout","آماده‌سازی اجرا"],
  ["Setup Node","راه‌اندازی نود"],
  ["Install dependencies","نصب وابستگی‌ها"],
  ["Install OpenCode","نصب OpenCode"],
  ["Prepare wallet","آماده‌سازی کیف پول"],
  ["Authenticate","احراز هویت"],
  ["Scan and rank","اسکن و رتبه‌بندی"],
  ["Build, QA and submit one best bounty","ساخت، آزمایش و ارسال بونتی"],
  ["Monitor entries and claim ready rewards","بررسی ارسال‌ها و دریافت پاداش"],
  ["Run secondary funded-job engine","اجرای فرصت‌های درآمدی ثانویه"],
  ["Record payout destination","ثبت کیف پول مقصد"],
  ["Publish wallet status","بروزرسانی وضعیت کیف پول"],
  ["Publish dashboard","بروزرسانی داشبورد"],
  ["Upload diagnostics","ذخیره گزارش‌های فنی"]
];
const idx=stages.findIndex(x=>x[0]===current);
const steps=stages.map((x,i)=>({name:x[0],name_fa:x[1],status:i<idx?"completed":i===idx?"in_progress":"pending"}));
fs.mkdirSync("dashboard",{recursive:true});
fs.writeFileSync("dashboard/live-status.json",JSON.stringify({
  run_id:runId,
  current_stage:current,
  current_stage_fa:stages[idx]?.[1]||current,
  updated_at:new Date().toISOString(),
  steps
},null,2)+"\n");
execSync('git config user.name "github-actions[bot]" && git config user.email "41898282+github-actions[bot]@users.noreply.github.com" && git add dashboard/live-status.json && git commit -m "chore: update live agent status" && git push origin HEAD:main',{stdio:"inherit"});
