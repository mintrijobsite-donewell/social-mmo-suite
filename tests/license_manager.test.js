const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { verifyLicenseKey, LicenseManager } = require('../src/core/licenseManager');

function makeKeypair() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  return {
    pubPem: publicKey.export({ type: 'spki', format: 'pem' }),
    privPem: privateKey.export({ type: 'pkcs8', format: 'pem' })
  };
}

function issueTestKey(privPem, payload) {
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.sign(null, Buffer.from(body, 'utf8'), privPem).toString('base64url');
  return `TORISU-${body}.${sig}`;
}

test('verifyLicenseKey accepts valid HWID-bound and wildcard keys', () => {
  const { pubPem, privPem } = makeKeypair();
  const future = new Date(Date.now() + 86400000).toISOString();

  const boundKey = issueTestKey(privPem, {
    app: 'social-mmo-suite',
    issuedTo: 'Tester',
    plan: 'Pro',
    hwid: 'TRS-1111-2222-3333',
    expiresAt: future
  });
  const r1 = verifyLicenseKey(boundKey, { hwid: 'TRS-1111-2222-3333', publicKeyPem: pubPem });
  assert.equal(r1.valid, true);
  assert.equal(r1.payload.issuedTo, 'Tester');

  const wildKey = issueTestKey(privPem, {
    app: 'social-mmo-suite',
    issuedTo: 'VIP',
    plan: 'Lifetime',
    hwid: '*',
    expiresAt: 'never'
  });
  const r2 = verifyLicenseKey(wildKey, { hwid: 'TRS-AAAA-BBBB-CCCC', publicKeyPem: pubPem });
  assert.equal(r2.valid, true);
});

test('verifyLicenseKey rejects mismatched HWID, expired, tampered, and malformed keys', () => {
  const { pubPem, privPem } = makeKeypair();

  const wrongHwidKey = issueTestKey(privPem, {
    app: 'social-mmo-suite',
    hwid: 'TRS-9999-8888-7777',
    expiresAt: 'never'
  });
  assert.equal(verifyLicenseKey(wrongHwidKey, { hwid: 'TRS-1111-2222-3333', publicKeyPem: pubPem }).valid, false);

  const expiredKey = issueTestKey(privPem, {
    app: 'social-mmo-suite',
    hwid: '*',
    expiresAt: '2020-01-01T00:00:00.000Z'
  });
  assert.equal(verifyLicenseKey(expiredKey, { hwid: 'TRS-1111-2222-3333', publicKeyPem: pubPem }).valid, false);

  const tampered = wrongHwidKey.replace('TORISU-e', 'TORISU-f');
  assert.equal(verifyLicenseKey(tampered, { hwid: 'TRS-9999-8888-7777', publicKeyPem: pubPem }).valid, false);
  assert.equal(verifyLicenseKey('BAD-KEY', { hwid: 'TRS-1111-2222-3333', publicKeyPem: pubPem }).valid, false);
});

test('LicenseManager activates, persists, and deactivates cleanly', () => {
  const { pubPem, privPem } = makeKeypair();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'torisu-lic-'));
  try {
    const mgr = new LicenseManager(tmpDir, { publicKeyPem: pubPem, hwidOverride: 'TRS-1111-2222-3333' });
    assert.equal(mgr.getStatus().valid, false);

    const key = issueTestKey(privPem, {
      app: 'social-mmo-suite',
      issuedTo: 'HR Team',
      plan: 'Team',
      hwid: 'TRS-1111-2222-3333',
      expiresAt: 'never'
    });
    const act = mgr.activate(key);
    assert.equal(act.valid, true);
    assert.equal(act.license.issuedTo, 'HR Team');
    assert.equal(act.license.isLifetime, true);
    assert.equal(act.license.remainingMs, null);
    assert.equal(act.brand, 'Made by Torisu');

    const mgrReload = new LicenseManager(tmpDir, { publicKeyPem: pubPem, hwidOverride: 'TRS-1111-2222-3333' });
    assert.equal(mgrReload.getStatus().valid, true);

    const timedKey = issueTestKey(privPem, {
      app: 'social-mmo-suite',
      issuedTo: 'Timed User',
      plan: 'Pro 7 Ngày',
      hwid: 'TRS-1111-2222-3333',
      expiresAt: new Date(Date.now() + 3 * 86400000 + 3600000).toISOString()
    });
    const timedAct = mgrReload.activate(timedKey);
    assert.equal(timedAct.valid, true);
    assert.equal(timedAct.license.isLifetime, false);
    assert.ok(timedAct.license.remainingMs > 3 * 86400000);
    assert.ok(timedAct.license.remainingDays >= 4);

    mgrReload.deactivate();
    assert.equal(mgrReload.getStatus().valid, false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
