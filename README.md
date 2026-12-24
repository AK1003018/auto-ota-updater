# Live OTA Updater

A production-grade Google Antigravity plugin by **Anish Ashish Kolhe** ([GitHub](https://github.com/AK1003018)) for designing, scaffolding, auditing, and deploying **universal in-app live Over-The-Air (OTA) auto-updaters** across Desktop Web, Progressive Web Apps (PWAs), and Native Mobile APKs/IPAs (Capacitor Android & iOS).

## Why This Plugin?

Naive `version.json` polling snippets break subtly in production. **Live OTA Updater** pairs automated build-time manifests with hardened client runtimes, automated verification scripts, and CDN cache-control templates that eliminate the most common real-world failure modes:

| Failure Mode | Typical Naive Pattern | How Live OTA Updater Solves It |
| :--- | :--- | :--- |
| **First-visit false positive** | Compares remote timestamp against fallback `0` in `localStorage` | Embeds the **running** `buildTimestamp` at build time (`version-meta.ts` / Vite `define`) |
| **SW update stuck on old code** | Sends `SKIP_WAITING` to active `navigator.serviceWorker.controller` | Targets `registration.waiting`, waits briefly for `controllerchange`, then reloads |
| **Native CORS preflight failure** | Sends custom `Cache-Control` / `Pragma` request headers cross-origin | Uses `?t=<timestamp>` + `cache: 'no-store'` (simple CORS request) plus server headers |
| **Memory leaks & hung fetches** | Anonymous `app_check_update` listener; unbounded `fetch()` | Named listener cleanup, `AbortController` timeout, backoff, and `visibilityState` pause |
| **Insecure Capacitor releases** | Hardcoded `allowMixedContent: true` & `webContentsDebuggingEnabled: true` | Env-gated dev flags, strict `URL.hostname` parsing, and `minApkVersion` semver gating |
| **Lost form input & cramped UI** | Unconditional 5s reload; single-row mobile pill truncation | Configurable `prompt` / `countdown` / `silent-on-idle` modes, dirty-form guard, safe-area 2-row mobile banner, a11y & reduced motion |

## Included Components

| Component | Path | Purpose |
| :--- | :--- | :--- |
| **Skill: `live-ota-updater`** | `skills/live-ota-updater/SKILL.md` | End-to-end stack detection, scaffolding, and verification workflow |
| **Skill: `ota-audit`** | `skills/ota-audit/SKILL.md` | 9-point diagnostic audit for existing updaters, Service Workers, and Capacitor configs |
| **Skill: `ota-hosting-config`** | `skills/ota-hosting-config/SKILL.md` | Generates `Cache-Control` + CORS configs for Firebase, Vercel, Netlify, Cloudflare, Nginx, and CloudFront |
| **Rule: Guardrails** | `rules/AGENTS.md` | Ultra-compact always-on safety rules scoped to OTA/SW/Capacitor files |
| **Script: `generate-version.mjs`** | `skills/live-ota-updater/scripts/generate-version.mjs` | Zero-dependency atomic `version.json` + embedded `version-meta.ts` generator |
| **Script: `verify-ota.mjs`** | `skills/live-ota-updater/scripts/verify-ota.mjs` | Automated static, manifest, Capacitor security, and live HTTP header verifier |
| **References** | `skills/live-ota-updater/references/` | Architecture diagram, React (Motion + Zero-Dep), Vanilla/SW, Capacitor, and Hosting templates |

## Prerequisites

- **Core skills, rules & references:** No external dependencies required.
- **CLI scripts & self-tests:** Node.js 18+ (zero npm packages required).

## Installation

### Via Antigravity CLI (`agy`)
```bash
git clone https://github.com/AK1003018/auto-ota-updater.git
agy plugin install ./auto-ota-updater
```

### Validate Before Publishing
```bash
agy plugin validate --strict ./auto-ota-updater
node tests/plugin-check.mjs
```

## Usage Examples

Try any of these prompts once the plugin is enabled:

1. *"Add a production-grade live OTA auto-updater to this React/Vite and Capacitor app"*
2. *"Audit my existing `version.json` polling, service worker `SKIP_WAITING`, and Capacitor config for OTA bugs"*
3. *"Generate no-cache and CORS headers for `version.json` on Firebase Hosting, Vercel, or Netlify"*

## Quick Script Usage

### Generate a Version Manifest & Embedded Build Metadata
```bash
node skills/live-ota-updater/scripts/generate-version.mjs \
  --out public/version.json \
  --emit-ts src/generated/version-meta.ts \
  --min-apk 1.0.0 \
  --notes "Performance improvements and fixes."
```

### Verify Local Config & Live Production Headers
```bash
# Static + manifest + Capacitor check
node skills/live-ota-updater/scripts/verify-ota.mjs --project . --strict

# Live endpoint Cache-Control & CORS check
node skills/live-ota-updater/scripts/verify-ota.mjs \
  --url https://your-app.example/version.json \
  --origin https://localhost \
  --strict
```

## Store Policy Reminder

When using Capacitor `server.url` to load remote web bundles inside native Android/iOS shells, review Apple App Store Guideline 2.5.2 and Google Play policies regarding remotely executed code that substantially alters app functionality. Always gate incompatible native shell changes using `minApkVersion` and ship native updates through the respective store (or verified internal distribution).

## Author, Attribution & License

- **Author:** Anish Ashish Kolhe — [https://github.com/AK1003018](https://github.com/AK1003018)
- **Repository:** [https://github.com/AK1003018/auto-ota-updater](https://github.com/AK1003018/auto-ota-updater)
- **License:** [Apache License 2.0](./LICENSE)
- **Attribution Notice:** [NOTICE](./NOTICE) — copies and derivative works must preserve the `LICENSE` and `NOTICE` attribution notices and mark modified files.
