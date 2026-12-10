const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

function getDefaultMachineSecret() {
  const cpuModel = (os.cpus()[0] && os.cpus()[0].model) || 'generic-cpu';
  const username = (os.userInfo && os.userInfo().username) || 'user';
  return `social-mmo-suite::${os.hostname()}::${os.platform()}::${os.arch()}::${cpuModel}::${username}`;
}

function deriveMachineKey(saltBuf, customSecret) {
  const secret = customSecret || getDefaultMachineSecret();
  return crypto.scryptSync(secret, saltBuf, 32);
}

function encryptJson(obj, customSecret) {
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = deriveMachineKey(salt, customSecret);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plaintext = Buffer.from(JSON.stringify(obj), 'utf8');
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();

  return {
    v: 1,
    alg: 'aes-256-gcm',
    salt: salt.toString('base64'),
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    data: encrypted.toString('base64')
  };
}

function decryptJson(envelope, customSecret) {
  if (!envelope || envelope.v !== 1 || envelope.alg !== 'aes-256-gcm') {
    throw new Error('Dữ liệu mã hóa không hợp lệ hoặc sai phiên bản.');
  }
  const salt = Buffer.from(envelope.salt, 'base64');
  const iv = Buffer.from(envelope.iv, 'base64');
  const tag = Buffer.from(envelope.tag, 'base64');
  const data = Buffer.from(envelope.data, 'base64');

  const key = deriveMachineKey(salt, customSecret);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([decipher.update(data), decipher.final()]);
  return JSON.parse(decrypted.toString('utf8'));
}

function atomicWriteJson(filePath, obj) {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(obj, null, 2), 'utf8');
  fs.renameSync(tmpPath, filePath);
}

function writeEncryptedFile(filePath, obj, customSecret) {
  const envelope = encryptJson(obj, customSecret);
  atomicWriteJson(filePath, envelope);
}

function readEncryptedFile(filePath, fallback, customSecret) {
  if (!fs.existsSync(filePath)) return fallback;
  const raw = fs.readFileSync(filePath, 'utf8');
  const envelope = JSON.parse(raw);
  return decryptJson(envelope, customSecret);
}

function resolveMasterSecret(dataDir, dpapiAdapter) {
  if (!dpapiAdapter || typeof dpapiAdapter.isAvailable !== 'function' || !dpapiAdapter.isAvailable()) {
    return { secret: undefined, mode: 'LOCAL_AES256_FALLBACK' };
  }
  const vaultDir = path.join(dataDir, 'vault');
  if (!fs.existsSync(vaultDir)) fs.mkdirSync(vaultDir, { recursive: true });
  const masterPath = path.join(vaultDir, 'master.dpapi');
  if (fs.existsSync(masterPath)) {
    const encryptedB64 = fs.readFileSync(masterPath, 'utf8').trim();
    const secret = dpapiAdapter.decrypt(encryptedB64);
    return { secret, mode: 'WINDOWS_DPAPI_AES256' };
  }
  const secret = crypto.randomBytes(32).toString('hex');
  const encryptedB64 = dpapiAdapter.encrypt(secret);
  const tmpPath = `${masterPath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, encryptedB64, 'utf8');
  fs.renameSync(tmpPath, masterPath);
  return { secret, mode: 'WINDOWS_DPAPI_AES256' };
}

function readEncryptedFileWithMigration(filePath, fallback, primarySecret, legacySecret = undefined) {
  if (!fs.existsSync(filePath)) return fallback;
  try {
    return readEncryptedFile(filePath, fallback, primarySecret);
  } catch (primaryErr) {
    if (primarySecret !== legacySecret) {
      const migrated = readEncryptedFile(filePath, fallback, legacySecret);
      writeEncryptedFile(filePath, migrated, primarySecret);
      return migrated;
    }
    throw primaryErr;
  }
}

module.exports = {
  deriveMachineKey,
  encryptJson,
  decryptJson,
  atomicWriteJson,
  writeEncryptedFile,
  readEncryptedFile,
  resolveMasterSecret,
  readEncryptedFileWithMigration
};
