# Hardened Capacitor Live-Reload OTA Configuration

## 1. Security-Hardened `capacitor.config.ts`

Never hardcode `allowMixedContent: true` or `webContentsDebuggingEnabled: true` in release builds — gate both behind an explicit dev environment flag (`CAP_ENV=dev`).

```ts
import type { CapacitorConfig } from '@capacitor/cli';

const isDev = process.env.CAP_ENV === 'dev';
const liveUrl = process.env.CAP_SERVER_URL || 'https://your-production-domain.com';

const config: CapacitorConfig = {
  appId: 'com.yourcompany.yourapp',
  appName: 'My App',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
    // Points the native WebView directly to your HTTPS live production server
    // so web deployments propagate without reinstalling APKs.
    url: liveUrl,
    allowNavigation: [
      'your-production-domain.com',
      '*.web.app',
      '*.firebaseapp.com',
    ],
  },
  android: {
    // Strictly disabled in production release builds (prevents MITM & remote inspection)
    allowMixedContent: isDev,
    webContentsDebuggingEnabled: isDev,
    captureInput: true,
  },
};

export default config;
```

### Sync Native Projects
```bash
# Production sync (safe defaults)
npx cap sync

# Local dev build with WebView debugging enabled
CAP_ENV=dev npx cap sync android
```

## 2. Offline Fallback Considerations

When `server.url` points to a remote origin, launching the app with **no internet** displays a WebView connection error unless you configure an offline fallback strategy:
1. Set `server.errorPath` (a local HTML file bundled inside `webDir`) so users see a branded **"No connection — Retry"** page instead of a raw Chromium error screen.
2. Listen for network recovery (`@capacitor/network` or `window.addEventListener('online', ...)`) and retry navigating to `liveUrl`.

## 3. Native Shell Compatibility (`minApkVersion`)

Use `App.getInfo()` from `@capacitor/app` to pass the installed native binary version into `AutoUpdateManager`:

```ts
import { App as CapApp } from '@capacitor/app';

const info = await CapApp.getInfo(); // { version: "1.2.0", build: "12", ... }
```

When a release adds a **new native Capacitor plugin** or changes Android/iOS permissions, bump `minApkVersion` via `--min-apk 1.3.0`. Older APKs automatically display a **Required App Update** banner linking to `apkUrl` (or Google Play / App Store URL) instead of failing at runtime.

## 4. App Store & Google Play Policy Note

- **Sideloaded / Internal Enterprise APKs**: Pointing `server.url` to your live HTTPS app avoids manual `.apk` re-installation on every release.
- **Google Play & Apple App Store**: Review **Apple App Store Guideline 2.5.2** and **Google Play Device and Network Abuse** policies before shipping. Remote updates may adjust HTML/JS/CSS presentation and business data within the app's approved purpose, but must **not** change the app's primary purpose or bypass store review for executable native code.
