const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const https = require('https');
const path = require('path');

const GRAPH_VERSION = 'v21.0';
const GRAPH_BASE = 'https://graph.facebook.com';
const GRAPH_VIDEO_BASE = 'https://graph-video.facebook.com';

function requestJson(targetUrl, { method = 'GET', headers = {}, body = null } = {}) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(targetUrl);
    const transport = parsed.protocol === 'http:' ? http : https;
    const req = transport.request(parsed, { method, headers }, (res) => {
      let raw = '';
      res.on('data', (c) => { raw += c; });
      res.on('end', () => {
        let data = {};
        try {
          data = raw ? JSON.parse(raw) : {};
        } catch {
          data = { raw };
        }
        resolve({ status: res.statusCode || 0, data, raw });
      });
    });
    req.on('error', reject);
    if (body !== null && body !== undefined) req.write(body);
    req.end();
  });
}

function buildMultipart(fields = {}, fileField = null) {
  const boundary = `----TorisuBound${crypto.randomBytes(10).toString('hex')}`;
  const chunks = [];
  for (const [k, v] of Object.entries(fields)) {
    if (v === undefined || v === null) continue;
    chunks.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${String(v)}\r\n`, 'utf8'));
  }
  if (fileField && fileField.buffer) {
    chunks.push(Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="${fileField.name}"; filename="${fileField.filename || 'file.bin'}"\r\nContent-Type: ${fileField.contentType || 'application/octet-stream'}\r\n\r\n`,
      'utf8'
    ));
    chunks.push(fileField.buffer);
    chunks.push(Buffer.from('\r\n', 'utf8'));
  }
  chunks.push(Buffer.from(`--${boundary}--\r\n`, 'utf8'));
  return { boundary, body: Buffer.concat(chunks) };
}

function mimeFromExt(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.png') return 'image/png';
  if (ext === '.webp') return 'image/webp';
  if (ext === '.mp4') return 'video/mp4';
  if (ext === '.mov') return 'video/quicktime';
  return 'image/jpeg';
}

function toMetaScheduleUnix(scheduledAt) {
  if (!scheduledAt) return null;
  const ms = typeof scheduledAt === 'number' ? scheduledAt : Date.parse(scheduledAt);
  if (!Number.isFinite(ms)) throw new Error('Thời gian lên lịch Meta API không hợp lệ.');
  if (ms < Date.now() + 10 * 60000) {
    throw new Error('Meta Graph API yêu cầu thời gian hẹn giờ phải sau hiện tại ít nhất 10 phút.');
  }
  return Math.floor(ms / 1000);
}

async function publishFanpagePost(secretsStore, { pageId = '', message = '', imagePaths = [], link = '', scheduledAt = null }, log = console.log) {
  const page = typeof secretsStore.getMetaPage === 'function' ? secretsStore.getMetaPage(pageId) : null;
  const fallback = secretsStore.getRawSecrets();
  const metaPageId = (page && page.pageId) || (!pageId && fallback.metaPageId) || '';
  const metaAccessToken = (page && page.accessToken) || (!pageId && fallback.metaAccessToken) || '';
  const metaPageName = (page && page.pageName) || (!pageId && fallback.metaPageName) || '';
  if (!metaPageId || !metaAccessToken) {
    throw new Error(pageId ? `Không tìm thấy cấu hình Fanpage ID: ${pageId}` : 'Chưa cấu hình Meta Page ID & Access Token trong Cài đặt API.');
  }

  const schedUnix = toMetaScheduleUnix(scheduledAt);
  const validImages = (Array.isArray(imagePaths) ? imagePaths : []).filter((p) => p && fs.existsSync(p));

  log(`[Meta API] Đang xử lý đăng bài Fanpage "${metaPageName || metaPageId}"...`);

  // Case 1: Single or multi-image post
  if (validImages.length > 0) {
    const mediaIds = [];
    for (const imgPath of validImages) {
      const buf = fs.readFileSync(imgPath);
      const { boundary, body } = buildMultipart(
        { published: 'false', access_token: metaAccessToken },
        { name: 'source', filename: path.basename(imgPath), contentType: mimeFromExt(imgPath), buffer: buf }
      );
      const upResp = await requestJson(`${GRAPH_BASE}/${GRAPH_VERSION}/${encodeURIComponent(metaPageId)}/photos`, {
        method: 'POST',
        headers: { 'Content-Type': `multipart/form-data; boundary=${boundary}`, 'Content-Length': body.length },
        body
      });
      if (upResp.status < 200 || upResp.status >= 300 || !upResp.data.id) {
        const msg = (upResp.data && upResp.data.error && upResp.data.error.message) || `HTTP ${upResp.status}`;
        throw new Error(`Upload ảnh lên Meta API thất bại: ${msg}`);
      }
      mediaIds.push({ media_fbid: upResp.data.id });
    }

    const params = new URLSearchParams({
      message: String(message || ''),
      access_token: metaAccessToken
    });
    mediaIds.forEach((m, idx) => {
      params.append(`attached_media[${idx}]`, JSON.stringify(m));
    });
    if (schedUnix) {
      params.set('published', 'false');
      params.set('scheduled_publish_time', String(schedUnix));
    }

    const feedForm = params.toString();
    const feedResp = await requestJson(`${GRAPH_BASE}/${GRAPH_VERSION}/${encodeURIComponent(metaPageId)}/feed`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': Buffer.byteLength(feedForm) },
      body: feedForm
    });
    if (feedResp.status < 200 || feedResp.status >= 300 || !feedResp.data.id) {
      const msg = (feedResp.data && feedResp.data.error && feedResp.data.error.message) || `HTTP ${feedResp.status}`;
      throw new Error(`Đăng bài kèm ảnh Meta API lỗi: ${msg}`);
    }
    log(`[Meta API] Thành công! Post ID: ${feedResp.data.id}`);
    return { success: true, postId: feedResp.data.id, scheduledUnix: schedUnix };
  }

  // Case 2: Text / Link post
  const params = new URLSearchParams({
    message: String(message || ''),
    access_token: metaAccessToken
  });
  if (link) params.set('link', String(link).trim());
  if (schedUnix) {
    params.set('published', 'false');
    params.set('scheduled_publish_time', String(schedUnix));
  }

  const form = params.toString();
  const resp = await requestJson(`${GRAPH_BASE}/${GRAPH_VERSION}/${encodeURIComponent(metaPageId)}/feed`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': Buffer.byteLength(form) },
    body: form
  });
  if (resp.status < 200 || resp.status >= 300 || !resp.data.id) {
    const msg = (resp.data && resp.data.error && resp.data.error.message) || `HTTP ${resp.status}`;
    throw new Error(`Meta API từ chối đăng bài: ${msg}`);
  }
  log(`[Meta API] Đăng bài Fanpage thành công! ID: ${resp.data.id}`);
  return { success: true, postId: resp.data.id, scheduledUnix: schedUnix };
}

async function publishFanpageStory(secretsStore, { pageId = '', mediaPath }, log = console.log) {
  const page = typeof secretsStore.getMetaPage === 'function' ? secretsStore.getMetaPage(pageId) : null;
  const fallback = secretsStore.getRawSecrets();
  const metaPageId = (page && page.pageId) || (!pageId && fallback.metaPageId) || '';
  const metaAccessToken = (page && page.accessToken) || (!pageId && fallback.metaAccessToken) || '';
  const metaPageName = (page && page.pageName) || (!pageId && fallback.metaPageName) || '';
  if (!metaPageId || !metaAccessToken) {
    throw new Error(pageId ? `Không tìm thấy cấu hình Fanpage ID: ${pageId}` : 'Chưa cấu hình Meta Page ID & Access Token trong Cài đặt API.');
  }
  if (!mediaPath || !fs.existsSync(mediaPath)) {
    throw new Error(`Không tìm thấy file ảnh Story: ${mediaPath}`);
  }

  log(`[Meta API] Đang đăng Story ảnh lên Fanpage "${metaPageName || metaPageId}"...`);
  const buf = fs.readFileSync(mediaPath);
  const { boundary, body } = buildMultipart(
    { published: 'false', access_token: metaAccessToken },
    { name: 'source', filename: path.basename(mediaPath), contentType: mimeFromExt(mediaPath), buffer: buf }
  );
  const photoResp = await requestJson(`${GRAPH_BASE}/${GRAPH_VERSION}/${encodeURIComponent(metaPageId)}/photos`, {
    method: 'POST',
    headers: { 'Content-Type': `multipart/form-data; boundary=${boundary}`, 'Content-Length': body.length },
    body
  });
  if (photoResp.status < 200 || photoResp.status >= 300 || !photoResp.data.id) {
    const msg = (photoResp.data && photoResp.data.error && photoResp.data.error.message) || `HTTP ${photoResp.status}`;
    throw new Error(`Upload ảnh Story thất bại: ${msg}`);
  }

  const storyForm = new URLSearchParams({
    photo_id: photoResp.data.id,
    access_token: metaAccessToken
  }).toString();

  const storyResp = await requestJson(`${GRAPH_BASE}/${GRAPH_VERSION}/${encodeURIComponent(metaPageId)}/photo_stories`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': Buffer.byteLength(storyForm) },
    body: storyForm
  });

  if (storyResp.status < 200 || storyResp.status >= 300) {
    const msg = (storyResp.data && storyResp.data.error && storyResp.data.error.message) || `HTTP ${storyResp.status}`;
    throw new Error(`Đăng Story Fanpage lỗi: ${msg}`);
  }

  log(`[Meta API] Đã đăng Story lên Fanpage thành công!`);
  return { success: true, data: storyResp.data };
}

async function publishFanpageVideo(secretsStore, { pageId = '', videoPath, title = '', description = '', scheduledAt = null, isReel = false }, log = console.log) {
  const page = typeof secretsStore.getMetaPage === 'function' ? secretsStore.getMetaPage(pageId) : null;
  const fallback = secretsStore.getRawSecrets();
  const metaPageId = (page && page.pageId) || (!pageId && fallback.metaPageId) || '';
  const metaAccessToken = (page && page.accessToken) || (!pageId && fallback.metaAccessToken) || '';
  const metaPageName = (page && page.pageName) || (!pageId && fallback.metaPageName) || '';
  if (!metaPageId || !metaAccessToken) {
    throw new Error(pageId ? `Không tìm thấy cấu hình Fanpage ID: ${pageId}` : 'Chưa cấu hình Meta Page ID & Access Token trong Cài đặt API.');
  }
  if (!videoPath || !fs.existsSync(videoPath)) {
    throw new Error(`Không tìm thấy file video Fanpage: ${videoPath}`);
  }

  const schedUnix = toMetaScheduleUnix(scheduledAt);
  log(`[Meta API] Đang tải video ${isReel ? 'Reels' : '16:9'} lên Fanpage "${metaPageName || metaPageId}"...`);
  const buf = fs.readFileSync(videoPath);
  const fields = {
    access_token: metaAccessToken,
    title: String(title || '').slice(0, 255),
    description: String(description || title || '')
  };
  if (schedUnix) {
    fields.published = 'false';
    fields.scheduled_publish_time = String(schedUnix);
  }
  const { boundary, body } = buildMultipart(
    fields,
    { name: 'source', filename: path.basename(videoPath), contentType: mimeFromExt(videoPath), buffer: buf }
  );
  const resp = await requestJson(`${GRAPH_VIDEO_BASE}/${GRAPH_VERSION}/${encodeURIComponent(metaPageId)}/videos`, {
    method: 'POST',
    headers: { 'Content-Type': `multipart/form-data; boundary=${boundary}`, 'Content-Length': body.length },
    body
  });
  if (resp.status < 200 || resp.status >= 300 || !resp.data.id) {
    const msg = (resp.data && resp.data.error && resp.data.error.message) || `HTTP ${resp.status}`;
    throw new Error(`Đăng video Fanpage Meta API lỗi: ${msg}`);
  }
  log(`[Meta API] Đã tải video Fanpage thành công! ID: ${resp.data.id}`);
  return { success: true, videoId: resp.data.id, scheduledUnix: schedUnix };
}

function getYoutubeAuthUrl(secretsStore, redirectUri) {
  const { youtubeClient } = secretsStore.getRawSecrets();
  if (!youtubeClient || !youtubeClient.client_id) {
    throw new Error('Chưa nhập YouTube OAuth JSON trong Cài đặt API.');
  }
  const params = new URLSearchParams({
    client_id: youtubeClient.client_id,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly',
    access_type: 'offline',
    prompt: 'consent'
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

async function exchangeYoutubeCode(secretsStore, code, redirectUri) {
  const { youtubeClient } = secretsStore.getRawSecrets();
  if (!youtubeClient) throw new Error('Thiếu cấu hình YouTube OAuth.');
  const form = new URLSearchParams({
    code,
    client_id: youtubeClient.client_id,
    client_secret: youtubeClient.client_secret,
    redirect_uri: redirectUri,
    grant_type: 'authorization_code'
  }).toString();
  const resp = await requestJson('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': Buffer.byteLength(form) },
    body: form
  });
  if (resp.status < 200 || resp.status >= 300 || !resp.data.access_token) {
    throw new Error(resp.data.error_description || 'Không thể lấy YouTube OAuth token.');
  }
  secretsStore.saveYoutubeTokens({
    access_token: resp.data.access_token,
    refresh_token: resp.data.refresh_token || '',
    expiry_date: Date.now() + (Number(resp.data.expires_in) || 3600) * 1000
  });
  await fetchYoutubeChannelInfo(secretsStore).catch(() => {});
  return { success: true };
}

async function fetchYoutubeChannelInfo(secretsStore) {
  const accessToken = await getValidYoutubeToken(secretsStore);
  const resp = await requestJson('https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true', {
    method: 'GET',
    headers: { Authorization: `Bearer ${accessToken}` }
  });
  if (resp.status < 200 || resp.status >= 300) {
    const msg = (resp.data && resp.data.error && resp.data.error.message) || `HTTP ${resp.status}`;
    return { ok: false, channelTitle: '', channelId: '', message: `Không đọc được kênh YouTube: ${msg}` };
  }
  const item = resp.data && Array.isArray(resp.data.items) && resp.data.items[0];
  const channelId = (item && item.id) || '';
  const channelTitle = (item && item.snippet && item.snippet.title) || '';
  const curTokens = secretsStore.getRawSecrets().youtubeTokens || {};
  secretsStore.saveYoutubeTokens({
    ...curTokens,
    channelId,
    channelTitle
  });
  return {
    ok: true,
    channelId,
    channelTitle,
    message: channelTitle
      ? `Kênh YouTube đang kết nối: ${channelTitle}`
      : 'Đã kết nối Google OAuth nhưng tài khoản chưa tạo kênh YouTube.'
  };
}

async function getValidYoutubeToken(secretsStore) {
  const { youtubeClient, youtubeTokens } = secretsStore.getRawSecrets();
  if (!youtubeClient || !youtubeTokens) throw new Error('Chưa kết nối YouTube OAuth.');
  if (youtubeTokens.access_token && youtubeTokens.expiry_date > Date.now() + 120000) {
    return youtubeTokens.access_token;
  }
  if (!youtubeTokens.refresh_token) throw new Error('Thiếu YouTube refresh_token, vui lòng kết nối lại.');
  const form = new URLSearchParams({
    client_id: youtubeClient.client_id,
    client_secret: youtubeClient.client_secret,
    refresh_token: youtubeTokens.refresh_token,
    grant_type: 'refresh_token'
  }).toString();
  const resp = await requestJson('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': Buffer.byteLength(form) },
    body: form
  });
  if (resp.status < 200 || resp.status >= 300 || !resp.data.access_token) {
    throw new Error('Làm mới YouTube access token thất bại.');
  }
  secretsStore.saveYoutubeTokens({
    ...youtubeTokens,
    access_token: resp.data.access_token,
    expiry_date: Date.now() + (Number(resp.data.expires_in) || 3600) * 1000
  });
  return resp.data.access_token;
}

async function uploadYoutubeVideo(secretsStore, { filePath, title, description = '', tags = [], privacyStatus = 'public', publishAt = null }, log = console.log) {
  if (!filePath || !fs.existsSync(filePath)) {
    throw new Error(`Không tìm thấy file video YouTube: ${filePath}`);
  }
  const accessToken = await getValidYoutubeToken(secretsStore);
  const metadata = {
    snippet: {
      title: String(title || path.basename(filePath, path.extname(filePath))).slice(0, 100),
      description: String(description || ''),
      tags: Array.isArray(tags) ? tags : []
    },
    status: {
      privacyStatus: publishAt ? 'private' : privacyStatus,
      ...(publishAt ? { publishAt } : {})
    }
  };

  log(`[YouTube API] Khởi tạo upload "${metadata.snippet.title}"...`);
  const stat = fs.statSync(filePath);
  const initBody = JSON.stringify(metadata);
  const initResp = await new Promise((resolve, reject) => {
    const req = https.request(
      'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json; charset=UTF-8',
          'Content-Length': Buffer.byteLength(initBody),
          'X-Upload-Content-Length': stat.size,
          'X-Upload-Content-Type': 'video/mp4'
        }
      },
      (res) => {
        let raw = '';
        res.on('data', (c) => { raw += c; });
        res.on('end', () => resolve({ status: res.statusCode || 0, headers: res.headers, raw }));
      }
    );
    req.on('error', reject);
    req.write(initBody);
    req.end();
  });

  const uploadUrl = initResp.headers && initResp.headers.location;
  if (initResp.status < 200 || initResp.status >= 300 || !uploadUrl) {
    throw new Error(`YouTube API từ chối khởi tạo upload (HTTP ${initResp.status}).`);
  }

  const videoResp = await new Promise((resolve, reject) => {
    const u = new URL(uploadUrl);
    const req = https.request(
      u,
      { method: 'PUT', headers: { 'Content-Length': stat.size, 'Content-Type': 'video/mp4' } },
      (res) => {
        let raw = '';
        res.on('data', (c) => { raw += c; });
        res.on('end', () => {
          let data = {};
          try { data = JSON.parse(raw); } catch { data = { raw }; }
          resolve({ status: res.statusCode || 0, data });
        });
      }
    );
    req.on('error', reject);
    fs.createReadStream(filePath).pipe(req);
  });

  if (videoResp.status < 200 || videoResp.status >= 300 || !videoResp.data.id) {
    throw new Error(`Upload YouTube thất bại (HTTP ${videoResp.status}).`);
  }

  const videoUrl = `https://www.youtube.com/watch?v=${videoResp.data.id}`;
  log(`[YouTube API] Upload thành công: ${videoUrl}`);
  return { success: true, videoId: videoResp.data.id, videoUrl };
}

module.exports = {
  publishFanpagePost,
  publishFanpageStory,
  publishFanpageVideo,
  getYoutubeAuthUrl,
  exchangeYoutubeCode,
  fetchYoutubeChannelInfo,
  uploadYoutubeVideo
};
