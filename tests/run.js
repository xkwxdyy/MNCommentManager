"use strict";
const { globSync } = require("node:fs");
const { spawnSync } = require("node:child_process");
const { resolve } = require("node:path");

process.chdir(resolve(__dirname, ".."));
const discover = patterns => globSync(patterns, { exclude: ["src/web-dist/**"] }).sort();
const syntax = discover(["src/**/*.js", "scripts/**/*.{js,cjs,mjs}", "tests/**/*.js", "web/handwriting/open.js", "ci/*.{js,mjs}"]);
// Only the reviewed standalone CJS/MJS fixtures belong to this checkout's CI.
// Other prototypes and cross-addon simulations require external workspaces.
const native = [
  ...discover(["scripts/test-*.js", "ci/test-*.js"]),
  "scripts/test-bidirectional-deletion.cjs",
  "scripts/test-keep-first-content.cjs",
  "scripts/test-title-clear.cjs",
  "scripts/test-clipboard-link-update.cjs",
  "scripts/test-content-clipboard.cjs",
  "scripts/test-comment-modules.mjs",
  "scripts/test-comment-selection-geometry.mjs",
  "web/demos/comment-modules/test-engine.mjs",
  "web/demos/comment-modules/test-gesture.mjs",
  "web/demos/comment-modules/test-store.mjs",
  "web/demos/comment-move/test-gesture.mjs",
  "web/demos/comment-move/test-model.mjs",
  "scripts/test-native-entry-policy.cjs",
  "scripts/test-native-menu-visibility.cjs",
  "scripts/test-native-scene-entries.cjs",
  "scripts/test-native-card-menu.cjs",
  "scripts/test-native-card-menu-coverage.cjs",
  "scripts/test-native-entry-lifecycle.cjs",
  "scripts/test-native-entry-integration.cjs",
  "scripts/test-native-entry-settings.cjs",
];
const ui = discover(["web/src/**/*.test.{jsx,js}", "web/demos/**/*.test.{jsx,js}"]);
const checks = [
  ...syntax.map(file => ["--check", file]),
  ["scripts/sync-comment-module-rules.mjs", "--check"],
  ["scripts/sync-comment-move-gesture.mjs", "--check"],
  ["tests/contract/ipc-contract.test.js"],
];
if (!process.argv.includes("--fast")) {
  checks.push(...native.map(file => [file]), ["node_modules/vitest/vitest.mjs", "run", "--maxWorkers=2", ...ui]);
}
const failures = [];
for (const args of checks) {
  console.log("Check:", ...args);
  const result = spawnSync(process.execPath, args, { stdio: "inherit", env: { ...process.env, CI: "true" } });
  if (result.error || result.status !== 0) {
    const reason = result.error?.message ?? result.signal ?? `exit ${result.status}`;
    failures.push(`${args.join(" ")} (${reason})`);
  }
}
if (failures.length) {
  console.error(`Failed checks (${failures.length}/${checks.length}):`);
  for (const failure of failures) console.error("-", failure);
  process.exitCode = 1;
}
