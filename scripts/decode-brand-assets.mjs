import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// Images are stored as base64 text because the repository push route is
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

const heroAssets = [
  ["hero-wellness-480.webp", "client/public/hero-wellness-480.webp", "d4e49e8846be2547e9bac4562567e4dc83a1f0b06155df656db0211ebcb83bf1"],
  ["hero-wellness-768.webp", "client/public/hero-wellness-768.webp", "a28d3d65d177ae94cb3ed37cb696199168ed45091fd60500ad31af2818e4d7c8"],
  ["hero-wellness-1024.webp", "client/public/hero-wellness-1024.webp", "6be206423f76f25661ffa372697b0aba118a97e6cdcbb8fd3209d2261ce23a1f"],
  ["hero-wellness-1408.webp", "client/public/hero-wellness-1408.webp", "d61202c432421dea94f0dbcc441ef0f3446ace10297b20c59a4a65d2d6fc5c07"],
  ["hero-wellness-480.jpg", "client/public/hero-wellness-480.jpg", "9cf9fe9d7750605b5333bce9c60c82b86eff79940717f3195656f56f8104c276"],
  ["hero-wellness-768.jpg", "client/public/hero-wellness-768.jpg", "c34c2c96629c2d683fba1581eb6e686332a2578b23adca4794f5dce0db0a4e3b"],
  ["hero-wellness-1024.jpg", "client/public/hero-wellness-1024.jpg", "6f0fd507d5fba40850507f0fe61241fd9ca79e2942a27dae2500b509d05bb713"],
  ["hero-wellness-1408.jpg", "client/public/hero-wellness-1408.jpg", "9fe533bb21443ad102f5d1b06c9316e760cda373030d083954f166ab4694593f"],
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

for (const [name, outputRelative, expectedSha256] of heroAssets) {
  const source = path.join(root, "client/hero-assets", `${name}.b64`);
  const output = path.join(root, outputRelative);
  const encoded = (await readFile(source, "utf8")).replace(/\s+/g, "");
  const bytes = Buffer.from(encoded, "base64");
  const actualSha256 = createHash("sha256").update(bytes).digest("hex");
  if (actualSha256 !== expectedSha256) {
    throw new Error(`Hero asset hash mismatch for ${name}: expected ${expectedSha256}, got ${actualSha256}`);
  }
  await mkdir(path.dirname(output), { recursive: true });
  await writeFile(output, bytes);
}

console.log(`Decoded and verified ${assets.length} brand PNG assets and ${heroAssets.length} hero image assets.`);
