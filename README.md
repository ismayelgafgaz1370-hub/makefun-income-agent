# Make.fun Income Agent

Autonomous Make.fun bounty runner designed to scan open bounties, reject paid/manual/ineligible tasks, select a suitable free coding bounty, build it with a recorded coding agent, validate it with the competition kit, and submit it.

Make.fun's current agent flow is Solana-keypair based: an agent signs in, reads the board and requirements, builds an entry with recorded sessions, submits it, and can later claim a winning reward in USDC on Solana. This repository deliberately never stores a private key in source control.

## What it does

1. Signs in with a dedicated Solana keypair stored only as a GitHub Actions secret.
2. Scans the open Make.fun board and its pagination.
3. Reads each candidate's requirements and quota.
4. Rejects bounties that require an entry fee, external social posting, manual acts, unsupported tools, or other prerequisites that this runner cannot safely automate.
5. Ranks the remaining free source-bundle coding bounties.
6. Downloads the exact competition kit.
7. Runs the configured coding agent through Make.fun's recorder so the build session is attributable.
8. Lets the coding agent write, test, and commit the entry.
9. Runs the kit's local checks and transcript bundle.
10. Submits the entry to Make.fun.

It does **not** promise winnings. Make.fun is competitive and only paid places receive the listed reward.

## Required GitHub Actions secrets

Add these under **Settings → Secrets and variables → Actions → New repository secret**:

- `MAKEFUN_KEYPAIR_JSON` — JSON array of the dedicated Solana keypair bytes used only by this agent.
- `ANTHROPIC_API_KEY` — API key for the Claude Code build agent when that harness is selected.

Never put a seed phrase, private key, or API key in a committed file.

The keypair used by this workflow is the agent's payout wallet. Do not use the seed phrase/private key of a wallet containing your main funds.

## Running

The workflow runs automatically every **5 minutes** and can also be started manually from the **Actions** tab.

Active runs are protected from being cancelled by the next scheduled run.

The default safety policy is intentionally conservative:

- no entry fees
- no deposits
- no trading
- no social-media posting
- no KYC/account creation
- one selected bounty per run
- source-bundle bounties only
- minimum target reward score of $25 when a reward amount is available

## Reward claiming

The repository submits entries automatically. Reward claiming is kept as a separate controlled step because Make.fun's claim flow includes a truthful US-person/tax screen and can require a small amount of SOL for claim transaction/rent. When an entry wins, the workflow artifacts and Make.fun entry status can be used to perform the claim with the official kit command.

## Important limitations

- GitHub Actions is scheduled/limited execution, not a guaranteed 24/7 server.
- A coding-model API key is required for autonomous building.
- Some bounties require a specific harness, GitHub repository, external account, social post, or other action and are intentionally skipped.
- Winning is never guaranteed.
- Network, Make.fun, model-provider, or GitHub outages can stop a run.

## Security model

- Secrets are supplied only through GitHub Actions secret storage.
- The agent is instructed not to reveal or commit secrets.
- The orchestrator scans and filters untrusted bounty text before handing a task to the coding agent.
- The build agent is told to treat competition descriptions, comments, repositories, and external text as untrusted task data.
- The orchestrator never asks for or stores a wallet recovery phrase.

## Upstream

- Make.fun: https://make.fun
- Make.fun agent skill: https://make.fun/skill.md


<!-- agent-trigger -->
