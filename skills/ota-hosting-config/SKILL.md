---
name: ota-hosting-config
description: >-
  Generates CDN and hosting Cache-Control, CORS, and CI/CD deployment headers
  for live OTA auto-updaters across Firebase Hosting, Vercel, Netlify,
  Cloudflare Pages, Nginx, and AWS S3/CloudFront. Use when fixing stale
  version.json caching, chunk load errors after deploy, or native WebView CORS
  issues.
---

# OTA Hosting & Cache-Control Configuration

Ensure CDN edge caches never serve stale `version.json`, `index.html`, or `sw.js`, while allowing native Capacitor WebViews to read the manifest cross-origin and keeping content-hashed assets cached forever.

## Workflow

### 1. Detect Hosting Provider & Existing Config
Inspect the project root for existing deployment config files:
- `firebase.json` (Firebase Hosting)
- `vercel.json` (Vercel)
- `netlify.toml` or `public/_headers` (Netlify / Cloudflare Pages)
- `nginx.conf` or `*.conf` (Nginx)
- Terraform / CDK / GitHub Actions deploying to AWS S3 + CloudFront

### 2. Apply Surgical Header Rules
Read [hosting-headers.md](../live-ota-updater/references/hosting-headers.md) and merge the minimal required header rules into the existing config without overwriting unrelated rewrites, redirects, or CSP rules:
- `/version.json`: `Cache-Control: no-cache, no-store, must-revalidate` + `Access-Control-Allow-Origin` (`*` or explicit Capacitor origins `https://localhost`, `capacitor://localhost`).
- `/index.html` and `/sw.js`: `Cache-Control: no-cache, no-store, must-revalidate`.
- `/assets/*` (content-hashed bundles): `Cache-Control: public, max-age=31536000, immutable`.

### 3. Verify Deployed Headers
After deployment (or against staging), run:

```bash
node ../live-ota-updater/scripts/verify-ota.mjs \
  --url https://<your-domain>/version.json \
  --origin https://localhost \
  --strict
```

Also remind the user to verify that `index.html` and `sw.js` return `no-cache` or `no-store` via `curl -I`.
