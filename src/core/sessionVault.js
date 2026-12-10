const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { ensureDataDirs } = require('./paths');
const { writeEncryptedFile, readEncryptedFileWithMigration } = require('./cryptoVault');

const MAX_ACCOUNTS_PER_PLATFORM = 50;

function defaultDomainForPlatform(platform) {
  return platform === 'tiktok' ? '.tiktok.com' : '.facebook.com';
}

function normalizeCookieRecord(raw, platform) {
  const domainFallback = defaultDomainForPlatform(platform);
  let domain = String(raw.domain || domainFallback).trim();
  if (!domain.startsWith('.') && !domain.includes('://')) {
    domain = `.${domain}`;
  }
  const sameSiteRaw = String(raw.sameSite || '').toLowerCase();
  let sameSite = 'Lax';
  if (sameSiteRaw === 'none' || sameSiteRaw === 'no_restriction') sameSite = 'None';
  else if (sameSiteRaw === 'strict') sameSite = 'Strict';

  let expires = -1;
  const exp = raw.expires !== undefined ? raw.expires : raw.expirationDate;
  if (typeof exp === 'number' && Number.isFinite(exp) && exp > 0) {
    expires = exp;
  }

  return {
    name: String(raw.name || '').trim(),
    value: String(raw.value !== undefined ? raw.value : ''),
    domain,
    path: String(raw.path || '/'),
    expires,
    httpOnly: Boolean(raw.httpOnly),
    secure: raw.secure !== undefined ? Boolean(raw.secure) : sameSite === 'None',
    sameSite
  };
}

function parseCookieInput(platform, rawInput) {
  if (!rawInput) throw new Error('Dữ liệu Cookie trống.');
  const trimmed = typeof rawInput === 'string' ? rawInput.trim() : '';

  if (typeof rawInput === 'object' && !Array.isArray(rawInput) && Array.isArray(rawInput.cookies)) {
    return {
      cookies: rawInput.cookies.map((c) => normalizeCookieRecord(c, platform)).filter((c) => c.name),
      origins: Array.isArray(rawInput.origins) ? rawInput.origins : []
    };
  }

  if (Array.isArray(rawInput)) {
    return {
      cookies: rawInput.map((c) => normalizeCookieRecord(c, platform)).filter((c) => c.name),
      origins: []
    };
  }

  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    const parsed = JSON.parse(trimmed);
    return parseCookieInput(platform, parsed);
  }

  // Raw cookie string: "c_user=123; xs=abc; fr=xyz"
  const pairs = trimmed.split(';').map((p) => p.trim()).filter(Boolean);
  const cookies = [];
  for (const pair of pairs) {
    const eqIdx = pair.indexOf('=');
    if (eqIdx <= 0) continue;
    const name = pair.slice(0, eqIdx).trim();
    const value = pair.slice(eqIdx + 1).trim();
    if (!name) continue;
    cookies.push(normalizeCookieRecord({ name, value, secure: true, sameSite: 'None' }, platform));
  }
  if (cookies.length === 0) {
    throw new Error('Không phân tích được Cookie nào hợp lệ.');
  }
  return { cookies, origins: [] };
}

class SessionVault {
  constructor(dataDir, options = {}) {
    this.dirs = ensureDataDirs(dataDir);
    this.accountsFile = path.join(this.dirs.vault, 'accounts.enc');
    this.cryptoSecret = options.cryptoSecret || undefined;
    this.maxPerPlatform = options.maxPerPlatform || MAX_ACCOUNTS_PER_PLATFORM;
    this.accounts = this._loadAccounts();
  }

  _loadAccounts() {
    try {
      const list = readEncryptedFileWithMigration(this.accountsFile, [], this.cryptoSecret);
      return Array.isArray(list) ? list : [];
    } catch {
      return [];
    }
  }

  _saveAccounts() {
    writeEncryptedFile(this.accountsFile, this.accounts, this.cryptoSecret);
  }

  _sessionPath(account) {
    return path.join(this.dirs.sessions, `${account.platform}_${account.id}.enc`);
  }

  toPublicAccount(acc) {
    if (!acc) return null;
    return {
      id: acc.id,
      platform: acc.platform,
      identifier: acc.identifier,
      displayName: acc.displayName || acc.identifier,
      hasPassword: Boolean(acc.password),
      has2FA: Boolean(acc.twoFaSecret),
      email: acc.email || '',
      proxy: acc.proxy || '',
      tags: Array.isArray(acc.tags) ? acc.tags : [],
      status: acc.status || 'NEW',
      hasSession: Boolean(acc.hasSession),
      sessionSizeBytes: acc.sessionSizeBytes || 0,
      lastActive: acc.lastActive || null,
      lastLog: acc.lastLog || '',
      notes: acc.notes || '',
      createdAt: acc.createdAt,
      updatedAt: acc.updatedAt
    };
  }

  list(platform = null) {
    const filtered = platform ? this.accounts.filter((a) => a.platform === platform) : this.accounts;
    return filtered.map((a) => this.toPublicAccount(a));
  }

  getRawById(id) {
    return this.accounts.find((a) => a.id === id) || null;
  }

  getPublicById(id) {
    return this.toPublicAccount(this.getRawById(id));
  }

  countByPlatform(platform) {
    return this.accounts.filter((a) => a.platform === platform).length;
  }

  addSingleAccount(platform, data = {}) {
    if (platform !== 'facebook' && platform !== 'tiktok') {
      throw new Error('Platform phải là facebook hoặc tiktok.');
    }
    const rawId = String(data.identifier || data.uid || data.username || '').trim();
    const identifier = platform === 'tiktok' ? rawId.replace(/^@/, '') : rawId;
    if (!identifier) {
      throw new Error('Vui lòng nhập UID/Email hoặc Username tài khoản.');
    }

    const existing = this.accounts.find(
      (a) => a.platform === platform && a.identifier.toLowerCase() === identifier.toLowerCase()
    );
    if (existing) {
      return this.updateAccount(existing.id, {
        displayName: data.displayName || existing.displayName,
        password: data.password || existing.password,
        twoFaSecret: data.twoFaSecret !== undefined ? data.twoFaSecret : existing.twoFaSecret,
        email: data.email !== undefined ? data.email : existing.email,
        proxy: data.proxy !== undefined ? data.proxy : existing.proxy,
        tags: data.tags || existing.tags,
        notes: data.notes !== undefined ? data.notes : existing.notes
      });
    }

    if (this.countByPlatform(platform) >= this.maxPerPlatform) {
      throw new Error(`Đã đạt giới hạn tối đa ${this.maxPerPlatform} tài khoản ${platform}.`);
    }

    const prefix = platform === 'tiktok' ? 'tt' : 'fb';
    const now = new Date().toISOString();
    const account = {
      id: `${prefix}_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      platform,
      identifier,
      displayName: data.displayName || identifier,
      password: String(data.password || ''),
      twoFaSecret: String(data.twoFaSecret || '').replace(/\s+/g, ''),
      email: String(data.email || ''),
      emailPass: String(data.emailPass || ''),
      proxy: String(data.proxy || ''),
      tags: Array.isArray(data.tags) ? data.tags : [],
      status: 'NEW',
      hasSession: false,
      sessionSizeBytes: 0,
      lastActive: null,
      lastLog: 'Chưa kiểm tra phiên',
      notes: String(data.notes || ''),
      createdAt: now,
      updatedAt: now
    };

    this.accounts.push(account);
    this._saveAccounts();
    return this.toPublicAccount(account);
  }

  importBulkText(platform, text) {
    const lines = String(text || '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0 && !l.startsWith('#'));

    let addedCount = 0;
    let updatedCount = 0;
    let skippedCapCount = 0;

    for (const line of lines) {
      const parts = line.split(/[|,\t]/).map((p) => p.trim());
      if (parts.length < 1 || !parts[0]) continue;

      const rawId = parts[0];
      const identifier = platform === 'tiktok' ? rawId.replace(/^@/, '') : rawId;
      const password = parts[1] || '';
      let twoFaSecret = '';
      let email = '';
      let emailPass = '';
      let proxy = '';

      for (let i = 2; i < parts.length; i++) {
        const val = parts[i];
        if (!val) continue;
        const cleanVal = val.replace(/\s+/g, '');
        if (platform === 'facebook' && /^[A-Z2-7]{16,64}$/i.test(cleanVal) && !twoFaSecret && !val.includes('@')) {
          twoFaSecret = cleanVal;
        } else if (val.includes('@') && !email) {
          email = val;
        } else if (email && !emailPass && !val.includes(':') && !val.includes('.')) {
          emailPass = val;
        } else if (val.includes(':') && (val.includes('.') || val.includes('http'))) {
          proxy = val;
        }
      }

      const existing = this.accounts.find(
        (a) => a.platform === platform && a.identifier.toLowerCase() === identifier.toLowerCase()
      );
      if (existing) {
        this.updateAccount(existing.id, {
          password: password || existing.password,
          twoFaSecret: twoFaSecret || existing.twoFaSecret,
          email: email || existing.email,
          emailPass: emailPass || existing.emailPass,
          proxy: proxy || existing.proxy
        });
        updatedCount++;
      } else if (this.countByPlatform(platform) >= this.maxPerPlatform) {
        skippedCapCount++;
      } else {
        this.addSingleAccount(platform, { identifier, password, twoFaSecret, email, emailPass, proxy });
        addedCount++;
      }
    }

    return {
      addedCount,
      updatedCount,
      skippedCapCount,
      limit: this.maxPerPlatform,
      total: this.countByPlatform(platform)
    };
  }

  updateAccount(id, patch = {}) {
    const idx = this.accounts.findIndex((a) => a.id === id);
    if (idx === -1) return null;
    const allowed = ['displayName', 'password', 'twoFaSecret', 'email', 'emailPass', 'proxy', 'tags', 'status', 'lastActive', 'lastLog', 'notes', 'hasSession', 'sessionSizeBytes'];
    for (const key of allowed) {
      if (patch[key] !== undefined) {
        this.accounts[idx][key] = patch[key];
      }
    }
    this.accounts[idx].updatedAt = new Date().toISOString();
    this._saveAccounts();
    return this.toPublicAccount(this.accounts[idx]);
  }

  saveSessionState(accountId, storageState, extraPatch = {}) {
    const acc = this.getRawById(accountId);
    if (!acc) throw new Error('Không tìm thấy tài khoản trong Vault.');
    const state = {
      cookies: Array.isArray(storageState && storageState.cookies) ? storageState.cookies : [],
      origins: Array.isArray(storageState && storageState.origins) ? storageState.origins : []
    };
    const filePath = this._sessionPath(acc);
    writeEncryptedFile(filePath, state, this.cryptoSecret);
    const stat = fs.statSync(filePath);
    return this.updateAccount(accountId, {
      hasSession: state.cookies.length > 0,
      sessionSizeBytes: stat.size,
      lastActive: new Date().toISOString(),
      ...extraPatch
    });
  }

  loadSessionState(accountId) {
    const acc = this.getRawById(accountId);
    if (!acc) return null;
    const filePath = this._sessionPath(acc);
    if (!fs.existsSync(filePath)) return null;
    try {
      return readEncryptedFileWithMigration(filePath, null, this.cryptoSecret);
    } catch {
      return null;
    }
  }

  clearSessionState(accountId) {
    const acc = this.getRawById(accountId);
    if (!acc) return null;
    const filePath = this._sessionPath(acc);
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    return this.updateAccount(accountId, {
      hasSession: false,
      sessionSizeBytes: 0,
      status: 'NEW',
      lastLog: 'Đã xóa phiên đăng nhập'
    });
  }

  importCookiesForAccount(accountId, rawCookieInput) {
    const acc = this.getRawById(accountId);
    if (!acc) throw new Error('Không tìm thấy tài khoản.');
    const storageState = parseCookieInput(acc.platform, rawCookieInput);
    return this.saveSessionState(accountId, storageState, {
      status: 'LIVE',
      lastLog: `Đã nạp ${storageState.cookies.length} cookie vào Session Vault`
    });
  }

  deleteAccount(accountId) {
    const idx = this.accounts.findIndex((a) => a.id === accountId);
    if (idx === -1) return null;
    const [removed] = this.accounts.splice(idx, 1);
    const filePath = this._sessionPath(removed);
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    this._saveAccounts();
    return this.toPublicAccount(removed);
  }

  getStorageStats() {
    const fb = this.accounts.filter((a) => a.platform === 'facebook');
    const tt = this.accounts.filter((a) => a.platform === 'tiktok');
    const totalSessionBytes = this.accounts.reduce((sum, a) => sum + (a.sessionSizeBytes || 0), 0);
    return {
      facebook: {
        count: fb.length,
        max: this.maxPerPlatform,
        live: fb.filter((a) => a.status === 'LIVE').length,
        withSession: fb.filter((a) => a.hasSession).length
      },
      tiktok: {
        count: tt.length,
        max: this.maxPerPlatform,
        live: tt.filter((a) => a.status === 'LIVE').length,
        withSession: tt.filter((a) => a.hasSession).length
      },
      totalSessionBytes,
      totalSessionKB: Math.round((totalSessionBytes / 1024) * 10) / 10
    };
  }
}

module.exports = {
  SessionVault,
  MAX_ACCOUNTS_PER_PLATFORM,
  parseCookieInput
};
