const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright-core');
const { detectBrowserExecutable, ensureDataDirs } = require('./paths');

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function randomInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

async function humanDelay(minMs = 800, maxMs = 2200) {
  await sleep(randomInt(minMs, maxMs));
}

async function humanType(page, selector, text, minDelay = 55, maxDelay = 140) {
  const el = await page.waitForSelector(selector, { timeout: 15000 });
  await el.click();
  for (const ch of String(text || '')) {
    await page.keyboard.type(ch, { delay: randomInt(minDelay, maxDelay) });
  }
}

async function humanScroll(page, rounds = 2) {
  for (let i = 0; i < rounds; i++) {
    const dist = randomInt(320, 720);
    await page.mouse.wheel(0, dist);
    await humanDelay(900, 2200);
  }
}

function parseProxyUrl(proxyStr) {
  const raw = String(proxyStr || '').trim();
  if (!raw) return undefined;
  // Support host:port:user:pass or http://user:pass@host:port
  if (raw.includes('://')) {
    const u = new URL(raw);
    const out = { server: `${u.protocol}//${u.hostname}:${u.port}` };
    if (u.username) out.username = decodeURIComponent(u.username);
    if (u.password) out.password = decodeURIComponent(u.password);
    return out;
  }
  const parts = raw.split(':');
  if (parts.length === 2) {
    return { server: `http://${parts[0]}:${parts[1]}` };
  }
  if (parts.length === 4) {
    return { server: `http://${parts[0]}:${parts[1]}`, username: parts[2], password: parts[3] };
  }
  return undefined;
}

function getStealthInitScript() {
  return () => {
    Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
    Object.defineProperty(navigator, 'languages', { get: () => ['vi-VN', 'vi', 'en-US', 'en'] });
    Object.defineProperty(navigator, 'plugins', { get: () => [1, 2, 3, 4, 5] });
    window.chrome = window.chrome || { runtime: {} };
  };
}

function resolveExecutablePath() {
  const detected = detectBrowserExecutable();
  if (!detected.found || !detected.path) {
    throw new Error('Không tìm thấy Google Chrome hoặc Microsoft Edge trên máy. Vui lòng cài đặt Chrome hoặc Edge.');
  }
  return detected.path;
}

/**
 * Execute a task inside a lightweight Playwright BrowserContext backed by SessionVault.
 * Default is headless=true (runs silently in background with zero Chrome windows).
 * Refreshes and encrypts storageState back to SessionVault on completion.
 */
async function withSessionContext(account, sessionVault, options = {}, taskFn) {
  const executablePath = resolveExecutablePath();
  const headless = options.headless !== undefined ? Boolean(options.headless) : true;
  const savedState = account ? sessionVault.loadSessionState(account.id) : null;
  const proxy = account && account.proxy ? parseProxyUrl(account.proxy) : undefined;

  const browser = await chromium.launch({
    executablePath,
    headless,
    args: [
      '--no-sandbox',
      '--disable-blink-features=AutomationControlled',
      '--disable-notifications',
      '--mute-audio'
    ],
    ignoreDefaultArgs: ['--enable-automation']
  });

  const contextOptions = {
    viewport: options.viewport || { width: 1280, height: 800 },
    locale: 'vi-VN',
    timezoneId: 'Asia/Ho_Chi_Minh',
    userAgent:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
  };
  if (savedState && Array.isArray(savedState.cookies) && savedState.cookies.length > 0) {
    contextOptions.storageState = savedState;
  }
  if (proxy) {
    contextOptions.proxy = proxy;
  }

  const context = await browser.newContext(contextOptions);
  await context.addInitScript(getStealthInitScript());
  const page = await context.newPage();

  try {
    const result = await taskFn({ browser, context, page });
    if (account && options.saveSession !== false) {
      try {
        const freshState = await context.storageState();
        if (freshState && Array.isArray(freshState.cookies) && freshState.cookies.length > 0) {
          sessionVault.saveSessionState(account.id, freshState);
        }
      } catch {
        // Ignore if context already closed
      }
    }
    return result;
  } finally {
    await context.close().catch(() => {});
    await browser.close().catch(() => {});
  }
}

/**
 * Interactive one-time login window:
 * Opens an ephemeral non-headless Chrome/Edge window so user can log in or scan QR,
 * automatically captures the lightweight encrypted session into SessionVault,
 * then closes and deletes the temporary browser directory immediately.
 */
async function interactiveLogin(account, sessionVault, options = {}) {
  const executablePath = resolveExecutablePath();
  const dirs = ensureDataDirs(sessionVault.dirs.root);
  const tempDir = path.join(dirs['temp-profiles'], `login_${account.id}_${Date.now()}`);
  fs.mkdirSync(tempDir, { recursive: true });
  const log = options.onLog || (() => {});
  const timeoutMs = options.timeoutMs || 180000;
  const proxy = account.proxy ? parseProxyUrl(account.proxy) : undefined;

  const targetUrl =
    account.platform === 'tiktok'
      ? 'https://www.tiktok.com/login/qrcode'
      : 'https://www.facebook.com/';

  log(`Mở cửa sổ đăng nhập tạm thời cho ${account.platform} (${account.identifier})...`);

  const context = await chromium.launchPersistentContext(tempDir, {
    executablePath,
    headless: false,
    viewport: { width: 1180, height: 780 },
    locale: 'vi-VN',
    proxy,
    args: ['--no-sandbox', '--disable-blink-features=AutomationControlled'],
    ignoreDefaultArgs: ['--enable-automation']
  });

  try {
    await context.addInitScript(getStealthInitScript());
    const page = context.pages()[0] || await context.newPage();
    await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 35000 }).catch(() => {});

    const started = Date.now();
    let captured = false;

    while (Date.now() - started < timeoutMs) {
      if (context.pages().length === 0) break;

      const cookies = await context.cookies().catch(() => []);
      const isFbLogged =
        account.platform === 'facebook' &&
        cookies.some((c) => c.name === 'c_user' && c.value && c.value.length > 3);
      const isTtLogged =
        account.platform === 'tiktok' &&
        cookies.some((c) => (c.name === 'sessionid' || c.name === 'sessionid_ss') && c.value && c.value.length > 10);

      if (isFbLogged || isTtLogged) {
        await sleep(2000);
        const state = await context.storageState();
        sessionVault.saveSessionState(account.id, state, {
          status: 'LIVE',
          lastLog: 'Đăng nhập thành công & đã lưu Session Vault (đã dọn Chrome tạm)'
        });
        captured = true;
        log(`Đã trích xuất phiên nhẹ (${state.cookies.length} cookies) vào Session Vault!`);
        break;
      }

      await sleep(2000);
    }

    if (!captured) {
      // Save whatever state exists if user closed after logging in
      const state = await context.storageState().catch(() => null);
      if (state && Array.isArray(state.cookies) && state.cookies.length > 0) {
        const hasAuth = state.cookies.some(
          (c) => (c.name === 'c_user' || c.name === 'sessionid' || c.name === 'sessionid_ss') && c.value
        );
        if (hasAuth) {
          sessionVault.saveSessionState(account.id, state, {
            status: 'LIVE',
            lastLog: 'Đã lưu Session Vault sau khi đóng cửa sổ đăng nhập'
          });
          captured = true;
        }
      }
    }

    return { success: captured };
  } finally {
    await context.close().catch(() => {});
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

module.exports = {
  sleep,
  randomInt,
  humanDelay,
  humanType,
  humanScroll,
  parseProxyUrl,
  resolveExecutablePath,
  withSessionContext,
  interactiveLogin
};
