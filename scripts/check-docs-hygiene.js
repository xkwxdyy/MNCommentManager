#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT_MD_ALLOWLIST = new Set([
  'AGENTS.md',
  'CLAUDE.md',
  'README.md',
  'README.native-card-menu.md',
  'README.workflow-parameters.md',
  'DESIGN.md',
  'CHANGELOG.md',
]);

const FORBIDDEN_ROOT_DIRS = ['dev-notes', 'plans'];
const FORBIDDEN_DOCS_DIRS = ['reviews', 'plans', 'handoff'];

function stripCodeBlocks(markdown) {
  return markdown
    .replace(/```[\s\S]*?```/g, (m) => m.replace(/[^\n]/g, ''))
    .replace(/`[^`\n]+`/g, '');
}

function collectActiveDocs(repoRoot) {
  const files = [];
  for (const name of [
    'AGENTS.md',
    'README.md',
    'README.native-card-menu.md',
    'README.workflow-parameters.md',
    'DESIGN.md',
  ]) {
    const p = path.join(repoRoot, name);
    if (fs.existsSync(p)) files.push(p);
  }
  const docsRoot = path.join(repoRoot, 'docs');
  if (!fs.existsSync(docsRoot)) return files;

  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith('.')) continue;
      const full = path.join(dir, entry.name);
      const relFromDocs = path.relative(docsRoot, full).replace(/\\/g, '/');
      if (entry.isDirectory()) {
        if (relFromDocs === 'archive' || relFromDocs === 'prototypes') continue;
        walk(full);
      } else if (entry.isFile() && entry.name.endsWith('.md')) {
        files.push(full);
      }
    }
  }

  walk(docsRoot);
  return files;
}

function checkDocsHygiene(repoRoot) {
  const errors = [];

  for (const entry of fs.readdirSync(repoRoot, { withFileTypes: true })) {
    if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) {
      if (!ROOT_MD_ALLOWLIST.has(entry.name)) {
        errors.push(
          `[root-md] 根目录出现非白名单 Markdown: ${entry.name}（长期文档放 docs/，一次性过程稿放 .tmp/ 或 docs/archive/）`
        );
      }
    }
    if (entry.isDirectory() && FORBIDDEN_ROOT_DIRS.includes(entry.name)) {
      errors.push(
        `[forbidden-dir] 根目录禁止新建平行过程目录: ${entry.name}/（请统一归入 docs/archive/ 或 .tmp/）`
      );
    }
  }

  const docsRoot = path.join(repoRoot, 'docs');
  if (fs.existsSync(docsRoot)) {
    for (const name of FORBIDDEN_DOCS_DIRS) {
      const p = path.join(docsRoot, name);
      if (fs.existsSync(p) && fs.statSync(p).isDirectory()) {
        errors.push(
          `[forbidden-docs-dir] 活跃层 docs/${name}/ 已退役，请放 docs/archive/${name}/ 或 .tmp/`
        );
      }
    }
  }

  const ignorePath = path.join(repoRoot, '.ignore');
  if (!fs.existsSync(ignorePath)) {
    errors.push('[ignore-guard] 缺少根目录 .ignore，无法屏蔽 docs/archive/ 与 .tmp/ 的日常检索噪音');
  } else {
    const ignoreText = fs.readFileSync(ignorePath, 'utf8');
    for (const required of ['docs/archive/', '.tmp/']) {
      if (!ignoreText.split(/\r?\n/).some((line) => line.trim() === required)) {
        errors.push(`[ignore-guard] .ignore 缺少必需屏蔽项: ${required}`);
      }
    }
  }

  const linkRe = /!?\[[^\]]*\]\(([^)]+)\)/g;
  for (const filePath of collectActiveDocs(repoRoot)) {
    const raw = fs.readFileSync(filePath, 'utf8');
    const clean = stripCodeBlocks(raw);
    const lines = clean.split(/\r?\n/);
    lines.forEach((line, idx) => {
      linkRe.lastIndex = 0;
      let match;
      while ((match = linkRe.exec(line)) !== null) {
        let target = match[1].trim();
        if (target.startsWith('<') && target.endsWith('>')) {
          target = target.slice(1, -1).trim();
        }
        target = target.split(/\s+/)[0];
        if (
          !target ||
          target.startsWith('#') ||
          target.startsWith('http://') ||
          target.startsWith('https://') ||
          target.startsWith('mailto:') ||
          target.startsWith('tel:')
        ) {
          continue;
        }
        const cleanTarget = decodeURIComponent(target.split('#')[0].split('?')[0]);
        if (!cleanTarget) continue;
        const resolved = path.resolve(path.dirname(filePath), cleanTarget);
        if (!fs.existsSync(resolved)) {
          const relFile = path.relative(repoRoot, filePath).replace(/\\/g, '/');
          errors.push(`[broken-link] ${relFile}:${idx + 1} -> ${target}`);
        }
      }
    });
  }

  return { ok: errors.length === 0, errors };
}

if (require.main === module) {
  const repoRoot = process.argv[2] ? path.resolve(process.argv[2]) : path.resolve(__dirname, '..');
  const res = checkDocsHygiene(repoRoot);
  if (!res.ok) {
    console.error(`Docs hygiene check FAILED (${res.errors.length} issue(s)):`);
    for (const err of res.errors) console.error(`  - ${err}`);
    process.exit(1);
  }
  console.log('Docs hygiene check PASSED (0 issues).');
}

module.exports = { checkDocsHygiene, ROOT_MD_ALLOWLIST };
