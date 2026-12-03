const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");
const prepareKatexCss = require("./prepare-katex-css");

function getLocalBin(rootDir, name) {
  const ext = process.platform === "win32" ? ".cmd" : "";
  return path.join(rootDir, "node_modules", ".bin", `${name}${ext}`);
}

function resolveSingleBundle(distAssetsDirPath) {
  const jsFiles = fs.readdirSync(distAssetsDirPath)
    .filter((name) => name.endsWith(".js"))
    .sort();

  if (jsFiles.length !== 1) {
    throw new Error(`Expected exactly one JS bundle in ${distAssetsDirPath}, got: ${jsFiles.join(", ") || "(none)"}`);
  }

  return path.join(distAssetsDirPath, jsFiles[0]);
}

function assertLegacyWebViewCompatibility(bundlePath) {
  const source = fs.readFileSync(bundlePath, "utf8");
  const forbidden = [
    { pattern: /\.replaceAll\s*\(/, label: "String.prototype.replaceAll" },
    { pattern: /\.at\s*\(/, label: "Array.prototype.at" },
    { pattern: /\(\?<[^=!]/, label: "named regular-expression capture" },
    { pattern: /\\k</, label: "named regular-expression backreference" },
  ];
  const found = forbidden.filter((item) => item.pattern.test(source)).map((item) => item.label);
  if (found.length > 0) {
    throw new Error(`Web bundle is incompatible with the legacy MarginNote WebView: ${found.join(", ")}`);
  }
}

function main() {
  const rootDir = path.join(__dirname, "..");
  execFileSync(process.execPath, [path.join(rootDir, "scripts", "sync-comment-move-gesture.mjs"), "--check"], { cwd: rootDir, stdio: "inherit" });
  const viteConfigPath = path.join(rootDir, "web", "vite.release.config.js");
  const output = process.env.ADDON_WEB_OUTPUT_DIR;
  if (!output) throw new Error("ADDON_WEB_OUTPUT_DIR must name an isolated build output directory");
  const distDirPath = path.resolve(output);
  const distAssetsDirPath = path.join(distDirPath, "assets");
  const distIndexPath = path.join(distDirPath, "index.html");
  const viteBin = getLocalBin(rootDir, "vite");
  const distCssPath = path.join(distAssetsDirPath, "app.css");

  // The release builder owns a fresh destination. Never clear a caller's directory.
  fs.mkdirSync(path.dirname(distDirPath), { recursive: true });
  fs.mkdirSync(distDirPath);
  fs.mkdirSync(distAssetsDirPath);
  prepareKatexCss(rootDir);

  execFileSync(viteBin, ["build", "--config", viteConfigPath, "--outDir", distAssetsDirPath], {
    cwd: rootDir,
    stdio: "inherit",
  });

  if (!fs.existsSync(distCssPath)) {
    throw new Error(`Expected web build output missing: ${distCssPath}`);
  }

  const builtJsPath = resolveSingleBundle(distAssetsDirPath);
  const distJsPath = path.join(distAssetsDirPath, "app.js");
  if (builtJsPath !== distJsPath) {
    fs.renameSync(builtJsPath, distJsPath);
  }
  assertLegacyWebViewCompatibility(distJsPath);

  const html = `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>评论管理器</title>
    <link rel="stylesheet" href="./assets/app.css" />
  </head>
  <body>
    <div id="root"></div>
    <script src="./assets/app.js"></script>
  </body>
</html>
`;
  fs.writeFileSync(distIndexPath, html);

  execFileSync(viteBin, ["build", "--config", path.join(rootDir, "web", "vite.quick-comment.config.js"), "--outDir", path.join(distDirPath, "quick-assets")], {
    cwd: rootDir, stdio: "inherit",
  });
  const quickAssets = path.join(distDirPath, "quick-assets");
  const quickJS = resolveSingleBundle(quickAssets);
  const quickJSPath = path.join(quickAssets, "quick-comment.js");
  if (quickJS !== quickJSPath) fs.renameSync(quickJS, quickJSPath);
  assertLegacyWebViewCompatibility(quickJSPath);
  fs.writeFileSync(path.join(distDirPath, "quick-comment.html"), `<!doctype html>
<html lang="zh-CN"><head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" /><title>添加评论</title><link rel="stylesheet" href="./quick-assets/quick-comment.css" /></head>
<body><div id="root"></div><script src="./quick-assets/quick-comment.js"></script></body></html>`);
  fs.cpSync(path.join(rootDir, "web", "handwriting"), path.join(distDirPath, "handwriting"), { recursive: true });

  console.log(`Web build successful: ${distIndexPath}`);
}

main();
