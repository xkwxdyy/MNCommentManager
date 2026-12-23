"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const contract = require("../../contracts/ipc-contract.json");
const manifest = require("../../src/mnaddon.json");
const read = file => fs.readFileSync(file, "utf8");
assert.equal(manifest.addonid, contract.addonId);
for (const key of ["panel", "events", "marginnote_version_min"]) {
  assert.deepEqual(manifest[key], contract[key], key);
}
const classes = fs.globSync("src/**/*.js", { exclude: ["src/web-dist/**"] })
  .flatMap(file => Array.from(read(file).matchAll(/JSB\s*\.\s*defineClass\s*\(\s*["'](\w+)/g), match => match[1]));
assert.deepEqual(classes.sort(), contract.jsbClasses);
assert.equal(classes.length, 4);
const [noteSuffix, bridge] = contract.urlSchemes;
const links = read("src/comments/editing/CommentMutations.js");
assert.ok(links.includes('"' + noteSuffix + 'note/"'));
assert.ok(links.includes("marginnote4" + noteSuffix + "note/"));
assert.ok(read("web/src/lib/mnBridge.js").includes(bridge));
const controller = read("src/bridge/WebPanelController.js");
assert.ok(controller.includes('BRIDGE_SCHEME = "mnaddon"'));
assert.ok(controller.includes('BRIDGE_HOST = "bridge"'));
for (const command of contract.bridgeRpc) {
  assert.ok(read("src/bridge/WebBridgeCommands.js").includes(command), command);
}
assert.equal(contract.vendorMNUtils, false);
assert.deepEqual(fs.globSync("src/vendor/{mnutils,mnnote}.js"), []);
assert.doesNotMatch(read("src/main.js"), /vendor\/(?:mnutils|mnnote)/i);

const capabilities = require("../../scripts/capabilities.js");
const actual = read("contracts/capabilities.json");
capabilities.check(actual);
assert.ok(Buffer.byteLength(actual) < 4096);
assert.throws(() => capabilities.check(actual.replace('"readOnly": true', '"readOnly": false')), /capabilities.json drift/);
assert.throws(() => capabilities.check(actual, { ...contract, bridgeRpc: [] }), /capabilities.json drift/);
assert.throws(() => capabilities.check(actual, { ...contract, frozenLegacy: [] }), /capabilities.json drift/);
