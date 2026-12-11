const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { generateTotp } = require('../src/core/totp');
const { createApp } = require('../src/server/createApp');

function makeKeypair() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  return {
    pubPem: publicKey.export({ type: 'spki', format: 'pem' }),
    privPem: privateKey.export({ type: 'pkcs8', format: 'pem' })
  };
}

function signKey(privPem, hwid = 'TRS-TEST-0001-0002') {
  const payload = {
    app: 'social-mmo-suite',
    issuedTo: 'Integration Tester',
    plan: 'Pro',
    hwid,
    expiresAt: 'never'
  };
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.sign(null, Buffer.from(body, 'utf8'), privPem).toString('base64url');
  return `TORISU-${body}.${sig}`;
}

test('generateTotp matches RFC 6238 SHA-1 test vector', () => {
  // Base32("12345678901234567890") = GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ
  const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
  // RFC 6238 t=59s -> 94287082 (8 digits) -> last 6 digits = 287082
  assert.equal(generateTotp(secret, 30, 59 * 1000, 6), '287082');
});

test('Express app enforces license gate, exposes help, masks API keys, and serves 50-account vault', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'torisu-api-'));
  const { pubPem, privPem } = makeKeypair();
  const instance = createApp({
    dataDir: tmpDir,
    licensePublicKeyPem: pubPem,
    hwidOverride: 'TRS-TEST-0001-0002'
  });

  const info = await instance.startServer(0, '127.0.0.1');
  const baseUrl = info.url;

  try {
    // 1. Unlicensed request is blocked with 403 LICENSE_REQUIRED
    const blocked = await fetch(`${baseUrl}/api/dashboard/summary`);
    assert.equal(blocked.status, 403);
    const blockedBody = await blocked.json();
    assert.equal(blockedBody.code, 'LICENSE_REQUIRED');

    // 2. Help endpoint is available even before activation
    const helpRes = await fetch(`${baseUrl}/api/help`);
    assert.equal(helpRes.status, 200);
    const helpBody = await helpRes.json();
    assert.ok(helpBody.topics.api_gemini);
    assert.ok(helpBody.topics.session_vault);
    assert.ok(helpBody.topics.ai_topics);
    assert.ok(helpBody.topics.ai_content);

    // 3. Activate license
    const validKey = signKey(privPem, 'TRS-TEST-0001-0002');
    const actRes = await fetch(`${baseUrl}/api/license/activate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key: validKey })
    });
    assert.equal(actRes.status, 200);
    const actBody = await actRes.json();
    assert.equal(actBody.valid, true);
    assert.equal(actBody.brand, 'Made by Torisu');

    // 4. Dashboard summary now returns 200 with maxAccounts=50
    const dashRes = await fetch(`${baseUrl}/api/dashboard/summary`);
    assert.equal(dashRes.status, 200);
    const dashBody = await dashRes.json();
    assert.equal(dashBody.maxAccounts, 50);

    // 5. Save Gemini API key -> response only returns masked preview
    const fakeKey = 'AIzaSyIntegrationTestKey99887766';
    const secRes = await fetch(`${baseUrl}/api/settings/gemini`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key: fakeKey, model: 'gemini-2.5-flash-lite' })
    });
    assert.equal(secRes.status, 200);
    const secBody = await secRes.json();
    assert.ok(!JSON.stringify(secBody).includes(fakeKey));
    assert.equal(secBody.secrets.gemini.previews[0], 'AIza••••••••7766');

    // 6. Add account & import cookies
    const addAcc = await fetch(`${baseUrl}/api/accounts/tiktok`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: '@demo_hr_channel' })
    });
    assert.equal(addAcc.status, 200);
    const accData = await addAcc.json();
    assert.equal(accData.account.identifier, 'demo_hr_channel');

    const cookieRes = await fetch(`${baseUrl}/api/accounts/id/${accData.account.id}/cookies`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cookies: 'sessionid=demo_session_cookie_123456' })
    });
    assert.equal(cookieRes.status, 200);
    const cookieBody = await cookieRes.json();
    assert.equal(cookieBody.account.hasSession, true);
    assert.equal(cookieBody.account.status, 'LIVE');
  } finally {
    await instance.stopServer();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Express app enforces Layer-2 X-Torisu-Token and supports vault-password, reveal, and delete-all endpoints', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'torisu-sec-api-'));
  const { pubPem, privPem } = makeKeypair();
  const instance = createApp({
    dataDir: tmpDir,
    licensePublicKeyPem: pubPem,
    hwidOverride: 'TRS-TEST-0001-0002',
    requireAuthToken: true,
    apiToken: 'test-session-token-xyz'
  });

  const info = await instance.startServer(0, '127.0.0.1');
  const baseUrl = info.url;
  const authHeaders = {
    'Content-Type': 'application/json',
    'X-Torisu-Token': 'test-session-token-xyz'
  };

  try {
    // 1. /api/health stays accessible, other /api/* without token returns 401
    const health = await fetch(`${baseUrl}/api/health`);
    assert.equal(health.status, 200);

    const noToken = await fetch(`${baseUrl}/api/license/status`);
    assert.equal(noToken.status, 401);
    const badToken = await fetch(`${baseUrl}/api/license/status`, {
      headers: { 'X-Torisu-Token': 'wrong-token' }
    });
    assert.equal(badToken.status, 401);

    // 2. Activate license with valid token
    const validKey = signKey(privPem, 'TRS-TEST-0001-0002');
    const act = await fetch(`${baseUrl}/api/license/activate`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ key: validKey })
    });
    assert.equal(act.status, 200);

    // 3. Save API keys, set vault password, reveal, and delete all
    await fetch(`${baseUrl}/api/settings/gemini`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ key: 'AIzaSyRestRevealTest9988' })
    });
    await fetch(`${baseUrl}/api/settings/sheets`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ url: 'https://script.google.com/macros/s/REST_HOOK/exec' })
    });

    const setVp = await fetch(`${baseUrl}/api/settings/vault-password`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ newPassword: 'VaultPass123' })
    });
    assert.equal(setVp.status, 200);

    const reveal = await fetch(`${baseUrl}/api/settings/secrets/reveal`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ password: 'VaultPass123', provider: 'gemini', index: 0 })
    });
    assert.equal(reveal.status, 200);
    const revBody = await reveal.json();
    assert.equal(revBody.value, 'AIzaSyRestRevealTest9988');
    assert.equal(revBody.autoHideSeconds, 20);

    const delSheets = await fetch(`${baseUrl}/api/settings/sheets`, {
      method: 'DELETE',
      headers: authHeaders
    });
    assert.equal(delSheets.status, 200);
    assert.equal((await delSheets.json()).secrets.sheets.configured, false);

    const delAll = await fetch(`${baseUrl}/api/settings/secrets/all`, {
      method: 'DELETE',
      headers: authHeaders
    });
    assert.equal(delAll.status, 200);
    const delAllBody = await delAll.json();
    assert.equal(delAllBody.secrets.gemini.configured, false);
    assert.equal(delAllBody.secrets.security.vaultPasswordEnabled, true);
  } finally {
    await instance.stopServer();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
