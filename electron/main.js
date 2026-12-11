const { app, BrowserWindow, dialog, ipcMain, safeStorage, shell } = require('electron');
const crypto = require('crypto');
const path = require('path');
const { createApp } = require('../src/server/createApp');

let mainWindow = null;
let backendInstance = null;
let sessionApiToken = '';

function createWindow(url) {
  mainWindow = new BrowserWindow({
    width: 1340,
    height: 860,
    minWidth: 1024,
    minHeight: 680,
    title: 'Social MMO Suite',
    icon: path.join(__dirname, '..', 'assets', 'icon.ico'),
    backgroundColor: '#0b1120',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  mainWindow.loadURL(url);

  if (process.argv.includes('--dev')) {
    mainWindow.webContents.openDevTools({ mode: 'detach' });
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

ipcMain.handle('dialog:pickFiles', async (event, opts = {}) => {
  const properties = ['openFile'];
  if (opts.multiple) properties.push('multiSelections');
  const res = await dialog.showOpenDialog(mainWindow, {
    title: opts.title || 'Chọn tệp',
    properties,
    filters: Array.isArray(opts.filters) ? opts.filters : undefined
  });
  return res.canceled ? [] : res.filePaths;
});

ipcMain.handle('dialog:pickFolder', async (event, opts = {}) => {
  const res = await dialog.showOpenDialog(mainWindow, {
    title: opts.title || 'Chọn thư mục',
    properties: ['openDirectory']
  });
  return res.canceled ? '' : (res.filePaths[0] || '');
});

ipcMain.handle('shell:openExternal', async (event, url) => {
  if (typeof url === 'string' && /^https?:\/\//i.test(url)) {
    await shell.openExternal(url);
    return true;
  }
  return false;
});

ipcMain.handle('app:getInfo', async () => ({
  name: 'Social MMO Suite',
  version: app.getVersion(),
  brand: 'Made by Torisu',
  userData: app.getPath('userData')
}));

ipcMain.handle('app:getApiToken', async () => sessionApiToken);

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    const userDataDir = process.env.SOCIAL_MMO_DATA_DIR || app.getPath('userData');
    sessionApiToken = crypto.randomBytes(32).toString('hex');
    const dpapiAdapter = {
      isAvailable: () => safeStorage.isEncryptionAvailable(),
      encrypt: (plainStr) => safeStorage.encryptString(plainStr).toString('base64'),
      decrypt: (b64Str) => safeStorage.decryptString(Buffer.from(b64Str, 'base64'))
    };
    backendInstance = createApp({
      dataDir: userDataDir,
      dpapiAdapter,
      requireAuthToken: true,
      apiToken: sessionApiToken
    });
    const info = await backendInstance.startServer(0, '127.0.0.1');
    createWindow(info.url);

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createWindow(info.url);
      }
    });
  });

  app.on('before-quit', async () => {
    if (backendInstance) {
      await backendInstance.stopServer().catch(() => {});
    }
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
}
