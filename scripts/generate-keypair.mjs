import { generateKeyPairSigner, getAddressEncoder } from "@solana/kit";
import { writeFileSync } from "node:fs";

const signer = await generateKeyPairSigner(true);
const bytes = Array.from(await signer.keyPair.privateKey.extractable ? new Uint8Array(await signer.keyPair.privateKey.exportKey("raw")) : []);
if (!bytes.length) {
  console.error("This helper cannot export a non-extractable key in this environment.");
  process.exit(1);
}
writeFileSync("makefun-keypair.json", JSON.stringify(bytes) + "\n", { mode: 0o600 });
console.log("Wallet:", signer.address);
console.log("Private key bytes were written to makefun-keypair.json. Never commit or share this file.");
