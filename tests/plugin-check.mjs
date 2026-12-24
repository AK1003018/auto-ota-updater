#!/usr/bin/env node
/**
 * Copyright 2026 Anish Ashish Kolhe
 * SPDX-License-Identifier: Apache-2.0
 * Repository: https://github.com/AK1003018/auto-ota-updater
 *
 * tests/plugin-check.mjs
 * Comprehensive zero-dependency validation & functional test suite
 * for the live-ota-updater Antigravity Marketplace plugin.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const execFileAsync = promisify(execFile);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const ALLOWED_MANIFEST_FIELDS = new Set([
  '$schema',
  'name',
  'displayName',
  'version',
  'description',
  'logo',
  'author',
  'homepage',
  'repository',
  'suggestedPrompts',
  'disabled',
]);

const RESERVED_PREFIXES = ['antigravity', 'gemini', 'claude', 'cursor'];
const KEBAB_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SEMVER_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`  FAIL  ${name}`);
    console.error(`        ${err.message}`);
  }
}

function parseFrontmatter(md) {
  const match = md.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n/);
  if (!match) return null;
  const block = match[1];
  const nameMatch = block.match(/^name:\s*["']?([^"'\r\n]+)["']?\s*$/m);
  const descMatch = block.match(/^description:\s*(?:>-\s*\r?\n((?:[ \t]+.*\r?\n?)+)|["']?([^"'\r\n]+)["']?)/m);
  const description = descMatch
    ? (descMatch[1] || descMatch[2] || '').replace(/\r?\n[ \t]+/g, ' ').trim()
    : '';
  return {
    name: nameMatch ? nameMatch[1].trim() : '',
    description,
  };
}

function checkRelativeLinks(filePath) {
  const content = fs.readFileSync(filePath, 'utf8');
  const dir = path.dirname(filePath);
  const linkRe = /\[[^\]]+\]\((\.\.?\/[^)#]+)(?:#[^)]*)?\)/g;
  let match;
  while ((match = linkRe.exec(content)) !== null) {
    const target = path.resolve(dir, match[1]);
    assert.ok(fs.existsSync(target), `Broken relative link "${match[1]}" in ${path.relative(ROOT, filePath)}`);
  }
}

async function runScript(scriptPath, args, cwd) {
  try {
    const { stdout, stderr } = await execFileAsync(process.execPath, [scriptPath, ...args], {
      cwd,
      encoding: 'utf8',
    });
    return { status: 0, stdout, stderr };
  } catch (err) {
    return {
      status: err.code ?? 1,
      stdout: err.stdout?.toString() ?? '',
      stderr: err.stderr?.toString() ?? '',
    };
  }
}

async function main() {
  console.log('Running live-ota-updater plugin test suite...\n');

  await test('plugin.json adheres strictly to Antigravity v1 schema', () => {
    const manifestPath = path.join(ROOT, 'plugin.json');
    assert.ok(fs.existsSync(manifestPath), 'plugin.json missing');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

    for (const key of Object.keys(manifest)) {
      assert.ok(ALLOWED_MANIFEST_FIELDS.has(key), `Unexpected top-level field in plugin.json: "${key}"`);
    }

    assert.equal(manifest.$schema, 'https://antigravity.google/schemas/v1/plugin.json');
    assert.match(manifest.name, KEBAB_RE, 'name must be lowercase kebab-case');
    for (const prefix of RESERVED_PREFIXES) {
      assert.ok(!manifest.name.startsWith(prefix), `name must not start with reserved prefix "${prefix}"`);
      assert.ok(!String(manifest.displayName || '').toLowerCase().startsWith(prefix), `displayName must not start with reserved prefix "${prefix}"`);
    }

    assert.match(manifest.version, SEMVER_RE, 'version must be valid semver');
    assert.ok(typeof manifest.description === 'string' && manifest.description.length >= 20, 'description too short');
    assert.ok(Array.isArray(manifest.suggestedPrompts) && manifest.suggestedPrompts.length === 3, 'expected exactly 3 suggestedPrompts');
    for (const p of manifest.suggestedPrompts) {
      assert.ok(typeof p === 'string' && p.trim().length > 10, 'suggestedPrompt must be non-empty');
    }

    assert.ok(typeof manifest.homepage === 'string' && manifest.homepage.startsWith('https://'), 'homepage must be https://');
    const repoUrl = typeof manifest.repository === 'string' ? manifest.repository : manifest.repository?.url;
    assert.ok(typeof repoUrl === 'string' && repoUrl.startsWith('https://'), 'repository must be https://');
    assert.ok(typeof manifest.logo === 'string' && !manifest.logo.startsWith('http') && !path.isAbsolute(manifest.logo), 'logo must be relative path');
    assert.ok(fs.existsSync(path.join(ROOT, manifest.logo)), `logo file missing: ${manifest.logo}`);
  });

  await test('assets/logo.svg is valid square SVG with no external dependencies', () => {
    const svg = fs.readFileSync(path.join(ROOT, 'assets', 'logo.svg'), 'utf8');
    assert.ok(svg.includes('<svg') && svg.includes('</svg>'), 'invalid SVG root');
    const vb = svg.match(/viewBox="(\d+)\s+(\d+)\s+(\d+)\s+(\d+)"/);
    assert.ok(vb, 'SVG missing numeric viewBox');
    assert.equal(vb[3], vb[4], 'SVG viewBox must be square');
    assert.ok(!/https?:\/\/(?!www\.w3\.org\/2000\/svg)/.test(svg), 'SVG must not reference external URLs');
  });

  await test('required Marketplace docs and Apache-2.0 NOTICE exist', () => {
    for (const rel of ['README.md', 'LICENSE', 'NOTICE', 'CHANGELOG.md', 'MARKETPLACE_CHECKLIST.md', '.gitignore']) {
      const full = path.join(ROOT, rel);
      assert.ok(fs.existsSync(full), `Missing ${rel}`);
      assert.ok(fs.statSync(full).size > 20, `${rel} is unexpectedly small`);
    }
    const licenseText = fs.readFileSync(path.join(ROOT, 'LICENSE'), 'utf8');
    assert.ok(licenseText.includes('Apache License') && licenseText.includes('Version 2.0'), 'LICENSE must be Apache License 2.0');
    assert.ok(licenseText.includes('Copyright 2026 Anish Ashish Kolhe'), 'LICENSE appendix must carry copyright notice');
    const noticeText = fs.readFileSync(path.join(ROOT, 'NOTICE'), 'utf8');
    assert.ok(noticeText.includes('Anish Ashish Kolhe'), 'NOTICE must carry author attribution');
  });

  await test('rules/AGENTS.md exists, has no frontmatter, and stays compact', () => {
    const rulesPath = path.join(ROOT, 'rules', 'AGENTS.md');
    assert.ok(fs.existsSync(rulesPath), 'rules/AGENTS.md missing');
    const content = fs.readFileSync(rulesPath, 'utf8');
    assert.ok(!content.startsWith('---'), 'rules/AGENTS.md must not have YAML frontmatter');
    const lineCount = content.trim().split(/\r?\n/).length;
    assert.ok(lineCount < 40, `rules/AGENTS.md should stay compact (<40 lines), got ${lineCount}`);
  });

  await test('all SKILL.md files have valid frontmatter matching directory and valid links', () => {
    const skillsDir = path.join(ROOT, 'skills');
    const dirs = fs.readdirSync(skillsDir, { withFileTypes: true }).filter((d) => d.isDirectory());
    assert.ok(dirs.length === 3, `Expected 3 skills, found ${dirs.length}`);

    for (const d of dirs) {
      const skillPath = path.join(skillsDir, d.name, 'SKILL.md');
      assert.ok(fs.existsSync(skillPath), `Missing ${skillPath}`);
      const md = fs.readFileSync(skillPath, 'utf8');
      const fm = parseFrontmatter(md);
      assert.ok(fm, `Missing YAML frontmatter in ${d.name}/SKILL.md`);
      assert.equal(fm.name, d.name, `Frontmatter name "${fm.name}" does not match directory "${d.name}"`);
      assert.ok(fm.description.length >= 30, `Description too short in ${d.name}/SKILL.md`);
      checkRelativeLinks(skillPath);
    }
  });

  await test('generate-version.mjs reads package.json dynamically and emits manifest + TS meta', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ota-gen-test-'));
    try {
      fs.writeFileSync(path.join(tmp, 'package.json'), JSON.stringify({ name: 'demo', version: '2.3.4' }));
      const script = path.join(ROOT, 'skills', 'live-ota-updater', 'scripts', 'generate-version.mjs');

      const r1 = await runScript(script, [
        '--out', 'public/version.json',
        '--emit-ts', 'src/generated/version-meta.ts',
        '--min-apk', '2.0.0',
        '--apk-url', 'https://example.com/app.apk',
        '--notes', 'Test release',
      ], tmp);
      assert.equal(r1.status, 0, r1.stderr);

      const m1 = JSON.parse(fs.readFileSync(path.join(tmp, 'public', 'version.json'), 'utf8'));
      assert.equal(m1.version, '2.3.4');
      assert.equal(m1.minApkVersion, '2.0.0');
      assert.equal(m1.apkUrl, 'https://example.com/app.apk');
      assert.equal(m1.releaseNotes, 'Test release');
      assert.ok(m1.buildTimestamp > 0);

      const tsMeta = fs.readFileSync(path.join(tmp, 'src', 'generated', 'version-meta.ts'), 'utf8');
      assert.ok(tsMeta.includes(`"buildTimestamp": ${m1.buildTimestamp}`), 'TS meta must embed matching buildTimestamp');

      await new Promise((res) => setTimeout(res, 15));
      const r2 = await runScript(script, ['--out', 'public/version.json'], tmp);
      assert.equal(r2.status, 0, r2.stderr);
      const m2 = JSON.parse(fs.readFileSync(path.join(tmp, 'public', 'version.json'), 'utf8'));
      assert.ok(m2.buildTimestamp > m1.buildTimestamp, 'Second build must have a strictly greater buildTimestamp');
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  await test('verify-ota.mjs passes clean fixture and catches planted bugs', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ota-verify-test-'));
    const verifier = path.join(ROOT, 'skills', 'live-ota-updater', 'scripts', 'verify-ota.mjs');
    const generator = path.join(ROOT, 'skills', 'live-ota-updater', 'scripts', 'generate-version.mjs');

    try {
      // Clean fixture
      fs.writeFileSync(path.join(tmp, 'package.json'), JSON.stringify({
        name: 'clean-app',
        version: '1.2.3',
        scripts: { build: 'node scripts/generate-version.js && vite build' },
      }));
      await runScript(generator, ['--out', 'public/version.json'], tmp);
      fs.writeFileSync(path.join(tmp, 'capacitor.config.ts'), `
        const isDev = process.env.CAP_ENV === 'dev';
        export default {
          server: { url: 'https://clean.example', allowNavigation: ['clean.example'] },
          android: { allowMixedContent: isDev, webContentsDebuggingEnabled: isDev }
        };
      `);
      fs.mkdirSync(path.join(tmp, 'src'), { recursive: true });
      fs.writeFileSync(path.join(tmp, 'src', 'updater.ts'), `
        export async function checkForUpdates() {
          return fetch('/version.json?t=' + Date.now(), { cache: 'no-store' });
        }
      `);

      const okRes = await runScript(verifier, ['--project', tmp, '--strict', '--json'], tmp);
      assert.equal(okRes.status, 0, `Expected clean fixture to pass:\n${okRes.stdout}\n${okRes.stderr}`);
      const okJson = JSON.parse(okRes.stdout);
      assert.equal(okJson.ok, true);
      assert.equal(okJson.errors, 0);
      assert.equal(okJson.warnings, 0);

      // Plant bugs
      fs.writeFileSync(path.join(tmp, 'capacitor.config.ts'), `
        export default {
          server: { url: 'http://insecure.example' },
          android: { allowMixedContent: true, webContentsDebuggingEnabled: true }
        };
      `);
      fs.writeFileSync(path.join(tmp, 'src', 'updater.ts'), `
        const isLocal = window.location.origin.includes('localhost');
        export async function checkForUpdates() {
          await fetch('https://x.example/version.json?t=' + Date.now(), { headers: { 'Pragma': 'no-cache' } });
          navigator.serviceWorker.controller.postMessage({ type: 'SKIP_WAITING' });
        }
      `);

      const badRes = await runScript(verifier, ['--project', tmp, '--strict', '--json'], tmp);
      assert.equal(badRes.status, 1, 'Expected planted-bug fixture to fail');
      const badJson = JSON.parse(badRes.stdout);
      const rules = new Set(badJson.findings.map((f) => f.rule));
      for (const expectedRule of [
        'capacitor.mixedContent',
        'capacitor.debugging',
        'capacitor.insecureUrl',
        'capacitor.allowNavigation',
        'source.looseLocalhost',
        'source.swControllerSkipWaiting',
        'source.corsPreflightHeaders',
      ]) {
        assert.ok(rules.has(expectedRule), `Expected verifier to catch "${expectedRule}", got: ${[...rules].join(', ')}`);
      }
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  await test('verify-ota.mjs checks live HTTP Cache-Control and CORS headers', async () => {
    const verifier = path.join(ROOT, 'skills', 'live-ota-updater', 'scripts', 'verify-ota.mjs');
    let mode = 'good';

    const server = http.createServer((req, res) => {
      const payload = JSON.stringify({
        version: '1.0.0',
        buildTimestamp: Date.now(),
        buildDate: new Date().toISOString(),
      });
      if (mode === 'good') {
        res.writeHead(200, {
          'Content-Type': 'application/json',
          'Cache-Control': 'no-cache, no-store, must-revalidate',
          'Access-Control-Allow-Origin': 'https://localhost',
        });
      } else {
        res.writeHead(200, {
          'Content-Type': 'application/json',
          'Cache-Control': 'public, max-age=3600',
        });
      }
      res.end(payload);
    });

    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();
    const url = `http://127.0.0.1:${port}/version.json`;

    try {
      const goodRes = await runScript(verifier, ['--url', url, '--origin', 'https://localhost', '--strict', '--json'], ROOT);
      assert.equal(goodRes.status, 0, `Expected compliant live server to pass:\n${goodRes.stdout}`);

      mode = 'bad';
      const badRes = await runScript(verifier, ['--url', url, '--origin', 'https://localhost', '--strict', '--json'], ROOT);
      assert.equal(badRes.status, 1, 'Expected non-compliant live server to fail');
      const badJson = JSON.parse(badRes.stdout);
      const rules = new Set(badJson.findings.map((f) => f.rule));
      assert.ok(rules.has('live.cacheControl'), 'Expected live.cacheControl error');
      assert.ok(rules.has('live.corsMissing'), 'Expected live.corsMissing warning');
    } finally {
      server.close();
    }
  });

  console.log(`\nResults: ${passed} passed, ${failed} failed.`);
  process.exit(failed > 0 ? 1 : 0);
}

main();
