# Framework-Agnostic Vanilla Updater & Service Worker Handler

Use this implementation for **Vue, Svelte, Angular, Astro, Solid, or plain HTML/JS** apps — or as a zero-dependency core for React apps without Tailwind/Framer Motion.

## 1. `src/lib/ota-updater.ts`

```ts
export interface OtaVersionInfo {
  version: string;
  buildTimestamp: number;
  buildDate: string;
  minApkVersion?: string;
  apkUrl?: string;
  releaseNotes?: string;
}

export interface OtaUpdaterOptions {
  /** Timestamp embedded in the running bundle (from generated version-meta.js/ts) */
  currentBuildTimestamp: number;
  /** Production origin (no trailing slash), e.g. "https://myapp.web.app" */
  prodUrl: string;
  isNative?: boolean;
  pollIntervalMs?: number;
  requestTimeoutMs?: number;
  onUpdateAvailable: (remote: OtaVersionInfo, apply: () => Promise<void>) => void;
}

function isLocalHostname(origin: string): boolean {
  try {
    const { hostname } = new URL(origin);
    return (
      hostname === 'localhost' ||
      hostname === '127.0.0.1' ||
      hostname === '::1' ||
      hostname.endsWith('.local')
    );
  } catch {
    return false;
  }
}

export async function clearCachesAndReload(prodUrl: string, isNative = false): Promise<void> {
  if ('caches' in window) {
    const keys = await caches.keys().catch(() => [] as string[]);
    await Promise.all(keys.map((k) => caches.delete(k).catch(() => false)));
  }

  if ('serviceWorker' in navigator) {
    const reg = await navigator.serviceWorker.getRegistration().catch(() => undefined);
    if (reg) {
      await reg.update().catch(() => {});
      if (reg.waiting) {
        await new Promise<void>((resolve) => {
          let done = false;
          const finish = () => {
            if (done) return;
            done = true;
            navigator.serviceWorker.removeEventListener('controllerchange', finish);
            resolve();
          };
          navigator.serviceWorker.addEventListener('controllerchange', finish);
          setTimeout(finish, 1500);
          reg.waiting!.postMessage({ type: 'SKIP_WAITING' });
        });
      }
    }
  }

  if (isNative && isLocalHostname(window.location.origin)) {
    window.location.href = prodUrl.replace(/\/+$/, '');
  } else {
    window.location.reload();
  }
}

export function startOtaUpdater(options: OtaUpdaterOptions): {
  checkNow: () => Promise<boolean>;
  stop: () => void;
} {
  const {
    currentBuildTimestamp,
    prodUrl,
    isNative = false,
    pollIntervalMs = 60_000,
    requestTimeoutMs = 8_000,
    onUpdateAvailable,
  } = options;

  const cleanProdUrl = prodUrl.replace(/\/+$/, '');
  let inFlight = false;
  let notifiedBuild = 0;
  let failures = 0;
  let nextAllowed = 0;

  const resolveBase = () =>
    isNative || isLocalHostname(window.location.origin) ? cleanProdUrl : window.location.origin;

  const checkNow = async (manual = false): Promise<boolean> => {
    if (inFlight) return false;
    if (!manual && Date.now() < nextAllowed) return false;

    inFlight = true;
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), requestTimeoutMs);

    try {
      const res = await fetch(`${resolveBase()}/version.json?t=${Date.now()}`, {
        method: 'GET',
        cache: 'no-store',
        signal: ctrl.signal,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);

      const data: OtaVersionInfo = await res.json();
      failures = 0;
      nextAllowed = 0;

      if (
        data &&
        typeof data.buildTimestamp === 'number' &&
        data.buildTimestamp > currentBuildTimestamp &&
        data.buildTimestamp > notifiedBuild
      ) {
        notifiedBuild = data.buildTimestamp;
        onUpdateAvailable(data, () => clearCachesAndReload(cleanProdUrl, isNative));
        return true;
      }
      return false;
    } catch {
      failures += 1;
      nextAllowed = Date.now() + Math.min(pollIntervalMs * 2 ** failures, 10 * 60_000);
      return false;
    } finally {
      window.clearTimeout(timer);
      inFlight = false;
    }
  };

  const intervalId = window.setInterval(() => {
    if (document.visibilityState === 'visible') void checkNow(false);
  }, pollIntervalMs);

  const onFocus = () => void checkNow(false);
  const onVisible = () => {
    if (document.visibilityState === 'visible') void checkNow(false);
  };
  const onManual = () => void checkNow(true);

  window.addEventListener('focus', onFocus);
  document.addEventListener('visibilitychange', onVisible);
  window.addEventListener('app_check_update', onManual);
  void checkNow(false);

  return {
    checkNow: () => checkNow(true),
    stop: () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('app_check_update', onManual);
    },
  };
}
```

## 2. Minimal Service Worker `SKIP_WAITING` Handler (`sw.js`)

Ensure your Service Worker explicitly handles the `SKIP_WAITING` message **and** never caches `/version.json`:

```js
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  // Never serve version.json from Service Worker cache
  if (url.pathname.endsWith('/version.json')) {
    event.respondWith(fetch(event.request, { cache: 'no-store' }));
    return;
  }
  // Your normal asset/API caching strategy follows...
});
```

### Vite PWA (`vite-plugin-pwa`) Tip
If using Workbox / `vite-plugin-pwa`:
- Set `registerType: 'prompt'` (so the banner controls activation cleanly).
- Exclude `/version\.json$/` from `navigateFallbackDenylist` and `globIgnores` (`['**/version.json']`).
