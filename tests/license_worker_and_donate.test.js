const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { buildVietQrPayload, generateDonateQr, crc16Ccitt } = require('../src/core/vietqr');
const { verifyLicenseKey } = require('../src/core/licenseManager');
const { createApp } = require('../src/server/createApp');
const { createWorkerHandler } = require('../license-server/src/worker');

function makeKeypair() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  return {
    pubPem: publicKey.export({ type: 'spki', format: 'pem' }),
    privPem: privateKey.export({ type: 'pkcs8', format: 'pem' })
  };
}

function makeMemoryKv() {
  const store = new Map();
  return {
    async get(k) { return store.has(k) ? store.get(k) : null; },
    async put(k, v) { store.set(k, String(v)); }
  };
}

function makeMemoryD1() {
  const trials = new Map();
  const requests = new Map();
  return {
    prepare(sql) {
      let params = [];
      return {
        bind(...args) {
          params = args;
          return this;
        },
        async first() {
          const hwid = params[0];
          if (/FROM trials/i.test(sql)) {
            return trials.has(hwid) ? { data: trials.get(hwid) } : null;
          }
          if (/FROM requests/i.test(sql)) {
            return requests.has(hwid) ? { data: requests.get(hwid) } : null;
          }
          return null;
        },
        async run() {
          if (/INSERT INTO trials/i.test(sql)) {
            trials.set(params[0], params[5]);
          } else if (/INSERT INTO requests/i.test(sql)) {
            requests.set(params[0], params[8]);
          }
          return { success: true };
        }
      };
    }
  };
}

test('buildVietQrPayload and generateDonateQr produce valid Techcombank VietQR and offline SVG', async () => {
  const staticPayload = buildVietQrPayload({ amount: 0 });
  assert.ok(staticPayload.includes('A000000727'));
  assert.ok(staticPayload.includes('970407'));
  assert.ok(staticPayload.includes('5566778110'));
  assert.ok(staticPayload.includes('5303704'));
  assert.ok(staticPayload.startsWith('000201010211'));
  const crcPart = staticPayload.slice(-4);
  assert.equal(crcPart, crc16Ccitt(staticPayload.slice(0, -4)));

  const dyn = await generateDonateQr({ amount: 50000 });
  assert.equal(dyn.bankName, 'Techcombank');
  assert.equal(dyn.accountNumber, '5566778110');
  assert.equal(dyn.accountName, 'PHAM MINH TRI');
  assert.ok(dyn.payload.includes('540550000'));
  assert.ok(dyn.svg.includes('<svg'));
});

test('Cloudflare Worker handles 3-day auto-trial, Telegram 1-tap approval, and rejects repeat trial / forged webhook', async () => {
  const { pubPem, privPem } = makeKeypair();
  const kv = makeMemoryKv();
  const telegramCalls = [];
  let nowMs = 1_700_000_000_000;

  const mockFetch = async (url, init) => {
    telegramCalls.push({ url, body: JSON.parse(init.body) });
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  };

  const handler = createWorkerHandler({ fetchFn: mockFetch, nowFn: () => nowMs });
  const env = {
    TORISU_LICENSES: kv,
    TORISU_PRIVATE_KEY_PEM: privPem,
    TELEGRAM_BOT_TOKEN: 'fake-bot-token',
    TELEGRAM_ADMIN_CHAT_ID: '999000111',
    TELEGRAM_WEBHOOK_SECRET: 'hook-secret-123'
  };

  // 1. Auto-trial 3 days succeeds once
  const t1 = await handler(
    new Request('https://worker.test/api/trial', {
      method: 'POST',
      body: JSON.stringify({ hwid: 'TRS-AAAA-BBBB-1111', name: 'Trial Guest', contact: '0909123456' })
    }),
    env
  );
  assert.equal(t1.status, 200);
  const t1Body = await t1.json();
  assert.equal(t1Body.ok, true);
  assert.equal(t1Body.plan, 'Trial 3 ngày');
  const verifiedTrial = verifyLicenseKey(t1Body.key, {
    hwid: 'TRS-AAAA-BBBB-1111',
    publicKeyPem: pubPem,
    now: nowMs
  });
  assert.equal(verifiedTrial.valid, true);
  assert.equal(telegramCalls.length, 1);

  // 2. Repeat trial on same HWID returns 409
  const t2 = await handler(
    new Request('https://worker.test/api/trial', {
      method: 'POST',
      body: JSON.stringify({ hwid: 'TRS-AAAA-BBBB-1111' })
    }),
    env
  );
  assert.equal(t2.status, 409);

  // 3. Request activation + poll pending + Telegram 1-tap approve
  const reqRes = await handler(
    new Request('https://worker.test/api/request', {
      method: 'POST',
      body: JSON.stringify({ hwid: 'TRS-CCCC-DDDD-2222', name: 'Anh Nam HR', contact: '0988777666' })
    }),
    env
  );
  assert.equal(reqRes.status, 200);
  assert.ok(telegramCalls[1].body.reply_markup.inline_keyboard.length === 3);

  const pollPending = await handler(new Request('https://worker.test/api/poll?hwid=TRS-CCCC-DDDD-2222'), env);
  assert.equal((await pollPending.json()).status, 'pending');

  // Forged webhook rejected with 403
  const forged = await handler(
    new Request('https://worker.test/telegram/webhook', {
      method: 'POST',
      headers: { 'X-Telegram-Bot-Api-Secret-Token': 'wrong' },
      body: JSON.stringify({ callback_query: { id: '1', from: { id: '999000111' }, data: 'approve:30:TRS-CCCC-DDDD-2222' } })
    }),
    env
  );
  assert.equal(forged.status, 403);

  // Valid admin tap approves 30 days
  const approve = await handler(
    new Request('https://worker.test/telegram/webhook', {
      method: 'POST',
      headers: { 'X-Telegram-Bot-Api-Secret-Token': 'hook-secret-123' },
      body: JSON.stringify({
        callback_query: {
          id: 'cb_1',
          from: { id: 999000111 },
          data: 'approve:30:TRS-CCCC-DDDD-2222',
          message: { chat: { id: 999000111 }, message_id: 55 }
        }
      })
    }),
    env
  );
  assert.equal(approve.status, 200);

  const pollApproved = await handler(new Request('https://worker.test/api/poll?hwid=TRS-CCCC-DDDD-2222'), env);
  const approvedBody = await pollApproved.json();
  assert.equal(approvedBody.status, 'approved');
  const verifiedPro = verifyLicenseKey(approvedBody.key, {
    hwid: 'TRS-CCCC-DDDD-2222',
    publicKeyPem: pubPem,
    now: nowMs
  });
  assert.equal(verifiedPro.valid, true);
  assert.equal(verifiedPro.payload.plan, 'Pro 30 Ngày');
});

test('Express app integrates online Trial activation and Donate QR endpoint', async () => {
  const { pubPem, privPem } = makeKeypair();
  const kv = makeMemoryKv();
  const handler = createWorkerHandler({ fetchFn: async () => new Response(JSON.stringify({ ok: true }), { status: 200 }) });
  const workerEnv = {
    TORISU_LICENSES: kv,
    TORISU_PRIVATE_KEY_PEM: privPem
  };

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'torisu-online-lic-'));
  const instance = createApp({
    dataDir: tmpDir,
    licensePublicKeyPem: pubPem,
    hwidOverride: 'TRS-5555-6666-7777',
    licenseServerUrl: 'https://worker.test',
    licenseFetchFn: (url, init) => handler(new Request(url, init), workerEnv)
  });
  const info = await instance.startServer(0, '127.0.0.1');

  try {
    const trialRes = await fetch(`${info.url}/api/license/trial`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Desktop Trial' })
    });
    assert.equal(trialRes.status, 200);
    const trialBody = await trialRes.json();
    assert.equal(trialBody.valid, true);
    assert.equal(trialBody.license.plan, 'Trial 3 ngày');

    const qrRes = await fetch(`${info.url}/api/donate/qr?amount=50000`);
    assert.equal(qrRes.status, 200);
    const qrBody = await qrRes.json();
    assert.equal(qrBody.accountNumber, '5566778110');
    assert.equal(qrBody.accountName, 'PHAM MINH TRI');
    assert.ok(qrBody.svg.includes('<svg'));
  } finally {
    await instance.stopServer();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Cloudflare Worker uses strongly-consistent D1 storage when TORISU_DB is bound and respects legacy KV trials', async () => {
  const { pubPem, privPem } = makeKeypair();
  const kv = makeMemoryKv();
  const db = makeMemoryD1();
  const nowMs = 1_700_000_000_000;

  // Legacy HWID already claimed trial previously in KV
  await kv.put('trial:TRS-9999-8888-7777', JSON.stringify({ hwid: 'TRS-9999-8888-7777' }));

  const handler = createWorkerHandler({
    fetchFn: async () => new Response(JSON.stringify({ ok: true }), { status: 200 }),
    nowFn: () => nowMs
  });
  const env = {
    TORISU_DB: db,
    TORISU_LICENSES: kv,
    TORISU_PRIVATE_KEY_PEM: privPem,
    TELEGRAM_BOT_TOKEN: 'fake-bot-token',
    TELEGRAM_ADMIN_CHAT_ID: '999000111',
    TELEGRAM_WEBHOOK_SECRET: 'hook-secret-d1'
  };

  const healthRes = await handler(new Request('https://worker.test/health'), env);
  assert.equal(healthRes.status, 200);
  const healthBody = await healthRes.json();
  assert.equal(healthBody.storage, 'D1');

  // Legacy KV trial is still rejected cleanly
  const legacyTrialRes = await handler(
    new Request('https://worker.test/api/trial', {
      method: 'POST',
      body: JSON.stringify({ hwid: 'TRS-9999-8888-7777', name: 'Old User' })
    }),
    env
  );
  assert.equal(legacyTrialRes.status, 409);

  // Request -> poll pending -> webhook approve -> immediate poll approved with Cache-Control: no-store
  const reqRes = await handler(
    new Request('https://worker.test/api/request', {
      method: 'POST',
      body: JSON.stringify({ hwid: 'TRS-1111-2222-3333', name: 'D1 Client', contact: '0911222333' })
    }),
    env
  );
  assert.equal(reqRes.status, 200);

  const pollPending = await handler(new Request('https://worker.test/api/poll?hwid=TRS-1111-2222-3333'), env);
  assert.equal(pollPending.headers.get('cache-control'), 'no-store');
  assert.equal((await pollPending.json()).status, 'pending');

  const approveRes = await handler(
    new Request('https://worker.test/telegram/webhook', {
      method: 'POST',
      headers: { 'X-Telegram-Bot-Api-Secret-Token': 'hook-secret-d1' },
      body: JSON.stringify({
        callback_query: {
          id: 'cb_d1',
          from: { id: 999000111 },
          data: 'approve:30:TRS-1111-2222-3333',
          message: { chat: { id: 999000111 }, message_id: 77 }
        }
      })
    }),
    env
  );
  assert.equal(approveRes.status, 200);

  const pollApproved = await handler(new Request('https://worker.test/api/poll?hwid=TRS-1111-2222-3333'), env);
  assert.equal(pollApproved.headers.get('cache-control'), 'no-store');
  const approvedBody = await pollApproved.json();
  assert.equal(approvedBody.status, 'approved');

  const verified = verifyLicenseKey(approvedBody.key, {
    hwid: 'TRS-1111-2222-3333',
    publicKeyPem: pubPem,
    now: nowMs
  });
  assert.equal(verified.valid, true);
  assert.equal(verified.payload.plan, 'Pro 30 Ngày');
});
