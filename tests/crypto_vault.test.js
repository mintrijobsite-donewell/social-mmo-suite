const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  encryptJson,
  decryptJson,
  writeEncryptedFile,
  readEncryptedFile,
  resolveMasterSecret,
  readEncryptedFileWithMigration
} = require('../src/core/cryptoVault');

test('encryptJson and decryptJson round-trip preserves object', () => {
  const payload = { apiKey: 'TEST_SECRET_123456', nested: { count: 50 } };
  const envelope = encryptJson(payload, 'unit-test-secret');
  assert.equal(envelope.alg, 'aes-256-gcm');
  assert.ok(!JSON.stringify(envelope).includes('TEST_SECRET_123456'));

  const decoded = decryptJson(envelope, 'unit-test-secret');
  assert.deepEqual(decoded, payload);
});

test('decryptJson rejects tampered ciphertext or wrong secret', () => {
  const envelope = encryptJson({ hello: 'world' }, 'secret-a');
  assert.throws(() => decryptJson(envelope, 'secret-b'));

  const tampered = { ...envelope, data: Buffer.from('corrupted').toString('base64') };
  assert.throws(() => decryptJson(tampered, 'secret-a'));
});

test('writeEncryptedFile and readEncryptedFile persist and fallback cleanly', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'torisu-crypto-'));
  try {
    const target = path.join(tmpDir, 'vault.enc');
    assert.deepEqual(readEncryptedFile(target, { empty: true }, 's1'), { empty: true });

    writeEncryptedFile(target, { tokens: ['abc', 'xyz'] }, 's1');
    const rawOnDisk = fs.readFileSync(target, 'utf8');
    assert.ok(!rawOnDisk.includes('abc'));
    assert.deepEqual(readEncryptedFile(target, {}, 's1'), { tokens: ['abc', 'xyz'] });
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('resolveMasterSecret uses DPAPI adapter and readEncryptedFileWithMigration upgrades legacy files', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'torisu-dpapi-'));
  try {
    const mockDpapi = {
      isAvailable: () => true,
      encrypt: (plain) => Buffer.from(`DPAPI:${plain}`, 'utf8').toString('base64'),
      decrypt: (b64) => {
        const s = Buffer.from(b64, 'base64').toString('utf8');
        if (!s.startsWith('DPAPI:')) throw new Error('bad dpapi');
        return s.slice(6);
      }
    };

    const m1 = resolveMasterSecret(tmpDir, mockDpapi);
    assert.equal(m1.mode, 'WINDOWS_DPAPI_AES256');
    assert.ok(m1.secret && m1.secret.length === 64);
    assert.ok(fs.existsSync(path.join(tmpDir, 'vault', 'master.dpapi')));

    const m2 = resolveMasterSecret(tmpDir, mockDpapi);
    assert.equal(m2.secret, m1.secret);

    // Write file with legacy fallback secret (undefined), then migrate to m1.secret
    const filePath = path.join(tmpDir, 'vault', 'legacy.enc');
    writeEncryptedFile(filePath, { hello: 'migrated' }, undefined);
    const loaded = readEncryptedFileWithMigration(filePath, null, m1.secret, undefined);
    assert.deepEqual(loaded, { hello: 'migrated' });

    // Must now decrypt directly with m1.secret
    assert.deepEqual(readEncryptedFile(filePath, null, m1.secret), { hello: 'migrated' });
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
