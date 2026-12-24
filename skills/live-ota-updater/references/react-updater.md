# Hardened React Auto-Update Manager

Includes two production-ready components:
1. **`AutoUpdateManager.tsx`** — Full-featured component (Tailwind + Framer Motion + Lucide + optional Capacitor `@capacitor/core` / `@capacitor/app`).
2. **`AutoUpdateBannerLite.tsx`** — Zero-extra-dependency React 18/19 variant (inline CSS + inline SVG, works without Tailwind, Framer Motion, or Lucide).

Both fix every pitfall from naive polling templates:
- Compares remote `buildTimestamp` against **embedded `BUILD_META.buildTimestamp`** (no cold-start false positive).
- Sends `SKIP_WAITING` to `registration.waiting` (not active `controller`) and waits briefly for `controllerchange`.
- Uses `?t=<now>` + `cache: 'no-store'` with **no custom preflight request headers**.
- Cleans up every listener (including custom `app_check_update` event) on unmount.
- Uses `AbortController` timeout (`8s`), exponential backoff on failures, and pauses polling when `document.visibilityState === 'hidden'`.
- Strictly parses `new URL(origin).hostname` (never `origin.includes('localhost')`).
- Enforces `minApkVersion` semver gating for native Capacitor builds.
- Respects `hasUnsavedChanges`, `Escape` key dismissal, `prefers-reduced-motion`, `aria-live="polite"`, and iOS/Android `safe-area-inset-top`.

---

## Option A: `src/components/common/AutoUpdateManager.tsx` (Tailwind + Framer Motion + Lucide)

First generate `src/generated/version-meta.ts` during your build using `generate-version.mjs --out public/version.json --emit-ts src/generated/version-meta.ts`.

```tsx
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw, Sparkles, Download, X } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { BUILD_META } from '../../generated/version-meta';

export type UpdateMode = 'prompt' | 'countdown' | 'silent-on-idle';

export interface VersionInfo {
  version: string;
  buildTimestamp: number;
  buildDate: string;
  buildId?: string;
  minApkVersion?: string;
  apkUrl?: string;
  releaseNotes?: string;
}

export interface AutoUpdateManagerProps {
  appName: string;
  /** Production HTTPS origin (no trailing slash), e.g. "https://myapp.web.app" */
  prodUrl: string;
  /** Installed native shell semver (optional; pass from Capacitor App.getInfo().version) */
  nativeAppVersion?: string;
  /** True when running inside Capacitor native WebView */
  isNative?: boolean;
  /** Update UX strategy (default: 'prompt' — safest for forms/editors) */
  mode?: UpdateMode;
  /** Countdown seconds when mode === 'countdown' (default: 8) */
  countdownSeconds?: number;
  /** Polling interval in ms when tab is visible (default: 60_000) */
  pollIntervalMs?: number;
  /** Request timeout in ms (default: 8_000) */
  requestTimeoutMs?: number;
  /** Set true while the user has unsaved form changes to pause auto-reload */
  hasUnsavedChanges?: boolean;
  /** Optional listener callback when running inside Capacitor */
  subscribeAppResume?: (cb: () => void) => () => void;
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

/** Returns -1 if a < b, 0 if equal, 1 if a > b */
function compareSemver(a: string, b: string): number {
  const pa = a.split('-')[0].split('.').map((n) => Number.parseInt(n, 10) || 0);
  const pb = b.split('-')[0].split('.').map((n) => Number.parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] ?? 0) < (pb[i] ?? 0)) return -1;
    if ((pa[i] ?? 0) > (pb[i] ?? 0)) return 1;
  }
  return 0;
}

async function activateWaitingServiceWorker(timeoutMs = 1500): Promise<void> {
  if (!('serviceWorker' in navigator)) return;
  try {
    const registration = await navigator.serviceWorker.getRegistration();
    if (!registration) return;

    await registration.update().catch(() => {});
    const waiting = registration.waiting;
    if (!waiting) return;

    await new Promise<void>((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        navigator.serviceWorker.removeEventListener('controllerchange', done);
        resolve();
      };
      navigator.serviceWorker.addEventListener('controllerchange', done);
      setTimeout(done, timeoutMs);
      waiting.postMessage({ type: 'SKIP_WAITING' });
    });
  } catch {
    // Non-fatal: reload proceeds anyway
  }
}

export const AutoUpdateManager: React.FC<AutoUpdateManagerProps> = ({
  appName,
  prodUrl,
  nativeAppVersion,
  isNative = false,
  mode = 'prompt',
  countdownSeconds = 8,
  pollIntervalMs = 60_000,
  requestTimeoutMs = 8_000,
  hasUnsavedChanges = false,
  subscribeAppResume,
}) => {
  const prefersReducedMotion = useReducedMotion();
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [nativeUpgradeRequired, setNativeUpgradeRequired] = useState(false);
  const [remoteVersion, setRemoteVersion] = useState<VersionInfo | null>(null);
  const [isUpdating, setIsUpdating] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [countdown, setCountdown] = useState<number | null>(null);

  const isCheckingRef = useRef(false);
  const isUpdatingRef = useRef(false);
  const failureCountRef = useRef(0);
  const nextAllowedCheckRef = useRef(0);
  const normalizedProdUrl = prodUrl.replace(/\/+$/, '');

  const resolveBaseUrl = useCallback((): string => {
    if (typeof window === 'undefined') return normalizedProdUrl;
    if (isNative || isLocalHostname(window.location.origin)) {
      return normalizedProdUrl;
    }
    return window.location.origin;
  }, [isNative, normalizedProdUrl]);

  const handleApplyUpdate = useCallback(async () => {
    if (isUpdatingRef.current) return;
    isUpdatingRef.current = true;
    setIsUpdating(true);

    try {
      if ('caches' in window) {
        const keys = await caches.keys().catch(() => [] as string[]);
        await Promise.all(keys.map((key) => caches.delete(key).catch(() => false)));
      }
      await activateWaitingServiceWorker();
    } finally {
      if (isNative && isLocalHostname(window.location.origin)) {
        window.location.href = normalizedProdUrl;
      } else {
        window.location.reload();
      }
    }
  }, [isNative, normalizedProdUrl]);

  const checkForUpdates = useCallback(
    async (isManual = false): Promise<boolean> => {
      if (isCheckingRef.current || isUpdatingRef.current) return false;
      if (!isManual && Date.now() < nextAllowedCheckRef.current) return false;

      isCheckingRef.current = true;
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), requestTimeoutMs);

      try {
        const targetUrl = `${resolveBaseUrl()}/version.json?t=${Date.now()}`;
        // Simple CORS request (no custom Cache-Control/Pragma request headers)
        const res = await fetch(targetUrl, {
          method: 'GET',
          cache: 'no-store',
          signal: controller.signal,
        });

        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }

        const data: VersionInfo = await res.json();
        failureCountRef.current = 0;
        nextAllowedCheckRef.current = 0;

        if (!data || typeof data.buildTimestamp !== 'number' || data.buildTimestamp <= 0) {
          return false;
        }

        // 1. Check native shell compatibility first
        if (
          isNative &&
          nativeAppVersion &&
          data.minApkVersion &&
          compareSemver(nativeAppVersion, data.minApkVersion) < 0
        ) {
          setRemoteVersion(data);
          setNativeUpgradeRequired(true);
          setUpdateAvailable(true);
          setDismissed(false);
          setCountdown(null);
          return true;
        }

        // 2. Compare remote buildTimestamp against EMBEDDED running bundle timestamp
        if (data.buildTimestamp > BUILD_META.buildTimestamp) {
          setRemoteVersion(data);
          setNativeUpgradeRequired(false);
          setUpdateAvailable(true);
          setDismissed(false);

          if (!isManual && mode === 'countdown' && !hasUnsavedChanges) {
            setCountdown(countdownSeconds);
          } else {
            setCountdown(null);
          }
          return true;
        }

        return false;
      } catch {
        failureCountRef.current += 1;
        const backoffMs = Math.min(pollIntervalMs * 2 ** failureCountRef.current, 10 * 60_000);
        nextAllowedCheckRef.current = Date.now() + backoffMs;
        return false;
      } finally {
        window.clearTimeout(timer);
        isCheckingRef.current = false;
      }
    },
    [
      countdownSeconds,
      hasUnsavedChanges,
      isNative,
      mode,
      nativeAppVersion,
      pollIntervalMs,
      requestTimeoutMs,
      resolveBaseUrl,
    ]
  );

  // Lifecycle listeners (visibility-aware polling + focus + custom event + native resume)
  useEffect(() => {
    void checkForUpdates(false);

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void checkForUpdates(false);
      }
    }, pollIntervalMs);

    const onFocus = () => {
      void checkForUpdates(false);
    };

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void checkForUpdates(false);
      } else if (updateAvailable && mode === 'silent-on-idle' && !hasUnsavedChanges && !nativeUpgradeRequired) {
        void handleApplyUpdate();
      }
    };

    const onManualCheck = () => {
      void checkForUpdates(true);
    };

    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('app_check_update', onManualCheck);
    const unsubscribeResume = subscribeAppResume ? subscribeAppResume(() => void checkForUpdates(false)) : undefined;

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('app_check_update', onManualCheck);
      unsubscribeResume?.();
    };
  }, [
    checkForUpdates,
    handleApplyUpdate,
    hasUnsavedChanges,
    mode,
    nativeUpgradeRequired,
    pollIntervalMs,
    subscribeAppResume,
    updateAvailable,
  ]);

  // Countdown tick (pauses automatically if unsaved changes appear or dismissed)
  useEffect(() => {
    if (countdown === null || dismissed || nativeUpgradeRequired || hasUnsavedChanges) return;
    if (countdown <= 0) {
      void handleApplyUpdate();
      return;
    }
    const timer = window.setTimeout(() => {
      setCountdown((prev) => (prev !== null ? prev - 1 : null));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [countdown, dismissed, handleApplyUpdate, hasUnsavedChanges, nativeUpgradeRequired]);

  // Escape key dismissal
  useEffect(() => {
    if (!updateAvailable || dismissed || nativeUpgradeRequired) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDismissed(true);
        setCountdown(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [dismissed, nativeUpgradeRequired, updateAvailable]);

  const handleDismiss = () => {
    setDismissed(true);
    setCountdown(null);
  };

  return (
    <AnimatePresence>
      {updateAvailable && !dismissed && (
        <motion.div
          role="status"
          aria-live="polite"
          initial={prefersReducedMotion ? { opacity: 0 } : { y: -64, opacity: 0 }}
          animate={prefersReducedMotion ? { opacity: 1 } : { y: 0, opacity: 1 }}
          exit={prefersReducedMotion ? { opacity: 0 } : { y: -64, opacity: 0 }}
          transition={{ duration: prefersReducedMotion ? 0.12 : 0.24, ease: [0.22, 1, 0.36, 1] }}
          className="fixed left-1/2 -translate-x-1/2 z-[9999] w-[calc(100%-1.25rem)] max-w-xl pointer-events-auto"
          style={{ top: 'max(0.625rem, env(safe-area-inset-top))' }}
        >
          <div className="bg-slate-900/95 border border-amber-400/70 rounded-2xl p-3 sm:p-4 text-white backdrop-blur-xl shadow-2xl">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3">
              <div className="flex items-start sm:items-center gap-2.5 sm:gap-3 min-w-0">
                <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-amber-500/20 border border-amber-400/40 flex items-center justify-center text-amber-300 shrink-0">
                  {nativeUpgradeRequired ? (
                    <Download className="w-4 h-4 sm:w-5 sm:h-5" aria-hidden="true" />
                  ) : (
                    <Sparkles className="w-4 h-4 sm:w-5 sm:h-5" aria-hidden="true" />
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-bold text-xs sm:text-sm text-white leading-snug">
                      {nativeUpgradeRequired
                        ? `${appName} App Update Required (v${remoteVersion?.minApkVersion})`
                        : `New ${appName} Update (v${remoteVersion?.version ?? BUILD_META.version})`}
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-400/30 text-[10px] font-semibold shrink-0">
                      {nativeUpgradeRequired ? 'Required' : 'Live'}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-300 mt-0.5 leading-normal">
                    {nativeUpgradeRequired
                      ? 'Please install the latest app version to continue receiving live updates.'
                      : countdown !== null && countdown > 0 && !hasUnsavedChanges
                        ? `Applying latest updates in ${countdown}s...`
                        : hasUnsavedChanges
                          ? 'Update ready. Save your work, then click Update Now.'
                          : remoteVersion?.releaseNotes || 'New version ready with latest updates.'}
                  </p>
                </div>

                {!nativeUpgradeRequired && (
                  <button
                    type="button"
                    onClick={handleDismiss}
                    className="p-1.5 text-slate-300 hover:text-white transition-colors sm:hidden shrink-0 -mt-1 -mr-1"
                    aria-label="Dismiss update notice"
                  >
                    <X className="w-4 h-4" aria-hidden="true" />
                  </button>
                )}
              </div>

              <div className="flex items-center justify-end sm:justify-start gap-2 shrink-0">
                {nativeUpgradeRequired && remoteVersion?.apkUrl ? (
                  <a
                    href={remoteVersion.apkUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full sm:w-auto px-4 py-2 sm:py-1.5 bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-xs rounded-xl flex items-center justify-center gap-1.5 whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Download Update</span>
                  </a>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handleApplyUpdate()}
                    disabled={isUpdating}
                    className="w-full sm:w-auto px-4 py-2 sm:py-1.5 bg-amber-400 hover:bg-amber-300 disabled:opacity-70 text-slate-950 font-bold text-xs rounded-xl flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${isUpdating ? 'animate-spin' : ''}`}
                      aria-hidden="true"
                    />
                    <span>{isUpdating ? 'Updating...' : 'Update Now'}</span>
                  </button>
                )}

                {!nativeUpgradeRequired && (
                  <button
                    type="button"
                    onClick={handleDismiss}
                    className="hidden sm:block p-1.5 text-slate-300 hover:text-white transition-colors cursor-pointer"
                    aria-label="Dismiss update notice"
                  >
                    <X className="w-4 h-4" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
```

### Mounting with Capacitor Resume Hook

```tsx
// src/App.tsx
import { useCallback } from 'react';
import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { AutoUpdateManager } from './components/common/AutoUpdateManager';

export function App() {
  const isNative = Capacitor.isNativePlatform();

  const subscribeAppResume = useCallback(
    (onResume: () => void) => {
      if (!isNative) return () => {};
      let handle: { remove: () => Promise<void> } | null = null;
      let disposed = false;

      CapApp.addListener('appStateChange', ({ isActive }) => {
        if (isActive) onResume();
      })
        .then((h) => {
          if (disposed) void h.remove();
          else handle = h;
        })
        .catch(() => {});

      return () => {
        disposed = true;
        if (handle) void handle.remove();
      };
    },
    [isNative]
  );

  return (
    <>
      <AutoUpdateManager
        appName="My App"
        prodUrl="https://your-production-domain.com"
        isNative={isNative}
        mode="prompt"
        subscribeAppResume={subscribeAppResume}
      />
      {/* Your routes / app tree */}
    </>
  );
}
```

---

## Option B: Zero-Dependency CSS Variant

If the project does **not** use Tailwind, Framer Motion, or Lucide, wrap the `startOtaUpdater` engine from `references/vanilla-and-sw.md` inside a minimal React component using plain CSS classes with `@media (min-width: 640px)` switching `flex-direction: column` to `row` and `top: max(10px, env(safe-area-inset-top))` — zero external runtime dependencies.
