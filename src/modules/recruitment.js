const fs = require('fs');
const path = require('path');
const { ensureDataDirs } = require('../core/paths');
const { withSessionContext, humanDelay, humanScroll, sleep } = require('../core/browserEngine');

class TopicStore {
  constructor(dataDir) {
    this.dirs = ensureDataDirs(dataDir);
    this.filePath = path.join(this.dirs.vault, 'topics.json');
    this.topics = this._load();
  }

  _load() {
    try {
      if (!fs.existsSync(this.filePath)) return [];
      const data = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
      return Array.isArray(data) ? data : [];
    } catch {
      return [];
    }
  }

  _save() {
    fs.writeFileSync(this.filePath, JSON.stringify(this.topics, null, 2), 'utf8');
  }

  list() {
    return this.topics;
  }

  saveTopic({ id, title, category = 'Chung', content = '', mediaFolder = '' }) {
    const cleanTitle = String(title || '').trim();
    if (!cleanTitle) throw new Error('Vui lòng nhập tên chiến dịch / chủ đề.');
    const now = new Date().toISOString();
    if (id) {
      const idx = this.topics.findIndex((t) => t.id === id);
      if (idx !== -1) {
        this.topics[idx] = {
          ...this.topics[idx],
          title: cleanTitle,
          category,
          content,
          mediaFolder,
          updatedAt: now
        };
        this._save();
        return this.topics[idx];
      }
    }
    const item = {
      id: `topic_${Date.now()}`,
      title: cleanTitle,
      category,
      content,
      mediaFolder,
      createdAt: now,
      updatedAt: now
    };
    this.topics.unshift(item);
    this._save();
    return item;
  }

  remove(id) {
    const before = this.topics.length;
    this.topics = this.topics.filter((t) => t.id !== id);
    if (this.topics.length !== before) this._save();
    return this.topics.length !== before;
  }
}

class GroupCacheStore {
  constructor(dataDir) {
    this.dirs = ensureDataDirs(dataDir);
    this.filePath = path.join(this.dirs.vault, 'groups.json');
    this.groups = this._load();
  }

  _load() {
    try {
      if (!fs.existsSync(this.filePath)) return [];
      const data = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
      return Array.isArray(data) ? data : [];
    } catch {
      return [];
    }
  }

  _save() {
    fs.writeFileSync(this.filePath, JSON.stringify(this.groups, null, 2), 'utf8');
  }

  list() {
    return this.groups;
  }

  upsertMany(items = []) {
    const byUrl = new Map(this.groups.map((g) => [g.url, g]));
    for (const item of items) {
      if (!item || !item.url) continue;
      const cleanUrl = String(item.url).split('?')[0].replace(/\/+$/, '');
      const prev = byUrl.get(cleanUrl) || {};
      byUrl.set(cleanUrl, {
        url: cleanUrl,
        name: item.name || prev.name || cleanUrl,
        keyword: item.keyword || prev.keyword || '',
        joined: item.joined !== undefined ? item.joined : Boolean(prev.joined),
        updatedAt: new Date().toISOString()
      });
    }
    this.groups = Array.from(byUrl.values());
    this._save();
    return this.groups;
  }

  remove(url) {
    const clean = String(url || '').split('?')[0].replace(/\/+$/, '');
    this.groups = this.groups.filter((g) => g.url !== clean);
    this._save();
    return this.groups;
  }
}

async function scanGroups(account, sessionVault, groupStore, { keyword = '', maxGroups = 15, headless = true }, log = console.log) {
  const kw = String(keyword || '').trim();
  const targetUrl = kw
    ? `https://www.facebook.com/search/groups/?q=${encodeURIComponent(kw)}`
    : 'https://www.facebook.com/groups/joins/';

  log(`[Nhóm FB] Đang quét nhóm ${kw ? `theo từ khóa "${kw}"` : 'đã tham gia'} bằng nick ${account.identifier}...`);

  return withSessionContext(account, sessionVault, { headless }, async ({ context, page }) => {
    await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 35000 });
    await humanDelay(2500, 4000);

    const cookies = await context.cookies();
    if (!cookies.some((c) => c.name === 'c_user' && c.value)) {
      throw new Error(`Nick ${account.identifier} chưa đăng nhập Facebook.`);
    }

    await humanScroll(page, 3);
    const found = await page.evaluate((limit) => {
      const seen = new Set();
      const results = [];
      const links = Array.from(document.querySelectorAll('a[href*="/groups/"]'));
      for (const a of links) {
        const href = (a.href || '').split('?')[0].replace(/\/+$/, '');
        if (!/facebook\.com\/groups\/[^/]+$/i.test(href)) continue;
        if (/\/(feed|discover|joins|notifications|create)$/i.test(href)) continue;
        const name = (a.innerText || '').trim().split('\n')[0];
        if (!name || name.length < 3 || seen.has(href)) continue;
        seen.add(href);
        results.push({ url: href, name: name.slice(0, 120) });
        if (results.length >= limit) break;
      }
      return results;
    }, maxGroups);

    const enriched = found.map((g) => ({ ...g, keyword: kw, joined: !kw }));
    groupStore.upsertMany(enriched);
    log(`[Nhóm FB] Đã quét và lưu ${enriched.length} nhóm.`);
    return { success: true, found: enriched };
  });
}

async function joinGroups(account, sessionVault, groupStore, { groupUrls = [], delaySec = 10, headless = true }, log = console.log, isCancelled = () => false) {
  const urls = (Array.isArray(groupUrls) ? groupUrls : []).map((u) => String(u).trim()).filter(Boolean);
  if (urls.length === 0) throw new Error('Chưa chọn nhóm nào để tham gia.');

  log(`[Nhóm FB] Nick ${account.identifier} bắt đầu tham gia ${urls.length} nhóm (chạy ngầm)...`);
  return withSessionContext(account, sessionVault, { headless }, async ({ page }) => {
    let joinedCount = 0;
    for (let i = 0; i < urls.length; i++) {
      if (isCancelled()) break;
      const url = urls[i];
      log(`[Nhóm FB] (${i + 1}/${urls.length}) Truy cập: ${url}`);
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 35000 }).catch(() => {});
      await humanDelay(2000, 3500);

      const joinBtn = page.locator('div[role="button"]:has-text("Tham gia nhóm"), div[role="button"]:has-text("Join group")').first();
      if (await joinBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
        await joinBtn.click({ force: true }).catch(() => {});
        joinedCount++;
        groupStore.upsertMany([{ url, joined: true }]);
        log(`[Nhóm FB] Đã bấm Tham gia: ${url}`);
      } else {
        log(`[Nhóm FB] Đã là thành viên hoặc cần duyệt câu hỏi: ${url}`);
      }

      if (i < urls.length - 1 && !isCancelled()) {
        await sleep(Math.max(3, delaySec) * 1000);
      }
    }
    return { success: true, joinedCount };
  });
}

async function postToGroups(account, sessionVault, { groupUrls = [], content = '', imagePaths = [], delaySec = 15, headless = true }, log = console.log, isCancelled = () => false) {
  const urls = (Array.isArray(groupUrls) ? groupUrls : []).map((u) => String(u).trim()).filter(Boolean);
  if (urls.length === 0) throw new Error('Chưa chọn hội nhóm nào để đăng bài.');
  if (!String(content || '').trim()) throw new Error('Nội dung bài đăng không được để trống.');

  const validImages = (Array.isArray(imagePaths) ? imagePaths : []).filter((p) => p && fs.existsSync(p));
  log(`[Đăng Nhóm FB] Nick ${account.identifier} chuẩn bị đăng vào ${urls.length} nhóm...`);

  return withSessionContext(account, sessionVault, { headless }, async ({ page }) => {
    let postedCount = 0;
    for (let i = 0; i < urls.length; i++) {
      if (isCancelled()) break;
      const url = urls[i];
      log(`[Đăng Nhóm FB] (${i + 1}/${urls.length}) Mở nhóm: ${url}`);
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 35000 });
      await humanDelay(2500, 4000);

      const openComposerSelectors = [
        'div[role="button"]:has-text("Bạn viết gì đi")',
        'div[role="button"]:has-text("Write something")',
        'span:has-text("Bạn viết gì đi")',
        'span:has-text("Write something")'
      ];
      let opened = false;
      for (const sel of openComposerSelectors) {
        const btn = page.locator(sel).first();
        if (await btn.isVisible({ timeout: 2500 }).catch(() => false)) {
          await btn.click({ force: true });
          opened = true;
          break;
        }
      }
      if (!opened) {
        log(`[Đăng Nhóm FB] Bỏ qua nhóm (không mở được khung đăng): ${url}`);
        continue;
      }

      await humanDelay(1800, 2800);
      const box = page.locator('div[role="dialog"] div[contenteditable="true"]').first();
      await box.waitFor({ timeout: 8000 });
      await box.click({ force: true });
      await page.keyboard.insertText(String(content));
      await humanDelay(1000, 1800);

      if (validImages.length > 0) {
        const fileInput = page.locator('div[role="dialog"] input[type="file"]').first();
        if ((await fileInput.count().catch(() => 0)) > 0) {
          await fileInput.setInputFiles(validImages);
          await sleep(3500);
        }
      }

      const submitBtn = page.locator('div[role="dialog"] div[aria-label="Đăng"], div[role="dialog"] div[aria-label="Post"]').first();
      await submitBtn.click({ force: true });
      await sleep(5000);
      postedCount++;
      log(`[Đăng Nhóm FB] Đã gửi bài vào nhóm: ${url}`);

      if (i < urls.length - 1 && !isCancelled()) {
        await sleep(Math.max(5, delaySec) * 1000);
      }
    }

    sessionVault.updateAccount(account.id, {
      lastActive: new Date().toISOString(),
      lastLog: `Đã đăng ${postedCount}/${urls.length} hội nhóm`
    });
    return { success: true, postedCount };
  });
}

async function postToProfileOrStory(account, sessionVault, { mode = 'profile', content = '', imagePaths = [], headless = true }, log = console.log) {
  const validImages = (Array.isArray(imagePaths) ? imagePaths : []).filter((p) => p && fs.existsSync(p));
  log(`[FB ${mode === 'story' ? 'Story' : 'Tường cá nhân'}] Đang chạy ngầm cho nick ${account.identifier}...`);

  return withSessionContext(account, sessionVault, { headless }, async ({ page }) => {
    if (mode === 'story') {
      if (validImages.length === 0) throw new Error('Đăng Story cần chọn ít nhất 1 ảnh.');
      await page.goto('https://www.facebook.com/stories/create', { waitUntil: 'domcontentloaded', timeout: 35000 });
      await humanDelay(2500, 4000);
      const fileInput = page.locator('input[type="file"]').first();
      await fileInput.setInputFiles(validImages[0]);
      await sleep(3500);
      const shareBtn = page.locator('div[role="button"]:has-text("Chia sẻ lên tin"), div[role="button"]:has-text("Share to story")').first();
      await shareBtn.click({ force: true });
      await sleep(5000);
      log(`[FB Story] Đã đăng Story lên nick ${account.identifier}!`);
      return { success: true, mode: 'story' };
    }

    await page.goto('https://www.facebook.com/me', { waitUntil: 'domcontentloaded', timeout: 35000 });
    await humanDelay(2500, 4000);
    const openBtn = page.locator('div[role="button"]:has-text("Bạn đang nghĩ gì"), div[role="button"]:has-text("What\'s on your mind")').first();
    await openBtn.click({ force: true });
    await humanDelay(1800, 2600);

    const box = page.locator('div[role="dialog"] div[contenteditable="true"]').first();
    await box.click({ force: true });
    if (content) await page.keyboard.insertText(String(content));
    await humanDelay(1000, 1800);

    if (validImages.length > 0) {
      const fileInput = page.locator('div[role="dialog"] input[type="file"]').first();
      if ((await fileInput.count().catch(() => 0)) > 0) {
        await fileInput.setInputFiles(validImages);
        await sleep(3500);
      }
    }

    const postBtn = page.locator('div[role="dialog"] div[aria-label="Đăng"], div[role="dialog"] div[aria-label="Post"]').first();
    await postBtn.click({ force: true });
    await sleep(5000);
    log(`[FB Tường cá nhân] Đã đăng bài cho nick ${account.identifier}!`);
    return { success: true, mode: 'profile' };
  });
}

module.exports = {
  TopicStore,
  GroupCacheStore,
  scanGroups,
  joinGroups,
  postToGroups,
  postToProfileOrStory
};
