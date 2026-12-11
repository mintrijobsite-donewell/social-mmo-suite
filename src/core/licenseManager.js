const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execSync } = require('child_process');
const { ensureDataDirs } = require('./paths');

let cachedHwid = null;

function readWindowsMachineGuid() {
  if (process.platform !== 'win32') return null;
  try {
    const out = execSync(
      'reg query "HKLM\\SOFTWARE\\Microsoft\\Cryptography" /v MachineGuid',
      { encoding: 'utf8', timeout: 3000, stdio: ['ignore', 'pipe', 'ignore'] }
    );
    const match = out.match(/MachineGuid\s+REG_SZ\s+([a-zA-Z0-9-]+)/i);
    return match ? match[1].trim() : null;
  } catch {
    return null;
  }
}

function getHardwareId() {
  if (cachedHwid) return cachedHwid;
  const machineGuid = readWindowsMachineGuid();
  const cpuModel = (os.cpus()[0] && os.cpus()[0].model) || 'cpu';
  const username = (os.userInfo && os.userInfo().username) || 'user';
  const seed = machineGuid
    ? `win:${machineGuid}`
    : `fallback:${os.hostname()}:${os.platform()}:${os.arch()}:${cpuModel}:${username}`;

  const hex = crypto.createHash('sha256').update(seed).digest('hex').toUpperCase();
  cachedHwid = `TRS-${hex.slice(0, 4)}-${hex.slice(4, 8)}-${hex.slice(8, 12)}`;
  return cachedHwid;
}

function getDefaultPublicKeyPem() {
  const keyPath = path.join(__dirname, 'licensePublicKey.js');
  if (!fs.existsSync(keyPath)) return '';
  // eslint-disable-next-line global-require
  const mod = require('./licensePublicKey');
  return mod.LICENSE_PUBLIC_KEY_PEM || '';
}

function verifyLicenseKey(keyStr, { hwid, publicKeyPem, now = Date.now() } = {}) {
  const pubKey = publicKeyPem || getDefaultPublicKeyPem();
  if (!pubKey) {
    return { valid: false, reason: 'Chưa cấu hình Public Key kiểm tra bản quyền.' };
  }

  const trimmed = String(keyStr || '').trim();
  if (!trimmed.startsWith('TORISU-')) {
    return { valid: false, reason: 'Định dạng License Key không hợp lệ (phải bắt đầu bằng TORISU-).' };
  }

  const body = trimmed.slice('TORISU-'.length);
  const dotIdx = body.indexOf('.');
  if (dotIdx <= 0 || dotIdx === body.length - 1) {
    return { valid: false, reason: 'License Key bị thiếu phần chữ ký xác thực.' };
  }

  const payloadB64Url = body.slice(0, dotIdx);
  const sigB64Url = body.slice(dotIdx + 1);

  let sigBuf;
  try {
    sigBuf = Buffer.from(sigB64Url, 'base64url');
  } catch {
    return { valid: false, reason: 'Chữ ký License Key không hợp lệ.' };
  }

  let signatureValid = false;
  try {
    signatureValid = crypto.verify(null, Buffer.from(payloadB64Url, 'utf8'), pubKey, sigBuf);
  } catch {
    return { valid: false, reason: 'Không thể xác thực chữ ký Ed25519.' };
  }

  if (!signatureValid) {
    return { valid: false, reason: 'Chữ ký bản quyền không hợp lệ hoặc key đã bị chỉnh sửa.' };
  }

  let payload;
  try {
    payload = JSON.parse(Buffer.from(payloadB64Url, 'base64url').toString('utf8'));
  } catch {
    return { valid: false, reason: 'Nội dung License Key bị lỗi.' };
  }

  if (!payload || payload.app !== 'social-mmo-suite') {
    return { valid: false, reason: 'License Key không dành cho Social MMO Suite.' };
  }

  const targetHwid = hwid || getHardwareId();
  if (payload.hwid !== '*' && payload.hwid !== targetHwid) {
    return {
      valid: false,
      reason: `License Key chỉ cấp cho mã máy ${payload.hwid} (máy hiện tại: ${targetHwid}).`
    };
  }

  if (payload.expiresAt && payload.expiresAt !== 'never') {
    const expMs = Date.parse(payload.expiresAt);
    if (!Number.isFinite(expMs) || expMs <= now) {
      return { valid: false, reason: `License Key đã hết hạn (${payload.expiresAt}).` };
    }
  }

  return { valid: true, reason: 'OK', payload };
}

class LicenseManager {
  constructor(dataDir, options = {}) {
    this.dirs = ensureDataDirs(dataDir);
    this.licenseFile = path.join(this.dirs.vault, 'license.dat');
    this.publicKeyPem = options.publicKeyPem || null;
    this.hwidOverride = options.hwidOverride || null;
  }

  getHwid() {
    return this.hwidOverride || getHardwareId();
  }

  getStatus() {
    const hwid = this.getHwid();
    if (!fs.existsSync(this.licenseFile)) {
      return {
        valid: false,
        reason: 'Chưa kích hoạt bản quyền.',
        hwid,
        license: null,
        brand: 'Made by Torisu'
      };
    }

    const storedKey = fs.readFileSync(this.licenseFile, 'utf8').trim();
    const check = verifyLicenseKey(storedKey, {
      hwid,
      publicKeyPem: this.publicKeyPem || undefined
    });

    if (!check.valid) {
      return {
        valid: false,
        reason: check.reason,
        hwid,
        license: null,
        brand: 'Made by Torisu'
      };
    }

    const rawExpires = check.payload.expiresAt || 'never';
    const isLifetime = rawExpires === 'never';
    const remainingMs = isLifetime ? null : Math.max(0, Date.parse(rawExpires) - Date.now());
    const remainingDays = isLifetime ? null : Math.ceil(remainingMs / 86400000);

    return {
      valid: true,
      reason: 'Đã kích hoạt bản quyền hợp lệ',
      hwid,
      license: {
        issuedTo: check.payload.issuedTo || 'Người dùng',
        plan: check.payload.plan || 'Pro',
        hwidScope: check.payload.hwid,
        expiresAt: rawExpires,
        issuedAt: check.payload.issuedAt || '',
        isLifetime,
        remainingMs,
        remainingDays
      },
      brand: 'Made by Torisu'
    };
  }

  activate(keyStr) {
    const hwid = this.getHwid();
    const check = verifyLicenseKey(keyStr, {
      hwid,
      publicKeyPem: this.publicKeyPem || undefined
    });

    if (!check.valid) {
      return {
        valid: false,
        reason: check.reason,
        hwid,
        license: null,
        brand: 'Made by Torisu'
      };
    }

    fs.writeFileSync(this.licenseFile, String(keyStr).trim(), 'utf8');
    return this.getStatus();
  }

  deactivate() {
    if (fs.existsSync(this.licenseFile)) {
      fs.unlinkSync(this.licenseFile);
    }
    return this.getStatus();
  }
}

module.exports = {
  getHardwareId,
  verifyLicenseKey,
  LicenseManager
};
