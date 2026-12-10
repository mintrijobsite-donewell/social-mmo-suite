const http = require('http');
const https = require('https');

function defaultIpv4Fetch(url, init = {}) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url);
    const transport = parsed.protocol === 'http:' ? http : https;
    const req = transport.request(
      parsed,
      {
        method: init.method || 'GET',
        headers: init.headers || {},
        family: 4,
        timeout: 15000
      },
      (res) => {
        let raw = '';
        res.on('data', (chunk) => { raw += chunk; });
        res.on('end', () => {
          resolve({
            ok: res.statusCode >= 200 && res.statusCode < 300,
            status: res.statusCode || 0,
            async json() {
              return raw ? JSON.parse(raw) : {};
            }
          });
        });
      }
    );
    req.on('timeout', () => req.destroy(new Error('Kết nối tới máy chủ kích hoạt bị quá thời gian.')));
    req.on('error', reject);
    if (init.body !== undefined) req.write(init.body);
    req.end();
  });
}

function normalizeServerUrl(serverUrl) {
  return String(serverUrl || '').trim().replace(/\/+$/, '');
}

function assertServerUrl(serverUrl) {
  const clean = normalizeServerUrl(serverUrl);
  if (!clean) {
    const err = new Error(
      'Chưa cấu hình máy chủ kích hoạt tự động (Cloudflare Worker). Bạn vẫn có thể Copy Mã Máy gửi Torisu để nhận Key thủ công!'
    );
    err.statusCode = 400;
    err.code = 'LICENSE_SERVER_NOT_CONFIGURED';
    throw err;
  }
  return clean;
}

async function callWorkerJson(fetchFn, url, { method = 'GET', body = null } = {}) {
  const res = await fetchFn(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.message || `Máy chủ kích hoạt trả về HTTP ${res.status}`);
    err.statusCode = res.status;
    err.code = data.code || 'WORKER_ERROR';
    throw err;
  }
  return data;
}

async function requestAutoTrial(serverUrl, { hwid, name = '', contact = '' }, fetchFn = defaultIpv4Fetch) {
  const base = assertServerUrl(serverUrl);
  return callWorkerJson(fetchFn, `${base}/api/trial`, {
    method: 'POST',
    body: { hwid, name, contact }
  });
}

async function submitActivationRequest(serverUrl, { hwid, name, contact, note = '' }, fetchFn = defaultIpv4Fetch) {
  const base = assertServerUrl(serverUrl);
  return callWorkerJson(fetchFn, `${base}/api/request`, {
    method: 'POST',
    body: { hwid, name, contact, note }
  });
}

async function pollActivationStatus(serverUrl, hwid, fetchFn = defaultIpv4Fetch) {
  const base = assertServerUrl(serverUrl);
  return callWorkerJson(fetchFn, `${base}/api/poll?hwid=${encodeURIComponent(hwid)}`, {
    method: 'GET'
  });
}

module.exports = {
  requestAutoTrial,
  submitActivationRequest,
  pollActivationStatus
};
