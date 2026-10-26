import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const lockfile = readFileSync(new URL("../../pnpm-lock.yaml", import.meta.url), "utf8");

function versionsOf(name) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return [...lockfile.matchAll(new RegExp(`^  ${escaped}@([\\d.]+):$`, "gm"))]
    .map((match) => match[1]);
}

function atLeast(actual, minimum) {
  const actualParts = actual.split(".").map(Number);
  const minimumParts = minimum.split(".").map(Number);
  for (let index = 0; index < 3; index++) {
    if (actualParts[index] !== minimumParts[index]) {
      return actualParts[index] > minimumParts[index];
    }
  }
  return true;
}

for (const [name, minimum] of Object.entries({
  "proxy-addr": "2.0.8",
  "fast-uri": "3.1.9",
  "source-map-js": "1.2.2",
  "brace-expansion": "5.0.12",
  undici: "8.12.3",
  "markdown-it": "14.3.3",
  "fast-copy": "4.3.0",
  "postcss-selector-parser": "7.1.7",
})) {
  test(`${name} has no vulnerable locked versions`, () => {
    const versions = versionsOf(name);
    assert.ok(versions.length > 0, `${name} was not found in the lockfile`);
    for (const version of versions) {
      assert.ok(atLeast(version, minimum), `${name}@${version} must be >= ${minimum}`);
    }
  });
}

test("Vite uses patched releases for both the docs and application", () => {
  const versions = versionsOf("vite");
  assert.ok(versions.length > 0);
  for (const version of versions) {
    const major = version.split(".")[0];
    const minimum = { 6: "6.4.4", 7: "7.3.7" }[major];
    assert.ok(minimum, `Review security advisories before adopting Vite ${version}`);
    assert.ok(atLeast(version, minimum), `Vite ${version} must be >= ${minimum}`);
  }
});
