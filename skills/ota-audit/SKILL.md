---
name: ota-audit
description: >-
  Audits existing live auto-updater implementations, version.json polling logic,
  Service Worker SKIP_WAITING handlers, Capacitor server.url configs, and CDN
  cache headers for production bugs, security flaws, and UX regressions. Use
  when reviewing, debugging, or hardening an existing OTA update system.
---

# OTA Audit & Hardening

Systematically inspect an existing web, PWA, or Capacitor live auto-updater for real-world production bugs, security issues, and policy risks.

## Workflow

### 1. Run Automated Verification First
Execute [verify-ota.mjs](../live-ota-updater/scripts/verify-ota.mjs) on the target workspace (and `--url` if the user provides a live endpoint):

```bash
node ../live-ota-updater/scripts/verify-ota.mjs --project <project-root> --strict
```

### 2. Inspect Against the 9-Point Hardening Matrix
Check every relevant file for these failure modes:

1. **Cold-start false positive**: Does the client compare remote `buildTimestamp` against fallback `0` in `localStorage` instead of an embedded build-time constant?
2. **Service Worker `SKIP_WAITING` target**: Does it post to `registration.waiting` (correct) or `navigator.serviceWorker.controller` (active worker bug)? Does it wait briefly for `controllerchange`?
3. **Listener leaks & stale closures**: Are `focus`, `visibilitychange`, `app_check_update`, and Capacitor `appStateChange` listeners all cleanly removed? Are callbacks properly memoized?
4. **CORS preflight traps**: Does the `version.json` fetch attach custom `Cache-Control`, `Pragma`, or `Expires` request headers that trigger failing `OPTIONS` preflights from native WebViews?
5. **Network resilience & battery drain**: Is `fetch` bounded by an `AbortController` timeout with error backoff, and paused when `document.visibilityState === 'hidden'`?
6. **Version drift & native gating**: Is `version` read dynamically from `package.json`? If `minApkVersion` / `apkUrl` exist in `version.json`, does the client enforce them via semver comparison?
7. **Capacitor security & hostname parsing**: Are `allowMixedContent` and `webContentsDebuggingEnabled` gated behind a dev env flag? Is `localhost` checked via `new URL(origin).hostname` rather than `.includes('localhost')`?
8. **Hosting cache headers**: Does `/version.json` return `Cache-Control: no-cache, no-store, must-revalidate` and CORS headers, while `/assets/*` uses `immutable`? (Cross-check [hosting-headers.md](../live-ota-updater/references/hosting-headers.md).)
9. **UX, unsaved data & accessibility**: Can unconditional auto-reload wipe active forms? Does the banner avoid mobile truncation at 360px, respect `env(safe-area-inset-top)` and `prefers-reduced-motion`, include `aria-live="polite"`, and support `Escape` dismissal?

### 3. Deliver a Prioritized Report
Summarize findings ordered by severity (`Critical` → `High` → `Medium` → `Low`) with exact file paths, line numbers, root-cause explanations, and concrete fixes grounded in [react-updater.md](../live-ota-updater/references/react-updater.md), [vanilla-and-sw.md](../live-ota-updater/references/vanilla-and-sw.md), and [capacitor-ota.md](../live-ota-updater/references/capacitor-ota.md). Offer to apply fixes immediately after confirmation.
