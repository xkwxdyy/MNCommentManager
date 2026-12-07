const fs = require("node:fs");
const path = require("node:path");
const policy = require("../../build/payload-policy.json");

const projectRoot = path.resolve(__dirname, "../..");
const payloadManifest = path.join("build", "payload.json");
const webPrefix = "src/web-dist/";

const blockedScript = new RegExp(policy.blockedScript, "i");
const emptyDevConfig = new RegExp("^(?:" + policy.emptyDevConfig + ")$");

function assertPayloadPath(value) {
  if (typeof value !== "string" || /[\\:\x00-\x1f]/.test(value)
    || value.split("/").some(part => !part || part === "." || part === "..")) {
    throw new Error("Invalid payload path: " + value);
  }
  if (blockedScript.test(value) || value.toLowerCase().split("/").some(part =>
    part.startsWith(".") || policy.blockedNames.includes(part)
    || policy.blockedSuffixes.some(suffix => part.endsWith(suffix)))) {
    throw new Error("Forbidden payload path: " + value);
  }
}

function payloadFiles(directory, prefix = "") {
  if (!fs.lstatSync(directory).isDirectory()) throw new Error("Expected a payload directory: " + directory);
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const relative = prefix + entry.name;
    assertPayloadPath(relative);
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) return payloadFiles(file, relative + "/");
    if (!entry.isFile()) throw new Error("Expected a regular payload file: " + relative);
    return [file];
  });
}

function assertReleaseDevConfig(file) {
  if (!emptyDevConfig.test(fs.readFileSync(file, "utf8").trim())) {
    throw new Error("WebDevServerConfig.js must return an empty URL in release packages");
  }
}

function loadPayload(root) {
  const mapping = JSON.parse(fs.readFileSync(path.join(root, payloadManifest), "utf8"));
  if (!Array.isArray(mapping) || !mapping.length) throw new Error("Expected a nonempty payload mapping");
  let previous = "";
  for (const { source, target } of mapping) {
    assertPayloadPath(source);
    assertPayloadPath(target);
    if (!source.startsWith("src/") || target <= previous
      || source.startsWith(webPrefix) !== target.startsWith("web-dist/")) {
      throw new Error(`Invalid or unsorted payload mapping: ${source} -> ${target}`);
    }
    previous = target;
  }
  return mapping;
}

function runtimePath(target, runtimeDir = path.join(projectRoot, "src")) {
  const directory = path.resolve(runtimeDir);
  const root = path.dirname(directory);
  // Repository source trees have a sibling manifest. Extracted addons use package paths.
  if (path.basename(directory) === "src" && fs.existsSync(path.join(root, payloadManifest))) {
    const entry = loadPayload(root).find(item => item.target === target);
    if (!entry) throw new Error(`Unknown runtime file: ${target}`);
    return path.join(root, entry.source);
  }
  return path.join(directory, target);
}

function copyPayload(destination, { generatedRoot = projectRoot } = {}) {
  // Release builds generate these assets in a temporary tree. Live dev can use Vite
  // when the optional local web-dist directory is absent.
  const includeWeb = generatedRoot !== projectRoot || fs.existsSync(path.join(projectRoot, webPrefix));
  payloadFiles(path.join(projectRoot, "src"));
  if (generatedRoot !== projectRoot) payloadFiles(path.join(generatedRoot, webPrefix), "web-dist/");
  for (const { source, target } of loadPayload(projectRoot)) {
    const webAsset = source.startsWith(webPrefix);
    if (webAsset && !includeWeb) continue;
    let file = webAsset ? generatedRoot : projectRoot;
    const parts = source.split("/");
    for (const [index, part] of parts.entries()) {
      file = path.join(file, part);
      const stat = fs.lstatSync(file);
      if (!(index === parts.length - 1 ? stat.isFile() : stat.isDirectory())) {
        throw new Error(`Expected regular payload source: ${source}`);
      }
    }
    const output = path.join(destination, target);
    fs.mkdirSync(path.dirname(output), { recursive: true });
    fs.copyFileSync(file, output, fs.constants.COPYFILE_EXCL);
  }
}

module.exports = { assertPayloadPath, assertReleaseDevConfig, copyPayload, payloadFiles, runtimePath };
