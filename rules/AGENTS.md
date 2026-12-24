# Live OTA Updater Guardrails

When creating, editing, or auditing `version.json`, build-version generators, client auto-updaters, Service Worker update handlers, or Capacitor `server.url` configs:

1. **Embed the running build timestamp**: Never compare remote `buildTimestamp` against a hardcoded fallback `0` (causes false-positive update banners on first visit or cleared storage).
2. **Target the waiting Service Worker**: Send `SKIP_WAITING` to `registration.waiting`, not `navigator.serviceWorker.controller`, and wait briefly for `controllerchange` before reloading.
3. **Avoid CORS preflight traps**: Do not attach custom `Cache-Control`, `Pragma`, or `Expires` request headers on cross-origin `version.json` fetches from native WebViews; use `?t=<timestamp>` and `cache: 'no-store'`.
4. **Clean up and bound network calls**: Always remove event listeners (including custom events), abort hung fetches with a timeout, back off on errors, and pause interval polling when `document.visibilityState === 'hidden'`.
5. **Harden Capacitor release builds**: Never enable `allowMixedContent: true` or `webContentsDebuggingEnabled: true` unconditionally; gate them behind a dev env flag, parse `URL.hostname` strictly (never `origin.includes('localhost')`), and honor `minApkVersion` via semver comparison.
6. **Enforce CDN no-cache headers**: Always serve `/version.json` with `Cache-Control: no-cache, no-store, must-revalidate` while keeping long-term `immutable` caching on content-hashed assets.
