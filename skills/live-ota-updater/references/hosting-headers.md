# Hosting `Cache-Control`, CORS & CI/CD Configurations

Two caching rules keep live OTA updates fast **and** reliable:
1. **`/version.json`** (and `index.html` / `sw.js`): **Never cache** (`no-cache, no-store, must-revalidate`) and allow native WebView origins via CORS.
2. **Content-hashed assets** (`/assets/*`): **Cache aggressively** (`public, max-age=31536000, immutable`).

---

## 1. Firebase Hosting (`firebase.json`)

```json
{
  "hosting": {
    "public": "dist",
    "headers": [
      {
        "source": "/version.json",
        "headers": [
          { "key": "Cache-Control", "value": "no-cache, no-store, must-revalidate" },
          { "key": "Pragma", "value": "no-cache" },
          { "key": "Expires", "value": "0" },
          { "key": "Access-Control-Allow-Origin", "value": "*" }
        ]
      },
      {
        "source": "/index.html",
        "headers": [
          { "key": "Cache-Control", "value": "no-cache, no-store, must-revalidate" }
        ]
      },
      {
        "source": "/sw.js",
        "headers": [
          { "key": "Cache-Control", "value": "no-cache, no-store, must-revalidate" }
        ]
      },
      {
        "source": "/assets/**",
        "headers": [
          { "key": "Cache-Control", "value": "public, max-age=31536000, immutable" }
        ]
      }
    ]
  }
}
```

## 2. Vercel (`vercel.json`)

```json
{
  "headers": [
    {
      "source": "/version.json",
      "headers": [
        { "key": "Cache-Control", "value": "no-cache, no-store, must-revalidate" },
        { "key": "Access-Control-Allow-Origin", "value": "*" }
      ]
    },
    {
      "source": "/(index.html|sw.js)",
      "headers": [
        { "key": "Cache-Control", "value": "no-cache, no-store, must-revalidate" }
      ]
    },
    {
      "source": "/assets/(.*)",
      "headers": [
        { "key": "Cache-Control", "value": "public, max-age=31536000, immutable" }
      ]
    }
  ]
}
```

## 3. Netlify & Cloudflare Pages (`public/_headers`)

```text
/version.json
  Cache-Control: no-cache, no-store, must-revalidate
  Pragma: no-cache
  Expires: 0
  Access-Control-Allow-Origin: *

/index.html
  Cache-Control: no-cache, no-store, must-revalidate

/sw.js
  Cache-Control: no-cache, no-store, must-revalidate

/assets/*
  Cache-Control: public, max-age=31536000, immutable
```

*(For Netlify TOML, use equivalent `[[headers]]` blocks in `netlify.toml`.)*

## 4. Nginx

```nginx
location = /version.json {
    add_header Cache-Control "no-cache, no-store, must-revalidate" always;
    add_header Pragma "no-cache" always;
    add_header Expires "0" always;
    add_header Access-Control-Allow-Origin "*" always;
    try_files $uri =404;
}

location ~* ^/(index\.html|sw\.js)$ {
    add_header Cache-Control "no-cache, no-store, must-revalidate" always;
}

location /assets/ {
    add_header Cache-Control "public, max-age=31536000, immutable" always;
}
```

## 5. AWS S3 + CloudFront

- Upload `version.json`, `index.html`, and `sw.js` with `--cache-control "no-cache, no-store, must-revalidate"`.
- Upload `assets/*` with `--cache-control "public, max-age=31536000, immutable"`.
- In CloudFront, create a cache behavior for `/version.json` with **CachingDisabled** policy and an Origin Request / Response Headers policy allowing `Access-Control-Allow-Origin: *` (or your native WebView origins).

## 6. Post-Deploy Verification

```bash
curl -i "https://your-production-domain.com/version.json?t=$(date +%s)"
```

Confirm:
- HTTP `200`
- `cache-control` contains `no-store` or `no-cache`
- `access-control-allow-origin` covers `https://localhost` / `capacitor://localhost` (if using native Capacitor)
- `buildTimestamp` matches the new build
