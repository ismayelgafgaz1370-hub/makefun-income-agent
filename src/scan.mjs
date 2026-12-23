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

for (const item of all) {
  const slug = item.slug;
  if (!slug) { reject("missing_slug"); continue; }

  try {
    const detail = await get(`/api/competitions/${encodeURIComponent(slug)}?submissions=summary`);

    // The board is the source of truth. Only reject when the API explicitly says
    // submissions are closed; older/newer response shapes may omit this field.
    if (detail.acceptingSubmissions === false || item.acceptingSubmissions === false) {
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

    // Do not reject a bounty merely because the requirements mention a
    // social/manual/referral concept. Only block it when that action is
    // explicitly required as part of the submission itself.
    const hardManualSignals = [
      /government id/i, /passport/i, /phone call/i, /in-person/i,
      /physical attendance/i, /must meet/i, /must visit/i
    ];
    const requiredSocialSignals = [
      /required.*(x|twitter|tiktok|youtube|reddit)/i,
      /(x|twitter|tiktok|youtube|reddit).*required/i,
      /must post.*(x|twitter|tiktok|youtube|reddit)/i,
      /must.*referr/i
    ];
    if (hardManualSignals.some(re => re.test(reqText))) {
      reject("manual_identity_or_physical");
      continue;
    }
    if (requiredSocialSignals.some(re => re.test(reqText))) {
      reject("mandatory_social_or_referral");
      continue;
    }

    const unsupportedTool =
      toolName && !/claude|codex|gemini|qwen|opencode|copilot|pi|openhands|cursor|cline|aider/i.test(toolName);
    if (unsupportedTool) { reject("unsupported_tool"); continue; }

    // Do not require a particular submission-shape field. The kit decides whether
    // the actual entry is GitHub-repo or source-bundle; both are automatable.
    const referralGuide =
      req?.harness?.entry === "guide" || req?.bundle?.harness?.entry === "guide";
    if (referralGuide) { reject("guide_entry"); continue; }

    const prize = item.prize ?? detail.prize ?? null;
    const deadline = item.deadline ?? detail.deadline ?? detail.deadlines?.entries_close ?? null;

    candidates.push({
      slug,
      title: item.title ?? detail.title ?? slug,
      category: item.category ?? detail.category ?? "unknown",
      prize,
      deadline,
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

console.log(JSON.stringify({
  scanned: all.length,
  eligibleWindow: candidates.length,
  rejected,
  generatedAt: new Date().toISOString(),
  candidates
}, null, 2));
