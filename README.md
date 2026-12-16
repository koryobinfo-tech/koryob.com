# ViraForge AI — v0.3 pricing-controlled MVP

ViraForge is an international AI video creator platform **in development**. It is a local prototype, not a ready-to-sell SaaS or public deployment.

## New in v0.3 — editable commercial pricing

- The local **/admin.html** screen has an **editable model tariff** for each approved model/duration: change credits and enable/disable offers. Quotes and job reservations use database prices, not hardcoded browser values.
- Manage **Starter, Creator, Pro** credit-pack prices (USD) and credit amounts from Admin. This changes the offers displayed in the client UI, **not payments** (live checkout and credit purchases are not implemented).
- Adds economy-only Wan 2.2 Fast text-to-video choices at **5 seconds 480p or 720p**, default prices **5 or 10 ViraForge credits**. Indicative fal costs as of Nov 2026: $0.0125 and $0.025 per video. Provider prices and model availability may change; Wan Fast is scheduled for removal on **Jan 4, 2027**.
- 10-second Economy is **not available**; there is no automatic multi-clip stitching yet. Do not assume two 5-second renders are a continuous 10-second shot.
- All price edits are admin-only, validated, persisted to the existing SQLite dev DB, and audited. Historical jobs retain their charged credits. The database migration preserves existing balances and jobs.
- Before updating a local ZIP, **back up the entire `data/` folder**. Keep `ENABLE_REAL_AI=0` until provider costs and spending caps have been explicitly reviewed.

## What works now
- Navigation between Studio, My Creations, Credits & Plans and My Account.
- Registration/login/logout, secure httpOnly sessions, admin role and account screen.
- Text-to-video and image-to-video model selection; real server-side credit quotes for both modes.
- Reference image preview and authenticated PNG/JPG/WEBP uploads (5 MB and daily quota). Uploads are stored outside `/public`.
- A private job library with 15-second status refresh, playback and outbound video link when generated.
- Credit history, immutable ledger, idempotent credit reservation/refund and admin credit adjustment.
- Credit pack buttons record *launch interest only*; **they do not charge anyone or send notifications**.
- Admin dashboard: users, credit adjustments, job statuses and launch-list counts.
- fal.ai Hailuo-02 text-to-video and image-to-video **API integration code** with asynchronous queues. **No real generation without the provider key and explicit activation**.

## Windows / CMD setup (no Docker)

Install Node.js 22.13+ and open CMD in the extracted folder (prefer `E:\viraforge-ai`):

```cmd
cd /d E:\viraforge-ai
npm install
node server.js
```

Open http://localhost:3000 and register an account. `npm install` installs the optional fal client if the network works; basic local features don't require it.

To enable local admin: stop the server (`Ctrl+C`), run:

```cmd
npm run admin -- your-email@example.com
node server.js
```

Sign in as that account and visit http://localhost:3000/admin. Admin credit adjustments are audited.

### IMPORTANT: Paid video API not enabled by default

You must open your own fal.ai account and obtain a server-side `FAL_KEY`. Do not send keys in chat, commit keys, or put them in browser code.

Use an isolated local environment and **only enable after approving paid API usage**. Example for a Windows CMD session:

```cmd
set FAL_KEY=YOUR_OWN_KEY
set ENABLE_REAL_AI=1
set MAX_PAID_JOBS_PER_DAY=2
node server.js
```

These commands can cause charges at fal.ai. Limits only count submitted ViraForge jobs, not account-wide API usage. Set provider spending caps independently. Confirm that both model pricing and accepted provider terms are commercially suitable. See provider docs linked in `docs/IMPLEMENTATION_PLAN.md`.

## Quality checks

```cmd
npm run check
npm test
```

Tests cover login, credit ledger, permissions, image uploads, model quotes and launch-list requests. Live provider API and real payments are not exercised.

## Production blockers

SQLite development database; no email verification, legal payment integration, durable private media hosting, output moderation, complete consent/privacy and deletion flows, job reconciliation/manual dispute handling, scalable queues, cost tracking or security review yet. API output URLs may be provider-hosted rather than truly private. Do not publish publicly or accept real payments yet.


## v0.4 duration / quality pricing (no real billing enabled)

- The customer studio now has a QUALITY selector, plus supported DURATION options per model.
- LTX 2.5 Fast Text-to-Video and Image-to-Video support **6, 8, 10, 12, 14, 16, 18, 20 seconds**, at **720p or 1080p**, with 25 FPS. This is one provider job per requested duration; there is no synthetic stitching.
- The administrator can edit an **integer rate in credits per second** for each LTX mode and resolution, enable/disable each model tier, and update existing fixed-duration prices. A quote is computed in the backend at transaction time as `requested_seconds * credits_per_second` (for LTX).
- Example initial credit tariffs: 720p=24 credits/sec, 1080p=35 credits/sec. At 20s the prices are 480 and 700 credits. These are ViraForge credits, **not provider USD prices**.
- fal.ai publicly lists LTX 2.5 Fast API cost as approximately $0.09/sec (720p) and $0.13/sec (1080p) as of Nov 2026; pricing may change. See https://fal.ai/models/lightricks/ltx-2.5/text-to-video/fast/api and https://fal.ai/models/lightricks/ltx-2.5/image-to-video/fast/api.
- Wan Fast remains at a maximum of 5 seconds. Hailuo-02 remains limited to the existing choices. Not every AI model supports 20 seconds or all quality tiers.
- This is a local development MVP. External video generation has **not** been end-to-end tested with a live fal key, and provider use can incur charges. The AI worker is disabled by default and no live credit-card payments are enabled.
- To preserve existing users/credits when updating Windows: stop the server; back up `E:\viraforge-new\data` while the server is stopped; fetch the new branch on the existing repo; restart with the same `DB_FILE`. No destructive migrations are needed for the new `model_rates` table.

## v0.5 clean customer studio and per-second pricing

- Customer area no longer has the admin-dashboard link or role label. Administrator UI is at /admin.html, protected via admin-only APIs. A separate admin hostname remains a future deployment task.
- Removed developer flags and debug labels from customer pages. An unavailable generator still explains that no credits were charged, and credit purchases remain disabled.
- All model tiers are charged per second in the server, only for provider-supported durations/resolutions. Migration derives an initial rate as ceil(shortest legacy fixed price / its seconds), preserving enabled state. Historical jobs and user balances are unchanged.
- Immediately next to Generate, the studio shows backend-authoritative duration x credits/second, total, quality and projected wallet balance.
- USD cost of fal.ai is independent of customer credits. Check rates and spending limits before paid generation.

## v0.6 — Customer-facing live video price list

- The Studio now shows an interactive **Video prices** table listing every currently enabled model, its supported quality and duration, and the ViraForge credit cost.
- **Select** on any row applies that exact combination to the generator, where `/api/quote` confirms the current server price.
- The displayed prices come from `/api/config`; they are not duplicated as hardcoded frontend tariffs. Changes made in the separate admin panel appear in customer views after refresh.
- Unsupported combinations remain unavailable. Note: 480p Wan currently supports 5s only, while LTX 720p and 1080p allow 6–20s in 2-second steps.
- This does **not** enable paid video jobs or customer billing.

## v0.7 — Text to Image, one shared wallet

- Customer Studio includes **AI Image Studio** with FLUX.1 Schnell (economy) and FLUX.1 Dev (quality).
- Choose square 1:1, landscape 16:9 or portrait 9:16, enter a prompt, see the current price before generating, then follow progress in **My Creations**.
- Image generations and video generations use the **same existing `users.balance` and immutable `credit_ledger`**, with atomic reservation, idempotent job creation, and safe one-time refunds for confirmed failed jobs.
- The *separate protected* Admin panel can edit image prices for each model + format and disable options. New prices are stored in SQLite and audited; prior charges are not repriced.
- Image provider integration is queued via `@fal-ai/client`. Only enabled with `ENABLE_REAL_AI=1`, valid `FAL_KEY`, and positive `MAX_PAID_IMAGES_PER_DAY`. Video job limit `MAX_PAID_JOBS_PER_DAY` remains separate.
- Generated images are fetched from allowlisted `fal.media` output hosts, checked, stored outside public files, and delivered/downloaded only through authenticated owner-scoped URLs.
- API endpoints: GET `/api/image-quote`, GET/POST `/api/image-jobs`, GET `/api/image-file/:id`, GET `/api/admin/image-pricing`, POST `/api/admin/image-price`.
- Sample local tariffs: Schnell 3 credits per image, Dev 15 credits per image. These are internal prices: fal.ai charges independently for real outputs, and image model pricing can change.
- No payments enabled, no paid API calls made as part of implementation. Real fal.ai connection must be tested with owner-approved limited budget.
- Back up the entire `data/` directory while the server is stopped before updating. On start, `image_tariffs` and `generated_images` are added without deleting existing users, balances or video jobs.

## v0.8 — Grok Imagine 1.5 Lite and LTX-2.3 Fast, both with native audio

- Grok Lite text-to-video and image-to-video at 480p / 720p, offering 5, 6, 8, 10, 12 and 15 seconds; audio and lip-synced speech are included where generated. Provider is xAI and uses XAI_API_KEY (a fal.ai key does not authenticate it).
- LTX-2.3 Fast text-to-video and image-to-video at **1080p only** in this release, offering 6, 8, 10, 12, 14, 16, 18, 20 seconds at 25 FPS with native generated audio. Provider is fal.ai and uses FAL_KEY.
- All these options use the same secure credit ledger. Prices are calculated as supported seconds * administrator-managed credits per second. Admin can change rates or disable a tier without editing code.
- Initial example rates (NOT USD provider prices): Grok 480p 4 credits/sec (image mode 5), Grok 720p 6/sec (image mode 7), LTX 1080p 9/sec (image mode 10). Do not activate billing until costs and margins are approved.
- Live API is disabled by default. Requires ENABLE_REAL_AI=1, MAX_PAID_JOBS_PER_DAY>0 and the selected provider's own server-side API key. The API refuses to reserve credits if that model's provider is not configured.
- xAI REST endpoint: POST https://api.x.ai/v1/videos/generations and GET https://api.x.ai/v1/videos/{request_id}. fal.ai endpoints: fal-ai/ltx-2.3/text-to-video/fast and fal-ai/ltx-2.3/image-to-video/fast.
- CAUTION: Live paid requests, complete payment checkout, production user storage and output moderation have **not** been exercised; this remains a local development application. xAI video URLs are temporary and must be downloaded into approved private storage before production.

## v0.9 — Purchase order foundation (NO LIVE PAYMENTS)

- Customers can create and cancel **pending** USD credit purchase orders in Credits & Plans. The order records the exact price and credits at creation; later admin price edits do not rewrite prior orders.
- Order creation is idempotent by authenticated user and UUID key. Other users cannot view or cancel another customer's orders. Administrators view order history only through their own protected dashboard.
- The internal `lib/purchases.js` settlement function uses atomic immutable-ledger updates, exact amount/currency comparison, a unique provider payment reference, and one-time order transitions. There is intentionally no browser-accessible purchase settlement route and no way for UI clicks to mint purchased credits.
- **Do not call `settleVerifiedPurchase` with untrusted input.** A future real gateway adapter must authenticate signed webhooks, verify final payment status directly with the provider, verify payment id, merchant, expected order/amount/currency, guard replay, then call the internal function. Refunds and chargebacks are not implemented yet.
- Checkout, merchant account credentials and payments to xAI/fal.ai have **not** been connected. The new UI says "Prepare purchase · No payment" and issues **zero credits** until an independently verified actual payment exists.
- Current SQLite database and single-process job queues remain development-only. Commercial launch requires robust deployment, security reviews, media persistence, backup/restore tests, and approved regional payment processing.
- Preserve the existing user Studio design and separate `/admin.html` page. Back up `data/` before updating.

## v1.0 — Professional creator and administrator button layouts

- The creator sidebar now groups **Text to Video, Image to Video, Text to Image** under Create, and **My Creations, Credits & Plans, My Account** under Workspace. The live credit balance in the header opens the credits page.
- Admin remains a separate `/admin.html` page, with dedicated sidebar navigation to overview, model pricing, packs, pending orders, credit adjustments, users, generations and launch interest.
- Kept the existing dark/purple ViraForge visual identity. Existing UI IDs, backend routes, creator wallets and database are unchanged. No migrations are needed.
- Made form actions more consistent and keyboard-accessible; admin pricing cards show save state, user selection scrolls to the credit form, and the Refresh Dashboard button reloads admin data.
- Responsive layout adapts sidebar and buttons for smaller screens. Automated test coverage checks page sections and preservation of customer/admin separation.
- This is **UI/layout and code repair only**, not a claim of real paid checkout, paid provider validation or production readiness.
