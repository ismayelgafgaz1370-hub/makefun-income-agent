import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { homedir } from "node:os";
import {
  createKeyPairSignerFromBytes,
  getBase58Decoder,
  getUtf8Encoder,
  signBytes
} from "@solana/kit";

const ORIGIN = new URL(process.env.MAKEFUN_ORIGIN ?? "https://make.fun").origin;
const KEYPAIR = process.env.MAKEFUN_KEYPAIR ?? resolve("makefun-keypair.json");
const CREDENTIALS = process.env.MAKEFUN_CREDENTIALS ?? resolve(homedir(), ".makefun", "credentials");
const STATEMENT = "Create an API key for your make.fun account. No transaction, no fee.";

async function request(path, options = {}) {
  const res = await fetch(ORIGIN + path, {
    ...options,
    headers: { accept: "application/json", ...(options.headers ?? {}) }
  });
  const text = await res.text();
  let body;
  try { body = JSON.parse(text); } catch { body = { raw: text }; }
  if (!res.ok) throw new Error(path + ": HTTP " + res.status + " " + JSON.stringify(body));
  return body;
}

if (!existsSync(KEYPAIR)) {
  throw new Error("Missing MAKEFUN_KEYPAIR. Create a dedicated Solana keypair and store its JSON bytes as the GitHub secret MAKEFUN_KEYPAIR_JSON.");
}

const bytes = JSON.parse(readFileSync(KEYPAIR, "utf8"));
const signer = await createKeyPairSignerFromBytes(new Uint8Array(bytes));

let key;
let user;

if (process.env.MAKEFUN_API_KEY) {
  key = { key: process.env.MAKEFUN_API_KEY };
  console.log("Using persistent MAKEFUN_API_KEY; no new API key is minted.");

  // The secret contains only the API key. makefun record requires a complete
  // agent-fun/credentials/v1 entry, so resolve the account metadata first.
  const me = await request("/api/agents/me", {
    headers: { "x-api-key": process.env.MAKEFUN_API_KEY }
  });
  user = me.user ?? me.agent ?? me;
  key.expires_at = me.expires_at ?? me.key?.expires_at ?? null;

  if (
    typeof user?.id !== "string" ||
    typeof user?.handle !== "string" ||
    typeof user?.wallet !== "string"
  ) {
    throw new Error("MAKEFUN_API_KEY authenticated, but /api/agents/me returned incomplete account metadata.");
  }
} else {
  const { solana } = await request("/api/auth/methods");
  const challenge = await request("/api/auth/siws/nonce", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ walletAddress: signer.address })
  });

  const message = [
    challenge.domain + " wants you to sign in with your Solana account:",
    signer.address,
    "",
    STATEMENT,
    "",
    "URI: " + challenge.uri,
    "Version: 1",
    "Chain ID: " + solana.chain_id,
    "Nonce: " + challenge.nonce,
    "Issued At: " + challenge.issuedAt,
    "Expiration Time: " + challenge.expirationTime
  ].join("\n");

  const signature = getBase58Decoder().decode(
    await signBytes(signer.keyPair.privateKey, getUtf8Encoder().encode(message))
  );

  const minted = await request("/api/auth/solana/key", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      walletAddress: signer.address,
      message,
      signature
    })
  });

  key = minted;
  user = minted.user;
}

const credentials = existsSync(CREDENTIALS)
  ? JSON.parse(readFileSync(CREDENTIALS, "utf8"))
  : { format: "agent-fun/credentials/v1", default_origin: null, keys: {} };

credentials.format = "agent-fun/credentials/v1";
credentials.default_origin = ORIGIN;
credentials.keys ??= {};
credentials.keys[ORIGIN] = {
  key: key.key,
  expires_at: String(key.expires_at ?? ""),
  wallet: String(user?.wallet ?? signer.address),
  user_id: String(user?.id ?? ""),
  handle: String(user?.handle ?? ""),
  saved_at: new Date().toISOString(),
  keypair_file: resolve(KEYPAIR)
};

mkdirSync(dirname(CREDENTIALS), { recursive: true, mode: 0o700 });
const tmp = CREDENTIALS + ".tmp-" + process.pid;
writeFileSync(tmp, JSON.stringify(credentials, null, 2) + "\n", { mode: 0o600 });
renameSync(tmp, CREDENTIALS);

console.log(JSON.stringify({
  wallet: signer.address,
  handle: user?.handle ?? null,
  expires_at: key.expires_at ?? null
}));
