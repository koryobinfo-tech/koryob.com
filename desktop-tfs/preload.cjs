'use strict';

const { contextBridge, ipcRenderer } = require('electron');

// IPC доступен только встроенной странице восстановления. Сайт получает обычный WebView.
if (location.protocol === 'file:' && location.pathname.endsWith('/offline.html')) {
    contextBridge.exposeInMainWorld('tfsDesktop', { retry: () => ipcRenderer.send('tfs-retry') });
}
