'use strict';

const { app, BrowserWindow, Menu, shell, ipcMain, session, dialog } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { adminUrl, navigationPolicy } = require('./navigation.cjs');

const DEFAULT_ADMIN = 'https://burger-app-919c.onrender.com/admin.html';
const OFFLINE_FILE = path.join(__dirname, 'offline.html');
const OFFLINE_URL = pathToFileURL(OFFLINE_FILE).href;
let win;

function configUrl() {
    const config = path.join(app.getPath('userData'), 'config.json');
    if (!fs.existsSync(config)) return adminUrl(process.env.TFS_ADMIN_URL || DEFAULT_ADMIN);
    const { adminUrl: value } = JSON.parse(fs.readFileSync(config, 'utf8'));
    if (typeof value !== 'string') throw new Error('config.json requires an adminUrl string');
    return adminUrl(value);
}

app.enableSandbox();
app.whenReady().then(() => {
    app.setAppUserModelId('tj.burger.tfs.manager');
    let admin;
    try {
        admin = configUrl();
    } catch (error) {
        dialog.showErrorBox('TFS Manager configuration error', error.message);
        app.quit();
        return;
    }

    const policy = navigationPolicy(admin);
    const retry = () => {
        if (win && !win.isDestroyed()) void win.loadURL(admin.href).catch(() => {});
    };
    session.defaultSession.setPermissionRequestHandler((contents, permission, callback, details) => {
        callback(contents === win?.webContents && policy.trusted(contents.getURL()) &&
            policy.permitsNotification(permission, details?.requestingUrl, details?.isMainFrame));
    });
    session.defaultSession.setPermissionCheckHandler((contents, permission, origin, details) =>
        Boolean(contents === win?.webContents && policy.trusted(contents.getURL()) &&
            policy.permitsNotification(permission, origin, details?.isMainFrame))
    );
    ipcMain.on('tfs-retry', event => {
        if (event.sender === win?.webContents && event.senderFrame === win.webContents.mainFrame &&
            event.senderFrame.url === OFFLINE_URL) retry();
    });

    win = new BrowserWindow({
        title: 'TFS Manager — BURGER.TJ', width: 1280, height: 820, minWidth: 950, minHeight: 600,
        backgroundColor: '#290e17', autoHideMenuBar: true,
        icon: path.join(__dirname, 'assets', 'tfs-manager.png'),
        webPreferences: {
            preload: path.join(__dirname, 'preload.cjs'), nodeIntegration: false,
            contextIsolation: true, sandbox: true, webviewTag: false, allowRunningInsecureContent: false
        }
    });

    // Прямые переходы, редиректы и всплывающие окна проверяются на границе Electron.
    win.webContents.on('will-navigate', (event, legacyUrl) => {
        const url = event.url || legacyUrl;
        if (policy.trusted(url)) return;
        event.preventDefault();
        const destination = policy.external(url);
        if (destination) void shell.openExternal(destination).catch(() => {});
    });
    win.webContents.on('will-frame-navigate', (event, legacyUrl) => {
        if (event.isMainFrame === false && !policy.trusted(event.url || legacyUrl)) event.preventDefault();
    });
    win.webContents.on('will-redirect', (event, legacyUrl) => {
        if (!policy.trusted(event.url || legacyUrl)) event.preventDefault();
    });
    win.webContents.setWindowOpenHandler(({ url }) => {
        const destination = policy.external(url);
        if (policy.trusted(url)) void win.loadURL(url).catch(() => {});
        else if (destination) void shell.openExternal(destination).catch(() => {});
        return { action: 'deny' };
    });
    win.webContents.on('did-fail-load', (_event, code, _message, url, mainFrame) => {
        if (code !== -3 && mainFrame && policy.trusted(url)) void win.loadFile(OFFLINE_FILE).catch(() => {});
    });
    win.on('closed', () => { win = null; });

    Menu.setApplicationMenu(Menu.buildFromTemplate([{ label: 'TFS Manager', submenu: [
        { label: 'Навсозӣ', accelerator: 'F5', click: retry },
        { label: 'Кушодан дар браузер', click: () => shell.openExternal(admin.href) },
        { type: 'separator' }, { label: 'Баромадан', role: 'quit' }
    ] }]));
    retry();
});
app.on('window-all-closed', () => app.quit());
