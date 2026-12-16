# BURGER customer — React + JavaScript + Capacitor

Premium customer application in the existing `capacitor-app` directory. Vite builds React for the web view; Capacitor packages the same client for Android. No Expo or React Native migration. `admin.html`, backend routes, PostgreSQL schemas and Render configuration are unchanged by this redesign.

## Run on Windows

Use Node.js 24 for repository tests (Capacitor requires Node 22+), JDK 21 and Android Studio/SDK 36 for Android.

```powershell
Set-Location E:\burger-app
git fetch origin
git switch feat/mobile-premium-customer-redesign
npm ci
# Preserve your existing backend .env and database settings.
npm start
```

In another PowerShell:

```powershell
Set-Location E:\burger-app\capacitor-app
npm ci
# Optional: copy .env.example to .env if no .env exists.
# Browser development: leave VITE_API_URL unset; /api AND /health proxy to port 5001.
npm run dev
```

Open the printed Vite URL. For a different local backend set `BURGER_DEV_API_URL` before starting Vite. The proxy is development-only. Registration is required for checkout; account name, phone and address are stored by the existing backend, not by a new local database.

## Android

Set `VITE_API_URL` in private `capacitor-app/.env` to the existing backend origin, without `/api`. Without it the existing Render URL remains the default. There is no server configuration screen or database credential in the app.

```powershell
# First generation only, when android/ is absent:
npm run android:init
# After further JavaScript/configuration changes:
npm run android:sync
npm run android:open
# Debug APK, with Java/SDK configured:
Set-Location android
.\gradlew.bat assembleDebug
```

Output: `android/app/build/outputs/apk/debug/app-debug.apk`. Native project/build output is generated and ignored by Git. For production keep HTTPS, `cleartext:false`, `allowMixedContent:false` and your existing signing/release procedure. For local Android testing use the computer's LAN address, or `10.0.2.2` for an emulator; phone `localhost` is the phone itself. Plain LAN HTTP needs an explicitly configured development native build; do not enable it in release configuration. This change does not add secrets or bypass TLS.

## Screens and modules

- `src/customer-app.jsx`: authenticated app state, catalog, checkout, order history/tracking/QR and API orchestration.
- `src/components/UI.jsx`: AppHeader, HeroBanner, CategoryChip, ProductCard, BottomNav, OrderStatusTimeline, QRCard, accessible fields/buttons and skeletons.
- `src/components/Screens.jsx`: registration/login, profile, account, cart, receipt confirmation and reviews.
- `src/hooks/useDeliveryLocation.js`: existing opt-in foreground **customer delivery pin**, stopped in background/on completion/logout. This is never presented as courier tracking.
- `src/premium.css`: charcoal/glass/orange-gold customer theme, two-column products, safe areas, responsive layout and reduced motion.
- `src/api.js`, `src/storage.js`, `src/location.js`: existing API adapter, native secure storage and permission integration reused unchanged.

The same opaque tokens and storage keys are retained. Android sessions use SecureStorage, browser previews use sessionStorage; profile records remain on the backend. Cart uses Preferences. A saved immutable pending request is retried with its original key/token after response loss or restart. New orders appear in the existing admin panel. Profile name/phone autofill checkout; alternate order address does not alter the saved profile. React renders backend text as text rather than HTML.

## Backend contract (unchanged)

| Feature | Existing endpoint |
| --- | --- |
| Register/login/me/logout | `/api/mobile/auth/register`, `/login`, `/me`, `/logout` |
| Profile | `PATCH /api/mobile/auth/profile` |
| Catalog/settings | `GET /api/products`, `/api/settings` |
| Server prices | `POST /api/guest/quote` |
| Order creation | `POST /api/guest/orders` with Idempotency-Key, X-Order-Token, X-Customer-Token |
| History/details | `GET /api/mobile/orders`, `/api/mobile/orders/:id` |
| QR credential | `POST /api/mobile/orders/:id/qr` |
| Confirm receipt/review | `PATCH /api/mobile/orders/:id/received`, `POST /api/mobile/orders/:id/review` |

## Honest unavailable states

- Tracking polls real order status every 30 seconds and on foreground return. `Нав` stays awaiting acceptance. The timeline includes courier handoff, but the current backend omits that separate status; the UI does not invent a handoff event.
- Courier identity, live courier coordinates and ETA are absent from the current customer API. Their dedicated card/map/ETA area explicitly says unavailable. There is no fake route or moving marker.
- QR comes from the authenticated issuing endpoint, includes an opaque expiring credential and order identifier, and renders locally with `qrcode`. The customer name is outside the payload. The numeric backup comes from the server. Expired/terminal credentials are hidden; explicit refresh rotates the code. The current main branch provides courier-side QR/code verification separately in courier-system.js; this customer-only change does not alter it.
- Password editing is not supported by the existing mobile profile endpoint; the UI explains this rather than showing an inactive save action.
- Reviews require server-confirmed delivery plus customer receipt confirmation. Only then are rating/recommendation/comment sent to the real endpoint. Polling preserves the draft.
- Network, API errors, empty lists, missing photos, skeleton loading and offline states are handled. Catalog photography always comes from the real product API; blocked/missing images get a fallback. No fake products, order confirmations or courier data are supplied.

## Verify

```powershell
# Repository root: existing backend/admin/database/QR regression checks
npm test
Set-Location capacitor-app
npm run build
npm run format:check
npx playwright install chromium
npm run test:e2e
# Optional PostgreSQL UI integration, ONLY a disposable LOCAL database:
$env:TEST_DATABASE_URL = 'postgres://test:password@localhost:5432/burger_test'
npm run test:e2e
Remove-Item Env:TEST_DATABASE_URL
```

`test:e2e` starts real disposable Express + Vite servers. It checks registration/login/logout and session restoration, profile persistence, search recovery/categories, 320/390/640/1280px layouts, quote/checkout, response loss after database commit/reload without duplicate order, separate delivery address, actual admin status updates, QR expiration, receipt/review storage and offline UI. PostgreSQL tests create/drop only a unique test schema and reject remote database hosts. No production database is used. Screenshots remain under ignored `work/customer-react-*/screenshots`; temporary customer/database files are removed. If Playwright downloads are blocked, set `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` to an installed Chromium executable.

Physical-device GPS, native back/minimize, secure-storage hardware behavior and release signing require Android-device testing; browser tests alone do not verify those capabilities.
