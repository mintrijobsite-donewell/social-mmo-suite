const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { SecretsStore, maskSecret } = require('../src/core/secretsStore');

test('maskSecret hides middle characters cleanly', () => {
  assert.equal(maskSecret(''), '');
  assert.equal(maskSecret('short'), '••••••••');
  assert.equal(maskSecret('AIzaSyDemoKey1234567890ABCD'), 'AIza••••••••ABCD');
});

test('SecretsStore encrypts keys on disk and never exposes raw keys in public summary', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'torisu-sec-'));
  try {
    const store = new SecretsStore(tmpDir, { cryptoSecret: 'test-key' });
    const fakeGemini = 'AIzaSyFakeSecretValueForUnitTest9988';
    const fakeMeta = 'EAABFakeMetaAccessTokenSecretValue7766';
    const fakeWebhook = 'https://script.google.com/macros/s/FAKE_DEPLOY_ID_12345/exec';

    store.addGeminiKey(fakeGemini, 'gemini-2.5-flash-lite');
    store.saveMetaConfig({ pageId: '123456789', pageName: 'Test Page', accessToken: fakeMeta });
    store.saveSheetsWebhook(fakeWebhook);

    // Verify encrypted on disk
    const rawFile = fs.readFileSync(path.join(tmpDir, 'vault', 'secrets.enc'), 'utf8');
    assert.ok(!rawFile.includes(fakeGemini));
    assert.ok(!rawFile.includes(fakeMeta));
    assert.ok(!rawFile.includes('FAKE_DEPLOY_ID_12345'));

    // Verify public summary has only masked previews
    const pub = store.getPublicSummary();
    const pubJson = JSON.stringify(pub);
    assert.ok(!pubJson.includes(fakeGemini));
    assert.ok(!pubJson.includes(fakeMeta));
    assert.ok(!pubJson.includes('FAKE_DEPLOY_ID_12345'));
    assert.equal(pub.gemini.configured, true);
    assert.equal(pub.gemini.count, 1);
    assert.equal(pub.gemini.previews[0], 'AIza••••••••9988');
    assert.equal(pub.meta.configured, true);
    assert.equal(pub.meta.tokenPreview, 'EAAB••••••••7766');
    assert.equal(pub.sheets.configured, true);

    // Reload from disk and verify raw secrets + remove/clear
    const reloaded = new SecretsStore(tmpDir, { cryptoSecret: 'test-key' });
    assert.equal(reloaded.getRawSecrets().geminiKeys[0], fakeGemini);

    reloaded.removeGeminiKey(0);
    assert.equal(reloaded.getPublicSummary().gemini.configured, false);

    reloaded.clearMetaConfig();
    assert.equal(reloaded.getPublicSummary().meta.configured, false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('SecretsStore enforces Vault Password, 5-strike 5-minute lockout, reveal, and delete-all', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'torisu-vaultpass-'));
  let nowMs = 1_700_000_000_000;
  try {
    const store = new SecretsStore(tmpDir, { cryptoSecret: 'test-key', nowFn: () => nowMs });
    store.addGeminiKey('AIzaSyUnitRevealKey11223344', 'gemini-2.5-flash-lite');
    store.saveMetaConfig({ pageId: '98765', pageName: 'Torisu Page', accessToken: 'EAABUnitRevealMetaToken5566' });
    store.saveSheetsWebhook('https://script.google.com/macros/s/UNIT_TEST_HOOK/exec');
    store.saveYoutubeClient({ installed: { client_id: 'yt-cid', client_secret: 'yt-sec' } });

    // Disabled by default: reveal must throw
    assert.throws(() => store.revealSecret({ password: 'anything', provider: 'gemini', index: 0 }), /Chưa đặt Mật khẩu két/);

    // Set vault password
    const summary = store.setVaultPassword({ newPassword: 'TorisuSecret99' });
    assert.equal(summary.security.vaultPasswordEnabled, true);
    assert.equal(summary.security.autoHideSeconds, 20);

    // Public summary must still NEVER contain raw secrets or vault hash
    const summaryStr = JSON.stringify(summary);
    assert.ok(!summaryStr.includes('AIzaSyUnitRevealKey11223344'));
    assert.ok(!summaryStr.includes('TorisuSecret99'));

    // Valid reveal works
    const rev = store.revealSecret({ password: 'TorisuSecret99', provider: 'gemini', index: 0 });
    assert.equal(rev.value, 'AIzaSyUnitRevealKey11223344');
    assert.equal(rev.autoHideSeconds, 20);

    // 5 wrong attempts trigger lockout
    for (let i = 1; i <= 4; i++) {
      assert.throws(() => store.revealSecret({ password: 'wrong', provider: 'meta' }), /Sai mật khẩu két/);
    }
    assert.throws(() => store.revealSecret({ password: 'wrong', provider: 'meta' }), /khóa 5 phút/);

    // Even right password is blocked during lockout (persists across reload)
    const reloaded = new SecretsStore(tmpDir, { cryptoSecret: 'test-key', nowFn: () => nowMs });
    assert.throws(() => reloaded.revealSecret({ password: 'TorisuSecret99', provider: 'meta' }), /tạm khóa/);

    // Advance clock past 5 minutes -> unlocks cleanly
    nowMs += 5 * 60 * 1000 + 1000;
    const revMeta = reloaded.revealSecret({ password: 'TorisuSecret99', provider: 'meta' });
    assert.equal(revMeta.value, 'EAABUnitRevealMetaToken5566');

    // Clear single Sheets webhook, then Clear ALL
    reloaded.clearSheetsWebhook();
    assert.equal(reloaded.getPublicSummary().sheets.configured, false);
    assert.equal(reloaded.getPublicSummary().gemini.configured, true);

    const afterClearAll = reloaded.clearAllSecrets();
    assert.equal(afterClearAll.gemini.configured, false);
    assert.equal(afterClearAll.meta.configured, false);
    assert.equal(afterClearAll.youtube.hasClient, false);
    assert.equal(afterClearAll.sheets.configured, false);
    assert.equal(afterClearAll.security.vaultPasswordEnabled, true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
