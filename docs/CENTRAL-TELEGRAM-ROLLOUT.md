# Central Telegram OTP — staged rollout

Status: code review and regression testing required. No production mode change, webhook modification, migration or merge has been authorized by this staging step.

KORYOB: existing registration stores the pending password hash in its own database and calls the central API only in `VERIFY_GATEWAY_MODE=central`. The gateway proof must match tenant, purpose, local challenge, phone and Telegram ID. A nullable unique gatewayChallengeId migration is additive. Existing phone identities, sessions, Google/email login and legacy Telegram flow remain intact. Existing local TELEGRAM_OTP_HMAC_KEY and related legacy config remain required in this stage. Do not remove these settings. Central V1 has no resend API: restart a failed request; this is a regression to resolve before cutover. Language selection / standalone welcome flow and mobile UX parity must be reviewed before activation.

TFS: authenticated enrollment only; existing accounts must re-enter current password and prove the existing E.164 phone. Account changes, duplicate identifiers and unverified numbers cannot be silently linked. No password recovery enabled. Existing customer array and bulk saveCustomers writes can overwrite a password after concurrent changes; first centralize password updates, revoke both web and mobile sessions transactionally, and invalidate stale identity on phone change. No reset based merely on an editable profile phone. Add customer UI and E2E tests before activation.

## Operator sequence
1. Verify CI and review both branches; test in isolated DBs. Fix central resend and preserve required bot commands/languages. Verify the existing webhook destination belongs to the owner; the read-only check reported OTHER, not proof that it is safe to replace.
2. Use private server environment configuration for the per-tenant service keys, never put them in source, app, screenshots or chat. Do not use the other tenant's key. Vercel production sensitive values may not be retrievable after saving; coordinate fresh key provisioning atomically if necessary. Avoid logging requests or response credentials.
3. Back up KORYOB and TFS, test additive migrations on isolated branches. Deploy only with explicit approval, keep modes disabled initially. Test legacy logins.
4. Stop starting new legacy challenges and let the 15-minute window expire; confirm old polling has stopped and no other bot commands are in use. Confirm central health 200 and exact bot identity. Re-run read-only check.
5. Use operator cutover only after approval of the exact previous webhook and rollback plan. Register the single HTTPS endpoint https://koryob-verify.vercel.app/api/webhook with independent secret header and preserve pending updates. Never delete pending updates. Keep old webhook secret securely available for rollback. If existing webhook is unexpected, abort.
6. Enable central modes and test own-account OTP delivery, wrong code, expiry, replay, wrong tenant, failed delivery, and existing sessions. Roll back mode and webhook together if needed. No SMS carrier delivery.

No changes to production settings are made by these files.
