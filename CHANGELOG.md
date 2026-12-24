# Changelog

All notable changes to the **Live OTA Updater** plugin will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.0] - 2026-12-24

### Added
- Strict Marketplace-compliant `plugin.json` manifest and high-contrast square SVG brand logo (`assets/logo.svg`).
- Compact always-on engineering guardrails (`rules/AGENTS.md`) for version manifests, Service Workers, CORS, and Capacitor release builds.
- **`live-ota-updater`** skill for end-to-end architecture, scaffolding, and verification of live OTA auto-updaters.
- **`ota-audit`** skill for systematic 9-point production audits of existing updaters, Service Workers, and Capacitor configs.
- **`ota-hosting-config`** skill for generating `Cache-Control` and CORS header configs across Firebase Hosting, Vercel, Netlify, Cloudflare Pages, Nginx, and CloudFront/S3.
- Zero-dependency Node.js scripts:
  - `generate-version.mjs` (reads `package.json` dynamically, emits atomic `version.json` + optional embedded `version-meta.ts` module).
  - `verify-ota.mjs` (validates manifests, `package.json` hooks, Capacitor release flags, static source pitfalls, and live HTTP `Cache-Control`/CORS headers).
- Hardened reference library covering architecture diagrams, React (Tailwind/Motion and zero-dependency CSS variants), framework-agnostic Vanilla + Service Worker, Capacitor OTA security/store compliance, and hosting/CI configs.
- Automated self-test suite (`tests/plugin-check.mjs`).
