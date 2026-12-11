const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const {
  parseComboMetadataTxt,
  scanComboFolder,
  resolveCaptionForTarget,
  buildComboScheduleItems
} = require('../src/modules/comboScanner');
const { createApp } = require('../src/server/createApp');

function makeKeypair() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  return {
    pubPem: publicKey.export({ type: 'spki', format: 'pem' }),
    privPem: privateKey.export({ type: 'pkcs8', format: 'pem' })
  };
}

function signKey(privPem, hwid) {
  const payload = {
    app: 'social-mmo-suite',
    brand: 'Made by Torisu',
    issuedTo: 'Combo Tester',
    plan: 'Pro',
    hwid,
    expiresAt: 'never'
  };
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.sign(null, Buffer.from(body, 'utf8'), privPem).toString('base64url');
  return `TORISU-${body}.${sig}`;
}

test('comboScanner parses .txt metadata, pairs 16x9/9x16 videos, and enforces platform caption rules', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'torisu-combo-'));
  try {
    const comboDir = path.join(tmpDir, 'Video ngay 11-12-2026');
    const dir16 = path.join(comboDir, '16x9');
    const dir9 = path.join(comboDir, '9x16');
    fs.mkdirSync(dir16, { recursive: true });
    fs.mkdirSync(dir9, { recursive: true });

    fs.writeFileSync(path.join(dir16, 'clip_ngang.mp4'), 'fake-mp4');
    fs.writeFileSync(
      path.join(dir16, 'clip_ngang.txt'),
      'TITLE: Tiêu đề Video 16:9 chuẩn\nDESCRIPTION: Mô tả đầy đủ cho YouTube\nDòng 2 mô tả'
    );
    fs.writeFileSync(path.join(dir9, 'clip_doc.mp4'), 'fake-mp4');
    fs.writeFileSync(path.join(dir9, 'clip_doc.txt'), 'TITLE: Tiêu đề Shorts & Reels 9:16\nDESCRIPTION: Mô tả phụ không cần cho TikTok/Reels');

    const meta16 = parseComboMetadataTxt(path.join(dir16, 'clip_ngang.txt'));
    assert.equal(meta16.title, 'Tiêu đề Video 16:9 chuẩn');
    assert.ok(meta16.description.includes('Mô tả đầy đủ cho YouTube'));

    const combos = scanComboFolder(tmpDir);
    assert.equal(combos.length, 1);
    assert.equal(combos[0].isoDate, '2026-12-11');
    assert.equal(combos[0].videos16x9.length, 1);
    assert.equal(combos[0].videos9x16.length, 1);

    // Exact rule checks for scanned mode:
    const yt16 = resolveCaptionForTarget({
      target: 'youtube',
      format: '16:9',
      scannedTitle: meta16.title,
      scannedDescription: meta16.description,
      captionMode: 'scanned'
    });
    assert.equal(yt16.title, 'Tiêu đề Video 16:9 chuẩn');
    assert.ok(yt16.description.includes('Mô tả đầy đủ'));

    const fb16 = resolveCaptionForTarget({
      target: 'fanpage',
      format: '16:9',
      scannedTitle: meta16.title,
      scannedDescription: meta16.description,
      captionMode: 'scanned'
    });
    assert.equal(fb16.title, 'Tiêu đề Video 16:9 chuẩn');
    assert.equal(fb16.description, '');

    const tt9 = resolveCaptionForTarget({
      target: 'tiktok',
      format: '9:16',
      scannedTitle: 'Tiêu đề 9:16',
      scannedDescription: 'Bỏ qua mô tả',
      captionMode: 'scanned'
    });
    assert.equal(tt9.title, 'Tiêu đề 9:16');
    assert.equal(tt9.description, '');

    const ytShort9 = resolveCaptionForTarget({
      target: 'youtube',
      format: '9:16',
      scannedTitle: 'Tiêu đề 9:16',
      scannedDescription: 'Bỏ qua mô tả',
      captionMode: 'scanned'
    });
    assert.equal(ytShort9.title, 'Tiêu đề 9:16');
    assert.equal(ytShort9.description, '');

    // Manual override mode:
    const manualYt = resolveCaptionForTarget({
      target: 'youtube',
      format: '16:9',
      scannedTitle: 'Old',
      scannedDescription: 'Old desc',
      captionMode: 'manual',
      manualTitle: 'Manual Title',
      manualDescription: 'Manual Desc'
    });
    assert.equal(manualYt.title, 'Manual Title');
    assert.equal(manualYt.description, 'Manual Desc');

    const tasks = buildComboScheduleItems(combos[0], {
      date: '2026-12-11',
      metaPageId: '999888777',
      tiktokAccountIds: ['tt_1'],
      platforms: { fanpage: true, youtube: true, tiktok: true }
    });
    // 1 FB 16:9 + 1 FB Reels 9:16 + 1 YT 16:9 + 1 YT Shorts 9:16 + 1 TikTok 9:16 = 5 tasks
    assert.equal(tasks.length, 5);
    const ytLong = tasks.find((t) => t.channel === 'youtube_video' && !t.data.title.includes('#Shorts'));
    assert.ok(ytLong.data.description.includes('Mô tả đầy đủ cho YouTube'));
    const fbLong = tasks.find((t) => t.channel === 'meta_video' && !t.data.isReel);
    assert.equal(fbLong.data.description, 'Tiêu đề Video 16:9 chuẩn');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Express app serves /api/combo/scan and /api/combo/schedule', async () => {
  const { pubPem, privPem } = makeKeypair();
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'torisu-combo-app-'));
  const scanDir = fs.mkdtempSync(path.join(os.tmpdir(), 'torisu-combo-files-'));
  fs.writeFileSync(path.join(scanDir, 'intro_16x9.mp4'), 'fake');
  fs.writeFileSync(path.join(scanDir, 'intro_16x9.txt'), 'TITLE: Demo Video 16:9\nDESCRIPTION: Chi tiết video YouTube');
  fs.writeFileSync(path.join(scanDir, 'short_9x16.mp4'), 'fake');
  fs.writeFileSync(path.join(scanDir, 'short_9x16.txt'), 'TITLE: Demo Short 9:16\nDESCRIPTION: Phụ');

  const instance = createApp({
    dataDir,
    licensePublicKeyPem: pubPem,
    hwidOverride: 'TRS-CMBO-0001-0002',
    requireAuthToken: true,
    apiToken: 'token-combo-test'
  });
  const info = await instance.startServer(0, '127.0.0.1');
  const headers = { 'Content-Type': 'application/json', 'X-Torisu-Token': 'token-combo-test' };

  try {
    await fetch(`${info.url}/api/license/activate`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ key: signKey(privPem, 'TRS-CMBO-0001-0002') })
    });

    const scanRes = await fetch(`${info.url}/api/combo/scan`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ folderPath: scanDir })
    });
    assert.equal(scanRes.status, 200);
    const scanBody = await scanRes.json();
    assert.equal(scanBody.combos.length, 1);
    assert.equal(scanBody.combos[0].videos16x9.length, 1);
    assert.equal(scanBody.combos[0].videos9x16.length, 1);

    const schedRes = await fetch(`${info.url}/api/combo/schedule`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        combo: scanBody.combos[0],
        date: '2026-12-12',
        captionMode: 'scanned',
        platforms: { fanpage: true, youtube: true, tiktok: false },
        metaPageId: '123456'
      })
    });
    assert.equal(schedRes.status, 200);
    const schedBody = await schedRes.json();
    assert.equal(schedBody.scheduledCount, 4);
  } finally {
    await instance.stopServer();
    fs.rmSync(dataDir, { recursive: true, force: true });
    fs.rmSync(scanDir, { recursive: true, force: true });
  }
});
