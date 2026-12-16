# TFS Manager — BURGER.TJ
An Electron desktop window for TFS restaurant's existing BURGER.TJ admin panel.
Default endpoint: https://burger-app-919c.onrender.com/admin.html
No database or API secrets are embedded. The backend remains hosted separately.

## GitHub Actions
Open Actions > TFS Windows Desktop > latest successful build > Artifacts > TFS-Manager-Windows-x64.
Install the Setup EXE or run the Portable EXE on Windows x64.

## Local Windows build
Run in desktop-tfs: `python -m pip install -r ../scripts/icon-requirements.txt`, `python generate_assets.py`,
`npm ci`, `npm run dist:win`.

## Change the admin URL
Save `{"adminUrl":"https://YOUR-DOMAIN/admin.html"}` in
`%APPDATA%\\tfs-burger-admin-desktop\\config.json` and relaunch.
Use a real HTTPS server, stable PostgreSQL, backups and tested APKs before TFS production.
EXEs built by Actions are not code-signed.
