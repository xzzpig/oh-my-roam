import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

// Reviewed npm bundle for Pi Roam 1.11.0. Recheck both sites before upgrading.
const path = "node_modules/@earendil-works/pi-roam/dist/main.js";
const source = readFileSync(path, "utf8");
const patches = [
  [
    "main HTTP listener",
    'let listen2={host:"127.0.0.1",port:options.port},unheard=Promise.withResolvers()',
    'let listen2={host:process.env.ROAM_BIND_HOST||"127.0.0.1",port:options.port},unheard=Promise.withResolvers()',
  ],
  [
    "foreground owner link",
    'let link=supervised?"":await opening(server.dataDir);console.log(`Pi Roam on ',
    'let link="";console.log(`Pi Roam on ',
  ],
];
let patched = source;
for (const [name, before, after] of patches) {
  const count = source.split(before).length - 1;
  if (count !== 1)
    throw new Error(`Roam ${name}: expected one match, got ${count}`);
  patched = patched.replace(before, after);
}
const digest = createHash("sha256").update(source).digest("hex");
if (
  digest !== "4429c72100bfb265c99b9647a5ac5010fa6e224083353cafc231920889840680"
) {
  throw new Error(
    `Unreviewed Roam bundle ${digest}; review docker/patch-roam.mjs`,
  );
}
writeFileSync(path, patched);
