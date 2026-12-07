const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");
const { assertPayloadPath, copyPayload, runtimePath } = require("../scripts/support/runtime-paths");
const mapping = require("../build/payload.json");

const root = path.join(__dirname, "..");
const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "mn-payload-export-test-"));
const config = "function __MNGetWebDevServerURL_MNCommentManagerAddon() { return \"\"; }\n";
const unsafeConfig = config.replace('""', '"http://127.0.0.1:5173"');
const fixtureManifest = '{"addonid":"marginnote.extension.fixture","version":"0.0.0"}';
const fixtureArchive = "fixture-v0.0.0.mnaddon";
const fixtureMapping = [
  { source: "src/WebDevServerConfig.js", target: "WebDevServerConfig.js" },
  { source: "src/main.js", target: "main.js" },
  { source: "src/mnaddon.json", target: "mnaddon.json" },
];

function write(directory, file, contents) {
  const destination = path.join(directory, file);
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.writeFileSync(destination, contents);
}

function fixture(name) {
  const directory = path.join(temporary, name);
  for (const file of ["scripts/build-release.js", "scripts/support/runtime-paths.js", "build/payload-policy.json",
    "ci/build-candidate.py", "ci/validate-candidate.py"]) {
    write(directory, file, fs.readFileSync(path.join(root, file)));
  }
  write(directory, "package.json", JSON.stringify({ name: "fixture", version: "0.0.0" }));
  write(directory, "pnpm-lock.yaml", "lockfileVersion: '9.0'\n");
  write(directory, "build/payload.json", JSON.stringify(fixtureMapping));
  write(directory, "src/main.js", "// Fixture without a vendored runtime.\n");
  write(directory, "src/mnaddon.json", fixtureManifest);
  write(directory, "src/WebDevServerConfig.js", config);
  fs.symlinkSync(path.join(root, "node_modules"), path.join(directory, "node_modules"), "dir");
  return directory;
}

function run(directory, command, ...args) {
  const result = spawnSync(command, args, { cwd: directory, encoding: "utf8" });
  assert.ifError(result.error);
  return result;
}

function rejects(directory, pattern, command = process.execPath, args = ["scripts/build-release.js", "--export-payload"]) {
  const result = run(directory, command, ...args);
  assert.notStrictEqual(result.status, 0);
  assert.match(result.stderr, pattern);
}

const validateArgs = ["-B", "ci/validate-candidate.py", "--archive", fixtureArchive,
  "--manifest", "src/mnaddon.json", "--source-root", "payload"];

function rejectsBuilds(directory, pattern) {
  write(directory, fixtureArchive, "previous release");
  write(directory, "artifacts/" + fixtureArchive, "previous candidate");
  rejects(directory, pattern);
  rejects(directory, pattern, "python3", ["-B", "ci/build-candidate.py"]);
  assert.strictEqual(fs.readFileSync(path.join(directory, fixtureArchive), "utf8"), "previous release");
  assert.strictEqual(fs.readFileSync(path.join(directory, "artifacts", fixtureArchive), "utf8"), "previous candidate");
  assert.ok(!fs.existsSync(path.join(directory, ".ci-output/release-payload")));
}

function writeZip(directory, extra = "", webConfig = config) {
  const python = [
    "from pathlib import Path",
    "import sys, zipfile",
    "archive, extra, config = sys.argv[1:]",
    "with zipfile.ZipFile(archive, 'w') as package:",
    "    for source in Path('payload').iterdir():",
    "        package.writestr(source.name, config if source.name == 'WebDevServerConfig.js' else source.read_bytes())",
    "    if extra:",
    "        package.writestr(extra, b'')",
  ].join("\n");
  const result = run(directory, "python3", "-B", "-c", python, fixtureArchive, extra, webConfig);
  assert.strictEqual(result.status, 0, result.stderr);
}

try {
  const staged = path.join(temporary, "mapped");
  copyPayload(staged);
  const includesWeb = fs.existsSync(path.join(root, "src/web-dist"));
  const expected = mapping.filter(({ target }) => includesWeb || !target.startsWith("web-dist/"));
  const files = fs.readdirSync(staged, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile())
    .map(entry => path.relative(staged, path.join(entry.parentPath, entry.name)).split(path.sep).join("/"));
  assert.deepStrictEqual(files.sort(), expected.map(({ target }) => target));
  for (const { source, target } of expected) {
    assert.strictEqual(runtimePath(target), path.join(root, source));
    assert.deepStrictEqual(fs.readFileSync(runtimePath(target, staged)), fs.readFileSync(path.join(root, source)));
  }
  const main = fs.readFileSync(path.join(staged, "main.js"), "utf8");
  const modules = Array.from(main.matchAll(/JSB\.require\(["']([^"']+)["']\)/g), match => match[1]);
  assert.ok(modules.length > 0);
  for (const module of modules) assert.ok(files.includes(module + ".js"), `Missing native module: ${module}`);

  const forbidden = [".gitguardian.yaml", ".agents/guide.txt", ".codex/config.toml", ".claude/rules/a.md",
    "skills/example/SKILL.md", ".DS_Store", "__MACOSX/data", "AGENTS.md", "CLAUDE.md",
    "config/Settings.LOCAL.JSON", "config/user.env", "scripts/check-data.js", "scripts/build-data.mjs"];
  for (const file of forbidden) assert.throws(() => assertPayloadPath(file), /Forbidden payload path/);

  const rawMetadata = fixture("unmapped-metadata");
  write(rawMetadata, "src/icons/.DS_Store", "metadata");
  rejectsBuilds(rawMetadata, /Forbidden payload path: icons\/\.DS_Store/);
  const sourceMetadata = fixture("mapped-source-metadata");
  write(sourceMetadata, "build/payload.json", JSON.stringify([
    ...fixtureMapping, { source: "src/settings.local.json", target: "settings.json" },
  ]));
  rejectsBuilds(sourceMetadata, /Forbidden payload path: src\/settings\.local\.json/);
  const targetMetadata = fixture("mapped-target-metadata");
  write(targetMetadata, "build/payload.json", JSON.stringify([
    ...fixtureMapping, { source: "src/main.js", target: "scripts/build-example.js" },
  ]));
  rejectsBuilds(targetMetadata, /Forbidden payload path: scripts\/build-example\.js/);
  const staleDev = fixture("nonempty-dev-source");
  write(staleDev, "src/WebDevServerConfig.js", unsafeConfig);
  rejectsBuilds(staleDev, /WebDevServerConfig\.js must return an empty URL/);

  const candidate = fixture("candidate-validation");
  for (const { source, target } of fixtureMapping) {
    write(candidate, "payload/" + target, fs.readFileSync(path.join(candidate, source)));
  }
  writeZip(candidate);
  const valid = run(candidate, "python3", ...validateArgs);
  assert.strictEqual(valid.status, 0, valid.stderr);
  for (const file of [...forbidden, "__MACOSX/"]) {
    writeZip(candidate, file);
    rejects(candidate, /Forbidden payload path/, "python3", validateArgs);
  }
  writeZip(candidate, "", unsafeConfig);
  rejects(candidate, /WebDevServerConfig\.js must return an empty URL/, "python3", validateArgs);
  writeZip(candidate, "", unsafeConfig + '// return "";');
  rejects(candidate, /WebDevServerConfig\.js must return an empty URL/, "python3", validateArgs);

  const occupied = path.join(temporary, "existing-web-output");
  fs.mkdirSync(occupied);
  const sentinel = path.join(occupied, "user-file.txt");
  fs.writeFileSync(sentinel, "keep");
  const webBuild = spawnSync(process.execPath, ["scripts/web-build.js"], {
    cwd: root, env: { ...process.env, ADDON_WEB_OUTPUT_DIR: occupied }, encoding: "utf8",
  });
  assert.ifError(webBuild.error);
  assert.notStrictEqual(webBuild.status, 0);
  assert.match(webBuild.stderr, /EEXIST/);
  assert.strictEqual(fs.readFileSync(sentinel, "utf8"), "keep");

  // Existing directories, files and even dangling symlinks cannot be replaced.
  for (const type of ["directory", "file", "symlink"]) {
    const directory = fixture(type);
    fs.mkdirSync(path.join(directory, ".ci-output"));
    const destination = path.join(directory, ".ci-output/release-payload");
    if (type === "directory") {
      fs.mkdirSync(destination);
      fs.writeFileSync(path.join(destination, "sentinel"), "keep");
    } else if (type === "file") {
      fs.writeFileSync(destination, "keep");
    } else {
      fs.symlinkSync(path.join(temporary, "missing-payload"), destination, "dir");
    }
    rejects(directory, /EEXIST/);
    if (type === "directory") assert.strictEqual(fs.readFileSync(path.join(destination, "sentinel"), "utf8"), "keep");
    if (type === "file") assert.strictEqual(fs.readFileSync(destination, "utf8"), "keep");
    if (type === "symlink") assert.ok(fs.lstatSync(destination).isSymbolicLink());
  }

  // A linked parent must never redirect exports outside the owned build tree.
  for (const dangling of [false, true]) {
    const directory = fixture(`parent-${dangling}`);
    const external = path.join(temporary, `external-${dangling}`);
    if (!dangling) fs.mkdirSync(external);
    fs.symlinkSync(external, path.join(directory, ".ci-output"), "dir");
    rejects(directory, /Payload export parent must not be a symbolic link/);
    if (dangling) assert.ok(!fs.existsSync(external));
    else assert.deepStrictEqual(fs.readdirSync(external), []);
  }
  console.log("payload mapping and candidate export guards passed");
} finally {
  fs.rmSync(temporary, { recursive: true, force: true });
}
