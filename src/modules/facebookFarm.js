const { withSessionContext, humanDelay, humanType, humanScroll, randomInt, sleep } = require('../core/browserEngine');
const { generateTotp } = require('../core/totp');

async function detectFbState(page, context) {
  const url = page.url();
  if (url.includes('/checkpoint/') || url.includes('/recover/') || url.includes('two_step_verification')) {
    const is2FA = await page.evaluate(() => {
      const text = document.body ? document.body.innerText : '';
      return (
        text.includes('mã phê duyệt') ||
        text.includes('xác thực hai yếu tố') ||
        text.includes('Two-factor') ||
        text.includes('approvals_code') ||
        document.querySelector('input[name="approvals_code"]') !== null
      );
    }).catch(() => false);
    return is2FA ? '2FA_REQUIRED' : 'CHECKPOINT';
  }

  const cookies = await context.cookies().catch(() => []);
  const cUser = cookies.find((c) => c.name === 'c_user' && c.value && c.value.length > 3);
  if (cUser) return 'LOGGED_IN';

  const hasLoginForm = await page.evaluate(() => {
    return Boolean(document.querySelector('#email, input[name="email"], input[name="pass"]'));
  }).catch(() => false);

  return hasLoginForm ? 'LOGIN_REQUIRED' : 'NOT_LOGGED_IN';
}

async function readFbProfileName(page) {
  try {
    return await page.evaluate(() => {
      const candidates = [
        'div[aria-label*="Trang cá nhân"]',
        'div[aria-label*="Your profile"]',
        'a[href*="/me/"] span',
        'svg[aria-label]'
      ];
      for (const sel of candidates) {
        const el = document.querySelector(sel);
        if (el) {
          const txt = (el.getAttribute('aria-label') || el.innerText || '').trim();
          if (txt && txt.length > 1 && txt.length < 60 && !/facebook|trang chủ/i.test(txt)) {
            return txt.replace(/^Trang cá nhân của\s*/i, '').trim();
          }
        }
      }
      return '';
    });
  } catch {
    return '';
  }
}

async function checkAccountLive(account, sessionVault, options = {}, log = console.log) {
  log(`[FB] Kiểm tra phiên chạy ngầm cho ${account.identifier}...`);
  return withSessionContext(account, sessionVault, { headless: options.headless !== false }, async ({ context, page }) => {
    await page.goto('https://www.facebook.com/', { waitUntil: 'domcontentloaded', timeout: 35000 });
    await humanDelay(1800, 3000);
    const state = await detectFbState(page, context);

    if (state === 'LOGGED_IN') {
      const name = await readFbProfileName(page);
      sessionVault.updateAccount(account.id, {
        status: 'LIVE',
        displayName: name || account.displayName,
        lastActive: new Date().toISOString(),
        lastLog: 'Phiên đăng nhập hoạt động tốt (LIVE)'
      });
      log(`[FB] ${account.identifier}: LIVE${name ? ` (${name})` : ''}`);
      return { success: true, status: 'LIVE', displayName: name };
    }

    const mapped = state === 'CHECKPOINT' ? 'CHECKPOINT' : 'LOGIN_REQUIRED';
    sessionVault.updateAccount(account.id, {
      status: mapped,
      lastLog: mapped === 'CHECKPOINT' ? 'Tài khoản bị Checkpoint / xác minh' : 'Phiên hết hạn, cần đăng nhập lại'
    });
    log(`[FB] ${account.identifier}: ${mapped}`);
    return { success: false, status: mapped };
  });
}

async function autoLoginAccount(account, sessionVault, options = {}, log = console.log) {
  if (!account.password) {
    throw new Error('Nick chưa có mật khẩu. Hãy nhập mật khẩu, nạp Cookie, hoặc dùng Đăng nhập trực tiếp.');
  }

  log(`[FB] Tự động đăng nhập ngầm cho ${account.identifier}...`);
  return withSessionContext(account, sessionVault, { headless: options.headless !== false }, async ({ context, page }) => {
    await page.goto('https://www.facebook.com/', { waitUntil: 'domcontentloaded', timeout: 35000 });
    await humanDelay(1500, 2500);

    let state = await detectFbState(page, context);
    if (state === 'LOGGED_IN') {
      log(`[FB] ${account.identifier} đã sẵn sàng (Session Vault hợp lệ).`);
      sessionVault.updateAccount(account.id, { status: 'LIVE', lastLog: 'Session đang hoạt động' });
      return { success: true, status: 'LIVE' };
    }

    if (state === 'CHECKPOINT') {
      sessionVault.updateAccount(account.id, { status: 'CHECKPOINT', lastLog: 'Bị Checkpoint' });
      return { success: false, status: 'CHECKPOINT' };
    }

    await humanType(page, '#email, input[name="email"]', account.identifier);
    await humanDelay(600, 1200);
    await humanType(page, '#pass, input[name="pass"]', account.password);
    await humanDelay(800, 1500);

    const loginBtn = await page.$('button[name="login"], button[type="submit"]');
    if (loginBtn) await loginBtn.click();
    else await page.keyboard.press('Enter');

    await humanDelay(4500, 7000);
    state = await detectFbState(page, context);

    if (state === '2FA_REQUIRED' || page.url().includes('two_step_verification')) {
      if (!account.twoFaSecret) {
        sessionVault.updateAccount(account.id, { status: 'LOGIN_REQUIRED', lastLog: 'Cần mã 2FA nhưng nick chưa có 2FA Secret' });
        return { success: false, status: '2FA_MISSING' };
      }
      const code = generateTotp(account.twoFaSecret);
      log(`[FB] Đã giải mã 2FA tự động, đang nhập mã...`);
      const codeInput = await page.$('input[name="approvals_code"], input[type="text"]');
      if (codeInput) {
        await humanType(page, 'input[name="approvals_code"], input[type="text"]', code);
        await humanDelay(800, 1400);
        const submit2FA = await page.$('button[type="submit"], #checkpointSubmitButton');
        if (submit2FA) await submit2FA.click();
        else await page.keyboard.press('Enter');
        await humanDelay(4500, 7000);
      }
      state = await detectFbState(page, context);
    }

    if (state === 'LOGGED_IN') {
      const name = await readFbProfileName(page);
      sessionVault.updateAccount(account.id, {
        status: 'LIVE',
        displayName: name || account.displayName,
        lastLog: 'Đăng nhập ngầm & lưu Session Vault thành công'
      });
      log(`[FB] Đăng nhập thành công: ${account.identifier}`);
      return { success: true, status: 'LIVE' };
    }

    sessionVault.updateAccount(account.id, { status: state === 'CHECKPOINT' ? 'CHECKPOINT' : 'LOGIN_REQUIRED', lastLog: `Trạng thái sau login: ${state}` });
    return { success: false, status: state };
  });
}

async function runWarmup(account, sessionVault, options = {}, log = console.log, isCancelled = () => false) {
  const feedRounds = Math.max(1, parseInt(options.feedRounds || 4, 10));
  const likeProb = typeof options.likeProbability === 'number' ? options.likeProbability : 0.15;
  const targetUrl = String(options.targetUrl || '').trim();

  log(`[FB Farm] Bắt đầu nuôi nick ${account.identifier} (${options.headless === false ? 'Hiện cửa sổ' : 'Chạy ngầm'})...`);

  return withSessionContext(account, sessionVault, { headless: options.headless !== false }, async ({ context, page }) => {
    await page.goto('https://www.facebook.com/', { waitUntil: 'domcontentloaded', timeout: 35000 });
    await humanDelay(2000, 3500);

    const state = await detectFbState(page, context);
    if (state !== 'LOGGED_IN') {
      sessionVault.updateAccount(account.id, { status: state === 'CHECKPOINT' ? 'CHECKPOINT' : 'LOGIN_REQUIRED' });
      throw new Error(`Nick ${account.identifier} chưa đăng nhập (${state}).`);
    }

    let likesDone = 0;
    for (let i = 1; i <= feedRounds; i++) {
      if (isCancelled()) break;
      log(`[FB Farm] Lướt bảng tin lượt ${i}/${feedRounds}...`);
      await humanScroll(page, randomInt(2, 4));
      await humanDelay(1500, 3500);

      if (Math.random() < likeProb) {
        const clicked = await page.evaluate(() => {
          const btns = Array.from(document.querySelectorAll('div[aria-label="Thích"], div[aria-label="Like"]'));
          for (const b of btns) {
            const rect = b.getBoundingClientRect();
            if (rect.top > 120 && rect.top < window.innerHeight - 100 && b.getAttribute('aria-pressed') !== 'true') {
              b.click();
              return true;
            }
          }
          return false;
        }).catch(() => false);
        if (clicked) {
          likesDone++;
          log(`[FB Farm] Đã thả cảm xúc tự nhiên 1 bài viết.`);
        }
      }
    }

    if (targetUrl && !isCancelled()) {
      log(`[FB Farm] Ghé thăm & tương tác đích: ${targetUrl}`);
      await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 35000 }).catch(() => {});
      await humanDelay(2500, 4500);
      await humanScroll(page, 2);
      await sleep(1500);
    }

    sessionVault.updateAccount(account.id, {
      status: 'LIVE',
      lastActive: new Date().toISOString(),
      lastLog: `Nuôi nick xong (${feedRounds} lượt lướt, ${likesDone} tương tác)`
    });
    log(`[FB Farm] Hoàn tất nuôi nick ${account.identifier}.`);
    return { success: true, feedRounds, likesDone };
  });
}

module.exports = {
  checkAccountLive,
  autoLoginAccount,
  runWarmup
};
