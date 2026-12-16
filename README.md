# Burger ordering site

Android-приложение BURGER без регистрации на JavaScript + Capacitor 8 находится в [capacitor-app/](capacitor-app/README.md). Веб-админка admin.html сохранена без изменений.

Fast-food ordering site built with Node.js, Express, and PostgreSQL, with a local SQLite fallback for development.

## Run locally

1. Install a recent Node.js release that supports `node:sqlite`.
2. Install dependencies:

   ```sh
   npm install
   ```

3. Copy `.env.example` to `.env` and configure the database connection. Keep `.env` private. Create the initial admin username and password once from the admin login page.
4. Start the app:

   ```sh
   npm start
   ```

The app listens on the configured `PORT` (5001 by default). For local development, it can use SQLite if PostgreSQL is not available.

## Run with Docker Compose

Configure `POSTGRES_PASSWORD` and the exact `ALLOWED_ORIGIN` in the private `.env` file, then start the services:

```sh
docker compose up --build -d
```

The app is available on port 5001. PostgreSQL is only reachable by services on the private Compose network; its port is not published to the host. Compose persists database files in the `postgres_data` volume, and advertisement media in `advertisement_media`.

Before exposing the app publicly, set `NODE_ENV=production`, `ALLOWED_ORIGIN` to the exact HTTPS site origin, `PG_SSL=true` when required by the managed PostgreSQL provider, and `TRUST_PROXY_HOPS` to the exact reverse-proxy hop count. The `/health` endpoint is intended for the hosting provider or reverse proxy; it returns `200` only when the app and its selected database are ready. Terminate TLS at the hosting provider or reverse proxy and forward traffic to the app's internal port 5001.

## Environment variables

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection URL; required in production |
| `POSTGRES_PASSWORD` | PostgreSQL container password for Docker Compose |
| `PORT` | HTTP listen port (default: `5001`) |
| `ALLOWED_ORIGIN` | Exact trusted browser origin including scheme and port (required in production; e.g. `https://burger.example.com`) |
| `TRUST_PROXY_HOPS` | Number of trusted reverse-proxy hops before the app; default `0`, set to the known proxy count when deployed behind a proxy |
| `PG_SSL` | Set to `true` when the PostgreSQL server supports TLS; local Compose defaults to `false` |
| `NODE_ENV` | Set to `production` on deployment; this requires PostgreSQL and enables verified TLS |

Never commit `.env` or paste its values into documentation or logs. The server explicitly serves only the customer/admin HTML, CSS, and browser JavaScript allowlist; database files, backups, source modules, and local JSON data are not public assets.

### Pre-launch checklist (excluding online payments)

1. Deploy with `NODE_ENV=production`, PostgreSQL, the exact HTTPS `ALLOWED_ORIGIN`, a unique strong `POSTGRES_PASSWORD`, and verified database TLS when required by the host. Production startup refuses to use SQLite.
2. Terminate TLS at the hosting provider or trusted reverse proxy. Set `TRUST_PROXY_HOPS` to the actual proxy count; do not expose the plain HTTP app port directly to the public internet.
3. Create the admin account from the protected admin page and keep its credentials in a password manager. Admin/customer sessions and rate limits are in memory, so run one app instance unless shared stores are added.
4. Set the real delivery fee/free-delivery threshold and payment instructions from the admin panel before accepting orders. The initial delivery fee is zero; the business must supply the actual fee.
5. Configure a daily PostgreSQL backup on the host and copy dumps to storage separate from the app host. In Docker, back up the `advertisement_media` volume separately. Periodically restore into a new, empty database and verify the restored site before relying on backups.
6. After deployment, verify `/health`, customer registration/login, a test order/status update, admin access, advertisement upload/display, and that private paths such as `/orders.json`, `/customers.json`, `/burger.db`, `/backups/`, `/server.js`, and `/package.json` return 404.

For a running local instance, the public-file/API smoke check is `node tests/public-files.cjs`. It checks that the site assets and health/product endpoints work while private project files are not served.

Admin credentials are created once from the admin page on a fresh database and are stored there as a salted scrypt hash. The old `ADMIN_USERNAME` and `ADMIN_PASSWORD` environment variables are no longer used; remove those legacy entries from `.env`. To change credentials later, log into the admin panel and use **Иваз кардани парол**. Setup is disabled as soon as the first account has been created. Existing database rows and admin credentials are not overwritten.

If the admin password is forgotten, do not add a public reset endpoint. Run `node reset-admin-password.cjs` on the database host or trusted local computer, type `RESET` when prompted, then enter the new username and password directly in the terminal. The script refuses non-local PostgreSQL hosts, validates the new credentials, and never prints or stores the password as plain text. Restart the server after the reset to invalidate sessions that existed before it.

The admin panel requires login and keeps its session in an `HttpOnly`, `SameSite=Strict` cookie rather than browser storage. Sessions and rate-limit counters are held in memory; restarting the server logs admins out and clears the counters. Multiple app instances require shared session and rate-limit stores before scaling out. `helmet` supplies security headers and a content security policy compatible with the current inline UI and Tailwind/Font Awesome CDNs. Login attempts are limited to five per IP per minute, and payment API requests to 30 per IP per minute. In production, set `ALLOWED_ORIGIN` to the exact public site origin (not a URL path); cross-origin requests from other origins are not allowed. If the app is behind a reverse proxy, set `TRUST_PROXY_HOPS` to the exact number of trusted proxy hops so rate limiting can identify client IPs correctly; leave it at `0` when directly exposed.

### Customer account and order history

Customer registration/login uses an `HttpOnly`, `SameSite=Strict` session cookie. Order creation, tracking, receipt acknowledgement, reviews, and payment lookup are scoped to the authenticated customer; client-supplied customer IDs are not used for authorization. The customer account view groups orders as Active, Completed, and Cancelled, shows a receipt, and polls status while open. Existing browser-stored customer IDs are ignored; customers must log in again after this security update or after a server restart. Payment actions are shown in the order history, but they will clearly report that online payment is unavailable until the official SmartPay adapter and credentials are configured.

Customer password recovery is available only for local development while no SMS provider is configured: enter the account phone in **Forgot password?**, and the six-digit, ten-minute one-time code is displayed in the app for testing. Codes are rate-limited, stored only as keyed hashes, allow at most five guesses, and successful resets revoke existing customer sessions. Both recovery endpoints refuse non-loopback requests and are unavailable in production. Do not deploy this test-only flow as a substitute for SMS; configure a real SMS provider and delivery adapter before enabling public password recovery.

Customers can leave one 1–5-star review with an optional comment after the order is marked delivered and the customer confirms receipt. Submitted reviews appear on the storefront and in the admin-only reviews panel; customer phone numbers are not returned by the public reviews API. Cash on delivery is available as **Нақдӣ ба курьер ҳангоми расонидан** and does not open WhatsApp. Wallet app launch/payment autofill still requires an official provider deep link or payment API; configured account/card details alone do not confirm or collect a payment.

### Pricing and delivery

The browser submits product IDs and quantities only. The server reads current product prices and the active sale from the database, then calculates subtotal, discount, delivery, and final TJS total. Client-supplied prices, totals, timestamps, and payment statuses are ignored. Delivery fee and free-delivery threshold are configured from **Admin → Edit site → Delivery price**; the safe initial fee is 0 somoni and the default free-delivery threshold is 100 somoni. Configure the actual delivery fee before taking paid orders.

Each order receives an increasing, human-readable order number beginning at `#1001`. The UUID remains an internal identifier.

### Partner advertisements

Admins can add partner advertisements from **Admin → Рекламаҳо**. JPG, PNG, WebP, and GIF uploads are limited to 8 MB; MP4 and WebM uploads are limited to 20 MB. The short-video duration recommendation is 30 seconds. Uploads are checked against their file signatures, assigned random names, and kept outside the public static directory. Optional outbound links must use HTTPS. A new or reactivated advertisement is shown in the customer site's top ribbon for 24 hours; expired items remain in the admin list but are excluded from the public API and media route. The customer ribbon rotates items every seven seconds, pauses while hovered/focused, supports manual navigation, and respects reduced-motion preferences. In Docker, uploaded media persists in the `advertisement_media` volume; back up this volume along with the PostgreSQL data.

### SmartPay status

The SmartPay adapter boundary and payment create/status/retry routes exist, but the provider integration is deliberately disabled (`503 PAYMENT_PROVIDER_NOT_CONFIGURED`). No invoice is fabricated and no payment is marked as paid. The SmartPay API contract was not available when this scaffold was added, so credentials alone cannot enable payments. After obtaining the provider's official sandbox documentation, implement and test its authentication, invoice request/response, status lookup, and webhook contract before enabling online payments. `PAYMENT_ENV` accepts `sandbox` or `production`; API credentials belong only in the private `.env` file and must never be sent to the browser.

The webhook processor currently accepts an internal canonical JSON event signed as `X-SmartPay-Signature: sha256=<hex HMAC-SHA256 of the exact raw request body>`, using `SMARTPAY_WEBHOOK_SECRET`. Its JSON fields are `eventId`, `paymentId`, `orderId`, `amount`, `currency`, `status`, and optional `providerPaymentId`. Only `PENDING` to `PAID`, `FAILED`, `CANCELLED`, or `EXPIRED` transitions are accepted. Duplicate event IDs are idempotent; payment and order status updates share a database transaction. The official SmartPay webhook still needs a verified adapter that maps its documented signature and payload to this canonical format. Until that adapter and the provider credentials are configured, do not treat this endpoint as proof of real SmartPay settlement.

Webhook regression checks: `node tests/payment-webhook-sqlite.cjs` uses an in-memory database. `node tests/payment-webhook-postgres.cjs` exercises the configured PostgreSQL database, creates and removes a synthetic fixture, and intentionally refuses to run unless the `orders` table is empty; use only a disposable local test database for it.

Customer session and ownership checks: `node tests/customer-account-api.cjs` requires a local PostgreSQL `DATABASE_URL`, starts a short-lived test app, and inserts uniquely identified temporary customers/order/payment fixtures. It removes those fixtures in a transaction and verifies their removal before exiting; it refuses to run against a non-local database host.

Admin setup/change checks: `node tests/admin-credentials-api.cjs` creates a random isolated PostgreSQL schema on a local server, tests initial setup, one-time setup locking, credential rotation and restart persistence, then drops only that test schema. It refuses to run against a non-local database host.

Advertisement checks: `node tests/advertisements-api.cjs` creates an isolated local PostgreSQL schema and temporary media directory, tests authenticated uploads, signature/link validation, ad lifecycle and 24-hour expiry, then removes its fixtures.

## Legacy data migration

The app will not switch to PostgreSQL while un-migrated order, customer, or product records remain in the local JSON/SQLite stores. First create a verified copy of `burger.db`, `orders.json`, `customers.json`, `products.json`, and `settings.json` under `backups/`. Review the read-only source/target counts:

```sh
node migrate-legacy-data.cjs
```

Only after reviewing the counts and ensuring a PostgreSQL dump exists in `backups/`, apply the idempotent migration:

```sh
node migrate-legacy-data.cjs --apply
```

This inserts legacy rows without overwriting conflicting PostgreSQL rows and leaves every source file untouched. If there is a phone-number or identifier conflict, the transaction fails and must be resolved explicitly before retrying.

## PostgreSQL backups

The backup script requires both `pg_dump` and `pg_restore`. It reads `DATABASE_URL` and `PG_SSL` from `.env` (or the process environment), writes each backup to a timestamped folder, verifies the custom-format database dump with `pg_restore --list`, copies advertisement media when present, and removes matching backup folders older than 30 days after a successful backup. Set `BACKUP_DIR` to select a backup destination (for example, `E:\BurgerBackups` on Windows), `PG_BIN_DIR` if PostgreSQL tools are not on `PATH`, and `BACKUP_RETENTION_DAYS` to change retention (1 to 3650 days):

```sh
node backup-postgres.cjs
```

Each backup folder contains `database.dump` and, when the media directory exists, `advertisement-media/`. A missing external drive causes the backup to fail instead of silently writing to the project folder.

Example daily cron entry (runs at 02:00 server time):

```cron
0 2 * * * cd /srv/burger && /usr/bin/node backup-postgres.cjs >> /var/log/burger-backup.log 2>&1
```

Ensure the cron account can read `.env`, run `pg_dump`, and write to the configured backup destination. Keep backups on storage separate from the application host for disaster recovery.

On Windows, `run-backup.ps1` sets the external backup destination and PostgreSQL tool directory before running the backup, and appends execution output to `backup-task.log` in the destination. Schedule it daily at 02:00 local time under an account that can read `.env` and write to the configured backup destination. Configure the task to run only while that account is signed in, start when available, and allow it to run on battery; keep task history enabled. If the external drive is disconnected, the run fails instead of writing elsewhere.

### Restore a backup

Restore into a new, empty database first so the running database is not overwritten. Set `PGHOST`, `PGPORT`, and `PGUSER` for the target server, and provide `PGPASSWORD` through a secret manager or another protected environment mechanism. For a TLS-enabled production database, also set `PGSSLMODE=verify-full`.

```sh
createdb --host "$PGHOST" --port "${PGPORT:-5432}" --username "$PGUSER" burger_restore
pg_restore --verbose --no-owner --no-privileges \
  --host "$PGHOST" --port "${PGPORT:-5432}" --username "$PGUSER" \
  --dbname burger_restore backups/burger-YYYY-MM-DDTHH-MM-SS-sssZ.dump
```

Replace the dump path with the backup to restore. For a local end-to-end restore check, run `node tests/restore-postgres-backup.cjs <backup-folder>`; it starts a separate temporary PostgreSQL server on localhost, restores the dump, confirms that public tables exist, then shuts down and removes only its temporary data directory. The PostgreSQL tools must be available (set `PG_BIN_DIR` if needed). Validate a restore before changing the app's `DATABASE_URL` to point to it. Do not use `pg_restore --clean` against a live database unless intentionally replacing its contents.

## Phase 3 — order synchronization and in-app alerts (in progress)

The existing admin endpoint `GET /api/orders` remains authenticated; it is polled every 15 seconds by `admin.html`. The mobile customer tracking page polls `GET /api/mobile/orders/:id` every 30 seconds while open.

New in this phase:
- **Admin bell**: shows the number of orders with status `Нав`, and records new-order and cancellation alerts after the first successful authenticated order snapshot. The first load is intentionally a baseline (no alert storm).
- **Optional sound**: only enabled by an admin click. It is not a background push notification; keep the admin dashboard open to receive alerts.
- **Customer notice**: when the tracked order status changes on the backend, the Android customer UI displays an in-app message. This is not an FCM/APNs push message.
- **Safe polling**: one admin orders request at a time; repeated responses do not create duplicate alerts.
- **Tests**: `node tests/admin-order-alerts.cjs`, `npm test`, and the GitHub Actions `Phase 3 order integration checks` workflow. Android customer UI compiles through `cd capacitor-app && npm ci && npm run build`.

### Remaining before Phase 3 is complete

1. Run CI and do manual end-to-end tests using the **deployed** server and an actual Android APK: customer order -> admin receipt -> accept -> courier -> delivered/cancelled. CI compilation alone does not verify delivery.
2. Add operational notifications for closed/backgrounded mobile apps using a properly configured push provider, authenticated device registrations and permissions.
3. Verify product availability, promotions, business hours, manual-payment workflows, and courier dispatch with real accounts.
4. Keep cancellation policy consistent across admin, customer, courier and kitchen systems. Review cash/payment reversals before public launch.

No new public API route or secret was added by the order-alert feature; the admin bell consumes only the existing admin-authenticated order feed.

### Phase 3 extension: working hours, inventory, promotion codes, kitchen

The admin UI at **Admin → Редактировать сайт** now includes:
- **Business hours**: enable local-ordering hours, select weekdays and opening/closing times (Asia/Dushanbe); the initial default is unrestricted ordering until the owner enables the schedule. Overnight shifts are supported and server checks run for both quotes and final order submission.
- **Promo codes**: create/update/delete 4–24-character codes, 1–50% discounts, minimum cart subtotal and optional expiry. A valid promo **replaces**, not stacks with, the global site sale. The code definition registry is accessible only through admin-authenticated API routes. The discount and final total are calculated on the server and tied to a quote ID.

At **Admin → Маҳсулотҳо**, an availability toggle temporarily disables a product without deleting it. Historical orders remain unchanged; customers see a disabled item, and the server refuses quote/order attempts containing it.

At **Admin → Ошхона**, the kitchen sees the active queue (oldest first), can accept an order, move it to preparation, or open dispatch for a courier. This page reuses authenticated order status and courier assignment operations; it does **not** claim that assignment means the courier has already delivered the meal.

Customer Android screen displays closed-hours notice and disabled products, and accepts a promo code at checkout. The server remains authoritative if a price or working hour changes between quote and submission. Do not expose keys or trusted payment confirmations in the client.

Regression checks:
- `node tests/service-policy.cjs`
- `node tests/promo-codes.cjs`
- `node tests/guest-orders.cjs` (isolated HTTP tests, no real orders)
- `npm test`
- `cd capacitor-app && npm ci && npm run build`
- GitHub Actions → `Phase 3 order integration checks`.

**Not a launch certification:** production deployment, real Android APK tests, closed-app push notifications, supplier settlement, manual-cash reconciliation, and a full courier handoff still require operational validation. A manually edited status is not proof of a payment.

### Phase 3: kitchen → courier handoff validation

Order progression must be: `Нав` → `Қабул шуд` → `Дар тайёркунӣ` → `Омода барои гирифтан` → `Дар роҳ` → `Расонида шуд`.

- Kitchen staff mark **Омода барои гирифтан** using the kitchen queue. Orders cannot skip preparation.
- Admin can assign a courier, but cannot manually set **Дар роҳ** or **Расонида шуд**. Courier pickup changes the former only after the kitchen-ready state, and successful delivery requires the customer's QR / backup code.
- Cancelling a completed order or reopening a cancelled order is blocked.
- The customer tracking timeline and admin statuses recognize the ready-for-pickup state.
- Run `node tests/order-lifecycle.cjs` or `npm test`; the Phase 3 Actions workflow includes the test.

**Live deployment caveat:** This is a source/integration contract, not evidence of a successful production rollout. Test with the deployed backend, an admin account, a courier account, and both Android APKs. Do not mark any order paid merely because its delivery status changed.

### Phase 3 continued — kitchen readiness and QR-only delivery (November 2026)

The order lifecycle is now **Нав → Қабул шуд → Дар тайёркунӣ → Омода барои гирифтан → Дар роҳ → Расонида шуд**. Admin can accept/start preparation/mark ready sequentially or cancel an order that is not yet in transit; an admin must **not** manually set an order to `Дар роҳ` or `Расонида шуд`. After pickup the courier owns the transition to `Дар роҳ`; only the assigned courier can complete delivery after validating a current customer QR or backup code.

The kitchen screen includes a dedicated **Хӯрок омода аст** action. The courier dispatch API rejects orders that are not ready, in both SQLite and PostgreSQL. The courier APK offers pickup only for ready orders. The admin status selector shows only the server-allowed next statuses, and delivery/pickup states cannot be forged by merely changing a dropdown.

Review the full test suite and GitHub Actions before launching; tests cover skipped kitchen steps, attempts to bypass QR verification, rejecting early dispatch, accepted/prepared status persistence and delivery code consumption. **This does not prove that a cash payment was collected, that a live courier accepted a job, or that production devices received push notifications.** The delivery workflow still needs a real end-to-end test with separate customer, admin and courier accounts.

### Phase 3 delivery and cash reconciliation follow-up

The `BURGER Customer Android debug APK` workflow (`.github/workflows/customer-apk.yml`) builds a **debug APK on demand** using Node 22, JDK 21 and the Android SDK. It first runs `npm test`. On a successful run, download the `burger-customer-debug-apk` artifact from the workflow run; it contains the installable `app-debug.apk`. It is not a signed Play Store production release. The existing `BURGER Courier Android debug APK` workflow (`.github/workflows/courier-apk.yml`) builds the separate courier app.

The `tests/phase3-order-journey.cjs` regression test starts a disposable SQLite server under `work/` and exercises **registered customer → order → admin kitchen statuses → courier assignment → courier pickup → customer QR → verified delivery → customer receipt → cash register → review**, plus unauthorized transitions and cancellation. No real customer data or real payments are used. Run `npm test` or `node tests/phase3-order-journey.cjs`.

**Manual cash register (admin-only):** Under `Admin → Кассаи нақдӣ`, only delivered cash orders appear. When the customer has confirmed receipt and the administrator has actually received the cash, the administrator can explicitly record the cash count. The record is saved in the `cash_reconciliations` SQL table with order ID, exact order amount, admin name and timestamp. The endpoint is restricted to logged-in admins and repeated confirmations are idempotent. This manual human attestation is **not** a bank/provider receipt, does not automatically trigger payment APIs, and deliberately does not change `payment_status` to `PAID`. Pending and confirmed cash counts are shown separately. It does not reconcile supplier settlements, refund claims or online card payments.

The CI tests and debug APK still require a **successful GitHub Actions run and a phone smoke test** before any public launch. On the phone, verify registration, address persistence, checkout, online status, courier barcode scanning and COD receipt, including offline/reconnection behavior.

### Phase 3 admin desktop alerts and safe deployment checks

- The admin bell supports **optional system notifications** on a secure (HTTPS or localhost) browser, enabled only by a deliberate click. The page must stay open; this is **not** Android push or background notification delivery. The notification contains only a short order number, not customer personal details.
- On admin logout or an expired 401/403 session, in-flight order polling is aborted, the repeating refresh is stopped, stale customer/report/payment responses are ignored, and private UI is cleared.
- Local fake-browser regression: `node tests/admin-desktop-alerts.cjs`.

**Production smoke check (read-only; makes no orders and requires no credentials):**
```powershell
node scripts/verify-phase3.cjs https://your-burger-backend.example
```
This checks health, catalog stock flags, business hours, and confirms that customer, admin, cash and courier API routes deny anonymous access. It does not validate an Android APK, a real courier trip, a real payment, or whether an off-device push provider is configured.

The smoke check also runs automatically against the disposable SQLite server in `tests/phase3-order-journey.cjs` during `npm test`.
