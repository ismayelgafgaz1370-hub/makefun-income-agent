import { generateKeyPairSigner, writeKeyPairSigner } from "@solana/kit";
import { resolve } from "node:path";

const file = resolve(process.env.MAKEFUN_KEYPAIR ?? "makefun-keypair.json");
const signer = await generateKeyPairSigner(true);
await writeKeyPairSigner(signer, file);

console.log("Wallet:", signer.address);
console.log("Keypair written to:", file);
console.log("Never commit or share the keypair file.");
