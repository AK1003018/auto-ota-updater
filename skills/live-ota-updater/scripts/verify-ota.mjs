#!/usr/bin/env node
/**
 * Copyright 2026 Anish Ashish Kolhe
 * SPDX-License-Identifier: Apache-2.0
 * Repository: https://github.com/AK1003018/auto-ota-updater
 *
 * verify-ota.mjs
 * Zero-dependency static & live HTTP verifier for Live OTA Auto-Updater setups.
 *
 * Checks:
 *   1. version.json schema validity (version semver, positive buildTimestamp, valid buildDate, minApkVersion, apkUrl)
 *   2. package.json build script invokes version generator
 *   3. Capacitor config security (unguarded allowMixedContent / webContentsDebuggingEnabled, HTTPS server.url)
 *   4. Static source scan for known OTA pitfalls (loose localhost match, active-controller SKIP_WAITING, CORS preflight headers)
 *   5. Optional live endpoint check (--url) for HTTP 200, JSON schema, Cache-Control, and CORS headers
 */

import fs from 'node:fs';
import path from 'node:path';

const SEMVER_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
const IGNORE_DIRS = new Set(['node_modules', '.git', 'dist', 'build', '.next', 'android', 'ios', 'coverage']);
const SOURCE_EXTS = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.vue', '.svelte']);

function printHelp() {
  console.log(`Usage: node verify-ota.mjs [options]

Options:
  --project <dir>      Project root to inspect (default: .)
  --manifest <path>    Override path to version.json
  --capacitor <path>   Override path to capacitor.config.{ts,js,json}
  --url <url>          Live version.json URL to test HTTP, Cache-Control, and CORS headers
  --origin <origin>    Origin header to send during --url check (e.g. https://localhost)
  --timeout <ms>       Fetch timeout for --url check (default: 8000)
  --strict             Treat warnings as failures (exit code 1)
  --json               Emit machine-readable JSON report
  --help               Show this help message
`);
}

function parseArgs(argv) {
  const opts = {
    project: '.',
    manifest: null,
    capacitor: null,
    url: null,
    origin: null,
    timeout: 8000,
    strict: false,
    json: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = () => {
      if (i + 1 >= argv.length) throw new Error(`Missing value for argument: ${arg}`);
      return argv[++i];
    };
    switch (arg) {
      case '--project': opts.project = next(); break;
      case '--manifest': opts.manifest = next(); break;
      case '--capacitor': opts.capacitor = next(); break;
      case '--url': opts.url = next(); break;
      case '--origin': opts.origin = next(); break;
      case '--timeout': opts.timeout = Number(next()); break;
      case '--strict': opts.strict = true; break;
      case '--json': opts.json = true; break;
      case '--help':
      case '-h': opts.help = true; break;
      default: throw new Error(`Unknown argument: ${arg}`);
    }
  }
  if (!Number.isFinite(opts.timeout) || opts.timeout <= 0) {
    throw new Error('--timeout must be a positive number');
  }
  return opts;
}

function validateManifestObject(data, sourceLabel, addFinding) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    addFinding('error', 'manifest.invalid', `${sourceLabel}: manifest must be a JSON object`);
    return;
  }
  if (typeof data.version !== 'string' || !SEMVER_RE.test(data.version)) {
    addFinding('error', 'manifest.version', `${sourceLabel}: "version" must be a valid semver string (got ${JSON.stringify(data.version)})`);
  }
  if (typeof data.buildTimestamp !== 'number' || !Number.isFinite(data.buildTimestamp) || data.buildTimestamp <= 0) {
    addFinding('error', 'manifest.buildTimestamp', `${sourceLabel}: "buildTimestamp" must be a positive number (got ${JSON.stringify(data.buildTimestamp)})`);
  }
  if (typeof data.buildDate !== 'string' || Number.isNaN(Date.parse(data.buildDate))) {
    addFinding('error', 'manifest.buildDate', `${sourceLabel}: "buildDate" must be a valid ISO date string (got ${JSON.stringify(data.buildDate)})`);
  }
  if (data.minApkVersion !== undefined && (typeof data.minApkVersion !== 'string' || !SEMVER_RE.test(data.minApkVersion))) {
    addFinding('error', 'manifest.minApkVersion', `${sourceLabel}: "minApkVersion" must be a valid semver string`);
  }
  if (data.apkUrl !== undefined) {
    if (typeof data.apkUrl !== 'string' || (!data.apkUrl.startsWith('/') && !data.apkUrl.startsWith('https://'))) {
      addFinding('warn', 'manifest.apkUrl', `${sourceLabel}: "apkUrl" should be a relative path or https:// URL`);
    }
  }
}

function findManifest(projectRoot, explicitPath) {
  if (explicitPath) return path.resolve(explicitPath);
  const candidates = [
    'public/version.json',
    'static/version.json',
    'dist/version.json',
    'version.json',
  ];
  for (const rel of candidates) {
    const full = path.join(projectRoot, rel);
    if (fs.existsSync(full)) return full;
  }
  return null;
}

function findCapacitorConfig(projectRoot, explicitPath) {
  if (explicitPath) return path.resolve(explicitPath);
  const candidates = [
    'capacitor.config.ts',
    'capacitor.config.mjs',
    'capacitor.config.js',
    'capacitor.config.json',
  ];
  for (const rel of candidates) {
    const full = path.join(projectRoot, rel);
    if (fs.existsSync(full)) return full;
  }
  return null;
}

function checkPackageJson(projectRoot, addFinding) {
  const pkgPath = path.join(projectRoot, 'package.json');
  if (!fs.existsSync(pkgPath)) return;
  try {
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    const buildScript = pkg?.scripts?.build || '';
    const prebuildScript = pkg?.scripts?.prebuild || '';
    const combined = `${prebuildScript} ${buildScript}`;
    if (!combined.trim()) {
      addFinding('warn', 'pkg.build.missing', 'package.json has no "build" script');
    } else if (!/generate[-_]?version|version\.json/i.test(combined)) {
      addFinding('warn', 'pkg.version.hook', 'package.json build/prebuild script does not appear to invoke generate-version');
    }
  } catch (err) {
    addFinding('error', 'pkg.parse', `Failed to parse package.json: ${err.message}`);
  }
}

function checkCapacitor(capPath, addFinding) {
  const content = fs.readFileSync(capPath, 'utf8');
  const label = path.basename(capPath);

  if (/\ballowMixedContent\s*["']?\s*:\s*true\b/.test(content)) {
    addFinding('error', 'capacitor.mixedContent', `${label}: allowMixedContent is hardcoded to true (MITM risk in release APKs); gate behind a dev env flag`);
  }
  if (/\bwebContentsDebuggingEnabled\s*["']?\s*:\s*true\b/.test(content)) {
    addFinding('error', 'capacitor.debugging', `${label}: webContentsDebuggingEnabled is hardcoded to true (remote inspection risk in release builds); gate behind a dev env flag`);
  }
  const urlMatch = content.match(/\burl\s*["']?\s*:\s*["']([^"']+)["']/);
  if (urlMatch) {
    const urlVal = urlMatch[1];
    if (urlVal.startsWith('http://')) {
      addFinding('error', 'capacitor.insecureUrl', `${label}: server.url uses plain HTTP ("${urlVal}"); use HTTPS in production`);
    }
    if (!/\ballowNavigation\b/.test(content)) {
      addFinding('warn', 'capacitor.allowNavigation', `${label}: server.url is set without explicit allowNavigation list`);
    }
  }
}

function walkSources(dir, files = []) {
  if (!fs.existsSync(dir)) return files;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!IGNORE_DIRS.has(entry.name)) {
        walkSources(path.join(dir, entry.name), files);
      }
    } else if (entry.isFile() && SOURCE_EXTS.has(path.extname(entry.name))) {
      files.push(path.join(dir, entry.name));
    }
  }
  return files;
}

function scanSources(projectRoot, addFinding) {
  const files = walkSources(projectRoot);
  for (const file of files) {
    const rel = path.relative(projectRoot, file);
    const content = fs.readFileSync(file, 'utf8');

    // Only scan files that look related to OTA / version polling / SW updates
    if (!/version\.json|SKIP_WAITING|AutoUpdate|checkForUpdates/i.test(content)) continue;

    if (/origin\.includes\(\s*['"]localhost['"]\s*\)/.test(content)) {
      addFinding('warn', 'source.looseLocalhost', `${rel}: uses origin.includes('localhost'); parse new URL(origin).hostname strictly`);
    }
    if (/serviceWorker\.controller\.postMessage\(\s*\{\s*type\s*:\s*['"]SKIP_WAITING['"]/.test(content) && !/\.waiting/.test(content)) {
      addFinding('error', 'source.swControllerSkipWaiting', `${rel}: sends SKIP_WAITING to active serviceWorker.controller instead of registration.waiting`);
    }
    if (/version\.json/.test(content) && /['"](?:Pragma|Cache-Control|Expires)['"]\s*:/.test(content)) {
      addFinding('warn', 'source.corsPreflightHeaders', `${rel}: sends custom Cache-Control/Pragma/Expires request headers with version.json fetch (may trigger CORS preflight failures on native WebViews)`);
    }
  }
}

async function checkLiveUrl(urlStr, origin, timeoutMs, addFinding) {
  const sep = urlStr.includes('?') ? '&' : '?';
  const target = `${urlStr}${sep}t=${Date.now()}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const headers = origin ? { Origin: origin } : {};
    const res = await fetch(target, {
      method: 'GET',
      cache: 'no-store',
      headers,
      signal: controller.signal,
    });
    if (!res.ok) {
      addFinding('error', 'live.httpStatus', `Live URL returned HTTP ${res.status}: ${urlStr}`);
      return;
    }

    const cc = (res.headers.get('cache-control') || '').toLowerCase();
    if (!cc.includes('no-store') && !cc.includes('no-cache')) {
      addFinding('error', 'live.cacheControl', `Live URL missing no-cache/no-store Cache-Control header (got "${cc || 'none'}")`);
    }

    if (origin) {
      const acao = res.headers.get('access-control-allow-origin');
      if (!acao) {
        addFinding('warn', 'live.corsMissing', `Live URL missing Access-Control-Allow-Origin header for origin "${origin}"`);
      } else if (acao !== '*' && acao !== origin) {
        addFinding('error', 'live.corsMismatch', `Access-Control-Allow-Origin ("${acao}") does not allow "${origin}"`);
      }
    }

    let data;
    try {
      data = await res.json();
    } catch (err) {
      addFinding('error', 'live.jsonParse', `Live URL did not return valid JSON: ${err.message}`);
      return;
    }
    validateManifestObject(data, urlStr, addFinding);
  } catch (err) {
    addFinding('error', 'live.fetchError', `Failed to fetch live URL (${urlStr}): ${err.message}`);
  } finally {
    clearTimeout(timer);
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    printHelp();
    return;
  }

  const findings = [];
  const addFinding = (severity, rule, message) => {
    findings.push({ severity, rule, message });
  };

  const projectRoot = path.resolve(opts.project);

  // Only run local project checks when --url isn't the sole target, or when manifest/project exists
  const manifestPath = findManifest(projectRoot, opts.manifest);
  const capacitorPath = findCapacitorConfig(projectRoot, opts.capacitor);
  const hasProject = opts.manifest || opts.capacitor || !opts.url || fs.existsSync(path.join(projectRoot, 'package.json'));

  if (hasProject) {
    if (manifestPath) {
      try {
        const parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
        validateManifestObject(parsed, path.relative(projectRoot, manifestPath) || manifestPath, addFinding);
      } catch (err) {
        addFinding('error', 'manifest.parse', `Failed to parse ${manifestPath}: ${err.message}`);
      }
    } else if (!opts.url) {
      addFinding('error', 'manifest.missing', 'No version.json manifest found (checked public/, static/, dist/, root)');
    }

    checkPackageJson(projectRoot, addFinding);

    if (capacitorPath) {
      checkCapacitor(capacitorPath, addFinding);
    }

    scanSources(projectRoot, addFinding);
  }

  if (opts.url) {
    await checkLiveUrl(opts.url, opts.origin, opts.timeout, addFinding);
  }

  const errors = findings.filter((f) => f.severity === 'error');
  const warnings = findings.filter((f) => f.severity === 'warn');
  const failed = errors.length > 0 || (opts.strict && warnings.length > 0);

  if (opts.json) {
    console.log(JSON.stringify({ ok: !failed, errors: errors.length, warnings: warnings.length, findings }, null, 2));
  } else {
    for (const f of findings) {
      const prefix = f.severity === 'error' ? '[ERROR]' : '[WARN] ';
      console.log(`${prefix} (${f.rule}) ${f.message}`);
    }
    if (findings.length === 0) {
      console.log('[OK] All OTA checks passed with 0 errors and 0 warnings.');
    } else {
      console.log(`\nSummary: ${errors.length} error(s), ${warnings.length} warning(s)${opts.strict ? ' [strict]' : ''}.`);
    }
  }

  process.exit(failed ? 1 : 0);
}

main().catch((err) => {
  console.error(`[OTA VERIFY ERROR] ${err.message}`);
  process.exit(1);
});
