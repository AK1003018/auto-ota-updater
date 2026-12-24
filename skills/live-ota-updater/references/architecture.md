# Live OTA Auto-Updater Architecture

## 1. End-to-End Update Flow

```mermaid
sequenceDiagram
    autonumber
    participant CI as Build / CI Pipeline
    participant CDN as Cloud Hosting / CDN
    participant App as Web / PWA / Capacitor App
    participant SW as Service Worker & CacheStorage
    participant User as End User

    CI->>CI: Run generate-version.mjs
    Note right of CI: Writes public/version.json AND src/generated/version-meta.ts<br/>(same buildTimestamp embedded in JS bundle)
    CI->>CDN: Deploy assets (immutable) + version.json (no-cache, no-store)

    loop Visibility-Aware Polling (e.g. 60s), Focus, App Resume
        App->>CDN: GET {baseUrl}/version.json?t=<now> (cache: 'no-store', AbortController 8s)
        CDN-->>App: 200 OK { version, buildTimestamp, minApkVersion, apkUrl, releaseNotes }
    end

    alt Native shell too old (installedNativeVersion < minApkVersion)
        App-->>User: Show Native Upgrade Required Banner (Store / APK link)
    else Remote buildTimestamp > embedded BUILD_META.buildTimestamp
        App-->>User: Show Responsive Update Banner (Prompt / Countdown / Idle)
        opt User clicks Update Now OR safe countdown hits 0 (no unsaved form state)
            App->>SW: Purge CacheStorage + postMessage SKIP_WAITING to registration.waiting
            SW-->>App: controllerchange event (or short fallback timeout)
            App->>App: Hard reload (or navigate to LIVE_PROD_URL on native localhost)
            App-->>User: Fresh bundle loaded immediately
        end
    else Same or older buildTimestamp
        App->>App: Stay silent (no false-positive banner on first visit)
    end
```

## 2. Platform Capability Matrix

| Platform | Update Mechanism | Offline Behavior | Notes |
| :--- | :--- | :--- | :--- |
| **Desktop / Mobile Web** | `version.json` poll + CacheStorage clear + reload | Standard browser network state | Always pair with `immutable` hashed JS/CSS chunks |
| **PWA (Service Worker)** | `registration.update()` + `registration.waiting.postMessage({ type: 'SKIP_WAITING' })` | Cached shell remains available offline | Wait for `controllerchange` before calling `reload()` |
| **Capacitor Android (Live URL)** | `server.url` points to HTTPS production domain + `appStateChange` resume poll | Needs friendly offline fallback / retry screen | Gate `allowMixedContent` & `webContentsDebuggingEnabled` behind dev env |
| **Capacitor iOS (Live URL)** | Same as Android, plus `env(safe-area-inset-top)` banner padding | Same as Android | Review Apple App Store Guideline 2.5.2 before shipping |
| **Electron / Tauri** | Out of scope for pure web manifest; use native signed updaters (`electron-updater`, Tauri updater plugin) | Full local binary | Use this plugin only for remote webviews |

## 3. Update UX Mode Selection

Choose the mode that matches the user's app criticality:

| Mode | Behavior | Best For |
| :--- | :--- | :--- |
| `prompt` | Shows non-intrusive banner; reloads **only** when user clicks **Update Now** | SaaS dashboards, editors, checkout flows, CRMs, medical/fintech tools |
| `countdown` | Shows banner with optional countdown (e.g., 5–10s), **paused automatically** when `hasUnsavedChanges` is `true` or dismissed via **X** / `Escape` | Internal ops apps, kiosks, live monitoring walls |
| `silent-on-idle` | Waits until user switches tabs away or finishes active form before reloading silently on next activation | Content readers, portals, lightweight SPAs |

## 4. `version.json` Schema

```json
{
  "version": "1.4.2",
  "buildTimestamp": 1766574682123,
  "buildDate": "2026-12-24T11:11:22.123Z",
  "buildId": "1.4.2-a1b2c3d4-1766574682123",
  "channel": "production",
  "minApkVersion": "1.2.0",
  "apkUrl": "https://your-app.example/downloads/app-release.apk",
  "releaseNotes": "Performance improvements and bug fixes.",
  "gitCommit": "a1b2c3d4"
}
```

| Field | Required | Purpose |
| :--- | :--- | :--- |
| `version` | Yes | Semver version read dynamically from `package.json` |
| `buildTimestamp` | Yes | Monotonic epoch ms generated per build; primary freshness check |
| `buildDate` | Yes | ISO-8601 timestamp for diagnostics and logging |
| `buildId` | Recommended | Unique release identifier (`version-commit-timestamp`) |
| `channel` | Optional | Release channel tag (`production`, `staging`, `beta`) |
| `minApkVersion` | Optional | Minimum compatible native shell semver; triggers native upgrade CTA |
| `apkUrl` | Optional | Relative path or `https://` URL for native APK or Play/App Store listing |
| `releaseNotes` | Optional | Short human-readable summary shown in banner tooltip/body |
| `gitCommit` | Optional | Short commit SHA for fast rollback traceability |

## 5. Responsive Layout Mechanics

- **Mobile (`< 640px` / 360px–390px viewports)**: 2-row `flex-col` stack so the title, version badge, and countdown text get full width with **zero ellipsis truncation**, and the **Update Now** button expands to `w-full` as a thumb-friendly tap target. Respect `env(safe-area-inset-top)` for notched phones.
- **Desktop (`>= 640px`)**: Single-row compact floating pill (`flex-row`) centered near the top edge with subtle backdrop blur and `aria-live="polite"`.
