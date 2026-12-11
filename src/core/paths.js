const fs = require('fs');
const os = require('os');
const path = require('path');

function getDataDir(customDir) {
  if (customDir) return path.resolve(customDir);
  if (process.env.SOCIAL_MMO_DATA_DIR) return path.resolve(process.env.SOCIAL_MMO_DATA_DIR);
  if (process.platform === 'win32') {
    const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
    return path.join(appData, 'Social MMO Suite');
  }
  return path.join(os.homedir(), '.social-mmo-suite');
}

function ensureDataDirs(dataDir) {
  const root = getDataDir(dataDir);
  const subdirs = ['vault', 'sessions', 'schedules', 'logs', 'temp-profiles', 'combos', 'news-images'];
  if (!fs.existsSync(root)) fs.mkdirSync(root, { recursive: true });
  const map = { root };
  for (const sub of subdirs) {
    const full = path.join(root, sub);
    if (!fs.existsSync(full)) fs.mkdirSync(full, { recursive: true });
    map[sub] = full;
  }
  return map;
}

function detectBrowserExecutable() {
  const candidates = [];
  if (process.env.CHROME_PATH) {
    candidates.push({ name: 'Custom CHROME_PATH', path: process.env.CHROME_PATH });
  }
  if (process.platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    candidates.push(
      { name: 'Google Chrome', path: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe' },
      { name: 'Google Chrome (x86)', path: 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe' },
      { name: 'Google Chrome (User)', path: path.join(localAppData, 'Google', 'Chrome', 'Application', 'chrome.exe') },
      { name: 'Microsoft Edge', path: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe' },
      { name: 'Microsoft Edge (x64)', path: 'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe' },
      { name: 'Brave Browser', path: 'C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe' }
    );
  } else if (process.platform === 'darwin') {
    candidates.push(
      { name: 'Google Chrome', path: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' },
      { name: 'Microsoft Edge', path: '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge' }
    );
  } else {
    candidates.push(
      { name: 'Google Chrome', path: '/usr/bin/google-chrome' },
      { name: 'Chromium', path: '/usr/bin/chromium' },
      { name: 'Microsoft Edge', path: '/usr/bin/microsoft-edge' }
    );
  }

  for (const c of candidates) {
    if (c.path && fs.existsSync(c.path)) {
      return { found: true, path: c.path, name: c.name };
    }
  }
  return { found: false, path: null, name: null };
}

module.exports = {
  getDataDir,
  ensureDataDirs,
  detectBrowserExecutable
};
