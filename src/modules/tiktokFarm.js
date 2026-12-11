const fs = require('fs');
const path = require('path');
const { withSessionContext, humanDelay, humanScroll, randomInt, sleep } = require('../core/browserEngine');

async function checkTikTokState(page, context) {
  const isCaptcha = await page.evaluate(() => {
    return [...document.querySelectorAll('#secsdk-captcha-drag-wrapper, .captcha_verify_container, [id*="captcha"]')]
      .some((el) => {
        const s = getComputedStyle(el);
        return s.display !== 'none' && s.visibility !== 'hidden' && el.getClientRects().length > 0;
      });
  }).catch(() => false);
  if (isCaptcha) return 'CAPTCHA_DETECTED';

  const cookies = await context.cookies().catch(() => []);
  const hasSession = cookies.some(
    (c) =>
      /(^|\.)tiktok\.com$/i.test(c.domain.replace(/^\./, '')) &&
      (c.name === 'sessionid' || c.name === 'sessionid_ss' || c.name === 'sid_tt') &&
      c.value &&
      c.value.length > 10
  );
  if (hasSession) return 'LOGGED_IN';

  const hasAvatar = await page.evaluate(() => {
    return Boolean(document.querySelector('header a[href*="/@"], header [data-e2e="profile-icon"]'));
  }).catch(() => false);
  return hasAvatar ? 'LOGGED_IN' : 'NOT_LOGGED_IN';
}

async function checkAccountLive(account, sessionVault, options = {}, log = console.log) {
  log(`[TikTok] Kiểm tra phiên chạy ngầm cho @${account.identifier}...`);
  return withSessionContext(account, sessionVault, { headless: options.headless !== false }, async ({ context, page }) => {
    await page.goto('https://www.tiktok.com/foryou', { waitUntil: 'domcontentloaded', timeout: 35000 });
    await humanDelay(2000, 3500);
    const state = await checkTikTokState(page, context);

    if (state === 'LOGGED_IN') {
      sessionVault.updateAccount(account.id, {
        status: 'LIVE',
        lastActive: new Date().toISOString(),
        lastLog: 'Phiên TikTok hoạt động tốt (LIVE)'
      });
      log(`[TikTok] @${account.identifier}: LIVE`);
      return { success: true, status: 'LIVE' };
    }

    const mapped = state === 'CAPTCHA_DETECTED' ? 'CHECKPOINT' : 'LOGIN_REQUIRED';
    sessionVault.updateAccount(account.id, {
      status: mapped,
      lastLog: mapped === 'CHECKPOINT' ? 'Gặp Captcha TikTok' : 'Chưa đăng nhập / Phiên hết hạn'
    });
    log(`[TikTok] @${account.identifier}: ${mapped}`);
    return { success: false, status: mapped };
  });
}

async function runWarmup(account, sessionVault, options = {}, log = console.log, isCancelled = () => false) {
  const videoCount = Math.max(1, parseInt(options.videoCount || 6, 10));
  const minWatch = Math.max(4, parseInt(options.minWatchSeconds || 8, 10));
  const maxWatch = Math.max(minWatch, parseInt(options.maxWatchSeconds || 16, 10));
  const likeProb = typeof options.likeProbability === 'number' ? options.likeProbability : 0.2;
  const searchTopic = String(options.searchTopic || '').trim();

  log(`[TikTok Farm] Bắt đầu nuôi nick @${account.identifier} (${videoCount} video)...`);

  return withSessionContext(account, sessionVault, { headless: options.headless !== false }, async ({ context, page }) => {
    await page.goto('https://www.tiktok.com/foryou', { waitUntil: 'domcontentloaded', timeout: 35000 });
    await humanDelay(2500, 4000);

    const state = await checkTikTokState(page, context);
    if (state !== 'LOGGED_IN') {
      sessionVault.updateAccount(account.id, { status: state === 'CAPTCHA_DETECTED' ? 'CHECKPOINT' : 'LOGIN_REQUIRED' });
      throw new Error(`Nick @${account.identifier} chưa đăng nhập (${state}).`);
    }

    let watched = 0;
    let liked = 0;

    for (let i = 1; i <= videoCount; i++) {
      if (isCancelled()) break;
      const watchSec = randomInt(minWatch, maxWatch);
      log(`[TikTok Farm] Xem video ${i}/${videoCount} trong ${watchSec}s...`);
      await sleep(watchSec * 1000);
      watched++;

      if (Math.random() < likeProb) {
        const ok = await page.evaluate(() => {
          const icon = document.querySelector('[data-e2e="like-icon"], span[class*="HeartWrapper"]');
          const btn = icon ? icon.closest('button, [role="button"]') : null;
          if (btn && btn.getAttribute('aria-pressed') !== 'true') {
            btn.click();
            return true;
          }
          return false;
        }).catch(() => false);
        if (ok) {
          liked++;
          log(`[TikTok Farm] Đã thả tim video #${i}.`);
        }
      }

      await page.keyboard.press('ArrowDown').catch(() => {});
      await humanDelay(1000, 2200);
    }

    if (searchTopic && !isCancelled()) {
      log(`[TikTok Farm] Tìm kiếm chủ đề "${searchTopic}" để định hình tệp nội dung...`);
      await page.goto(`https://www.tiktok.com/search?q=${encodeURIComponent(searchTopic)}`, {
        waitUntil: 'domcontentloaded',
        timeout: 30000
      }).catch(() => {});
      await humanDelay(2500, 4000);
      await humanScroll(page, 2);
    }

    sessionVault.updateAccount(account.id, {
      status: 'LIVE',
      lastActive: new Date().toISOString(),
      lastLog: `Nuôi nick TikTok xong (xem ${watched} video, tim ${liked})`
    });
    log(`[TikTok Farm] Hoàn tất nuôi nick @${account.identifier}.`);
    return { success: true, watched, liked };
  });
}

/**
 * Traditional TikTok video upload using TikTok Studio Web + encrypted SessionVault
 * (runs headless by default so user sees zero browser popups).
 */
async function postVideoTraditional(account, sessionVault, { videoPath, caption = '', hashtags = '', headless = true }, log = console.log) {
  if (!videoPath || !fs.existsSync(videoPath)) {
    throw new Error(`Không tìm thấy file video: ${videoPath}`);
  }

  const fullCaption = [String(caption || '').trim(), String(hashtags || '').trim()].filter(Boolean).join('\n');
  log(`[TikTok Post] Chuẩn bị đăng video "${path.basename(videoPath)}" lên @${account.identifier}...`);

  return withSessionContext(account, sessionVault, { headless }, async ({ page }) => {
    const uploadUrl = 'https://www.tiktok.com/tiktokstudio/upload?from=upload';
    await page.goto(uploadUrl, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await sleep(5000);

    if (page.url().includes('/login')) {
      sessionVault.updateAccount(account.id, { status: 'LOGIN_REQUIRED' });
      throw new Error(`Nick @${account.identifier} chưa đăng nhập TikTok hoặc phiên đã hết hạn.`);
    }

    let fileInput = page.locator('input[type="file"]').first();
    for (const frame of page.frames()) {
      const inFrame = frame.locator('input[type="file"]').first();
      if ((await inFrame.count().catch(() => 0)) > 0) {
        fileInput = inFrame;
        break;
      }
    }

    log(`[TikTok Post] Đang tải file video lên TikTok Studio...`);
    await fileInput.setInputFiles(videoPath);
    await sleep(12000);

    // Dismiss onboarding overlays
    await page.evaluate(() => {
      document.querySelectorAll('#react-joyride-portal, .react-joyride__overlay, .react-joyride__tooltip, [data-test-id="overlay"]').forEach((el) => el.remove());
    }).catch(() => {});

    for (const txt of ['Turn on', 'Got it', 'Skip', 'Bỏ qua', 'Đã hiểu', 'OK']) {
      const btn = page.locator(`button:has-text("${txt}")`).first();
      if (await btn.isVisible({ timeout: 800 }).catch(() => false)) {
        await btn.click({ force: true }).catch(() => {});
        await sleep(600);
      }
    }

    if (fullCaption) {
      const editor = page.locator('.public-DraftEditor-content, div[contenteditable="true"]').first();
      if (await editor.isVisible({ timeout: 5000 }).catch(() => false)) {
        await editor.click({ force: true });
        await sleep(400);
        await page.keyboard.press('Control+A');
        await page.keyboard.press('Backspace');
        await sleep(400);
        await page.keyboard.insertText(fullCaption);
        await sleep(2000);
      }
    }

    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await sleep(1500);

    let postBtn = null;
    const candidates = await page.locator('button.Button__root--type-primary, button:has-text("Post"), button:has-text("Đăng")').all();
    for (const b of candidates) {
      const box = await b.boundingBox().catch(() => null);
      if (box && box.x > 50 && box.width > 90) {
        postBtn = b;
        break;
      }
    }
    if (!postBtn) {
      throw new Error('Không tìm thấy nút Đăng (Post) trên TikTok Studio.');
    }

    for (let r = 0; r < 14; r++) {
      const ariaDis = await postBtn.getAttribute('aria-disabled').catch(() => null);
      const dis = await postBtn.getAttribute('disabled').catch(() => null);
      if (ariaDis !== 'true' && !dis) break;
      log(`[TikTok Post] Chờ TikTok xử lý video (${r + 1}/14)...`);
      await sleep(2500);
    }

    await postBtn.click({ force: true });
    await sleep(2500);

    for (const cSel of ['button:has-text("Post now")', 'button:has-text("Đăng ngay")', 'button:has-text("Continue to post")']) {
      const cBtn = page.locator(cSel).first();
      if (await cBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
        await cBtn.click({ force: true }).catch(() => {});
        break;
      }
    }

    await sleep(10000);
    sessionVault.updateAccount(account.id, {
      status: 'LIVE',
      lastActive: new Date().toISOString(),
      lastLog: `Đã đăng video TikTok: ${path.basename(videoPath)}`
    });
    log(`[TikTok Post] Hoàn tất đăng video lên @${account.identifier}!`);
    return { success: true, videoPath, caption: fullCaption };
  });
}

const DEFAULT_SEEDING_COMMENTS = [
  'Video hay quá ạ, ủng hộ kênh!',
  'Thông tin rất hữu ích, cảm ơn kênh nhé.',
  'Cho mình xin thêm thông tin chi tiết với ạ!',
  'Nội dung chất lượng quá, đã thả tim + follow kênh.',
  'Kênh làm thêm nhiều video chủ đề này nhé!',
  'Quan tâm ạ, chúc kênh ngày càng phát triển!'
];

function parseTikTokTarget(rawInput) {
  const raw = String(rawInput || '').trim();
  if (!raw) return { username: '', url: '' };
  if (/tiktok\.com/i.test(raw)) {
    const match = raw.match(/tiktok\.com\/@([a-zA-Z0-9._-]+)/i);
    if (match && match[1]) {
      const username = match[1].replace(/^@/, '');
      return { username, url: `https://www.tiktok.com/@${username}` };
    }
  }
  const cleanUser = raw.replace(/^@/, '').replace(/[^a-zA-Z0-9._-]/g, '');
  return {
    username: cleanUser,
    url: cleanUser ? `https://www.tiktok.com/@${cleanUser}` : ''
  };
}

/**
 * Natural TikTok Channel Seeding (Search -> Visit Channel -> Follow -> Watch Videos -> Like -> Comment)
 */
async function seedingTargetChannel(
  account,
  sessionVault,
  {
    targetChannel = '',
    searchKeyword = '',
    videoCount = 2,
    doFollow = true,
    doLike = true,
    doComment = true,
    comments = [],
    headless = true
  } = {},
  log = console.log,
  isCancelled = () => false
) {
  const parsed = parseTikTokTarget(targetChannel);
  if (!parsed.username) {
    throw new Error('Vui lòng nhập @username hoặc link kênh TikTok mục tiêu.');
  }
  const keyword = String(searchKeyword || parsed.username).trim();
  const maxVideos = Math.max(1, Math.min(10, parseInt(videoCount || 2, 10)));
  const pool = Array.isArray(comments) && comments.length > 0 ? comments : DEFAULT_SEEDING_COMMENTS;

  log(`[Seeding TikTok] Nick @${account.identifier} bắt đầu tương tác kênh @${parsed.username}...`);

  return withSessionContext(account, sessionVault, { headless }, async ({ context, page }) => {
    await page.goto(`https://www.tiktok.com/search/user?q=${encodeURIComponent(keyword)}`, {
      waitUntil: 'domcontentloaded',
      timeout: 35000
    });
    await humanDelay(2500, 4000);

    const state = await checkTikTokState(page, context);
    if (state !== 'LOGGED_IN') {
      sessionVault.updateAccount(account.id, { status: state === 'CAPTCHA_DETECTED' ? 'CHECKPOINT' : 'LOGIN_REQUIRED' });
      throw new Error(`Nick @${account.identifier} chưa đăng nhập (${state}).`);
    }

    const userLink = page.locator(`a[href*="/@${parsed.username}"]`).first();
    if (await userLink.isVisible({ timeout: 4000 }).catch(() => false)) {
      await userLink.click({ force: true }).catch(() => {});
      await humanDelay(3000, 4500);
    } else {
      await page.goto(parsed.url, { waitUntil: 'domcontentloaded', timeout: 35000 });
      await humanDelay(3000, 4500);
    }

    if (doFollow && !isCancelled()) {
      const followBtn = page.locator('button[data-e2e="follow-button"], button:has-text("Follow"), button:has-text("Theo dõi")').first();
      if (await followBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
        const txt = (await followBtn.innerText().catch(() => '')).trim().toLowerCase();
        if (txt === 'follow' || txt === 'theo dõi') {
          await followBtn.click({ force: true }).catch(() => {});
          log(`[Seeding TikTok] @${account.identifier} đã Follow kênh @${parsed.username}.`);
          await humanDelay(1500, 2500);
        }
      }
    }

    const videoHrefs = await page.evaluate(() => {
      const links = Array.from(document.querySelectorAll('div[data-e2e="user-post-item"] a[href*="/video/"], a[href*="/video/"]'));
      return Array.from(new Set(links.map((l) => l.href).filter(Boolean)));
    }).catch(() => []);

    if (videoHrefs.length === 0) {
      log(`[Seeding TikTok] Không thấy video nào trên kênh @${parsed.username}.`);
      return { success: true, videosInteracted: 0 };
    }

    const targets = videoHrefs.slice(0, maxVideos);
    let doneCount = 0;

    for (let i = 0; i < targets.length; i++) {
      if (isCancelled()) break;
      const vUrl = targets[i];
      log(`[Seeding TikTok] @${account.identifier} đang xem video ${i + 1}/${targets.length}...`);
      await page.goto(vUrl, { waitUntil: 'domcontentloaded', timeout: 35000 }).catch(() => {});
      await humanDelay(2000, 3500);

      const watchSec = randomInt(12, 20);
      await sleep(watchSec * 1000);

      if (doLike && !isCancelled()) {
        const liked = await page.evaluate(() => {
          const icon = document.querySelector('[data-e2e="like-icon"], span[class*="HeartWrapper"]');
          const btn = icon ? icon.closest('button, [role="button"]') : null;
          if (btn && btn.getAttribute('aria-pressed') !== 'true') {
            btn.click();
            return true;
          }
          return false;
        }).catch(() => false);
        if (liked) {
          log(`[Seeding TikTok] Đã thả tim video #${i + 1}.`);
          await humanDelay(1200, 2200);
        }
      }

      if (doComment && !isCancelled()) {
        const commentBox = page.locator('div[data-e2e="comment-input"] [contenteditable="true"], div[contenteditable="true"][role="textbox"]').first();
        if (await commentBox.isVisible({ timeout: 3000 }).catch(() => false)) {
          const text = pool[randomInt(0, pool.length - 1)];
          await commentBox.click({ force: true });
          await humanDelay(600, 1200);
          await page.keyboard.insertText(String(text));
          await humanDelay(800, 1400);
          const postBtn = page.locator('div[data-e2e="comment-post"], button:has-text("Đăng"), button:has-text("Post")').first();
          if (await postBtn.isVisible({ timeout: 1500 }).catch(() => false)) {
            await postBtn.click({ force: true }).catch(() => {});
          } else {
            await page.keyboard.press('Enter').catch(() => {});
          }
          log(`[Seeding TikTok] Đã bình luận: "${text}"`);
          await humanDelay(2000, 3200);
        }
      }

      doneCount++;
      if (i < targets.length - 1 && !isCancelled()) {
        await sleep(randomInt(4, 8) * 1000);
      }
    }

    sessionVault.updateAccount(account.id, {
      status: 'LIVE',
      lastActive: new Date().toISOString(),
      lastLog: `Seeding @${parsed.username} (${doneCount} video)`
    });
    log(`[Seeding TikTok] Hoàn tất @${account.identifier} -> @${parsed.username} (${doneCount} video).`);
    return { success: true, videosInteracted: doneCount };
  });
}

module.exports = {
  checkAccountLive,
  runWarmup,
  postVideoTraditional,
  seedingTargetChannel,
  parseTikTokTarget,
  DEFAULT_SEEDING_COMMENTS
};
