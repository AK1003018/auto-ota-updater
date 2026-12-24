---
name: live-ota-updater
description: >-
  Designs, scaffolds, and verifies production-grade live Over-The-Air (OTA)
  in-app auto-updaters for Desktop Web, PWAs, and Capacitor Android/iOS apps.
  Use when adding version.json polling, cache eviction, Service Worker
  SKIP_WAITING updates, mobile-responsive update banners, or Capacitor live
  server.url OTA configuration.
---

# Live OTA Updater

Implement a hardened, universal Over-The-Air (OTA) auto-updater without cold-start false positives, CORS preflight traps, Service Worker update stalls, or insecure Capacitor release flags.

## Workflow

### 1. Detect Project Stack
Inspect the target repository before generating files:
- **Framework & bundler**: `package.json` (React/Vite, Next.js, Vue, Svelte, Astro, Vanilla).
- **UI dependencies**: Check whether Tailwind CSS, `framer-motion`, and `lucide-react` are installed.
- **PWA / Service Worker**: Look for `vite-plugin-pwa`, `sw.js`, `service-worker.*`, or Workbox configs.
- **Native wrapper**: Check for `capacitor.config.{ts,js,mjs,json}` and `@capacitor/app`.
- **Hosting provider**: Check for `firebase.json`, `vercel.json`, `netlify.toml`, `public/_headers`, or Nginx configs.

Read [architecture.md](./references/architecture.md) for the full sequence diagram, platform matrix, and `version.json` schema.

### 2. Confirm Key Settings
If not already clear from the workspace or user prompt, confirm:
- **Production HTTPS URL** (`prodUrl`, no trailing slash).
- **Update UX mode**: `prompt` (default, safest for forms), `countdown` (auto-reloads unless `hasUnsavedChanges` is true), or `silent-on-idle`.
- **Native shell gating**: Whether to enforce `minApkVersion` + `apkUrl` / store link for Capacitor builds.

### 3. Add Build-Time Version Generation
Copy or invoke [generate-version.mjs](./scripts/generate-version.mjs) inside the project's `scripts/` folder and hook it into `package.json`:

```json
{
  "scripts": {
    "build": "node scripts/generate-version.mjs --out public/version.json --emit-ts src/generated/version-meta.ts && tsc -b && vite build"
  }
}
```

> Always embed the generated `buildTimestamp` into the client bundle (`--emit-ts` or `--emit-js`) so the running app compares against its **own** build timestamp — never against a fallback `0`.

### 4. Add Client Auto-Updater & Service Worker Handler
- **React apps**: Follow [react-updater.md](./references/react-updater.md) (Tailwind + Motion + Lucide variant, or zero-dependency CSS variant). Mount once at the root component.
- **Vue / Svelte / Angular / Vanilla & SW**: Follow [vanilla-and-sw.md](./references/vanilla-and-sw.md) to wire `startOtaUpdater` and the Service Worker `SKIP_WAITING` + `/version.json` bypass.

### 5. Harden Capacitor Config (If Applicable)
Follow [capacitor-ota.md](./references/capacitor-ota.md) to configure HTTPS `server.url`, `allowNavigation`, env-gated `allowMixedContent` / `webContentsDebuggingEnabled`, offline fallback guidance, and `App.addListener('appStateChange')` resume polling.

### 6. Configure Hosting Cache-Control & CORS Headers
Follow [hosting-headers.md](./references/hosting-headers.md) to ensure `/version.json`, `/index.html`, and `/sw.js` return `Cache-Control: no-cache, no-store, must-revalidate` and `/version.json` includes `Access-Control-Allow-Origin` for native WebView fetches.

### 7. Verify End-to-End
Run the automated verifier against the project:

```bash
node ./scripts/verify-ota.mjs --project <project-root> --strict
```

After deploying, verify the live endpoint headers and CORS behavior:

```bash
node ./scripts/verify-ota.mjs --url https://<prod-domain>/version.json --origin https://localhost --strict
```

Report the files created, test results, and any manual follow-ups (such as `npx cap sync` or store policy review).
