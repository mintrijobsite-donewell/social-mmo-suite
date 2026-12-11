const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { decodeHtmlEntities, cleanNewsText, extractArticleText } = require('../src/modules/newsText');
const { NEWS_STYLES, resolveNewsStyle } = require('../src/modules/newsStyles');
const {
  NEWS_CATEGORIES,
  parseRssXml,
  sanitizePureNewsContent,
  buildFallbackNewsPost,
  rewriteNewsPost
} = require('../src/modules/newsRadar');
const { SecretsStore } = require('../src/core/secretsStore');
const { createApp } = require('../src/server/createApp');
const tiktokFarm = require('../src/modules/tiktokFarm');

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
    issuedTo: 'Batch & News Tester',
    plan: 'Pro',
    hwid,
    expiresAt: 'never'
  };
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.sign(null, Buffer.from(body, 'utf8'), privPem).toString('base64url');
  return `TORISU-${body}.${sig}`;
}

test('newsText decodes entities, strips scripts, and extracts clean article paragraphs', () => {
  assert.equal(decodeHtmlEntities('Tin n&oacute;ng &amp; m&#7899;i'), 'Tin nóng & mới');
  const html = `
    <html><body>
      <script>window.googletag = { cmd: [] };</script>
      <div class="fck_detail">
        <p>Đoạn tin tức số một cung cấp thông tin chi tiết về sự kiện công nghệ vừa diễn ra.</p>
        <p>Đoạn tin tức số hai nêu rõ các con số thống kê và tác động tới người dùng Việt Nam.</p>
      </div>
    </body></html>
  `;
  const extracted = extractArticleText(html);
  assert.ok(extracted.includes('sự kiện công nghệ'));
  assert.ok(!extracted.includes('googletag'));
});

test('newsRadar parses RSS items, resolves styles, and rewrites news via AI or fallback cleanly', async () => {
  assert.ok(NEWS_CATEGORIES.length >= 5);
  assert.equal(resolveNewsStyle('ai_update'), 'ai_update');
  assert.equal(resolveNewsStyle('unknown_style'), 'storytelling');
  assert.ok(Object.keys(NEWS_STYLES).length === 11);

  const rssXml = `
    <rss><channel>
      <item>
        <title><![CDATA[Cập nhật công nghệ AI mới]]></title>
        <link>https://example.com/bai-viet-1</link>
        <description><![CDATA[<img src="https://example.com/a.jpg" /> Tóm tắt ngắn gọn về mô hình AI mới.]]></description>
        <pubDate>Thu, 10 Dec 2026 08:00:00 GMT</pubDate>
      </item>
    </channel></rss>
  `;
  const items = parseRssXml(rssXml, 'Báo Công Nghệ');
  assert.equal(items.length, 1);
  assert.equal(items[0].title, 'Cập nhật công nghệ AI mới');
  assert.equal(items[0].thumb, 'https://example.com/a.jpg');
  assert.equal(items[0].source, 'Báo Công Nghệ');

  const cleaned = sanitizePureNewsContent('**Tiêu đề đậm**\n### Đề mục\nNội dung sạch sẽ.');
  assert.ok(!cleaned.includes('**'));
  assert.ok(!cleaned.includes('###'));

  const fbPost = buildFallbackNewsPost({
    title: 'Giá xăng dầu hôm nay giữ nguyên',
    summary: 'Liên Bộ Công Thương quyết định giữ nguyên giá bán lẻ trong kỳ điều hành chiều nay.',
    style: 'news_brief'
  });
  assert.ok(fbPost.includes('Tin nhanh: Giá xăng dầu hôm nay giữ nguyên'));
  assert.ok(fbPost.includes('#tinnhanh'));

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'torisu-news-'));
  try {
    const store = new SecretsStore(tmpDir);
    const outFallback = await rewriteNewsPost(
      store,
      tmpDir,
      {
        title: 'Tin mẫu kiểm thử',
        summary: 'Đoạn tóm tắt kiểm thử để kiểm tra fallback khi chưa có key.',
        link: 'https://example.com/test-article',
        source: 'Nguồn Test',
        style: 'current_affairs',
        skipFetch: true
      }
    );
    assert.equal(outFallback.generationMode, 'fallback');
    assert.ok(outFallback.content.includes('Nguồn: Nguồn Test'));
    assert.ok(outFallback.content.includes('https://example.com/test-article'));

    store.addGeminiKey('AIzaSyFakeTestKeyForNewsRadar1234', 'gemini-2.5-flash-lite');
    const outAi = await rewriteNewsPost(
      store,
      tmpDir,
      {
        title: 'Tin AI mẫu',
        summary: 'Tóm tắt tin AI.',
        link: 'https://example.com/ai-news',
        source: 'Báo AI',
        style: 'ai_update',
        skipFetch: true
      },
      {
        fetchFn: async () => ({
          ok: true,
          status: 200,
          data: {
            candidates: [{ content: { parts: [{ text: '**Cập nhật AI** vừa có phiên bản mới rất nhẹ và nhanh cho mọi người dùng.' }] } }]
          }
        })
      }
    );
    assert.equal(outAi.generationMode, 'ai');
    assert.ok(!outAi.content.includes('**'));
    assert.ok(outAi.content.includes('Nguồn: Báo AI'));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Express app exposes News Radar endpoints, path traversal guard, and multi-account batch publish validation', async () => {
  const { pubPem, privPem } = makeKeypair();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'torisu-batch-'));
  const instance = createApp({
    dataDir: tmpDir,
    licensePublicKeyPem: pubPem,
    hwidOverride: 'TRS-NEWS-0001-0002',
    requireAuthToken: true,
    apiToken: 'token-batch-news-check'
  });
  const info = await instance.startServer(0, '127.0.0.1');
  const headers = { 'Content-Type': 'application/json', 'X-Torisu-Token': 'token-batch-news-check' };

  try {
    // Activate license
    await fetch(`${info.url}/api/license/activate`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ key: signKey(privPem, 'TRS-NEWS-0001-0002') })
    });

    // Check help includes news_radar
    const helpRes = await fetch(`${info.url}/api/help`, { headers });
    const helpBody = await helpRes.json();
    assert.ok(helpBody.topics.news_radar);

    // Check /api/news/meta
    const metaRes = await fetch(`${info.url}/api/news/meta`, { headers });
    assert.equal(metaRes.status, 200);
    const metaBody = await metaRes.json();
    assert.ok(metaBody.categories.length >= 5);
    assert.equal(metaBody.styles.length, 11);

    // Check /api/news/image path traversal rejection
    const badImg = await fetch(`${info.url}/api/news/image/..secret.png`, { headers });
    assert.equal(badImg.status, 400);

    // Add 2 FB accounts and test batch validation (0 groups -> 400)
    const fb1 = await (await fetch(`${info.url}/api/accounts/facebook`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ identifier: 'fb_batch_1' })
    })).json();
    const fb2 = await (await fetch(`${info.url}/api/accounts/facebook`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ identifier: 'fb_batch_2' })
    })).json();
    assert.ok(fb1.account.id && fb2.account.id);

    const missingGroups = await fetch(`${info.url}/api/publish/fb-groups`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ accountIds: [fb1.account.id, fb2.account.id], groupUrls: [], content: 'Hello' })
    });
    assert.equal(missingGroups.status, 400);

    // TikTok multi-account missing videoPath -> 400
    const tt1 = await (await fetch(`${info.url}/api/accounts/tiktok`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ identifier: 'tt_batch_1' })
    })).json();
    const ttMissingVideo = await fetch(`${info.url}/api/publish/tiktok`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ accountIds: [tt1.account.id], videoPath: '', caption: 'Hi' })
    });
    assert.equal(ttMissingVideo.status, 400);

    // Check help topics include new split tabs and TikTok seeding
    assert.ok(helpBody.topics.tiktok_seeding);
    assert.ok(helpBody.topics.publish_profile);
    assert.ok(helpBody.topics.publish_story);

    // Multi-Fanpage CRUD + Khung Giờ Vàng batch schedule (app_queue)
    await fetch(`${info.url}/api/settings/meta`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ pageId: '111000111', pageName: 'Page Alpha', accessToken: 'EAA_TEST_TOKEN_ALPHA_123456' })
    });
    const meta2Res = await fetch(`${info.url}/api/settings/meta`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ pageId: '222000222', pageName: 'Page Beta', accessToken: 'EAA_TEST_TOKEN_BETA_987654' })
    });
    const meta2Body = await meta2Res.json();
    assert.equal(meta2Body.secrets.meta.pages.length, 2);

    const t1 = new Date(Date.now() + 30 * 60000).toISOString();
    const t2 = new Date(Date.now() + 90 * 60000).toISOString();
    const batchSchedRes = await fetch(`${info.url}/api/publish/meta-batch-schedule`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        pageId: '222000222',
        type: 'post',
        message: 'Bài hẹn giờ khung giờ vàng',
        scheduleTimes: [t1, t2],
        deliveryMode: 'app_queue'
      })
    });
    assert.equal(batchSchedRes.status, 200);
    const batchSchedBody = await batchSchedRes.json();
    assert.equal(batchSchedBody.scheduledCount, 2);
    assert.equal(batchSchedBody.schedules[0].accountId, '222000222');
    assert.ok(batchSchedBody.schedules[0].title.includes('Page Beta'));

    // Delete 1 page keeps the other intact
    const delPageRes = await fetch(`${info.url}/api/settings/meta/111000111`, { method: 'DELETE', headers });
    const delPageBody = await delPageRes.json();
    assert.equal(delPageBody.secrets.meta.pages.length, 1);
    assert.equal(delPageBody.secrets.meta.pageId, '222000222');

    // TikTok seeding validation
    const parsedTarget = tiktokFarm.parseTikTokTarget('https://www.tiktok.com/@demo.channel?lang=vi-VN');
    assert.equal(parsedTarget.username, 'demo.channel');

    const badSeed = await fetch(`${info.url}/api/tiktok/seeding`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ accountIds: [tt1.account.id], targetChannel: '' })
    });
    assert.equal(badSeed.status, 400);
  } finally {
    await instance.stopServer();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
