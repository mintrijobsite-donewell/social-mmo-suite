const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { SessionVault, MAX_ACCOUNTS_PER_PLATFORM, parseCookieInput } = require('../src/core/sessionVault');

test('MAX_ACCOUNTS_PER_PLATFORM is 50 and enforced for both Facebook and TikTok', () => {
  assert.equal(MAX_ACCOUNTS_PER_PLATFORM, 50);
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'torisu-sess-'));
  try {
    const vault = new SessionVault(tmpDir, { cryptoSecret: 'sess-secret' });

    const fbLines = Array.from({ length: 55 }, (_, i) => `1000000${i}|pass${i}|JBSWY3DPEHPK3PXP`).join('\n');
    const fbRes = vault.importBulkText('facebook', fbLines);
    assert.equal(fbRes.addedCount, 50);
    assert.equal(fbRes.skippedCapCount, 5);
    assert.equal(vault.countByPlatform('facebook'), 50);

    assert.throws(() => vault.addSingleAccount('facebook', { identifier: '10009999999', password: 'abc' }), /50/);

    const ttLines = Array.from({ length: 52 }, (_, i) => `@user_${i}|pass${i}`).join('\n');
    const ttRes = vault.importBulkText('tiktok', ttLines);
    assert.equal(ttRes.addedCount, 50);
    assert.equal(ttRes.skippedCapCount, 2);
    assert.equal(vault.countByPlatform('tiktok'), 50);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('parseCookieInput handles raw header strings and JSON arrays', () => {
  const fromStr = parseCookieInput('facebook', 'c_user=123456; xs=secretTokenValue');
  assert.equal(fromStr.cookies.length, 2);
  assert.equal(fromStr.cookies[0].domain, '.facebook.com');
  assert.equal(fromStr.cookies[0].name, 'c_user');

  const fromJson = parseCookieInput('tiktok', JSON.stringify([{ name: 'sessionid', value: 'tt_session_val' }]));
  assert.equal(fromJson.cookies.length, 1);
  assert.equal(fromJson.cookies[0].domain, '.tiktok.com');
});

test('SessionVault encrypts cookies on disk and strips raw passwords from public records', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'torisu-vault-'));
  try {
    const vault = new SessionVault(tmpDir, { cryptoSecret: 'sess-secret' });
    const acc = vault.addSingleAccount('facebook', {
      identifier: '1000888777666',
      password: 'MySuperSecretPassword!',
      twoFaSecret: 'JBSWY3DPEHPK3PXP'
    });

    assert.equal(acc.hasPassword, true);
    assert.equal(acc.has2FA, true);
    assert.equal(acc.password, undefined);
    assert.equal(acc.twoFaSecret, undefined);

    const updated = vault.importCookiesForAccount(acc.id, 'c_user=1000888777666; xs=VERY_SECRET_XS_TOKEN');
    assert.equal(updated.hasSession, true);
    assert.equal(updated.status, 'LIVE');
    assert.ok(updated.sessionSizeBytes > 0 && updated.sessionSizeBytes < 10240);

    const encFiles = fs.readdirSync(path.join(tmpDir, 'sessions'));
    assert.equal(encFiles.length, 1);
    const encRaw = fs.readFileSync(path.join(tmpDir, 'sessions', encFiles[0]), 'utf8');
    assert.ok(!encRaw.includes('VERY_SECRET_XS_TOKEN'));

    const loaded = vault.loadSessionState(acc.id);
    assert.equal(loaded.cookies[1].value, 'VERY_SECRET_XS_TOKEN');

    vault.deleteAccount(acc.id);
    assert.equal(fs.readdirSync(path.join(tmpDir, 'sessions')).length, 0);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
