const crypto = require('crypto');
const https = require('https');
const http = require('http');
const path = require('path');
const { ensureDataDirs } = require('./paths');
const { writeEncryptedFile, readEncryptedFileWithMigration } = require('./cryptoVault');

const MAX_VAULT_ATTEMPTS = 5;
const LOCKOUT_DURATION_MS = 5 * 60 * 1000;
const REVEAL_AUTO_HIDE_SECONDS = 20;

function maskSecret(str) {
  const s = String(str || '').trim();
  if (!s) return '';
  if (s.length <= 8) return '••••••••';
  return `${s.slice(0, 4)}••••••••${s.slice(-4)}`;
}

function requestJson(targetUrl, { method = 'GET', headers = {}, body = null, timeoutMs = 12000 } = {}) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(targetUrl);
    const transport = parsed.protocol === 'http:' ? http : https;
    const req = transport.request(parsed, { method, headers, timeout: timeoutMs }, (res) => {
      let raw = '';
      res.on('data', (chunk) => { raw += chunk; });
      res.on('end', () => {
        let data = {};
        try {
          data = raw ? JSON.parse(raw) : {};
        } catch {
          data = { raw };
        }
        resolve({ status: res.statusCode || 0, data, raw });
      });
    });
    req.on('timeout', () => {
      req.destroy(new Error('Hết thời gian kết nối (timeout).'));
    });
    req.on('error', reject);
    if (body !== null && body !== undefined) {
      req.write(body);
    }
    req.end();
  });
}

function normalizeYoutubeClient(rawInput) {
  let obj = rawInput;
  if (typeof rawInput === 'string') {
    obj = JSON.parse(rawInput.trim());
  }
  if (!obj || typeof obj !== 'object') {
    throw new Error('Dữ liệu YouTube OAuth JSON không hợp lệ.');
  }
  const block = obj.installed || obj.web || obj;
  const clientId = String(block.client_id || block.clientId || '').trim();
  const clientSecret = String(block.client_secret || block.clientSecret || '').trim();
  if (!clientId || !clientSecret) {
    throw new Error('Thiếu client_id hoặc client_secret trong JSON YouTube OAuth.');
  }
  return {
    client_id: clientId,
    client_secret: clientSecret,
    redirect_uris: Array.isArray(block.redirect_uris) ? block.redirect_uris : []
  };
}

class SecretsStore {
  constructor(dataDir, options = {}) {
    this.dirs = ensureDataDirs(dataDir);
    this.filePath = path.join(this.dirs.vault, 'secrets.enc');
    this.cryptoSecret = options.cryptoSecret || undefined;
    this.encryptionMode = options.encryptionMode || (this.cryptoSecret ? 'WINDOWS_DPAPI_AES256' : 'LOCAL_AES256_FALLBACK');
    this.nowFn = typeof options.nowFn === 'function' ? options.nowFn : () => Date.now();
    this.state = this._load();
  }

  _defaultState() {
    return {
      geminiKeys: [],
      geminiModel: 'gemini-2.5-flash-lite',
      metaPageId: '',
      metaPageName: '',
      metaAccessToken: '',
      metaPages: [],
      googleSheetsWebhook: '',
      youtubeClient: null,
      youtubeTokens: null,
      vaultAuth: {
        enabled: false,
        salt: '',
        hash: '',
        failedAttempts: 0,
        lockedUntil: 0
      },
      settings: {
        headless: true,
        concurrency: 1
      },
      updatedAt: ''
    };
  }

  _load() {
    try {
      const data = readEncryptedFileWithMigration(this.filePath, null, this.cryptoSecret);
      if (!data) return this._defaultState();
      const merged = {
        ...this._defaultState(),
        ...data,
        vaultAuth: { ...this._defaultState().vaultAuth, ...(data.vaultAuth || {}) },
        settings: { ...this._defaultState().settings, ...(data.settings || {}) }
      };
      if (!Array.isArray(merged.metaPages)) merged.metaPages = [];
      if (merged.metaPages.length === 0 && merged.metaPageId && merged.metaAccessToken) {
        merged.metaPages = [{
          pageId: String(merged.metaPageId),
          pageName: String(merged.metaPageName || ''),
          accessToken: String(merged.metaAccessToken)
        }];
      }
      return merged;
    } catch {
      return this._defaultState();
    }
  }

  _save() {
    this.state.updatedAt = new Date().toISOString();
    writeEncryptedFile(this.filePath, this.state, this.cryptoSecret);
  }

  getRawSecrets() {
    const pages = Array.isArray(this.state.metaPages) ? this.state.metaPages : [];
    const primary = pages[0] || (this.state.metaPageId && this.state.metaAccessToken
      ? { pageId: this.state.metaPageId, pageName: this.state.metaPageName || '', accessToken: this.state.metaAccessToken }
      : null);

    return {
      geminiKeys: [...(this.state.geminiKeys || [])],
      geminiModel: this.state.geminiModel || 'gemini-2.5-flash-lite',
      metaPageId: primary ? primary.pageId : '',
      metaPageName: primary ? (primary.pageName || '') : '',
      metaAccessToken: primary ? primary.accessToken : '',
      metaPages: pages.map((p) => ({ ...p })),
      googleSheetsWebhook: this.state.googleSheetsWebhook || '',
      youtubeClient: this.state.youtubeClient ? { ...this.state.youtubeClient } : null,
      youtubeTokens: this.state.youtubeTokens ? { ...this.state.youtubeTokens } : null,
      settings: { ...(this.state.settings || { headless: true, concurrency: 1 }) }
    };
  }

  getPublicSummary() {
    const keys = Array.isArray(this.state.geminiKeys) ? this.state.geminiKeys : [];
    const ytClient = this.state.youtubeClient;
    const ytTokens = this.state.youtubeTokens;
    const va = this.state.vaultAuth || {};
    const now = this.nowFn();

    const pages = Array.isArray(this.state.metaPages) ? this.state.metaPages : [];
    const primary = pages[0] || (this.state.metaPageId && this.state.metaAccessToken
      ? { pageId: this.state.metaPageId, pageName: this.state.metaPageName || '', accessToken: this.state.metaAccessToken }
      : null);

    return {
      gemini: {
        configured: keys.length > 0,
        count: keys.length,
        model: this.state.geminiModel || 'gemini-2.5-flash-lite',
        previews: keys.map(maskSecret)
      },
      meta: {
        configured: Boolean(primary && primary.pageId && primary.accessToken),
        pageId: primary ? primary.pageId : '',
        pageName: primary ? (primary.pageName || '') : '',
        tokenPreview: primary ? maskSecret(primary.accessToken) : '',
        pages: pages.map((p) => ({
          pageId: p.pageId,
          pageName: p.pageName || '',
          tokenPreview: maskSecret(p.accessToken)
        }))
      },
      youtube: {
        hasClient: Boolean(ytClient && ytClient.client_id && ytClient.client_secret),
        connected: Boolean(ytClient && ytTokens && (ytTokens.refresh_token || ytTokens.access_token)),
        clientIdPreview: ytClient && ytClient.client_id ? maskSecret(ytClient.client_id) : '',
        channelTitle: (ytTokens && ytTokens.channelTitle) || '',
        channelId: (ytTokens && ytTokens.channelId) || ''
      },
      sheets: {
        configured: Boolean(this.state.googleSheetsWebhook),
        webhookPreview: this.state.googleSheetsWebhook ? maskSecret(this.state.googleSheetsWebhook) : ''
      },
      security: {
        encryptionMode: this.encryptionMode,
        vaultPasswordEnabled: Boolean(va.enabled),
        lockedUntil: va.lockedUntil > now ? va.lockedUntil : 0,
        autoHideSeconds: REVEAL_AUTO_HIDE_SECONDS
      },
      settings: { ...(this.state.settings || { headless: true, concurrency: 1 }) },
      updatedAt: this.state.updatedAt || ''
    };
  }

  saveGeminiKeys({ keys, model } = {}) {
    if (Array.isArray(keys)) {
      const cleaned = [];
      const seen = new Set();
      for (const k of keys) {
        const val = String(k || '').trim();
        if (val && !seen.has(val)) {
          seen.add(val);
          cleaned.push(val);
        }
      }
      this.state.geminiKeys = cleaned;
    }
    if (model && String(model).trim()) {
      this.state.geminiModel = String(model).trim();
    }
    this._save();
    return this.getPublicSummary();
  }

  addGeminiKey(key, model) {
    const val = String(key || '').trim();
    if (!val) throw new Error('Vui lòng nhập Gemini API Key.');
    if (!Array.isArray(this.state.geminiKeys)) this.state.geminiKeys = [];
    if (!this.state.geminiKeys.includes(val)) {
      this.state.geminiKeys.push(val);
    }
    if (model && String(model).trim()) {
      this.state.geminiModel = String(model).trim();
    }
    this._save();
    return this.getPublicSummary();
  }

  removeGeminiKey(index) {
    const idx = parseInt(index, 10);
    if (!Array.isArray(this.state.geminiKeys) || Number.isNaN(idx) || idx < 0 || idx >= this.state.geminiKeys.length) {
      throw new Error('Vị trí Gemini Key không hợp lệ.');
    }
    this.state.geminiKeys.splice(idx, 1);
    this._save();
    return this.getPublicSummary();
  }

  _syncLegacyMetaFields() {
    const first = Array.isArray(this.state.metaPages) && this.state.metaPages[0] ? this.state.metaPages[0] : null;
    this.state.metaPageId = first ? first.pageId : '';
    this.state.metaPageName = first ? (first.pageName || '') : '';
    this.state.metaAccessToken = first ? first.accessToken : '';
  }

  getMetaPage(pageId = '') {
    const pages = Array.isArray(this.state.metaPages) ? this.state.metaPages : [];
    const cleanId = String(pageId || '').trim();
    if (cleanId) {
      return pages.find((p) => p.pageId === cleanId) || null;
    }
    if (pages.length > 0) return pages[0];
    if (this.state.metaPageId && this.state.metaAccessToken) {
      return {
        pageId: this.state.metaPageId,
        pageName: this.state.metaPageName || '',
        accessToken: this.state.metaAccessToken
      };
    }
    return null;
  }

  saveMetaConfig({ pageId, pageName, accessToken } = {}) {
    const pid = String(pageId || '').trim();
    const token = String(accessToken || '').trim();
    if (!pid || !token) {
      throw new Error('Cần nhập đầy đủ Page ID và Page Access Token.');
    }
    if (!Array.isArray(this.state.metaPages)) this.state.metaPages = [];
    const idx = this.state.metaPages.findIndex((p) => p.pageId === pid);
    const cleanName = String(pageName || '').trim();
    if (idx >= 0) {
      this.state.metaPages[idx] = {
        pageId: pid,
        pageName: cleanName || this.state.metaPages[idx].pageName || '',
        accessToken: token
      };
    } else {
      this.state.metaPages.push({ pageId: pid, pageName: cleanName, accessToken: token });
    }
    this._syncLegacyMetaFields();
    this._save();
    return this.getPublicSummary();
  }

  removeMetaPage(pageId) {
    const pid = String(pageId || '').trim();
    if (!Array.isArray(this.state.metaPages)) this.state.metaPages = [];
    const before = this.state.metaPages.length;
    this.state.metaPages = this.state.metaPages.filter((p) => p.pageId !== pid);
    if (this.state.metaPages.length === before) {
      throw new Error('Không tìm thấy Fanpage cần xóa.');
    }
    this._syncLegacyMetaFields();
    this._save();
    return this.getPublicSummary();
  }

  clearMetaConfig() {
    this.state.metaPages = [];
    this._syncLegacyMetaFields();
    this._save();
    return this.getPublicSummary();
  }

  saveSheetsWebhook(url) {
    const val = String(url || '').trim();
    if (val && !/^https:\/\/.+/i.test(val)) {
      throw new Error('Webhook Google Sheets phải bắt đầu bằng https://');
    }
    this.state.googleSheetsWebhook = val;
    this._save();
    return this.getPublicSummary();
  }

  saveYoutubeClient(rawInput) {
    this.state.youtubeClient = normalizeYoutubeClient(rawInput);
    this._save();
    return this.getPublicSummary();
  }

  saveYoutubeTokens(tokens) {
    this.state.youtubeTokens = tokens || null;
    this._save();
    return this.getPublicSummary();
  }

  clearYoutube() {
    this.state.youtubeClient = null;
    this.state.youtubeTokens = null;
    this._save();
    return this.getPublicSummary();
  }

  clearSheetsWebhook() {
    this.state.googleSheetsWebhook = '';
    this._save();
    return this.getPublicSummary();
  }

  clearAllSecrets() {
    this.state.geminiKeys = [];
    this.state.metaPages = [];
    this._syncLegacyMetaFields();
    this.state.googleSheetsWebhook = '';
    this.state.youtubeClient = null;
    this.state.youtubeTokens = null;
    this._save();
    return this.getPublicSummary();
  }

  _hashVaultPassword(password, saltB64) {
    return crypto.scryptSync(String(password), Buffer.from(saltB64, 'base64'), 32).toString('base64');
  }

  _verifyVaultPassword(password) {
    const va = this.state.vaultAuth;
    if (!va || !va.enabled || !va.hash || !va.salt) {
      const err = new Error('Chưa đặt Mật khẩu két. Hãy thiết lập Mật khẩu két trước.');
      err.statusCode = 400;
      throw err;
    }

    const now = this.nowFn();
    if (va.lockedUntil && va.lockedUntil > now) {
      const remainSec = Math.ceil((va.lockedUntil - now) / 1000);
      const err = new Error(`Nhập sai quá ${MAX_VAULT_ATTEMPTS} lần. Két tạm khóa thêm ${remainSec} giây.`);
      err.statusCode = 429;
      err.code = 'VAULT_LOCKED';
      err.remainSec = remainSec;
      throw err;
    }

    if (va.lockedUntil && va.lockedUntil <= now) {
      va.lockedUntil = 0;
    }

    const candidateHash = this._hashVaultPassword(password || '', va.salt);
    const a = Buffer.from(candidateHash, 'base64');
    const b = Buffer.from(va.hash, 'base64');
    const matched = a.length === b.length && crypto.timingSafeEqual(a, b);

    if (!matched) {
      va.failedAttempts = (va.failedAttempts || 0) + 1;
      if (va.failedAttempts >= MAX_VAULT_ATTEMPTS) {
        va.lockedUntil = now + LOCKOUT_DURATION_MS;
        va.failedAttempts = 0;
        this._save();
        const err = new Error(`Nhập sai quá ${MAX_VAULT_ATTEMPTS} lần. Két tạm khóa 5 phút để chống dò mật khẩu.`);
        err.statusCode = 429;
        err.code = 'VAULT_LOCKED';
        err.remainSec = Math.ceil(LOCKOUT_DURATION_MS / 1000);
        throw err;
      }
      const remaining = MAX_VAULT_ATTEMPTS - va.failedAttempts;
      this._save();
      const err = new Error(`Sai mật khẩu két (còn ${remaining} lần thử).`);
      err.statusCode = 401;
      err.code = 'INVALID_PASSWORD';
      err.remainingAttempts = remaining;
      throw err;
    }

    va.failedAttempts = 0;
    va.lockedUntil = 0;
    this._save();
    return true;
  }

  setVaultPassword({ newPassword, currentPassword } = {}) {
    const cleanNew = String(newPassword || '');
    if (cleanNew.length < 6) {
      const err = new Error('Mật khẩu két phải có ít nhất 6 ký tự.');
      err.statusCode = 400;
      throw err;
    }
    if (this.state.vaultAuth && this.state.vaultAuth.enabled) {
      this._verifyVaultPassword(currentPassword);
    }
    const salt = crypto.randomBytes(16).toString('base64');
    const hash = this._hashVaultPassword(cleanNew, salt);
    this.state.vaultAuth = {
      enabled: true,
      salt,
      hash,
      failedAttempts: 0,
      lockedUntil: 0
    };
    this._save();
    return this.getPublicSummary();
  }

  disableVaultPassword({ currentPassword } = {}) {
    this._verifyVaultPassword(currentPassword);
    this.state.vaultAuth = {
      enabled: false,
      salt: '',
      hash: '',
      failedAttempts: 0,
      lockedUntil: 0
    };
    this._save();
    return this.getPublicSummary();
  }

  revealSecret({ password, provider, index = 0 } = {}) {
    this._verifyVaultPassword(password);

    let value = '';
    let label = '';

    if (provider === 'gemini') {
      const idx = parseInt(index, 10);
      const keys = this.state.geminiKeys || [];
      if (Number.isNaN(idx) || idx < 0 || idx >= keys.length) {
        const err = new Error('Không tìm thấy Gemini API Key cần xem.');
        err.statusCode = 404;
        throw err;
      }
      value = keys[idx];
      label = `Gemini API Key #${idx + 1}`;
    } else if (provider === 'meta') {
      const pages = Array.isArray(this.state.metaPages) ? this.state.metaPages : [];
      const idx = parseInt(index, 10);
      const targetPage = (!Number.isNaN(idx) && pages[idx]) ? pages[idx] : this.getMetaPage();
      if (!targetPage || !targetPage.accessToken) {
        const err = new Error('Chưa lưu Meta Access Token.');
        err.statusCode = 404;
        throw err;
      }
      value = targetPage.accessToken;
      label = `Meta Page Token (${targetPage.pageName || targetPage.pageId})`;
    } else if (provider === 'youtube') {
      if (!this.state.youtubeClient) {
        const err = new Error('Chưa lưu YouTube OAuth JSON.');
        err.statusCode = 404;
        throw err;
      }
      value = JSON.stringify(this.state.youtubeClient, null, 2);
      label = 'YouTube OAuth Client JSON';
    } else if (provider === 'sheets') {
      if (!this.state.googleSheetsWebhook) {
        const err = new Error('Chưa lưu Google Sheets Webhook.');
        err.statusCode = 404;
        throw err;
      }
      value = this.state.googleSheetsWebhook;
      label = 'Google Sheets Webhook URL';
    } else {
      const err = new Error('Nhà cung cấp API không hợp lệ.');
      err.statusCode = 400;
      throw err;
    }

    return {
      value,
      label,
      autoHideSeconds: REVEAL_AUTO_HIDE_SECONDS
    };
  }

  updateSettings(partial = {}) {
    this.state.settings = {
      ...this.state.settings,
      ...partial
    };
    this._save();
    return this.getPublicSummary();
  }

  async testGeminiConnection() {
    const keys = this.state.geminiKeys || [];
    if (keys.length === 0) {
      return { ok: false, message: 'Chưa lưu Gemini API Key nào.' };
    }
    const model = this.state.geminiModel || 'gemini-2.5-flash-lite';
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}?key=${encodeURIComponent(keys[0])}`;
    const res = await requestJson(url);
    if (res.status >= 200 && res.status < 300) {
      return { ok: true, message: `Kết nối Gemini thành công (${res.data.displayName || model}).` };
    }
    const errMsg = (res.data && res.data.error && res.data.error.message) || `HTTP ${res.status}`;
    return { ok: false, message: `Gemini Key lỗi: ${errMsg}` };
  }

  async testMetaConnection(pageId = '') {
    const page = this.getMetaPage(pageId);
    if (!page || !page.pageId || !page.accessToken) {
      return { ok: false, message: 'Chưa cấu hình Meta Page ID / Access Token.' };
    }
    const url = `https://graph.facebook.com/v21.0/${encodeURIComponent(page.pageId)}?fields=id,name&access_token=${encodeURIComponent(page.accessToken)}`;
    const res = await requestJson(url);
    if (res.status >= 200 && res.status < 300 && res.data && res.data.id) {
      if (res.data.name) {
        page.pageName = res.data.name;
        this._syncLegacyMetaFields();
        this._save();
      }
      return { ok: true, message: `Kết nối Fanpage thành công: ${res.data.name || res.data.id}` };
    }
    const errMsg = (res.data && res.data.error && res.data.error.message) || `HTTP ${res.status}`;
    return { ok: false, message: `Meta API lỗi: ${errMsg}` };
  }

  async testSheetsWebhook() {
    const url = this.state.googleSheetsWebhook;
    if (!url) {
      return { ok: false, message: 'Chưa nhập Google Sheets Webhook URL.' };
    }
    if (!/^https:\/\/script\.google\.com\/macros\/s\/.+/i.test(url)) {
      return { ok: false, message: 'URL chưa đúng định dạng Google Apps Script (https://script.google.com/macros/s/...).' };
    }
    const res = await requestJson(url, { method: 'GET' });
    if (res.status >= 200 && res.status < 400) {
      return { ok: true, message: 'Webhook Google Sheets phản hồi hợp lệ.' };
    }
    return { ok: false, message: `Webhook trả về HTTP ${res.status}` };
  }
}

module.exports = {
  SecretsStore,
  maskSecret,
  normalizeYoutubeClient
};
