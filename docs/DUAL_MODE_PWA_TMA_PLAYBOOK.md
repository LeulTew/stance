# Dual-Mode Playbook: Web / Installable PWA + Telegram Mini App (TMA)

This playbook documents the verified engineering architecture and migration checklist for making any web app or installable PWA work natively inside Telegram as a Mini App (and vice versa for new builds) **without disrupting existing web users, breaking offline caching, or leaking WebView state across accounts**.

---

## 1. Architectural Invariants (Read First)

1. **Single Deployed Origin:** One Vite/React SPA serves Web, installable PWA, Telegram in-app browser, and Telegram Mini App from the same URL. Never fork codebases or maintain parallel bundles.
2. **Synchronous Bootstrap Before React Mount:** Parse `#tgWebAppData`, `tgWebAppStartParam`, `tgWebAppPlatform`, and `tgWebAppVersion` in `src/main.tsx` **before** mounting Router or Auth providers. Routers using `replace: true` strip URL hashes on first render, and auth providers read storage namespaces once on construction.
3. **Zero Offline CDN SPOF:** Never put a synchronous or blocking `<script src="https://telegram.org/js/telegram-web-app.js">` tag in `index.html`. Conditionally inject `telegram-web-app.js` with `async = true` and a timeout (e.g., `3000ms`) **only** when runtime detection classifies the session as TMA.
4. **Zero Regressions for Existing Live Users:**
   - Keep existing Web/PWA auth token `storageNamespace` unchanged (`undefined`, i.e., default deployment namespace). Changing a Web user's namespace logs out every live user.
   - Keep IndexedDB schema upgrades purely additive (`DB_NAME` and version unchanged; keep `'lastOwner'` and `'guest'` verbatim outside TMA).
   - Keep database schema changes optional (`v.optional(...)`) and API query shapes backward-compatible (never remove or rename existing returned keys).

---

## 2. The 4-Surface Runtime Contract

Implement `src/lib/runtime.ts` with `bootRuntime()` running once at boot and setting `document.documentElement.dataset.surface`:

| Surface | Detection Rule (Precedence Order) | Floating Install / Switch UI | Profile Controls |
| :--- | :--- | :--- | :--- |
| **`tma`** | URL `#tgWebAppData` / `tgWebApp*`, `window.Telegram?.WebApp?.initData`, `window.TelegramWebviewProxy`, or same-session `sessionStorage` TMA marker | **Never show PWA install prompt** (WebViews cannot install PWAs) | Native `addToHomeScreen` (Bot API 8.0+ when ready), `Open web` (`WebApp.openLink`), Telegram link status + password upgrade |
| **`standalone`** | Not `tma` + `display-mode: standalone` or `navigator.standalone === true` | Hidden completely | `Open mini app` (`<a href>`) or Telegram link badge |
| **`tg-inapp`** | Not `tma` / `standalone` + `/Telegram/i` UA or `t.me` referrer | Primary `Open mini app` universal link (`startapp` preserving current route) + menu Safari/Chrome breakout hint | Same + clean breakout copy |
| **`browser`** | Default Web browser | Native PWA `beforeinstallprompt` / iOS Safari steps + optional `Open in Telegram` link | `Install app` + `Open mini app` |

### Critical Persistence Guards
- Store parsed TMA session metadata in `sessionStorage` (`stance_tma_ctx`) so in-app reloads after Router strips `#tgWebAppData` keep `data-surface="tma"`, while **always letting fresh URL launch params override `sessionStorage`** and never replaying `startParam` on reloads.
- Keep **WebView storage isolation keys frozen synchronously at boot** and strictly per Telegram user:
  - `authNamespace`: `isTma ? (tgUserId ? "tma:" + tgUserId : "tma:anon") : undefined`
  - `lastOwnerKey`: `isTma ? (tgUserId ? "lastOwner:tg:" + tgUserId : "lastOwner:tg:anon") : "lastOwner"`
  - `guestOwnerKey`: `isTma ? (tgUserId ? "guest:tg:" + tgUserId : "guest:tg:anon") : "guest"`

---

## 3. Unified Auth, Verification & Account Linking Pattern

### A. Server-Side `initData` Verification (WebCrypto)
Verify Telegram's query string on the backend using `TELEGRAM_BOT_TOKEN` stored strictly in server env vars (never `VITE_*`):
1. Require exactly one lowercase 64-hex `hash` and one `auth_date` & `user`.
2. Sort all remaining `[k, v]` pairs lexicographically and join with `\n`.
3. Derive `secretKey = HMAC-SHA256("WebAppData", botToken)` and verify `HMAC-SHA256(secretKey, dataCheckString) === hash` using a **constant-time XOR compare**.
4. Enforce server-clock freshness: `nowSec - authDateSec <= 300` and `authDateSec - nowSec <= 60`.
5. Never reuse/trust mutable Telegram `@username` for auto-linking accounts. Always key on numeric `user.id` (`telegramId`).

### B. Boot-Once -> Single-Use `linkToken` Pattern
Telegram issues `#tgWebAppData` once at launch. If a new user takes >5 minutes picking a handle or typing an existing password, re-validating `auth_date <= 300s` on submit would fail:
1. Validate `initData` **once** in `telegram.boot` (deduplicate in-flight React StrictMode calls per `rawInitData`, rate-limit per `telegramId`, prune stale rows lazily).
2. If `by_telegramId` exists -> mint a session directly (`status: 'signedIn'`).
3. If unlinked -> store SHA-256 hash of a 256-bit random `linkToken` with a 15-minute TTL (`status: 'unlinked'`).
4. **Two clean branches for unlinked TMA launches:**
   - **Start fresh (passwordless):** Atomically check uniqueness across BOTH username registry (`authUsername`) and `users.by_handle`, reserve username (rolling back `users` insert if reservation loses a race), mark `consumedAt`, mark `hasPassword: false`, and mint session. Gate any recovery-code banner on `hasPassword && !hasRecovery` so passwordless users aren't spammed.
   - **Link existing account (`signInAndLink` transaction):**
     1. Validate unconsumed, unexpired `linkToken`.
     2. Ensure caller's `telegramId` is still unbound (`TG_ALREADY_LINKED` -> auto-boot).
     3. Look up target user by authoritative username store.
     4. Verify password **first** and **return (never throw)** on wrong password so rate-limit counters commit AND `linkToken` remains retryable.
     5. Check target `user.telegramId` collision **after** password proof (returning without consuming `linkToken`).
     6. Consume `linkToken`, set `telegramId`, and mint session atomically.
5. **Preserve Session Lifetimes (`@convex-dev/auth` v2+):** Share a single `AUTH_SESSION_CONFIG` constant across both `setupConvexAuth` and direct `_internal_dangerous_signIn` calls (`accessTokenTtlSeconds`, `refreshInactivityTimeoutSeconds`, `sessionMaxLifetimeSeconds`). Passing mismatched defaults overwrites the component's singleton `ttlConfig` row and shortens live Web/PWA sessions.
6. **Password Upgrade & Safe Unlink:** Offer passwordless TMA users a `Set password` card (`_internal_dangerous_setPassword` + recovery code) so they can log in on Web/PWA. Block `unlinkTelegram` until `hasPassword === true`.
7. **Sign-Out Auto-Boot Loop Breaker:** On manual `Sign out` inside TMA, set a `sessionStorage` flag (`stance_signed_out:tma:${tgUserId}`) before calling `signOut()` so TMA renders a clean `Back in` / `Use another handle` screen instead of immediately logging the user right back in.

---

## 4. Viewport, Safe Areas, Keyboard, Gestures & Chrome

### CSS Variables
```css
:root {
  --app-vh: 100dvh;
  --safe-top: env(safe-area-inset-top, 0px);
  --safe-bottom: env(safe-area-inset-bottom, 0px);
}

html[data-surface="tma"] {
  --app-vh: var(--tg-viewport-stable-height, 100dvh);
  --safe-top: calc(var(--tg-safe-area-inset-top, env(safe-area-inset-top, 0px)) + var(--tg-content-safe-area-inset-top, 0px));
  --safe-bottom: calc(var(--tg-safe-area-inset-bottom, env(safe-area-inset-bottom, 0px)) + var(--tg-content-safe-area-inset-bottom, 0px));
}
```
- Replace `100dvh`/`100svh` with `var(--app-vh)` and raw `env(safe-area-inset-*)` with `var(--safe-top)` / `var(--safe-bottom)` across full-bleed views, bottom docks, toast offsets, and drawers.
- Sync `--tg-viewport-stable-height`, `--tg-safe-area-inset-*`, and `--tg-content-safe-area-inset-*` on bridge hydration plus `viewportChanged`, `safeAreaChanged`, and `contentSafeAreaChanged`.

### Keyboards Under `interactive-widget=resizes-content`
- Android WebViews shrink `window.innerHeight` when `resizes-content` is enabled, breaking naive `window.innerHeight - visualViewport.height > 150` checks.
- Fix by combining editable-element `focusin`/`focusout` tracking with a recorded `baseline` height (reset only on `orientationchange`), and hide fixed bottom docks via a CSS class (`.keyboard-hidden`) instead of unmounting spring/ResizeObserver components.

### Gestures, Chrome Color & BackButton
- Wrap `Telegram.WebApp` calls in a **desired-state replay queue**: record requested chrome colors, `disableVerticalSwipes()`, and LIFO `BackButton` stack immediately, then replay them inside `hydrateBridge()` as soon as the async `telegram-web-app.js` script loads.
- Call `disableVerticalSwipes()` on horizontal swipe-card routes (`enableVerticalSwipes()` on unmount) so side swipes never accidentally minimize the Mini App.
- Split dynamic per-card `setChromeColor(hex)` from unmount-only `resetChromeColor('#15120f')` cleanup so advancing between cards never flashes black header bars.

---

## 5. Deep Links (`startapp`), Sharing, WebView Media & Service Worker

- **Strict `startapp` Grammar:** Telegram allows only `[A-Za-z0-9_-]` (up to 512 chars; no dots `.`, `+`, `$`, `/`). Map compact IDs/codes only (`v_<code>`, `i_<handle>`, `d_<deckId>`); never put raw compressed payloads (`LZString`) into `startapp`.
- **Auth-Ready Short Links:** Gate short-link creation hooks (`useShortLink`) on confirmed server auth (`canMutateServer && sync.online`) rather than cached offline IDB snapshots, and never cache a failed long URL permanently.
- **Universal Telegram Links (`Open mini app`):** Use real `<a href="https://t.me/...">` elements. Omit `target="_blank"` on mobile (for clean iOS Universal Link / Android App Link handoff) and keep `target="_blank" rel="noopener noreferrer"` on desktop.
- **TMA Sharing & Image Views:** Inside TMA, upgrade matching short URLs into Mini App deep links and invoke `openTelegramLink("https://t.me/share/url?...")` with textarea clipboard fallback (`rememberReturn()` disabled in TMA). Replace broken WebView `blob:` downloads with either a clean screenshot toggle or server-hosted HTTPS `downloadFile()`.
- **WebView Media & Dialogs:**
  - Always use accessible `<label htmlFor>` file inputs instead of hidden `.click()` calls; fallback WebP->JPEG canvas compression when iOS WebKit emits oversized PNGs.
  - Route `window.confirm()` through `confirmDialog()` (`WebApp.showConfirm` gated on Bot API `>= 6.2` and `<= 250` chars, with single-resolve guard and fallback).
  - Route outbound website links inside TMA through `WebApp.openLink(url)`.
- **Hardened Service Worker:**
  ```js
  if (r.ok && r.type === 'basic' && (r.headers.get('content-type') || '').includes('text/html')) {
    caches.open(CACHE).then((c) => c.put('/', r.clone()));
  }
  ```
  Plus `navigator.serviceWorker.register('/sw.js').catch(() => {})` in `main.tsx`.

---

## 6. Transition Checklist: Retrofitting Existing vs. New Apps

### Greenfield New App
1. Start with `src/lib/runtime.ts` + `src/lib/telegram.ts` + additive CSS vars (`--app-vh`, `--safe-top`, `--safe-bottom`) on Day 1.
2. Design auth around a canonical internal user ID with optional linked identities (`password`, `telegramId`, etc.) and reserve handles in one shared uniqueness guard.
3. Keep all shared routes short-coded (`[A-Za-z0-9_-]`) so both HTTPS URLs and Telegram `startapp` params resolve identically.

### Migrating an Existing Web/PWA App
1. **Audit live state first:** Identify `auth` storage keys, IndexedDB stores/kv keys, query response fields, `window.confirm` / `clipboard` / `blob:` download / `<input type="file">` usages, and swipe routes.
2. **Freeze Web/PWA storage namespaces as default (`undefined`),** scoping only TMA launches (`tma:${tgUserId}`) synchronously at boot.
3. **Deploy additively before switching traffic:** Set server secrets (`TELEGRAM_BOT_TOKEN`) -> deploy optional schema + additive endpoints + UI -> set `VITE_TG_BOT_USERNAME` / BotFather URL last.
4. **Verify all 4 surfaces** with unit tests, transactional backend tests (tampered `initData`, clock skew, rate limits, `ttlConfig` preservation, collision rollback), Playwright headless matrix (`390px`, `320px`, TMA account switch, blocked CDN offline), and physical iOS Safari + iOS/Android Telegram hardware checks.
