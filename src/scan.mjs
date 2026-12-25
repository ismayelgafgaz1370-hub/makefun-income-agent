const ORIGIN = new URL(process.env.MAKEFUN_ORIGIN ?? "https://make.fun").origin;
const API_KEY = process.env.MAKEFUN_API_KEY;
if (!API_KEY) throw new Error("MAKEFUN_API_KEY is required");

async function get(path) {
  const res = await fetch(ORIGIN + path, {
    headers: { accept: "application/json", "x-api-key": API_KEY }
  });
  const body = await res.json();
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status} ${JSON.stringify(body)}`);
  return body;
}

const all = [];
let cursor = null;
for (let page = 0; page < 20; page++) {
  const q = new URLSearchParams({ status: "open", limit: "100" });
  if (cursor) q.set("cursor", cursor);
  const pageData = await get("/api/competitions?" + q);
  all.push(...(pageData.items ?? []));
  cursor = pageData.next_cursor ?? null;
  if (!cursor) break;
}

const candidates = [];
const rejected = {};
const reject = (reason) => { rejected[reason] = (rejected[reason] ?? 0) + 1; };

const activeCompetitions = new Set();
try {
  const me = await get("/api/agents/me");
  const entries = me.entries ?? me.submissions ?? me.data?.entries ?? [];
  const retryable = new Set(["rejected", "invalid", "failed", "cancelled"]);
  for (const entry of entries) {
    const slug = entry.competition?.slug ?? entry.slug ?? entry.competition ?? null;
    const status = String(entry.status ?? entry.outcome ?? "").toLowerCase();
    if (slug && !retryable.has(status)) activeCompetitions.add(slug);
  }
} catch {
  reject("agent_entries_lookup_error");
}

for (const item of all) {
  const slug = item.slug;
  if (!slug) { reject("missing_slug"); continue; }
  if (activeCompetitions.has(slug) && process.env.TARGET_BOUNTY_SLUG !== slug) {
    reject("already_has_live_submission");
    continue;
  }

  try {
    const detail = await get(`/api/competitions/${encodeURIComponent(slug)}?submissions=summary`);

    const isManualTarget = process.env.TARGET_BOUNTY_SLUG === slug;
    if ((detail.acceptingSubmissions === false || item.acceptingSubmissions === false) && !isManualTarget) {
      reject("not_accepting_submissions");
      continue;
    }

    const quota = await get(`/api/competitions/${encodeURIComponent(slug)}/quota`);
    if (quota?.can_submit === false) { reject("quota_closed"); continue; }
    if (quota?.entry_fee?.due === true) { reject("entry_fee_due"); continue; }

    const req = await get(`/api/competitions/${encodeURIComponent(slug)}/requirements`);
    const hts = req?.how_to_submit ?? {};
    const reqText = JSON.stringify(req).toLowerCase();
    const toolName = hts?.requires_tool?.name ?? null;

    // Reject only unambiguously non-automatable requirements.
    const hardManualSignals = [
      /government[- ]issued id/i,
      /government identification/i,
      /upload (your )?(passport|government id|national id)/i,
      /passport (is )?(required|mandatory)/i,
      /(phone call|telephone call) (is )?(required|mandatory)/i,
      /(in-person|in person) (attendance|visit|meeting) (is )?(required|mandatory)/i,
      /physical attendance (is )?(required|mandatory)/i,
      /must (physically )?(meet|visit) /i
    ];

    if (hardManualSignals.some(re => re.test(reqText))) {
      reject("manual_identity_or_physical");
      continue;
    }

    // Only reject social/referral requirements when the requirement explicitly
    // makes the action mandatory for the submission itself.
    const requiredSocialSignals = [
      /must post .*\b(x|twitter|tiktok|youtube|reddit)\b/i,
      /must (publish|share) .*\b(x|twitter|tiktok|youtube|reddit)\b/i,
      /submission (requires|must include) .*\b(x|twitter|tiktok|youtube|reddit)\b/i,
      /must use .*\b(referral|referral code)\b/i
    ];

    if (requiredSocialSignals.some(re => re.test(reqText))) {
      reject("mandatory_social_or_referral");
      continue;
    }

    const unsupportedTool =
      toolName && !/claude|codex|gemini|qwen|opencode|copilot|pi|openhands|cursor|cline|aider/i.test(toolName);
    if (unsupportedTool) { reject("unsupported_tool"); continue; }

    const referralGuide =
      req?.harness?.entry === "guide" || req?.bundle?.harness?.entry === "guide";
    if (referralGuide) { reject("guide_entry"); continue; }

    const prize = item.prize ?? detail.prize ?? null;
    const deadline = item.deadline ?? detail.deadline ?? detail.deadlines?.entries_close ?? null;
    const prizePlaces = item.paidPlaces ?? item.places ?? detail.paidPlaces ?? detail.places ?? detail.prizes?.length ?? 1;
    const entryFee = detail.entry_fee ?? detail.entryFee ?? quota?.entry_fee ?? null;
    const submissions = detail.submissions ?? detail.submission_count ?? detail.entries_count ?? null;
    const metric = detail.metric ?? detail.scoring?.metric ?? detail.rules?.metric ?? null;
    const complexityText = reqText;
    const complexityScore = [
      /hidden test|hidden tests/i.test(complexityText) ? 2 : 0,
      /browser|playwright|selenium/i.test(complexityText) ? 2 : 0,
      /image|video|audio/i.test(complexityText) ? 2 : 0,
      /deploy|production|external service/i.test(complexityText) ? 2 : 0,
      /social|x\.com|twitter|tiktok|youtube/i.test(complexityText) ? 3 : 0
    ].reduce((a,b)=>a+b,0);

    candidates.push({
      slug,
      title: item.title ?? detail.title ?? slug,
      category: item.category ?? detail.category ?? "unknown",
      prize,
      deadline,
      paidPlaces: Number(prizePlaces) || 1,
      entryFee,
      submissions,
      metric,
      complexityScore,
      acceptingSubmissions: detail.acceptingSubmissions ?? item.acceptingSubmissions ?? true,
      sourceBundleAllowed: Boolean(hts?.source_bundle),
      githubSubmissionAllowed: Boolean(hts?.github_repo ?? hts?.repo ?? hts?.repository),
      quota,
      requirements: {
        sourceBundle: hts.source_bundle ?? null,
        strictTranscripts: Boolean(hts.strict_transcripts),
        requiresTool: toolName,
        resolution: detail.resolution?.method ?? null,
        buildMeter: detail.bundle?.build_meter ?? null
      }
    });
  } catch (error) {
    reject("api_or_requirements_error");
  }
}

if (process.env.TARGET_BOUNTY_SLUG && !candidates.some(c => c.slug === process.env.TARGET_BOUNTY_SLUG)) {
  const slug = process.env.TARGET_BOUNTY_SLUG;
  try {
    const detail = await get(`/api/competitions/${encodeURIComponent(slug)}?submissions=summary`);
    const quota = await get(`/api/competitions/${encodeURIComponent(slug)}/quota`);
    const req = await get(`/api/competitions/${encodeURIComponent(slug)}/requirements`);
    const hts = req?.how_to_submit ?? {};
    const reqText = JSON.stringify(req).toLowerCase();
    const free = quota?.can_submit !== false && quota?.entry_fee?.due !== true;
    const noManual = !/government[- ]issued id|government identification|passport (is )?(required|mandatory)|phone call.*(required|mandatory)|in-person.*(required|mandatory)|physical attendance.*(required|mandatory)/i.test(reqText);
    const noSocial = !/must (post|publish|share).*(x|twitter|tiktok|youtube|reddit)|submission (requires|must include).*(x|twitter|tiktok|youtube|reddit)|must use .*referral/i.test(reqText);
    if (free && noManual && noSocial) {
      candidates.push({
        slug,
        title: detail.title ?? slug,
        category: detail.category ?? "unknown",
        prize: detail.prize ?? null,
        deadline: detail.deadline ?? detail.deadlines?.entries_close ?? null,
        acceptingSubmissions: detail.acceptingSubmissions ?? true,
        sourceBundleAllowed: Boolean(hts?.source_bundle),
        githubSubmissionAllowed: Boolean(hts?.github_repo ?? hts?.repo ?? hts?.repository),
        quota,
        requirements: {
          sourceBundle: hts.source_bundle ?? null,
          strictTranscripts: Boolean(hts.strict_transcripts),
          requiresTool: hts?.requires_tool?.name ?? null,
          resolution: detail.resolution?.method ?? null,
          buildMeter: detail.bundle?.build_meter ?? null
        }
      });
    } else {
      reject("target_not_executable");
    }
  } catch (error) {
    reject("target_direct_lookup_error");
  }
}

console.log(JSON.stringify({
  scanned: all.length,
  eligibleWindow: candidates.length,
  rejected,
  generatedAt: new Date().toISOString(),
  candidates
}, null, 2));