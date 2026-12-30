import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFile, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";

// Exercise the real build in an isolated fixture; never mutate the installed package.
for (const [version, entry, needleCount, error] of [
  [
    "0.49.0",
    `import "pi-web-access/openai-search.ts";`,
    0,
    /expected exactly one const isAzure/,
  ],
  ["0.50.0", "", 0, /Review pi-web-access version/],
  ["0.49.0", "", 0, /Missing core modules/],
  [
    "0.49.0",
    'import "pi-web-access/exa.ts";',
    0,
    /expected exactly one const apiKey/,
  ],
  [
    "0.49.0",
    'import "pi-web-access/exa.ts";',
    2,
    /expected exactly one const apiKey/,
  ],
]) {
  test(`reject drift: ${error.source} (${needleCount})`, async (t) => {
    const root = await mkdtemp("generated/fixture-");
    t.after(() => rm(root, { recursive: true, force: true }));
    const pkg = join(root, "node_modules/pi-web-access");
    await mkdir(pkg, { recursive: true });
    await mkdir(join(root, "generated"));
    await copyFile("build.mjs", join(root, "build.mjs"));
    await writeFile(join(root, "native-entry.mjs"), entry);
    await writeFile(
      join(pkg, "package.json"),
      JSON.stringify({ name: "pi-web-access", version }),
    );
    await writeFile(join(pkg, "openai-search.ts"), "// upstream changed");
    const needle = "const apiKey = await getApiKey(options.signal);";
    await writeFile(
      join(pkg, "exa.ts"),
      `const searchType = getSearchType();\n${("// " + needle + "\n").repeat(needleCount)}`,
    );
    const output = join(root, "generated/core.cjs");
    await writeFile(output, "stale");
    const result = spawnSync(process.execPath, ["build.mjs"], {
      cwd: root,
      encoding: "utf8",
    });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, error);
    assert.equal(existsSync(output), false);
  });
}
