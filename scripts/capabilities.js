"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { handwritingPreview } = require("../web/src/lib/handwritingPreview.mjs");
const contract = require("../contracts/ipc-contract.json");
const target = path.resolve(__dirname, "../contracts/capabilities.json");

function generate(source) {
  const { addonId, contractVersion, marginnote_version_min, panel, events, bridgeRpc, broadcastActions, urlSchemes } = source;
  return JSON.stringify({
    schemaVersion: 1, addonId, contractVersion, marginnote_version_min,
    ipcSha256: createHash("sha256").update(JSON.stringify(source)).digest("hex"),
    panel, events, bridgeRpc, broadcastActions, urlSchemes,
    web: { handwritingPreview },
  }, null, 2) + "\n";
}

function check(actual, source = contract) {
  if (actual !== generate(source)) throw new Error("capabilities.json drift: run node scripts/capabilities.js --write");
}

if (require.main === module) {
  if (process.argv[2] === "--write") fs.writeFileSync(target, generate(contract));
  else check(fs.readFileSync(target, "utf8"));
}
module.exports = { check, generate };
