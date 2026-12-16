# BURGER.TJ — Security controls and deployment checklist

These changes **reduce risk**; they are not an independent penetration test or proof of production security.

## 1. Admin login and second factor

- Existing protections: hashed admin passwords (scrypt for new passwords), HttpOnly/SameSite=Strict admin cookies and IP login throttling.
- Added opt-in RFC 6238 TOTP authentication (Google Authenticator, Microsoft Authenticator, etc.), encrypted secret at rest (AES-256-GCM), 8 single-use recovery codes and replay protection.
- Generate and securely store a stable **server-only** `ADMIN_2FA_ENCRYPTION_KEY`: run on a trusted operator PC:
  `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`
- Set the value as a secret in the backend environment on the hosting platform. **Never** commit it to GitHub, use `VITE_*` variables, or copy it into a mobile APK. It must remain the same across server deploys and restorations.
- Open Admin → **Амнияти админ** → provide current admin password → copy manual enrollment key to a TOTP authenticator → enter a six-digit code to activate. This prevents accidentally enabling 2FA before pairing the device.
- Save the **8 recovery codes** securely/offline **at activation**; they are displayed only once and each may be used once for login (enter it into the same 2FA field). If the device is lost and codes are unavailable, an authorized DB/operator recovery is necessary; never simply bypass OTP at the API.
- On activation, other in-process admin sessions are revoked. To disable 2FA, password **and** a valid TOTP/recovery code are required.
- For production scale-out, ensure session and 2FA data are shared between instances or use sticky routing: sessions and pending setup currently live in process memory. With multiple Node instances, use distributed session storage before scaling.

## 2. API authorization / IDOR

- Every admin mutation uses `requireAdmin`; customer order, QR, cancellation and review paths verify the authenticated customer owns the order; courier delivery and location routes verify courier assignment.
- Added integration checks that a **second registered customer** cannot view, cancel or generate a QR for the first customer's order.
- Never rely on a hidden frontend button for access control. Keep all final validations on the server.
- Review new API routes for access controls before release; periodically run `npm test`.

## 3. Payment integrity

- Webhook requires the provider's valid HMAC signature on **raw HTTP body**, validates amount, currency, transitions, repeat events and order ownership. The customer app must never set `PAID` directly.
- Cash confirmation is a *manual admin attestation*, not a provider transaction. Do not report collected funds without actual cash handling.
- Provision `SMARTPAY_WEBHOOK_SECRET` and `SMARTPAY_API_KEY` only on the backend; make sure the provider is configured and tested before enabling live payments.
- Paid online orders must not be cancelled through admin status without first verifying refund completion. Never mark a refund as complete solely from a user screenshot.
- Configure the provider callback over HTTPS only, from their official admin dashboard.

## 4. Database backups, access and privacy

Backups are **not scheduled automatically** and this code does **not** access or change production data until an operator runs it.

- Set **separate**, stable `BACKUP_ENCRYPTION_KEY` (64 hex chars) on the server. Protect it in a password manager/vault separate from the backup archive.
- For SQLite set `BURGER_SQLITE_PATH` if the DB is not in the project root. PostgreSQL uses `DATABASE_URL`.
- Run `npm run backup:encrypted` from a trusted server. The script:
  - creates a consistent SQLite snapshot using `VACUUM INTO`, or streams `pg_dump --format=custom` from PostgreSQL;
  - compresses and encrypts the backup with AES-256-GCM into `backups/*.bak.enc`, mode 0600, under a private directory;
  - never overwrites an existing encrypted backup.
- Practice recovery offline:
  `node scripts/backup-db.cjs decrypt backups/<backup.bak.enc> /safe/private/offline-copy.sqlite`
  or for PostgreSQL decrypt to `offline-copy.dump`; then inspect the backup before any manual restore. Decryption refuses to overwrite an existing destination. SQLite temporary snapshots are deleted after encryption; secure erasure on SSDs is not guaranteed, so protect the disk/volume too.
- For production, schedule **daily** encrypted backups via the host's scheduler, copy them to **separate secured storage**, verify integrity/restoration at least monthly, and set retention/access rules. Do not save backups in public static paths or GitHub.
- Use a least-privileged PostgreSQL application role; migration/DDL permissions should be scoped to an operator-controlled migrator. Restrict database network access to trusted application/management hosts. Encrypt disks, enforce TLS to PostgreSQL, rotate exposed credentials, audit access, and comply with applicable personal-data law.
- Existing `work/`, `backups/`, `*.db`, `.env` are gitignored. Ensure backups are excluded from hosting/public asset exposure too.

## 5. Android APK build secrets

- Customer and courier native API connections now require `https://`; customer native images also reject insecure `http://`.
- `node scripts/check-mobile-secrets.cjs` scans mobile sources; `npm run security:mobile` also scans generated `dist` bundles. CI fails on recognizable private keys, provider secrets, embedded database credentials or server-only env variable names.
- A public backend **URL is not a secret**. Server passwords, payment webhook signing keys, database credentials and 2FA encryption keys **must never** go into Android assets, Vite `VITE_*` environment variables, or client logging.
- Secret scanning is defense-in-depth and cannot prove no secret exists; inspect Android signing config and release assets separately. Debug APK is **not** a production release.

## Verification before launch

Run `npm ci && npm test`; then build both apps and run `npm run security:mobile`. Check the GitHub Actions result and Android debug builds on a real phone. Test admin 2FA enrollment, recovery, wrong codes and login after restart on staging **before** enabling it on production. Test restoring a real backup on an isolated environment. Check account ownership, courier assignment, QR delivery confirmation and payment webhooks with test credentials. Do not announce launch-ready security until these tests pass.
