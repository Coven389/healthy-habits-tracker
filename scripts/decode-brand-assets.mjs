import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// PNGs are stored as base64 text because the repository push route is
// UTF-8-only. Decoding is deterministic and every output is hash-verified.
const assets = [
  ["app-icon-192.png", "client/public/brand/app-icon-192.png", "169385df6e1cfce95dc1d2818c6d6c2f8f7acf6b81f21977c6d43ceee5a3899a"],
  ["app-icon-512-opaque.png", "client/public/brand/app-icon-512-opaque.png", "91a4f767ea2f62432dee817402d94c2a848e59529023010f440706647ea7242e"],
  ["app-icon-512.png", "client/public/brand/app-icon-512.png", "0d5a984d78d923802adef652ca38fbfac9dfbc165c0af5e06c3084f0c31ca5ce"],
  ["apple-touch-icon.png", "client/public/brand/apple-touch-icon.png", "5aadb211ea8343be8ae6f482bc696dd26bd2310d141327905758c2995700a267"],
  ["favicon-16.png", "client/public/brand/favicon-16.png", "4d4d04ab042f0e36d2dfa0686720a5733d34c9da4f3b0d6be49bb1ea9686915d"],
  ["favicon-32.png", "client/public/brand/favicon-32.png", "76500a62b90730dfe651f36755fe334ab3dd5229d319a1590954b0b47c929ea5"],
  ["logo-180.png", "client/public/brand/logo-180.png", "69b9b2a8b1b2137b3eda0aaff28cec8f710702729dd0774cac4475a8c27a5378"],
  ["logo-512.png", "client/public/brand/logo-512.png", "8ec0d03ea709a3deefc225f87c1dfa5c52927a4631e109130a1d36f8e0e36d1f"],
  ["logo-lockup.png", "client/public/brand/logo-lockup.png", "2e29e9613be837f805eec7864c0dfd11f4cf9092a6b95726b0425c3e0610b896"],
  ["og-image.png", "client/public/brand/og-image.png", "7e5793f4b2c0e39050eb51c894eb36cf6f550fa3c85415da83f3e891e37ff28b"],
  ["favicon.png", "client/public/favicon.png", "76500a62b90730dfe651f36755fe334ab3dd5229d319a1590954b0b47c929ea5"],
];

for (const [name, outputRelative, expectedSha256] of assets) {
  const source = path.join(root, "client/brand-assets", `${name}.b64`);
  const output = path.join(root, outputRelative);
  const encoded = (await readFile(source, "utf8")).replace(/\s+/g, "");
  const bytes = Buffer.from(encoded, "base64");
  const actualSha256 = createHash("sha256").update(bytes).digest("hex");
  if (actualSha256 !== expectedSha256) {
    throw new Error(`Brand asset hash mismatch for ${name}: expected ${expectedSha256}, got ${actualSha256}`);
  }
  await mkdir(path.dirname(output), { recursive: true });
  await writeFile(output, bytes);
}

console.log(`Decoded and verified ${assets.length} brand PNG assets.`);
