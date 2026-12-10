const crypto = require('crypto');
const cors = require('cors');
const express = require('express');
const fs = require('fs');
const http = require('http');
const path = require('path');

const { ensureDataDirs, detectBrowserExecutable, getDataDir } = require('../core/paths');
const { resolveMasterSecret } = require('../core/cryptoVault');
const { LicenseManager } = require('../core/licenseManager');
const { DEFAULT_LICENSE_SERVER_URL } = require('../core/licenseConfig');
const licenseClient = require('../core/licenseClient');
const { generateDonateQr } = require('../core/vietqr');
const { SecretsStore } = require('../core/secretsStore');
const { SessionVault, MAX_ACCOUNTS_PER_PLATFORM } = require('../core/sessionVault');
const { interactiveLogin } = require('../core/browserEngine');

const { TaskRunner } = require('../modules/taskRunner');
const facebookFarm = require('../modules/facebookFarm');
const tiktokFarm = require('../modules/tiktokFarm');
const publisherApi = require('../modules/publisherApi');
const recruitment = require('../modules/recruitment');
const contentAi = require('../modules/contentAi');
const { ScheduleStore } = require('../modules/scheduleStore');
const { HELP_TOPICS } = require('../modules/helpContent');

function safeTokenMatch(expected, actual) {
  const a = Buffer.from(String(expected || ''), 'utf8');
  const b = Buffer.from(String(actual || ''), 'utf8');
  if (a.length === 0 || a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function createApp(options = {}) {
  const dataDir = getDataDir(options.dataDir);
  ensureDataDirs(dataDir);

  const master = resolveMasterSecret(dataDir, options.dpapiAdapter);
  const requireAuthToken = Boolean(options.requireAuthToken);
  const resolvedApiToken = requireAuthToken
    ? String(options.apiToken || crypto.randomBytes(32).toString('hex'))
    : '';
  const resolvedLicenseServerUrl =
    options.licenseServerUrl !== undefined ? options.licenseServerUrl : DEFAULT_LICENSE_SERVER_URL;
  const licenseFetchFn = options.licenseFetchFn || undefined;

  const licenseManager = new LicenseManager(dataDir, {
    publicKeyPem: options.licensePublicKeyPem,
    hwidOverride: options.hwidOverride
  });
  const secretsStore = new SecretsStore(dataDir, {
    cryptoSecret: master.secret,
    encryptionMode: master.mode,
    nowFn: options.nowFn
  });
  const sessionVault = new SessionVault(dataDir, {
    cryptoSecret: master.secret
  });
  const taskRunner = new TaskRunner();
  const topicStore = new recruitment.TopicStore(dataDir);
  const groupStore = new recruitment.GroupCacheStore(dataDir);

  const scheduleStore = new ScheduleStore(dataDir, {
    meta_post: async (item) => {
      const res = await publisherApi.publishFanpagePost(secretsStore, item.payload, (m) => taskRunner.log(m));
      return { message: `Đã đăng Fanpage (${res.postId || 'OK'})` };
    },
    meta_story: async (item) => {
      await publisherApi.publishFanpageStory(secretsStore, item.payload, (m) => taskRunner.log(m));
      return { message: 'Đã đăng Story Fanpage qua Meta API' };
    },
    fb_group: async (item) => {
      const acc = sessionVault.getRawById(item.accountId);
      if (!acc) throw new Error('Không tìm thấy nick Facebook cho lịch đăng.');
      const res = await recruitment.postToGroups(acc, sessionVault, item.payload, (m) => taskRunner.log(m));
      return { message: `Đã đăng ${res.postedCount} nhóm FB` };
    },
    fb_profile_story: async (item) => {
      const acc = sessionVault.getRawById(item.accountId);
      if (!acc) throw new Error('Không tìm thấy nick Facebook.');
      await recruitment.postToProfileOrStory(acc, sessionVault, item.payload, (m) => taskRunner.log(m));
      return { message: 'Đã đăng lên Facebook cá nhân/Story' };
    },
    tiktok_video: async (item) => {
      const acc = sessionVault.getRawById(item.accountId);
      if (!acc) throw new Error('Không tìm thấy nick TikTok cho lịch đăng.');
      await tiktokFarm.postVideoTraditional(acc, sessionVault, item.payload, (m) => taskRunner.log(m));
      return { message: 'Đã đăng video TikTok thành công' };
    },
    youtube_video: async (item) => {
      const res = await publisherApi.uploadYoutubeVideo(secretsStore, item.payload, (m) => taskRunner.log(m));
      return { message: `Đã tải lên YouTube (${res.videoId})` };
    }
  });

  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '5mb' }));

  const rendererDir = path.join(__dirname, '..', 'renderer');
  if (fs.existsSync(rendererDir)) {
    app.use(express.static(rendererDir, { etag: false, maxAge: 0 }));
  }

  // SSE stream
  const sseClients = new Set();
  taskRunner.onLog((entry) => {
    const line = `data: ${JSON.stringify(entry)}\n\n`;
    for (const res of sseClients) {
      res.write(line);
    }
  });

  // Layer 2: Per-session Local Auth Token Gate (blocks unauthorized 127.0.0.1 callers)
  app.use('/api', (req, res, next) => {
    if (
      !requireAuthToken ||
      req.path === '/health' ||
      req.path === '/youtube/oauth-callback'
    ) {
      return next();
    }
    const provided = req.headers['x-torisu-token'] || req.query.token || '';
    if (!safeTokenMatch(resolvedApiToken, provided)) {
      return res.status(401).json({
        success: false,
        code: 'UNAUTHORIZED_CLIENT',
        message: 'Truy cập bị từ chối: thiếu hoặc sai phiên ứng dụng nội bộ.'
      });
    }
    return next();
  });

  app.get('/api/health', (req, res) => {
    res.json({
      success: true,
      app: 'Social MMO Suite',
      brand: 'Made by Torisu',
      browser: detectBrowserExecutable(),
      dataDir
    });
  });

  // Help endpoints (always accessible)
  app.get('/api/help', (req, res) => {
    res.json({ success: true, topics: HELP_TOPICS });
  });

  app.get('/api/help/:topicId', (req, res) => {
    const topic = HELP_TOPICS[req.params.topicId];
    if (!topic) return res.status(404).json({ success: false, message: 'Không tìm thấy mục hướng dẫn.' });
    return res.json({ success: true, topic });
  });

  // License endpoints (always accessible after Layer-2 token)
  app.get('/api/license/status', (req, res) => {
    res.json({
      success: true,
      onlineActivationConfigured: Boolean(String(resolvedLicenseServerUrl || '').trim()),
      ...licenseManager.getStatus()
    });
  });

  app.post('/api/license/activate', (req, res) => {
    const key = req.body && req.body.key;
    const status = licenseManager.activate(key);
    if (!status.valid) {
      return res.status(400).json({ success: false, message: status.reason, ...status });
    }
    taskRunner.log(`Đã kích hoạt bản quyền Social MMO Suite (${status.license.plan}).`);
    return res.json({ success: true, message: 'Kích hoạt bản quyền thành công!', ...status });
  });

  app.post('/api/license/trial', async (req, res) => {
    try {
      const hwid = licenseManager.getHwid();
      const { name, contact } = req.body || {};
      const trialRes = await licenseClient.requestAutoTrial(
        resolvedLicenseServerUrl,
        { hwid, name, contact },
        licenseFetchFn
      );
      const status = licenseManager.activate(trialRes.key);
      if (!status.valid) {
        return res.status(400).json({ success: false, message: status.reason });
      }
      taskRunner.log(`Đã kích hoạt gói Dùng thử 3 ngày.`);
      return res.json({ success: true, message: trialRes.message || 'Đã mở khóa Dùng thử 3 ngày!', ...status });
    } catch (err) {
      return res.status(err.statusCode || 400).json({ success: false, code: err.code, message: err.message });
    }
  });

  app.post('/api/license/request', async (req, res) => {
    try {
      const hwid = licenseManager.getHwid();
      const { name, contact, note } = req.body || {};
      const out = await licenseClient.submitActivationRequest(
        resolvedLicenseServerUrl,
        { hwid, name, contact, note },
        licenseFetchFn
      );
      return res.json({ success: true, ...out });
    } catch (err) {
      return res.status(err.statusCode || 400).json({ success: false, code: err.code, message: err.message });
    }
  });

  app.get('/api/license/poll', async (req, res) => {
    try {
      const hwid = licenseManager.getHwid();
      const out = await licenseClient.pollActivationStatus(resolvedLicenseServerUrl, hwid, licenseFetchFn);
      if (out.status === 'approved' && out.key) {
        const status = licenseManager.activate(out.key);
        if (status.valid) {
          taskRunner.log(`Bản quyền đã được duyệt qua Telegram (${status.license.plan}).`);
          return res.json({ success: true, status: 'approved', ...status });
        }
      }
      return res.json({ success: true, ...out });
    } catch (err) {
      return res.status(err.statusCode || 400).json({ success: false, code: err.code, message: err.message });
    }
  });

  app.post('/api/license/deactivate', (req, res) => {
    const status = licenseManager.deactivate();
    res.json({ success: true, ...status });
  });

  // Voluntary Donate VietQR endpoint
  app.get('/api/donate/qr', async (req, res) => {
    try {
      const amount = Number(req.query.amount || 0);
      const qr = await generateDonateQr({ amount });
      res.json({ success: true, ...qr });
    } catch (err) {
      res.status(500).json({ success: false, message: err.message });
    }
  });

  // License Gate Middleware for all protected /api/* routes
  app.use('/api', (req, res, next) => {
    if (
      req.path === '/health' ||
      req.path.startsWith('/license') ||
      req.path.startsWith('/help') ||
      req.path.startsWith('/donate') ||
      req.path === '/logs/stream'
    ) {
      return next();
    }
    const status = licenseManager.getStatus();
    if (!status.valid) {
      return res.status(403).json({
        success: false,
        code: 'LICENSE_REQUIRED',
        message: 'Vui lòng kích hoạt bản quyền Made by Torisu để sử dụng tính năng này.'
      });
    }
    return next();
  });

  // SSE Logs
  app.get('/api/logs/stream', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();
    sseClients.add(res);
    res.write(
      `data: ${JSON.stringify({
        timestamp: new Date().toLocaleTimeString('vi-VN'),
        message: 'Kết nối Console Social MMO Suite thành công!'
      })}\n\n`
    );
    req.on('close', () => sseClients.delete(res));
  });

  // Dashboard summary
  app.get('/api/dashboard/summary', (req, res) => {
    res.json({
      success: true,
      maxAccounts: MAX_ACCOUNTS_PER_PLATFORM,
      storage: sessionVault.getStorageStats(),
      secrets: secretsStore.getPublicSummary(),
      browser: detectBrowserExecutable(),
      activeTasks: taskRunner.listActive(),
      schedulesCount: scheduleStore.list().length,
      pendingSchedulesCount: scheduleStore.list().filter((s) => s.status === 'pending').length,
      groupsCount: groupStore.list().length,
      topicsCount: topicStore.list().length,
      license: licenseManager.getStatus()
    });
  });

  // Tasks control
  app.get('/api/tasks/active', (req, res) => {
    res.json({ success: true, tasks: taskRunner.listActive() });
  });

  app.post('/api/tasks/cancel-all', (req, res) => {
    const count = taskRunner.cancelAll();
    res.json({ success: true, stopped: count, message: `Đã gửi lệnh dừng ${count} tác vụ.` });
  });

  // --- SECRETS & SETTINGS ---
  app.get('/api/settings/secrets', (req, res) => {
    res.json({ success: true, secrets: secretsStore.getPublicSummary() });
  });

  app.post('/api/settings/gemini', (req, res) => {
    try {
      const { key, model } = req.body || {};
      const summary = key
        ? secretsStore.addGeminiKey(key, model)
        : secretsStore.saveGeminiKeys({ model });
      res.json({ success: true, secrets: summary, message: 'Đã mã hóa & ẩn Gemini API Key an toàn!' });
    } catch (err) {
      res.status(400).json({ success: false, message: err.message });
    }
  });

  app.delete('/api/settings/gemini/:index', (req, res) => {
    try {
      const summary = secretsStore.removeGeminiKey(req.params.index);
      res.json({ success: true, secrets: summary });
    } catch (err) {
      res.status(400).json({ success: false, message: err.message });
    }
  });

  app.post('/api/settings/gemini/test', async (req, res) => {
    try {
      const result = await secretsStore.testGeminiConnection();
      res.json({ success: result.ok, ...result });
    } catch (err) {
      res.status(500).json({ success: false, ok: false, message: err.message });
    }
  });

  app.post('/api/settings/meta', (req, res) => {
    try {
      const summary = secretsStore.saveMetaConfig(req.body || {});
      res.json({ success: true, secrets: summary, message: 'Đã mã hóa & ẩn Meta Page Token!' });
    } catch (err) {
      res.status(400).json({ success: false, message: err.message });
    }
  });

  app.delete('/api/settings/meta', (req, res) => {
    res.json({ success: true, secrets: secretsStore.clearMetaConfig() });
  });

  app.post('/api/settings/meta/test', async (req, res) => {
    try {
      const result = await secretsStore.testMetaConnection();
      res.json({ success: result.ok, ...result, secrets: secretsStore.getPublicSummary() });
    } catch (err) {
      res.status(500).json({ success: false, ok: false, message: err.message });
    }
  });

  app.post('/api/settings/sheets', (req, res) => {
    try {
      const summary = secretsStore.saveSheetsWebhook((req.body && req.body.url) || '');
      res.json({ success: true, secrets: summary, message: 'Đã lưu Google Sheets Webhook.' });
    } catch (err) {
      res.status(400).json({ success: false, message: err.message });
    }
  });

  app.post('/api/settings/sheets/test', async (req, res) => {
    try {
      const result = await secretsStore.testSheetsWebhook();
      res.json({ success: result.ok, ...result });
    } catch (err) {
      res.status(500).json({ success: false, ok: false, message: err.message });
    }
  });

  app.post('/api/settings/youtube', (req, res) => {
    try {
      const summary = secretsStore.saveYoutubeClient((req.body && req.body.rawJson) || '');
      res.json({ success: true, secrets: summary, message: 'Đã mã hóa YouTube OAuth Client!' });
    } catch (err) {
      res.status(400).json({ success: false, message: err.message });
    }
  });

  app.get('/api/settings/youtube/auth-url', (req, res) => {
    try {
      const port = req.socket.localPort || 4780;
      const redirectUri = `http://127.0.0.1:${port}/api/youtube/oauth-callback`;
      const url = publisherApi.getYoutubeAuthUrl(secretsStore, redirectUri);
      res.json({ success: true, url, redirectUri });
    } catch (err) {
      res.status(400).json({ success: false, message: err.message });
    }
  });

  app.get('/api/youtube/oauth-callback', async (req, res) => {
    try {
      const port = req.socket.localPort || 4780;
      const redirectUri = `http://127.0.0.1:${port}/api/youtube/oauth-callback`;
      await publisherApi.exchangeYoutubeCode(secretsStore, req.query.code, redirectUri);
      res.send('<html><body style="font-family:sans-serif;background:#0f172a;color:#fff;padding:40px"><h2>Đã kết nối YouTube thành công!</h2><p>Bạn có thể đóng tab này và quay lại ứng dụng Social MMO Suite.</p></body></html>');
    } catch (err) {
      res.status(400).send(`Lỗi OAuth: ${err.message}`);
    }
  });

  app.delete('/api/settings/youtube', (req, res) => {
    res.json({ success: true, secrets: secretsStore.clearYoutube() });
  });

  app.delete('/api/settings/sheets', (req, res) => {
    res.json({ success: true, secrets: secretsStore.clearSheetsWebhook(), message: 'Đã xóa Google Sheets Webhook.' });
  });

  app.delete('/api/settings/secrets/all', (req, res) => {
    const summary = secretsStore.clearAllSecrets();
    taskRunner.log('Đã xóa toàn bộ API Keys đã lưu khỏi két bảo mật.');
    res.json({ success: true, secrets: summary, message: 'Đã xóa toàn bộ API Keys!' });
  });

  app.post('/api/settings/vault-password', (req, res) => {
    try {
      const { newPassword, currentPassword } = req.body || {};
      const summary = secretsStore.setVaultPassword({ newPassword, currentPassword });
      taskRunner.log('Đã cập nhật Mật khẩu két bảo mật API.');
      res.json({ success: true, secrets: summary, message: 'Đã thiết lập Mật khẩu két thành công!' });
    } catch (err) {
      res.status(err.statusCode || 400).json({ success: false, code: err.code, message: err.message });
    }
  });

  app.delete('/api/settings/vault-password', (req, res) => {
    try {
      const { currentPassword } = req.body || {};
      const summary = secretsStore.disableVaultPassword({ currentPassword });
      taskRunner.log('Đã tắt Mật khẩu két (API Keys chỉ hiển thị dạng ẩn).');
      res.json({ success: true, secrets: summary, message: 'Đã tắt Mật khẩu két.' });
    } catch (err) {
      res.status(err.statusCode || 400).json({ success: false, code: err.code, message: err.message });
    }
  });

  app.post('/api/settings/secrets/reveal', (req, res) => {
    try {
      const { password, provider, index } = req.body || {};
      const revealed = secretsStore.revealSecret({ password, provider, index });
      res.json({ success: true, ...revealed });
    } catch (err) {
      res.status(err.statusCode || 400).json({
        success: false,
        code: err.code,
        remainSec: err.remainSec,
        remainingAttempts: err.remainingAttempts,
        message: err.message
      });
    }
  });

  app.post('/api/settings/engine', (req, res) => {
    const summary = secretsStore.updateSettings(req.body || {});
    res.json({ success: true, secrets: summary });
  });

  // --- UNIFIED 50-ACCOUNT SESSION VAULT ---
  app.get('/api/accounts/:platform', (req, res) => {
    const { platform } = req.params;
    if (platform !== 'facebook' && platform !== 'tiktok') {
      return res.status(400).json({ success: false, message: 'Platform không hợp lệ.' });
    }
    return res.json({
      success: true,
      accounts: sessionVault.list(platform),
      limit: MAX_ACCOUNTS_PER_PLATFORM,
      storage: sessionVault.getStorageStats()
    });
  });

  app.post('/api/accounts/:platform', (req, res) => {
    try {
      const acc = sessionVault.addSingleAccount(req.params.platform, req.body || {});
      taskRunner.log(`Đã thêm tài khoản ${req.params.platform}: ${acc.identifier}`);
      res.json({ success: true, account: acc, storage: sessionVault.getStorageStats() });
    } catch (err) {
      res.status(400).json({ success: false, message: err.message });
    }
  });

  app.post('/api/accounts/:platform/import', (req, res) => {
    try {
      const { text } = req.body || {};
      const result = sessionVault.importBulkText(req.params.platform, text);
      taskRunner.log(`Nhập hàng loạt ${req.params.platform}: +${result.addedCount} mới, ${result.updatedCount} cập nhật, bỏ qua vượt giới hạn ${result.skippedCapCount}.`);
      res.json({
        success: true,
        result,
        accounts: sessionVault.list(req.params.platform),
        storage: sessionVault.getStorageStats()
      });
    } catch (err) {
      res.status(400).json({ success: false, message: err.message });
    }
  });

  app.post('/api/accounts/id/:id/cookies', (req, res) => {
    try {
      const updated = sessionVault.importCookiesForAccount(req.params.id, req.body && req.body.cookies);
      taskRunner.log(`Đã nạp Cookie vào Session Vault cho ${updated.identifier} (${updated.sessionSizeBytes} bytes).`);
      res.json({ success: true, account: updated, storage: sessionVault.getStorageStats() });
    } catch (err) {
      res.status(400).json({ success: false, message: err.message });
    }
  });

  app.post('/api/accounts/id/:id/interactive-login', (req, res) => {
    const acc = sessionVault.getRawById(req.params.id);
    if (!acc) return res.status(404).json({ success: false, message: 'Không tìm thấy tài khoản.' });
    res.json({ success: true, message: 'Đang mở cửa sổ đăng nhập tạm thời (sẽ tự lưu Session & xóa rác sau khi đăng nhập)...' });
    taskRunner.runTask(`login_${acc.id}`, { label: `Đăng nhập ${acc.identifier}`, accountId: acc.id }, async ({ log }) => {
      await interactiveLogin(acc, sessionVault, { onLog: log });
    }).catch((err) => taskRunner.log(`Lỗi đăng nhập: ${err.message}`, { accountId: acc.id }));
    return undefined;
  });

  app.post('/api/accounts/id/:id/check-live', (req, res) => {
    const acc = sessionVault.getRawById(req.params.id);
    if (!acc) return res.status(404).json({ success: false, message: 'Không tìm thấy tài khoản.' });
    const engineSettings = secretsStore.getRawSecrets().settings;
    res.json({ success: true, message: 'Đang kiểm tra phiên chạy ngầm...' });
    taskRunner.runTask(`check_${acc.id}`, { label: `Check Live ${acc.identifier}`, accountId: acc.id }, async ({ log }) => {
      if (acc.platform === 'facebook') {
        await facebookFarm.checkAccountLive(acc, sessionVault, { headless: engineSettings.headless }, log);
      } else {
        await tiktokFarm.checkAccountLive(acc, sessionVault, { headless: engineSettings.headless }, log);
      }
    }).catch((err) => taskRunner.log(`Check Live lỗi: ${err.message}`, { accountId: acc.id }));
    return undefined;
  });

  app.post('/api/accounts/id/:id/auto-login', (req, res) => {
    const acc = sessionVault.getRawById(req.params.id);
    if (!acc || acc.platform !== 'facebook') {
      return res.status(400).json({ success: false, message: 'Chỉ hỗ trợ tự động đăng nhập UID/Pass/2FA cho Facebook.' });
    }
    const engineSettings = secretsStore.getRawSecrets().settings;
    res.json({ success: true, message: 'Đang đăng nhập ngầm bằng UID/Pass/2FA...' });
    taskRunner.runTask(`autologin_${acc.id}`, { label: `Auto Login ${acc.identifier}`, accountId: acc.id }, async ({ log }) => {
      await facebookFarm.autoLoginAccount(acc, sessionVault, { headless: engineSettings.headless }, log);
    }).catch((err) => taskRunner.log(`Auto Login lỗi: ${err.message}`, { accountId: acc.id }));
    return undefined;
  });

  app.delete('/api/accounts/id/:id/session', (req, res) => {
    const updated = sessionVault.clearSessionState(req.params.id);
    if (!updated) return res.status(404).json({ success: false, message: 'Không tìm thấy tài khoản.' });
    res.json({ success: true, account: updated, storage: sessionVault.getStorageStats() });
  });

  app.delete('/api/accounts/id/:id', (req, res) => {
    const removed = sessionVault.deleteAccount(req.params.id);
    if (!removed) return res.status(404).json({ success: false, message: 'Không tìm thấy tài khoản.' });
    res.json({ success: true, storage: sessionVault.getStorageStats() });
  });

  // --- FARM / WARMUP ---
  app.post('/api/farm/run', (req, res) => {
    const { platform, accountIds = [], options = {} } = req.body || {};
    if (!Array.isArray(accountIds) || accountIds.length === 0) {
      return res.status(400).json({ success: false, message: 'Vui lòng chọn ít nhất 1 tài khoản để nuôi.' });
    }
    const engineSettings = secretsStore.getRawSecrets().settings;
    const headless = options.headless !== undefined ? Boolean(options.headless) : engineSettings.headless;
    res.json({ success: true, message: `Đã đưa ${accountIds.length} nick ${platform} vào hàng chờ nuôi ngầm.` });

    taskRunner.runTask(`farm_${platform}_${Date.now()}`, { label: `Nuôi ${accountIds.length} nick ${platform}` }, async ({ log, isCancelled }) => {
      for (const accId of accountIds) {
        if (isCancelled()) break;
        const acc = sessionVault.getRawById(accId);
        if (!acc) continue;
        try {
          if (acc.platform === 'facebook') {
            await facebookFarm.runWarmup(acc, sessionVault, { ...options, headless }, log, isCancelled);
          } else {
            await tiktokFarm.runWarmup(acc, sessionVault, { ...options, headless }, log, isCancelled);
          }
        } catch (err) {
          log(`[Farm] Lỗi nick ${acc.identifier}: ${err.message}`);
        }
      }
      log('[Farm] Đã hoàn tất đợt nuôi nick.');
    }).catch((err) => taskRunner.log(`Lỗi Farm: ${err.message}`));
    return undefined;
  });

  // --- PUBLISHING (API FIRST + TRADITIONAL HEADLESS FALLBACK) ---
  app.post('/api/publish/meta-post', async (req, res) => {
    try {
      const result = await publisherApi.publishFanpagePost(secretsStore, req.body || {}, (m) => taskRunner.log(m));
      res.json({ success: true, ...result });
    } catch (err) {
      res.status(400).json({ success: false, message: err.message });
    }
  });

  app.post('/api/publish/meta-story', async (req, res) => {
    try {
      const result = await publisherApi.publishFanpageStory(secretsStore, req.body || {}, (m) => taskRunner.log(m));
      res.json({ success: true, ...result });
    } catch (err) {
      res.status(400).json({ success: false, message: err.message });
    }
  });

  app.post('/api/publish/fb-groups', (req, res) => {
    const { accountId, groupUrls, content, imagePaths, delaySec } = req.body || {};
    const acc = sessionVault.getRawById(accountId);
    if (!acc || acc.platform !== 'facebook') {
      return res.status(400).json({ success: false, message: 'Vui lòng chọn nick Facebook hợp lệ.' });
    }
    const headless = secretsStore.getRawSecrets().settings.headless;
    res.json({ success: true, message: 'Đang chạy ngầm đăng bài vào hội nhóm Facebook...' });
    taskRunner.runTask(`post_groups_${acc.id}`, { label: `Đăng nhóm (${acc.identifier})`, accountId: acc.id }, async ({ log, isCancelled }) => {
      await recruitment.postToGroups(acc, sessionVault, { groupUrls, content, imagePaths, delaySec, headless }, log, isCancelled);
    }).catch((err) => taskRunner.log(`Lỗi đăng nhóm: ${err.message}`, { accountId: acc.id }));
    return undefined;
  });

  app.post('/api/publish/fb-profile-story', (req, res) => {
    const { accountId, mode, content, imagePaths } = req.body || {};
    const acc = sessionVault.getRawById(accountId);
    if (!acc || acc.platform !== 'facebook') {
      return res.status(400).json({ success: false, message: 'Vui lòng chọn nick Facebook hợp lệ.' });
    }
    const headless = secretsStore.getRawSecrets().settings.headless;
    res.json({ success: true, message: 'Đang đăng lên Facebook cá nhân/Story chạy ngầm...' });
    taskRunner.runTask(`post_prof_${acc.id}`, { label: `Đăng ${mode} (${acc.identifier})`, accountId: acc.id }, async ({ log }) => {
      await recruitment.postToProfileOrStory(acc, sessionVault, { mode, content, imagePaths, headless }, log);
    }).catch((err) => taskRunner.log(`Lỗi đăng Profile/Story: ${err.message}`, { accountId: acc.id }));
    return undefined;
  });

  app.post('/api/publish/tiktok', (req, res) => {
    const { accountId, videoPath, caption, hashtags } = req.body || {};
    const acc = sessionVault.getRawById(accountId);
    if (!acc || acc.platform !== 'tiktok') {
      return res.status(400).json({ success: false, message: 'Vui lòng chọn nick TikTok hợp lệ.' });
    }
    const headless = secretsStore.getRawSecrets().settings.headless;
    res.json({ success: true, message: 'Đang đăng video TikTok truyền thống (chạy ngầm)...' });
    taskRunner.runTask(`post_tt_${acc.id}`, { label: `Đăng TikTok @${acc.identifier}`, accountId: acc.id }, async ({ log }) => {
      await tiktokFarm.postVideoTraditional(acc, sessionVault, { videoPath, caption, hashtags, headless }, log);
    }).catch((err) => taskRunner.log(`Lỗi đăng TikTok: ${err.message}`, { accountId: acc.id }));
    return undefined;
  });

  app.post('/api/publish/youtube', async (req, res) => {
    try {
      const result = await publisherApi.uploadYoutubeVideo(secretsStore, req.body || {}, (m) => taskRunner.log(m));
      res.json({ success: true, ...result });
    } catch (err) {
      res.status(400).json({ success: false, message: err.message });
    }
  });

  // --- GROUPS ---
  app.get('/api/groups', (req, res) => {
    res.json({ success: true, groups: groupStore.list() });
  });

  app.post('/api/groups/add', (req, res) => {
    const { urls = [] } = req.body || {};
    const list = (Array.isArray(urls) ? urls : String(urls).split(/\r?\n/))
      .map((u) => u.trim())
      .filter(Boolean)
      .map((u) => ({ url: u, name: u }));
    res.json({ success: true, groups: groupStore.upsertMany(list) });
  });

  app.delete('/api/groups', (req, res) => {
    const url = req.body && req.body.url;
    res.json({ success: true, groups: groupStore.remove(url) });
  });

  app.post('/api/groups/scan', (req, res) => {
    const { accountId, keyword, maxGroups } = req.body || {};
    const acc = sessionVault.getRawById(accountId);
    if (!acc || acc.platform !== 'facebook') {
      return res.status(400).json({ success: false, message: 'Vui lòng chọn nick Facebook để quét nhóm.' });
    }
    const headless = secretsStore.getRawSecrets().settings.headless;
    res.json({ success: true, message: 'Đang quét danh sách nhóm chạy ngầm...' });
    taskRunner.runTask(`scan_groups_${acc.id}`, { label: `Quét nhóm (${acc.identifier})`, accountId: acc.id }, async ({ log }) => {
      await recruitment.scanGroups(acc, sessionVault, groupStore, { keyword, maxGroups, headless }, log);
    }).catch((err) => taskRunner.log(`Lỗi quét nhóm: ${err.message}`));
    return undefined;
  });

  app.post('/api/groups/join', (req, res) => {
    const { accountId, groupUrls, delaySec } = req.body || {};
    const acc = sessionVault.getRawById(accountId);
    if (!acc || acc.platform !== 'facebook') {
      return res.status(400).json({ success: false, message: 'Vui lòng chọn nick Facebook để tham gia nhóm.' });
    }
    const headless = secretsStore.getRawSecrets().settings.headless;
    res.json({ success: true, message: 'Đang tự động tham gia nhóm chạy ngầm...' });
    taskRunner.runTask(`join_groups_${acc.id}`, { label: `Tham gia nhóm (${acc.identifier})`, accountId: acc.id }, async ({ log, isCancelled }) => {
      await recruitment.joinGroups(acc, sessionVault, groupStore, { groupUrls, delaySec, headless }, log, isCancelled);
    }).catch((err) => taskRunner.log(`Lỗi tham gia nhóm: ${err.message}`));
    return undefined;
  });

  // --- TOPICS & AI CONTENT ---
  app.get('/api/topics', (req, res) => {
    res.json({ success: true, topics: topicStore.list() });
  });

  app.post('/api/topics', (req, res) => {
    try {
      const topic = topicStore.saveTopic(req.body || {});
      res.json({ success: true, topic, topics: topicStore.list() });
    } catch (err) {
      res.status(400).json({ success: false, message: err.message });
    }
  });

  app.delete('/api/topics/:id', (req, res) => {
    topicStore.remove(req.params.id);
    res.json({ success: true, topics: topicStore.list() });
  });

  app.post('/api/ai/generate', async (req, res) => {
    try {
      const result = await contentAi.generateContent(secretsStore, req.body || {});
      res.json({ success: true, ...result });
    } catch (err) {
      res.status(400).json({ success: false, message: err.message });
    }
  });

  // --- SCHEDULES ---
  app.get('/api/schedules', (req, res) => {
    res.json({ success: true, schedules: scheduleStore.list() });
  });

  app.post('/api/schedules', (req, res) => {
    try {
      const item = scheduleStore.create(req.body || {});
      res.json({ success: true, schedule: item, schedules: scheduleStore.list() });
    } catch (err) {
      res.status(400).json({ success: false, message: err.message });
    }
  });

  app.post('/api/schedules/:id/run', async (req, res) => {
    try {
      const item = await scheduleStore.runById(req.params.id);
      res.json({ success: true, schedule: item, schedules: scheduleStore.list() });
    } catch (err) {
      res.status(400).json({ success: false, message: err.message, schedules: scheduleStore.list() });
    }
  });

  app.delete('/api/schedules/:id', (req, res) => {
    scheduleStore.remove(req.params.id);
    res.json({ success: true, schedules: scheduleStore.list() });
  });

  let httpServer = null;

  async function startServer(port = 0, host = '127.0.0.1') {
    scheduleStore.startWorker(30000);
    return new Promise((resolve, reject) => {
      httpServer = http.createServer(app);
      httpServer.on('error', reject);
      httpServer.listen(port, host, () => {
        const addr = httpServer.address();
        resolve({ port: addr.port, host, url: `http://${host}:${addr.port}` });
      });
    });
  }

  async function stopServer() {
    scheduleStore.stopWorker();
    taskRunner.cancelAll();
    if (httpServer) {
      await new Promise((resolve) => httpServer.close(resolve));
      httpServer = null;
    }
  }

  return {
    app,
    startServer,
    stopServer,
    apiToken: resolvedApiToken,
    securityInfo: {
      encryptionMode: master.mode,
      requireAuthToken
    },
    services: {
      licenseManager,
      secretsStore,
      sessionVault,
      taskRunner,
      topicStore,
      groupStore,
      scheduleStore
    }
  };
}

module.exports = {
  createApp
};
