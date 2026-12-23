import fs from "node:fs";
import { Keypair } from "@solana/web3.js";
const path = process.env.MAKEFUN_KEYPAIR || "makefun-keypair.json";
const raw = JSON.parse(fs.readFileSync(path, "utf8"));
const bytes = Array.isArray(raw) ? Uint8Array.from(raw) : Uint8Array.from(raw.secretKey || raw);
const kp = Keypair.fromSecretKey(bytes);
console.log("Persistent Agent wallet:", kp.publicKey.toBase58());
