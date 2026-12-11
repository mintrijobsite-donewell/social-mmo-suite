/**
 * Social MMO Suite — Cloudflare Worker License Server (Made by Torisu)
 * Supports:
 * - Cloudflare D1 (TORISU_DB) for strongly-consistent 1-3s Telegram approval
 * - Backward-compatible Cloudflare KV (TORISU_LICENSES) fallback & legacy trial check
 * - POST /api/trial       (Auto-issue 3-day trial once per HWID + notify Telegram)
 * - POST /api/request     (Send activation request to Torisu's Telegram with 1-tap buttons)
 * - GET  /api/poll?hwid=  (Client app polls for approval status and receives signed key)
 * - POST /telegram/webhook (Handles Torisu's 1-tap inline button approval/rejection)
 */

const HWID_REGEX = /^TRS-[A-F0-9]{4}-[A-F0-9]{4}-[A-F0-9]{4}$/i;

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type'
    }
  });
}

function bytesToBase64Url(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function pemToDerBytes(pem) {
  const b64 = String(pem || '')
    .replace(/-----BEGIN [^-]+-----/g, '')
    .replace(/-----END [^-]+-----/g, '')
    .replace(/\s+/g, '');
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

async function importEd25519PrivateKey(pem) {
  const der = pemToDerBytes(pem);
  return crypto.subtle.importKey('pkcs8', der.buffer, { name: 'Ed25519' }, false, ['sign']);
}

async function signLicensePayload(privPem, { issuedTo, plan, hwid, days, lifetime, nowMs = Date.now() }) {
  if (!privPem) {
    throw new Error('Missing TORISU_PRIVATE_KEY_PEM secret in Cloudflare Worker.');
  }
  const now = new Date(nowMs);
  let expiresAt = 'never';
  if (!lifetime) {
    const numDays = Math.max(1, Number(days) || 3);
    expiresAt = new Date(nowMs + numDays * 86400000).toISOString();
  }

  const payload = {
    app: 'social-mmo-suite',
    brand: 'Made by Torisu',
    issuedTo: String(issuedTo || 'Customer').slice(0, 80),
    plan: String(plan || (lifetime ? 'Lifetime' : 'Pro')),
    hwid: String(hwid).toUpperCase(),
    issuedAt: now.toISOString(),
    expiresAt
  };

  const encoder = new TextEncoder();
  const payloadB64Url = bytesToBase64Url(encoder.encode(JSON.stringify(payload)));
  const privKey = await importEd25519PrivateKey(privPem);
  const sigBuf = await crypto.subtle.sign({ name: 'Ed25519' }, privKey, encoder.encode(payloadB64Url));
  const sigB64Url = bytesToBase64Url(new Uint8Array(sigBuf));

  return {
    key: `TORISU-${payloadB64Url}.${sigB64Url}`,
    payload
  };
}

function cleanEnv(val) {
  return String(val || '').trim();
}

function safeParseJson(raw) {
  if (!raw) return null;
  if (typeof raw === 'object') return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function createStorage(env = {}) {
  const db = env.TORISU_DB || null;
  const kv = env.TORISU_LICENSES || null;

  if (db) {
    return {
      engine: 'D1',
      async getTrial(hwid) {
        const row = await db.prepare('SELECT data FROM trials WHERE hwid = ?').bind(hwid).first();
        if (row && row.data) return safeParseJson(row.data);
        if (kv) {
          const legacy = await kv.get(`trial:${hwid}`);
          return safeParseJson(legacy) || legacy;
        }
        return null;
      },
      async putTrial(hwid, obj) {
        const json = JSON.stringify(obj);
        await db
          .prepare(
            `INSERT INTO trials (hwid, issued_to, contact, issued_at, expires_at, data)
             VALUES (?, ?, ?, ?, ?, ?)
             ON CONFLICT(hwid) DO UPDATE SET
               issued_to = excluded.issued_to,
               contact = excluded.contact,
               issued_at = excluded.issued_at,
               expires_at = excluded.expires_at,
               data = excluded.data`
          )
          .bind(
            hwid,
            String(obj.issuedTo || ''),
            String(obj.contact || ''),
            String(obj.issuedAt || ''),
            String(obj.expiresAt || ''),
            json
          )
          .run();
      },
      async getRequest(hwid, { fallbackKv = false } = {}) {
        const row = await db.prepare('SELECT data FROM requests WHERE hwid = ?').bind(hwid).first();
        if (row && row.data) return safeParseJson(row.data);
        if (fallbackKv && kv) {
          const legacy = await kv.get(`req:${hwid}`);
          return safeParseJson(legacy);
        }
        return null;
      },
      async putRequest(hwid, obj, nowMs = Date.now()) {
        const json = JSON.stringify(obj);
        const updatedAt = obj.approvedAt || obj.requestedAt || new Date(nowMs).toISOString();
        await db
          .prepare(
            `INSERT INTO requests (hwid, status, name, contact, note, plan, key_value, expires_at, data, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(hwid) DO UPDATE SET
               status = excluded.status,
               name = excluded.name,
               contact = excluded.contact,
               note = excluded.note,
               plan = excluded.plan,
               key_value = excluded.key_value,
               expires_at = excluded.expires_at,
               data = excluded.data,
               updated_at = excluded.updated_at`
          )
          .bind(
            hwid,
            String(obj.status || 'pending'),
            String(obj.name || ''),
            String(obj.contact || ''),
            String(obj.note || ''),
            String(obj.plan || ''),
            String(obj.key || ''),
            String(obj.expiresAt || ''),
            json,
            String(updatedAt)
          )
          .run();
      }
    };
  }

  if (kv) {
    return {
      engine: 'KV',
      async getTrial(hwid) {
        const raw = await kv.get(`trial:${hwid}`);
        return safeParseJson(raw) || raw;
      },
      async putTrial(hwid, obj) {
        await kv.put(`trial:${hwid}`, JSON.stringify(obj));
      },
      async getRequest(hwid) {
        const raw = await kv.get(`req:${hwid}`);
        return safeParseJson(raw);
      },
      async putRequest(hwid, obj) {
        await kv.put(`req:${hwid}`, JSON.stringify(obj));
      }
    };
  }

  return null;
}

async function callTelegram(env, fetchFn, method, body) {
  const token = cleanEnv(env.TELEGRAM_BOT_TOKEN);
  if (!token) return { ok: false, description: 'Chưa cấu hình TELEGRAM_BOT_TOKEN.' };
  const url = `https://api.telegram.org/bot${token}/${method}`;
  const resp = await fetchFn(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  return resp.json().catch(() => ({ ok: false, description: `HTTP ${resp.status}` }));
}

function buildApprovalKeyboard(hwid) {
  return {
    inline_keyboard: [
      [
        { text: '✅ Cấp 7 ngày', callback_data: `approve:7:${hwid}` },
        { text: '✅ Cấp 30 ngày', callback_data: `approve:30:${hwid}` }
      ],
      [
        { text: '✅ Cấp 1 năm', callback_data: `approve:365:${hwid}` },
        { text: '👑 Vĩnh viễn', callback_data: `approve:lifetime:${hwid}` }
      ],
      [
        { text: '❌ Từ chối', callback_data: `reject:${hwid}` }
      ]
    ]
  };
}

function createWorkerHandler({ fetchFn = fetch, nowFn = () => Date.now() } = {}) {
  return async function handleRequest(request, env = {}) {
    if (request.method === 'OPTIONS') {
      return jsonResponse({ ok: true }, 204);
    }

    const url = new URL(request.url);
    const path = url.pathname;
    const storage = createStorage(env);

    if (path === '/health' && request.method === 'GET') {
      return jsonResponse({
        ok: true,
        service: 'torisu-license-worker',
        brand: 'Made by Torisu',
        storage: storage ? storage.engine : 'NONE'
      });
    }

    if (!storage) {
      return jsonResponse({ ok: false, message: 'Chưa gắn D1 (TORISU_DB) hoặc KV (TORISU_LICENSES).' }, 500);
    }

    // 1. Auto-Trial 3 days (once per HWID)
    if (path === '/api/trial' && request.method === 'POST') {
      const body = await request.json().catch(() => ({}));
      const hwid = String(body.hwid || '').trim().toUpperCase();
      if (!HWID_REGEX.test(hwid)) {
        return jsonResponse({ ok: false, message: 'Mã máy HWID không hợp lệ.' }, 400);
      }

      const existingTrial = await storage.getTrial(hwid);
      if (existingTrial) {
        return jsonResponse(
          {
            ok: false,
            code: 'TRIAL_ALREADY_USED',
            message: 'Máy này đã nhận gói Dùng thử 3 ngày trước đó. Vui lòng gửi yêu cầu kích hoạt tới Torisu.'
          },
          409
        );
      }

      const issuedTo = String(body.name || 'Trial User').trim() || 'Trial User';
      const contact = String(body.contact || '').trim();
      const nowMs = nowFn();
      const signed = await signLicensePayload(cleanEnv(env.TORISU_PRIVATE_KEY_PEM), {
        issuedTo,
        plan: 'Trial 3 ngày',
        hwid,
        days: 3,
        lifetime: false,
        nowMs
      });

      const trialRecord = {
        hwid,
        issuedTo,
        contact,
        issuedAt: signed.payload.issuedAt,
        expiresAt: signed.payload.expiresAt
      };
      await storage.putTrial(hwid, trialRecord);
      await storage.putRequest(
        hwid,
        {
          status: 'approved',
          key: signed.key,
          plan: signed.payload.plan,
          expiresAt: signed.payload.expiresAt,
          name: issuedTo,
          contact,
          approvedAt: signed.payload.issuedAt
        },
        nowMs
      );

      const trialAdminChatId = cleanEnv(env.TELEGRAM_ADMIN_CHAT_ID);
      if (trialAdminChatId) {
        await callTelegram(env, fetchFn, 'sendMessage', {
          chat_id: trialAdminChatId,
          text:
            `🎁 NGƯỜI DÙNG MỚI DÙNG THỬ 3 NGÀY\n` +
            `• Tên: ${issuedTo}\n` +
            `• Liên hệ: ${contact || 'Không có'}\n` +
            `• Mã máy: ${hwid}\n` +
            `• Hết hạn: ${signed.payload.expiresAt}`
        }).catch(() => {});
      }

      return jsonResponse({
        ok: true,
        key: signed.key,
        plan: signed.payload.plan,
        expiresAt: signed.payload.expiresAt,
        message: 'Đã cấp gói Dùng thử 3 ngày thành công!'
      });
    }

    // 2. Request Manual / 1-Tap Approval on Telegram
    if (path === '/api/request' && request.method === 'POST') {
      const body = await request.json().catch(() => ({}));
      const hwid = String(body.hwid || '').trim().toUpperCase();
      const name = String(body.name || '').trim();
      const contact = String(body.contact || '').trim();
      const note = String(body.note || '').trim();

      if (!HWID_REGEX.test(hwid)) {
        return jsonResponse({ ok: false, message: 'Mã máy HWID không hợp lệ.' }, 400);
      }
      if (!name || !contact) {
        return jsonResponse({ ok: false, message: 'Vui lòng nhập Tên và Zalo/SĐT để Torisu tiện xác nhận.' }, 400);
      }

      const nowMs = nowFn();
      const record = {
        status: 'pending',
        hwid,
        name,
        contact,
        note,
        requestedAt: new Date(nowMs).toISOString(),
        key: '',
        plan: '',
        expiresAt: ''
      };
      await storage.putRequest(hwid, record, nowMs);

      const adminChatId = cleanEnv(env.TELEGRAM_ADMIN_CHAT_ID);
      let telegramOk = false;
      let telegramError = '';
      if (adminChatId) {
        const tgRes = await callTelegram(env, fetchFn, 'sendMessage', {
          chat_id: adminChatId,
          text:
            `🔔 YÊU CẦU KÍCH HOẠT SOCIAL MMO SUITE\n` +
            `• Khách hàng: ${name}\n` +
            `• Zalo/SĐT: ${contact}\n` +
            `• Mã máy: ${hwid}\n` +
            (note ? `• Ghi chú: ${note}\n` : '') +
            `\n👇 Chạm 1 nút để cấp key tự động vào app khách:`,
          reply_markup: buildApprovalKeyboard(hwid)
        });
        telegramOk = Boolean(tgRes && tgRes.ok);
        if (!telegramOk) {
          telegramError = (tgRes && tgRes.description) || 'Không gửi được tới Telegram API.';
        }
      } else {
        telegramError = 'Thiếu TELEGRAM_ADMIN_CHAT_ID.';
      }

      return jsonResponse({
        ok: true,
        status: 'pending',
        telegramOk,
        telegramError,
        message: 'Đã gửi yêu cầu tới Telegram của Torisu. App sẽ tự mở khóa ngay khi được duyệt!'
      });
    }

    // 3. Client Poll for Approval Status
    if (path === '/api/poll' && request.method === 'GET') {
      const hwid = String(url.searchParams.get('hwid') || '').trim().toUpperCase();
      if (!HWID_REGEX.test(hwid)) {
        return jsonResponse({ ok: false, message: 'Mã máy HWID không hợp lệ.' }, 400);
      }
      const record = await storage.getRequest(hwid, { fallbackKv: false });
      if (!record) {
        return jsonResponse({ ok: true, status: 'none' });
      }
      return jsonResponse({
        ok: true,
        status: record.status || 'pending',
        key: record.key || '',
        plan: record.plan || '',
        expiresAt: record.expiresAt || '',
        message: record.message || ''
      });
    }

    // 4. Telegram Webhook (1-Tap Approval + /start reply)
    if (path === '/telegram/webhook' && request.method === 'POST') {
      const expectedSecret = cleanEnv(env.TELEGRAM_WEBHOOK_SECRET);
      if (expectedSecret) {
        const headerSecret = request.headers.get('X-Telegram-Bot-Api-Secret-Token');
        if (headerSecret !== expectedSecret) {
          return jsonResponse({ ok: false, message: 'Invalid webhook secret.' }, 403);
        }
      }

      const update = await request.json().catch(() => ({}));
      const adminChatId = cleanEnv(env.TELEGRAM_ADMIN_CHAT_ID);

      if (update.message && update.message.chat) {
        const msgText = String(update.message.text || '').trim();
        if (msgText.startsWith('/start') || msgText.startsWith('/id')) {
          const senderChatId = String(update.message.chat.id);
          await callTelegram(env, fetchFn, 'sendMessage', {
            chat_id: senderChatId,
            text:
              `✅ Bot duyệt Key Social MMO Suite đang hoạt động!\n` +
              `• Chat ID của bạn là: ${senderChatId}\n` +
              (adminChatId
                ? (senderChatId === adminChatId
                    ? '• Trùng khớp với TELEGRAM_ADMIN_CHAT_ID hiện tại.'
                    : '⚠️ Chat ID này chưa khớp TELEGRAM_ADMIN_CHAT_ID đang cấu hình trên Worker.')
                : '')
          }).catch(() => {});
        }
        return jsonResponse({ ok: true });
      }

      const cb = update.callback_query;
      if (!cb) {
        return jsonResponse({ ok: true });
      }

      if (adminChatId && String(cb.from && cb.from.id) !== adminChatId) {
        await callTelegram(env, fetchFn, 'answerCallbackQuery', {
          callback_query_id: cb.id,
          text: 'Bạn không có quyền duyệt key!',
          show_alert: true
        }).catch(() => {});
        return jsonResponse({ ok: false, message: 'Unauthorized Telegram user.' }, 403);
      }

      const data = String(cb.data || '');
      const parts = data.split(':');
      const action = parts[0];

      if (action === 'approve' && parts.length === 3) {
        const duration = parts[1];
        const hwid = parts[2].toUpperCase();
        const prev = (await storage.getRequest(hwid, { fallbackKv: true })) || { name: 'Khách hàng', contact: '' };

        const isLifetime = duration === 'lifetime';
        const days = isLifetime ? 0 : Math.max(1, parseInt(duration, 10) || 30);
        const plan = isLifetime ? 'Lifetime' : days >= 365 ? 'Pro 1 Năm' : `Pro ${days} Ngày`;
        const nowMs = nowFn();

        const signed = await signLicensePayload(cleanEnv(env.TORISU_PRIVATE_KEY_PEM), {
          issuedTo: prev.name || 'Khách hàng',
          plan,
          hwid,
          days,
          lifetime: isLifetime,
          nowMs
        });

        await storage.putRequest(
          hwid,
          {
            ...prev,
            status: 'approved',
            key: signed.key,
            plan,
            expiresAt: signed.payload.expiresAt,
            approvedAt: signed.payload.issuedAt,
            message: `Đã được duyệt gói ${plan}!`
          },
          nowMs
        );

        await callTelegram(env, fetchFn, 'answerCallbackQuery', {
          callback_query_id: cb.id,
          text: `Đã cấp gói ${plan} cho ${hwid}!`
        }).catch(() => {});

        if (cb.message) {
          await callTelegram(env, fetchFn, 'editMessageText', {
            chat_id: cb.message.chat.id,
            message_id: cb.message.message_id,
            text:
              `✅ ĐÃ DUYỆT CẤP KEY (${plan})\n` +
              `• Khách: ${prev.name || 'N/A'} (${prev.contact || 'N/A'})\n` +
              `• Mã máy: ${hwid}\n` +
              `• Hết hạn: ${signed.payload.expiresAt}`
          }).catch(() => {});
        }
        return jsonResponse({ ok: true, status: 'approved', hwid, plan });
      }

      if (action === 'reject' && parts.length === 2) {
        const hwid = parts[1].toUpperCase();
        const prev = (await storage.getRequest(hwid, { fallbackKv: true })) || {};
        const nowMs = nowFn();
        await storage.putRequest(
          hwid,
          {
            ...prev,
            status: 'rejected',
            key: '',
            message: 'Yêu cầu chưa được duyệt. Vui lòng liên hệ trực tiếp Torisu.'
          },
          nowMs
        );

        await callTelegram(env, fetchFn, 'answerCallbackQuery', {
          callback_query_id: cb.id,
          text: `Đã từ chối yêu cầu cho ${hwid}.`
        }).catch(() => {});

        if (cb.message) {
          await callTelegram(env, fetchFn, 'editMessageText', {
            chat_id: cb.message.chat.id,
            message_id: cb.message.message_id,
            text: `❌ ĐÃ TỪ CHỐI YÊU CẦU\n• Khách: ${prev.name || 'N/A'}\n• Mã máy: ${hwid}`
          }).catch(() => {});
        }
        return jsonResponse({ ok: true, status: 'rejected', hwid });
      }

      return jsonResponse({ ok: true });
    }

    return jsonResponse({ ok: false, message: 'Not Found' }, 404);
  };
}

export { createWorkerHandler, signLicensePayload };
export default {
  fetch: createWorkerHandler()
};
