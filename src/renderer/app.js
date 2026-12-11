(() => {
  const PAGE_META = {
    dashboard: { title: 'Tổng quan', help: 'dashboard' },
    accounts: { title: 'Kho Tài Khoản', help: 'accounts_fb' },
    farm: { title: 'Nuôi Nick', help: 'farm_fb' },
    publish: { title: 'Đăng Bài & Lên Lịch', help: 'publish_meta_api' },
    groups: { title: 'Nhóm Facebook', help: 'groups_scan' },
    news: { title: 'Tin Tức Nóng', help: 'news_radar' },
    ai: { title: 'Nội Dung AI', help: 'ai_content' },
    settings: { title: 'Cài Đặt & API', help: 'api_gemini' }
  };

  const TOUR_STEPS = [
    {
      title: '1. Thanh Menu & Nút Hướng Dẫn (?)',
      body: 'Bên trái là các chức năng chính của phần mềm. Ở mọi màn hình và từng ô tính năng đều có nút (?) màu xanh — bấm vào là hiện hướng dẫn từng bước bằng tiếng Việt cực dễ hiểu.'
    },
    {
      title: '2. Kho 50 Nick FB + 50 Nick TikTok Siêu Nhẹ',
      body: 'Phần mềm dùng Session Vault mã hóa (~50KB/nick) thay vì tạo hàng chục thư mục Chrome nặng hàng chục GB. Bạn chỉ cần nạp Cookie hoặc đăng nhập QR 1 lần, mọi tác vụ sau đó chạy ngầm hoàn toàn!'
    },
    {
      title: '3. Dán & Ẩn API Key Dễ Dàng',
      body: 'Trong mục "Cài Đặt & API Keys", bạn có hướng dẫn chi tiết cách tạo Gemini Key, Meta Fanpage Token, YouTube OAuth... Chỉ cần dán vào bấm Lưu, key sẽ tự ẩn đi và có nút Test kết nối.'
    },
    {
      title: '4. Đăng Bài Thông Minh (API + Truyền Thống)',
      body: 'Fanpage & Story & YouTube ưu tiên chạy qua API cực nhẹ; Hội nhóm Facebook & TikTok chạy ngầm bằng phiên đăng nhập an toàn. Bạn cũng có thể hẹn giờ ở tab Lịch Đăng!'
    }
  ];

  const state = {
    currentTab: 'dashboard',
    accPlatform: 'facebook',
    accounts: { facebook: [], tiktok: [] },
    groups: [],
    topics: [],
    schedules: [],
    newsItems: [],
    newsMeta: null,
    activeNewsResult: null,
    metaSlots: ['08:30', '11:30', '19:30'],
    scannedCombos: [],
    helpTopics: {},
    secretsSummary: null,
    apiToken: '',
    revealTimer: null,
    pollTimer: null,
    license: null,
    licCountdownTimer: null,
    tourIndex: 0
  };

  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));

  function toast(msg, isError = false) {
    const box = $('#toast-box');
    const el = document.createElement('div');
    el.className = `toast ${isError ? 'error' : ''}`;
    el.textContent = msg;
    box.appendChild(el);
    setTimeout(() => el.remove(), 4000);
  }

  function appendLog(timestamp, message) {
    const box = $('#console-logs');
    const row = document.createElement('div');
    row.className = 'log-line';
    row.innerHTML = `<span class="log-time">[${timestamp || new Date().toLocaleTimeString('vi-VN')}]</span><span></span>`;
    row.lastElementChild.textContent = message;
    box.appendChild(row);
    box.scrollTop = box.scrollHeight;
  }

  async function api(url, options = {}) {
    const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
    if (state.apiToken) {
      headers['X-Torisu-Token'] = state.apiToken;
    }
    const res = await fetch(url, {
      ...options,
      headers
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (data.code === 'LICENSE_REQUIRED') {
        await checkLicense();
      }
      throw new Error(data.message || `HTTP ${res.status}`);
    }
    return data;
  }

  const VALID_THEMES = ['midnight', 'cozy', 'aurora'];

  function normalizeTheme(theme) {
    if (theme === 'light') return 'cozy';
    if (theme === 'dark') return 'midnight';
    return VALID_THEMES.includes(theme) ? theme : 'midnight';
  }

  function applyTheme(theme) {
    const resolved = normalizeTheme(theme);
    document.documentElement.setAttribute('data-theme', resolved);
    localStorage.setItem('torisu_theme', resolved);
    $$('.theme-opt').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.setTheme === resolved);
    });
  }

  const SnowEngine = (() => {
    let rafId = null;
    let flakes = [];
    let active = true;

    function initFlakes(w, h) {
      flakes = Array.from({ length: 34 }, () => ({
        x: Math.random() * w,
        y: Math.random() * h,
        r: 1.1 + Math.random() * 2.2,
        vy: 0.35 + Math.random() * 0.65,
        vx: (Math.random() - 0.5) * 0.35,
        phase: Math.random() * Math.PI * 2
      }));
    }

    function step() {
      const canvas = $('#noel-snow-canvas');
      if (!canvas || !active || document.hidden) {
        rafId = null;
        return;
      }
      const ctx = canvas.getContext('2d');
      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);

      const flakeColor = getComputedStyle(document.documentElement)
        .getPropertyValue('--snow-color')
        .trim() || 'rgba(255,255,255,0.75)';
      ctx.fillStyle = flakeColor;

      for (const f of flakes) {
        f.phase += 0.015;
        f.x += f.vx + Math.sin(f.phase) * 0.25;
        f.y += f.vy;
        if (f.y > h + 6) {
          f.y = -6;
          f.x = Math.random() * w;
        }
        if (f.x > w + 6) f.x = -6;
        if (f.x < -6) f.x = w + 6;
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fill();
      }

      rafId = requestAnimationFrame(step);
    }

    function resize() {
      const canvas = $('#noel-snow-canvas');
      if (!canvas) return;
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
      if (flakes.length === 0) initFlakes(canvas.width, canvas.height);
    }

    function setEnabled(enabled) {
      active = Boolean(enabled);
      if (active) {
        resize();
        if (!rafId && !document.hidden) {
          rafId = requestAnimationFrame(step);
        }
      } else if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    }

    window.addEventListener('resize', resize);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && active && !rafId) {
        rafId = requestAnimationFrame(step);
      }
    });

    return { setEnabled };
  })();

  function applyNoelFx(enabled) {
    const isOn = Boolean(enabled);
    document.documentElement.setAttribute('data-noel', isOn ? 'on' : 'off');
    localStorage.setItem('torisu_noel_fx', isOn ? '1' : '0');
    const btn = $('#btn-toggle-noel');
    if (btn) {
      btn.textContent = isOn ? '❄️ Noel: Bật' : '❄️ Noel: Tắt';
    }
    SnowEngine.setEnabled(isOn);
  }

  function openExternalUrl(url) {
    if (window.torisuDesktop && window.torisuDesktop.openExternal) {
      window.torisuDesktop.openExternal(url);
    } else {
      window.open(url, '_blank');
    }
  }

  async function pickLocalFiles(opts) {
    if (window.torisuDesktop && window.torisuDesktop.pickFiles) {
      return window.torisuDesktop.pickFiles(opts);
    }
    toast('Hãy nhập đường dẫn file trực tiếp vào ô hoặc chạy qua cửa sổ ứng dụng Desktop.', true);
    return [];
  }

  async function pickLocalFolder(opts) {
    if (window.torisuDesktop && window.torisuDesktop.pickFolder) {
      return window.torisuDesktop.pickFolder(opts);
    }
    toast('Hãy dán đường dẫn thư mục trực tiếp vào ô hoặc chạy qua cửa sổ ứng dụng Desktop.', true);
    return '';
  }

  // --- HELP DRAWER ---
  async function loadHelpTopics() {
    const res = await api('/api/help');
    state.helpTopics = res.topics || {};
  }

  function openHelpDrawer(topicId) {
    const topic = state.helpTopics[topicId] || state.helpTopics.dashboard;
    if (!topic) return;
    $('#help-title').textContent = topic.title;
    const prereqHtml = topic.prerequisites && topic.prerequisites.length
      ? `<div class="help-section"><h4>Cần chuẩn bị</h4><ul>${topic.prerequisites.map((p) => `<li>${escapeHtml(p)}</li>`).join('')}</ul></div>`
      : '';
    const stepsHtml = topic.steps && topic.steps.length
      ? `<div class="help-section"><h4>Các bước thực hiện</h4><ol>${topic.steps.map((s) => `<li>${escapeHtml(s)}</li>`).join('')}</ol></div>`
      : '';
    const tipsHtml = topic.tips && topic.tips.length
      ? `<div class="help-section"><h4>Lưu ý an toàn</h4><ul>${topic.tips.map((t) => `<li>${escapeHtml(t)}</li>`).join('')}</ul></div>`
      : '';
    const linkHtml = topic.externalLink
      ? `<button class="btn btn-cyan btn-sm" id="help-ext-btn">🌐 Mở trang lấy Key</button>`
      : '';

    $('#help-body').innerHTML = `
      <p style="color:var(--text-muted);margin-bottom:14px;">${escapeHtml(topic.summary)}</p>
      ${prereqHtml}${stepsHtml}${tipsHtml}${linkHtml}
    `;
    if (topic.externalLink) {
      $('#help-ext-btn').onclick = () => openExternalUrl(topic.externalLink);
    }
    $('#help-drawer').classList.remove('hidden');
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // --- ONBOARDING TOUR ---
  function showTour(startAt = 0) {
    state.tourIndex = startAt;
    renderTourStep();
    $('#tour-modal').classList.remove('hidden');
  }

  function renderTourStep() {
    const step = TOUR_STEPS[state.tourIndex];
    $('#tour-title').textContent = step.title;
    $('#tour-body').textContent = step.body;
    $('#tour-step-badge').textContent = `Bước ${state.tourIndex + 1}/${TOUR_STEPS.length}`;
    $('#btn-tour-prev').disabled = state.tourIndex === 0;
    $('#btn-tour-next').textContent = state.tourIndex === TOUR_STEPS.length - 1 ? 'Hoàn tất' : 'Tiếp theo';
  }

  // --- LICENSE ---
  function stopLicensePolling() {
    if (state.pollTimer) {
      clearInterval(state.pollTimer);
      state.pollTimer = null;
    }
  }

  async function pollOnceForApproval(quiet = false) {
    try {
      const res = await api('/api/license/poll');
      if (res.status === 'approved' && res.valid) {
        stopLicensePolling();
        toast('Đã duyệt bản quyền! Đang mở khóa phần mềm...');
        await onLicenseUnlocked();
        return true;
      }
      if (res.status === 'rejected') {
        stopLicensePolling();
        $('#lic-poll-status').textContent = res.message || 'Yêu cầu chưa được duyệt.';
        $('#lic-poll-status').style.color = 'var(--rose)';
      } else if (!quiet) {
        $('#lic-poll-status').textContent = '⏳ Vẫn đang chờ Torisu duyệt trên Telegram...';
        $('#lic-poll-status').style.color = 'var(--cyan)';
      }
    } catch {
      if (!quiet) toast('Không kết nối được máy chủ kiểm tra duyệt.', true);
    }
    return false;
  }

  function startLicensePolling() {
    stopLicensePolling();
    state.pollTimer = setInterval(() => pollOnceForApproval(true), 2500);
  }

  async function onLicenseUnlocked() {
    await checkLicense();
    renderMetaSlots();
    await loadNewsMeta().catch(() => {});
    await refreshAll();
    if (!localStorage.getItem('torisu_tour_seen')) {
      showTour(0);
    }
  }

  function stopLicenseCountdownTimer() {
    if (state.licCountdownTimer) {
      clearInterval(state.licCountdownTimer);
      state.licCountdownTimer = null;
    }
  }

  function formatLicenseCountdown(lic) {
    if (!lic) return null;
    if (lic.isLifetime || !lic.expiresAt || lic.expiresAt === 'never') {
      return {
        text: '👑 Bản quyền Vĩnh viễn',
        cls: 'lifetime',
        tooltip: 'Bản quyền không giới hạn thời gian',
        expired: false
      };
    }
    const expMs = Date.parse(lic.expiresAt);
    const remainMs = expMs - Date.now();
    if (!Number.isFinite(expMs) || remainMs <= 0) {
      return {
        text: '⛔ Bản quyền đã hết hạn',
        cls: 'danger',
        tooltip: Number.isFinite(expMs) ? `Hết hạn: ${new Date(expMs).toLocaleString('vi-VN')}` : 'Bản quyền đã hết hạn',
        expired: true
      };
    }
    const totalMins = Math.floor(remainMs / 60000);
    const days = Math.floor(totalMins / (60 * 24));
    const hours = Math.floor((totalMins % (60 * 24)) / 60);
    const mins = totalMins % 60;
    let text = '';
    if (days >= 1) {
      text = `⏳ Còn ${days} ngày ${hours} giờ`;
    } else if (hours >= 1) {
      text = `⏳ Còn ${hours} giờ ${mins} phút`;
    } else {
      text = `⏳ Còn ${Math.max(1, mins)} phút`;
    }
    const cls = remainMs <= 12 * 3600000 ? 'danger' : remainMs <= 48 * 3600000 ? 'warn' : 'ok';
    return {
      text,
      cls,
      tooltip: `Hết hạn: ${new Date(expMs).toLocaleString('vi-VN')}`,
      expired: false
    };
  }

  function renderLicenseCountdown() {
    const el = $('#sidebar-lic-countdown');
    if (!el) return;
    const info = formatLicenseCountdown(state.license);
    if (!info) {
      el.classList.add('hidden');
      el.textContent = '';
      el.title = '';
      return;
    }
    el.className = `lic-countdown ${info.cls}`;
    el.textContent = info.text;
    el.title = info.tooltip || '';
    if (info.expired) {
      stopLicenseCountdownTimer();
      checkLicense().catch(() => {});
    }
  }

  function startLicenseCountdownTimer() {
    stopLicenseCountdownTimer();
    if (!state.license || state.license.isLifetime || !state.license.expiresAt || state.license.expiresAt === 'never') {
      return;
    }
    state.licCountdownTimer = setInterval(renderLicenseCountdown, 60000);
  }

  async function checkLicense() {
    const res = await api('/api/license/status');
    $('#lic-hwid').textContent = res.hwid || 'UNKNOWN';
    if (!res.valid) {
      state.license = null;
      stopLicenseCountdownTimer();
      renderLicenseCountdown();
      $('#license-overlay').classList.remove('hidden');
      return false;
    }
    stopLicensePolling();
    $('#license-overlay').classList.add('hidden');
    state.license = res.license || null;
    if (res.license) {
      $('#sidebar-plan').textContent = `${res.license.plan} • v1.0`;
    }
    renderLicenseCountdown();
    startLicenseCountdownTimer();
    return true;
  }

  // --- DONATE TECHCOMBANK VIETQR ---
  async function loadDonateQr(amount = 0) {
    try {
      const res = await api(`/api/donate/qr?amount=${encodeURIComponent(amount)}`);
      $('#donate-qr-wrap').innerHTML = res.svg;
    } catch (e) {
      $('#donate-qr-wrap').textContent = e.message;
    }
  }

  function openDonateModal() {
    $$('.donate-amt-btn').forEach((b) => b.classList.toggle('btn-cyan', b.dataset.amt === '0'));
    $('#donate-modal').classList.remove('hidden');
    loadDonateQr(0);
  }

  // --- NAVIGATION ---
  function switchTab(tab) {
    state.currentTab = tab;
    $$('.nav-item').forEach((el) => el.classList.toggle('active', el.dataset.tab === tab));
    $$('.tab-panel').forEach((el) => el.classList.toggle('hidden', el.id !== `tab-${tab}`));
    const meta = PAGE_META[tab] || PAGE_META.dashboard;
    $('#page-title').textContent = meta.title;
    $('#page-help-btn').dataset.help = meta.help;
  }

  // --- DATA REFRESH ---
  async function refreshAll() {
    const [dash, fbAccs, ttAccs, groupsRes, topicsRes, schedRes] = await Promise.all([
      api('/api/dashboard/summary'),
      api('/api/accounts/facebook'),
      api('/api/accounts/tiktok'),
      api('/api/groups'),
      api('/api/topics'),
      api('/api/schedules')
    ]);

    state.accounts.facebook = fbAccs.accounts || [];
    state.accounts.tiktok = ttAccs.accounts || [];
    state.groups = groupsRes.groups || [];
    state.topics = topicsRes.topics || [];
    state.schedules = schedRes.schedules || [];

    renderDashboard(dash);
    renderAccountsTable();
    renderAccountSelectors();
    renderGroups();
    renderTopics();
    renderSchedules();
    renderSecrets(dash.secrets);
  }

  function renderDashboard(dash) {
    const st = dash.storage;
    $('#dash-fb-count').textContent = `${st.facebook.count} / ${st.facebook.max}`;
    $('#dash-fb-live').textContent = `${st.facebook.live} nick LIVE • ${st.facebook.withSession} có Session`;
    $('#dash-tt-count').textContent = `${st.tiktok.count} / ${st.tiktok.max}`;
    $('#dash-tt-live').textContent = `${st.tiktok.live} nick LIVE • ${st.tiktok.withSession} có Session`;
    const totalReady = (st.facebook.withSession || 0) + (st.tiktok.withSession || 0);
    const totalAccs = (st.facebook.count || 0) + (st.tiktok.count || 0);
    if ($('#dash-vault-ready')) {
      $('#dash-vault-ready').textContent = `${totalReady} / ${totalAccs}`;
    }
    $('#dash-pending-sch').textContent = String(dash.pendingSchedulesCount || 0);
    $('#dash-groups-count').textContent = `${dash.groupsCount || 0} hội nhóm đã lưu`;

    $('#lbl-fb-cap').textContent = `${st.facebook.count}/${st.facebook.max}`;
    $('#lbl-tt-cap').textContent = `${st.tiktok.count}/${st.tiktok.max}`;

    if (dash.browser && dash.browser.found) {
      $('#sidebar-browser-status').textContent = `Engine: ${dash.browser.name}`;
    } else {
      $('#sidebar-browser-status').textContent = 'Chưa thấy Chrome/Edge!';
    }

    const sec = dash.secrets;
    $('#dash-api-status').innerHTML = `
      <div class="row-gap" style="justify-content:space-between;">
        <span>Gemini AI</span>
        <span class="badge ${sec.gemini.configured ? 'badge-green' : 'badge-slate'}">${sec.gemini.configured ? `${sec.gemini.count} Key đã ẩn` : 'Chưa cài'}</span>
      </div>
      <div class="row-gap" style="justify-content:space-between;">
        <span>Meta Graph API (Fanpage/Story)</span>
        <span class="badge ${sec.meta.configured ? 'badge-green' : 'badge-slate'}">${sec.meta.configured ? escapeHtml(sec.meta.pageName || sec.meta.pageId) : 'Chưa cài'}</span>
      </div>
      <div class="row-gap" style="justify-content:space-between;">
        <span>YouTube OAuth API</span>
        <span class="badge ${sec.youtube.connected ? 'badge-green' : 'badge-slate'}">${sec.youtube.connected ? 'Đã kết nối' : 'Chưa kết nối'}</span>
      </div>
    `;
  }

  function statusBadge(status) {
    if (status === 'LIVE') return '<span class="badge badge-green">LIVE</span>';
    if (status === 'CHECKPOINT') return '<span class="badge badge-red">CHECKPOINT</span>';
    if (status === 'LOGIN_REQUIRED') return '<span class="badge badge-amber">Cần Login</span>';
    return '<span class="badge badge-slate">Mới</span>';
  }

  function renderAccountsTable() {
    const list = state.accounts[state.accPlatform] || [];
    const tbody = $('#accounts-tbody');
    if (list.length === 0) {
      tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:var(--text-muted);padding:24px;">Chưa có tài khoản ${state.accPlatform} nào. Bấm "+ Thêm 1 nick" hoặc "Nhập hàng loạt" ở trên (tối đa 50 nick).</td></tr>`;
      return;
    }

    tbody.innerHTML = list.map((acc, idx) => {
      const autoLoginBtn = acc.platform === 'facebook' && acc.hasPassword
        ? `<button class="btn btn-sm" data-acc-act="autologin" data-id="${acc.id}">Auto Login</button>`
        : '';
      return `
        <tr>
          <td style="text-align:center;font-weight:700;color:var(--text-muted);font-variant-numeric:tabular-nums;">${String(idx + 1).padStart(2, '0')}</td>
          <td>
            <div style="font-weight:700;">${escapeHtml(acc.displayName || acc.identifier)}</div>
            <div class="stat-sub selectable">${escapeHtml(acc.identifier)} ${acc.has2FA ? '• 2FA' : ''}</div>
          </td>
          <td>${statusBadge(acc.status)}</td>
          <td>
            <span class="badge ${acc.hasSession ? 'badge-cyan' : 'badge-slate'}">
              ${acc.hasSession ? 'Đã lưu phiên' : 'Chưa có phiên'}
            </span>
          </td>
          <td class="stat-sub">${escapeHtml(acc.lastLog || '')}</td>
          <td>
            <div class="row-gap">
              <button class="btn btn-sm btn-cyan" data-acc-act="cookie" data-id="${acc.id}">Nạp Cookie</button>
              <button class="btn btn-sm" data-acc-act="qr" data-id="${acc.id}">Đăng nhập QR/Tạm</button>
              ${autoLoginBtn}
              <button class="btn btn-sm btn-emerald" data-acc-act="check" data-id="${acc.id}">Check Live</button>
              <button class="btn btn-sm btn-danger" data-acc-act="del" data-id="${acc.id}">Xóa</button>
            </div>
          </td>
        </tr>
      `;
    }).join('');
  }

  function getSelectedValues(selId) {
    const el = $(`#${selId}`);
    if (!el) return [];
    return Array.from(el.selectedOptions).map((o) => o.value).filter(Boolean);
  }

  function restoreSelectedValues(selId, values) {
    const el = $(`#${selId}`);
    if (!el || !Array.isArray(values) || values.length === 0) return;
    const set = new Set(values);
    Array.from(el.options).forEach((o) => {
      o.selected = set.has(o.value);
    });
  }

  function updateSelectedCountBadges() {
    const fbEl = $('#pub-fb-selected-count');
    if (fbEl) {
      const n = getSelectedValues('pub-fb-account').length;
      fbEl.textContent = `Đã chọn: ${n} nick`;
    }
    const ttEl = $('#pub-tt-selected-count');
    if (ttEl) {
      const n = getSelectedValues('pub-tt-account').length;
      ttEl.textContent = `Đã chọn: ${n} nick`;
    }
    const profEl = $('#pub-prof-selected-count');
    if (profEl) {
      const n = getSelectedValues('pub-prof-account').length;
      profEl.textContent = `Đã chọn: ${n} nick`;
    }
    const storyEl = $('#pub-story-selected-count');
    if (storyEl) {
      const n = getSelectedValues('pub-story-account').length;
      storyEl.textContent = `Đã chọn: ${n} nick`;
    }
    const seedEl = $('#seed-tt-selected-count');
    if (seedEl) {
      const n = getSelectedValues('seed-tt-select').length;
      seedEl.textContent = `Đã chọn: ${n} nick`;
    }
    const comboTtEl = $('#combo-tt-selected-count');
    if (comboTtEl) {
      const n = getSelectedValues('combo-tt-account').length;
      comboTtEl.textContent = `Đã chọn: ${n} nick`;
    }
  }

  function selectAccountsByMode(selectId, platform, mode) {
    const el = $(`#${selectId}`);
    if (!el) return;
    const list = state.accounts[platform] || [];
    const liveIds = new Set(list.filter((a) => a.status === 'LIVE').map((a) => a.id));
    Array.from(el.options).forEach((opt) => {
      if (!opt.value) { opt.selected = false; return; }
      if (mode === 'live') opt.selected = liveIds.has(opt.value);
      else if (mode === 'all') opt.selected = true;
      else opt.selected = false;
    });
    updateSelectedCountBadges();
  }

  function switchPublishSubtab(target) {
    $$('[data-pub-tab]').forEach((b) => b.classList.toggle('active', b.dataset.pubTab === target));
    $$('.pub-panel').forEach((p) => p.classList.toggle('hidden', p.id !== `pub-${target}`));
  }

  function renderAccountSelectors() {
    const prevFarmFb = getSelectedValues('farm-fb-select');
    const prevPubFb = getSelectedValues('pub-fb-account');
    const prevProfFb = getSelectedValues('pub-prof-account');
    const prevStoryFb = getSelectedValues('pub-story-account');
    const prevGrpFb = $('#grp-fb-account') ? $('#grp-fb-account').value : '';
    const prevFarmTt = getSelectedValues('farm-tt-select');
    const prevSeedTt = getSelectedValues('seed-tt-select');
    const prevComboTt = getSelectedValues('combo-tt-account');
    const prevPubTt = getSelectedValues('pub-tt-account');

    const fbOpts = state.accounts.facebook.map(
      (a, idx) => `<option value="${a.id}">${String(idx + 1).padStart(2, '0')}. ${escapeHtml(a.displayName || a.identifier)} [${a.status}]</option>`
    ).join('');
    const ttOpts = state.accounts.tiktok.map(
      (a, idx) => `<option value="${a.id}">${String(idx + 1).padStart(2, '0')}. @${escapeHtml(a.identifier)} [${a.status}]</option>`
    ).join('');

    $('#farm-fb-select').innerHTML = fbOpts;
    $('#pub-fb-account').innerHTML = fbOpts || '<option value="">-- Chưa có nick FB --</option>';
    if ($('#pub-prof-account')) $('#pub-prof-account').innerHTML = fbOpts || '<option value="">-- Chưa có nick FB --</option>';
    if ($('#pub-story-account')) $('#pub-story-account').innerHTML = fbOpts || '<option value="">-- Chưa có nick FB --</option>';
    $('#grp-fb-account').innerHTML = fbOpts || '<option value="">-- Chưa có nick FB --</option>';

    $('#farm-tt-select').innerHTML = ttOpts;
    if ($('#seed-tt-select')) $('#seed-tt-select').innerHTML = ttOpts;
    if ($('#combo-tt-account')) $('#combo-tt-account').innerHTML = ttOpts;
    $('#pub-tt-account').innerHTML = ttOpts || '<option value="">-- Chưa có nick TikTok --</option>';

    restoreSelectedValues('farm-fb-select', prevFarmFb);
    restoreSelectedValues('pub-fb-account', prevPubFb);
    restoreSelectedValues('pub-prof-account', prevProfFb);
    restoreSelectedValues('pub-story-account', prevStoryFb);
    if (prevGrpFb && state.accounts.facebook.some((a) => a.id === prevGrpFb)) {
      $('#grp-fb-account').value = prevGrpFb;
    }
    restoreSelectedValues('farm-tt-select', prevFarmTt);
    restoreSelectedValues('seed-tt-select', prevSeedTt);
    restoreSelectedValues('combo-tt-account', prevComboTt);
    restoreSelectedValues('pub-tt-account', prevPubTt);
    updateSelectedCountBadges();
  }

  const META_SLOT_PRESETS = {
    standard: ['08:30', '11:30', '19:30'],
    post: ['07:30', '11:30', '16:30', '20:00'],
    story: ['08:00', '12:00', '17:30', '21:00'],
    dense: ['07:00', '09:30', '12:00', '15:30', '18:30', '21:00']
  };

  function renderMetaSlots() {
    const box = $('#meta-slots-container');
    if (!box) return;
    const sorted = Array.from(new Set(state.metaSlots)).sort();
    state.metaSlots = sorted;
    if (sorted.length === 0) {
      box.innerHTML = '<span class="stat-sub">Chưa chọn khung giờ nào. Bấm mẫu nhanh hoặc thêm giờ bên dưới.</span>';
    } else {
      box.innerHTML = sorted.map((t) => `
        <span class="slot-chip">
          <span>${escapeHtml(t)}</span>
          <button type="button" title="Xóa khung giờ này" data-del-slot="${escapeHtml(t)}">×</button>
        </span>
      `).join('');
    }
    const days = Math.max(1, Math.min(30, parseInt(($('#meta-spread-days') && $('#meta-spread-days').value) || '1', 10)));
    const sumEl = $('#meta-slots-summary');
    if (sumEl) {
      sumEl.textContent = `${sorted.length} khung giờ/ngày • Dự kiến ${sorted.length * days} bài`;
    }
  }

  function buildScheduledIsoList() {
    const startInput = $('#meta-start-date');
    const today = new Date();
    const fallbackDate = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    const baseStr = (startInput && startInput.value) ? startInput.value : fallbackDate;
    const [y, m, d] = baseStr.split('-').map((n) => parseInt(n, 10));
    const days = Math.max(1, Math.min(30, parseInt(($('#meta-spread-days') && $('#meta-spread-days').value) || '1', 10)));
    const out = [];
    for (let offset = 0; offset < days; offset++) {
      for (const hhmm of state.metaSlots) {
        const [hh, mm] = hhmm.split(':').map((n) => parseInt(n, 10));
        const dt = new Date(y, m - 1, d + offset, hh || 0, mm || 0, 0, 0);
        if (Number.isFinite(dt.getTime())) out.push(dt.toISOString());
      }
    }
    return out;
  }

  function renderGroups() {
    const prevGroups = getSelectedValues('pub-fb-groups-select');
    $('#grp-total-lbl').textContent = String(state.groups.length);
    const tbody = $('#groups-tbody');
    if (state.groups.length === 0) {
      tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:var(--text-muted);padding:20px;">Chưa có nhóm nào. Hãy quét nhóm hoặc dán link ở trên.</td></tr>';
    } else {
      tbody.innerHTML = state.groups.map((g) => `
        <tr>
          <td><input type="checkbox" class="grp-chk" value="${escapeHtml(g.url)}" /></td>
          <td>${escapeHtml(g.name)}</td>
          <td class="stat-sub selectable">${escapeHtml(g.url)}</td>
          <td><span class="badge ${g.joined ? 'badge-green' : 'badge-amber'}">${g.joined ? 'Đã tham gia' : 'Chưa tham gia'}</span></td>
          <td><button class="btn btn-sm btn-danger" data-del-grp="${escapeHtml(g.url)}">Xóa</button></td>
        </tr>
      `).join('');
    }
    $('#pub-fb-groups-select').innerHTML = state.groups
      .map((g, idx) => `<option value="${escapeHtml(g.url)}">${String(idx + 1).padStart(2, '0')}. ${escapeHtml(g.name)}</option>`)
      .join('');
    restoreSelectedValues('pub-fb-groups-select', prevGroups);
  }

  async function loadNewsMeta() {
    if (state.newsMeta) return;
    const res = await api('/api/news/meta');
    state.newsMeta = res;
    const catSel = $('#news-category');
    if (catSel && Array.isArray(res.categories)) {
      catSel.innerHTML = res.categories.map((c) => `<option value="${escapeHtml(c.id)}">${escapeHtml(c.label)}</option>`).join('');
    }
    const styleSel = $('#news-style');
    if (styleSel && Array.isArray(res.styles)) {
      styleSel.innerHTML = res.styles.map((s) => `<option value="${escapeHtml(s.id)}">${escapeHtml(s.label)}</option>`).join('');
    }
  }

  function renderNewsList() {
    const box = $('#news-list');
    const lbl = $('#news-count-lbl');
    if (!box) return;
    if (!state.newsItems || state.newsItems.length === 0) {
      if (lbl) lbl.textContent = '0 bài tin';
      box.innerHTML = '<div class="stat-sub" style="padding:18px;text-align:center;">Không tìm thấy bài tin phù hợp. Hãy đổi chủ đề hoặc từ khóa khác.</div>';
      return;
    }
    if (lbl) lbl.textContent = `Tìm thấy ${state.newsItems.length} bài tin`;
    box.innerHTML = state.newsItems.map((item, idx) => `
      <div class="news-item">
        ${item.thumb ? `<img class="news-thumb" src="${escapeHtml(item.thumb)}" alt="" loading="lazy" onerror="this.style.display='none'" />` : ''}
        <div style="flex:1;min-width:0;">
          <div style="font-weight:700;font-size:13px;margin-bottom:3px;">${String(idx + 1).padStart(2, '0')}. ${escapeHtml(item.title)}</div>
          <div class="stat-sub" style="margin-bottom:6px;">${escapeHtml(item.source)}</div>
          <div class="row-gap">
            <button type="button" class="btn btn-sm btn-cyan" data-news-rewrite="${idx}">✨ Biên tập bài này</button>
            <button type="button" class="btn btn-sm btn-ghost" data-news-open="${escapeHtml(item.link)}">🔗 Báo gốc</button>
          </div>
        </div>
      </div>
    `).join('');
  }

  function renderTopics() {
    const box = $('#topics-list');
    if (state.topics.length === 0) {
      box.innerHTML = '<div class="stat-sub">Chưa có chiến dịch nào được lưu.</div>';
      return;
    }
    box.innerHTML = state.topics.map((t) => `
      <div class="row-gap" style="justify-content:space-between;background:var(--bg-input);padding:8px 10px;border-radius:8px;border:1px solid var(--border);">
        <div style="cursor:pointer;flex:1;" data-load-topic="${t.id}">
          <strong>${escapeHtml(t.title)}</strong>
          <div class="stat-sub">${escapeHtml((t.content || '').slice(0, 70))}...</div>
        </div>
        <button class="btn btn-sm btn-danger" data-del-topic="${t.id}">Xóa</button>
      </div>
    `).join('');
  }

  function renderSchedules() {
    const tbody = $('#schedules-tbody');
    if (state.schedules.length === 0) {
      tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:var(--text-muted);padding:20px;">Chưa có lịch đăng nào.</td></tr>';
      return;
    }
    tbody.innerHTML = state.schedules.map((s) => `
      <tr>
        <td><strong>${escapeHtml(s.title)}</strong><div class="stat-sub">${escapeHtml(s.channel)}</div></td>
        <td class="stat-sub">${new Date(s.scheduledAt).toLocaleString('vi-VN')}</td>
        <td><span class="badge ${s.status === 'done' ? 'badge-green' : s.status === 'failed' ? 'badge-red' : 'badge-amber'}">${escapeHtml(s.status)}</span></td>
        <td class="stat-sub">${escapeHtml(s.lastResult || '')}</td>
        <td>
          <div class="row-gap">
            <button class="btn btn-sm btn-cyan" data-sch-run="${s.id}">Chạy ngay</button>
            <button class="btn btn-sm btn-danger" data-sch-del="${s.id}">Xóa</button>
          </div>
        </td>
      </tr>
    `).join('');
  }

  function renderSecrets(sec) {
    if (!sec) return;
    state.secretsSummary = sec;

    // 4-layer Security Banner
    const secInfo = sec.security || {};
    const diskEl = $('#sec-layer-disk');
    const vaultEl = $('#sec-layer-vault');
    if (diskEl) {
      diskEl.textContent = secInfo.encryptionMode === 'WINDOWS_DPAPI_AES256'
        ? 'Windows DPAPI + AES-256'
        : 'AES-256-GCM';
    }
    if (vaultEl) {
      if (secInfo.vaultPasswordEnabled) {
        vaultEl.className = 'badge badge-green';
        vaultEl.textContent = 'Đang bật (Khóa sai 5 lần)';
      } else {
        vaultEl.className = 'badge badge-slate';
        vaultEl.textContent = 'Đang tắt (Khóa xem lại)';
      }
    }
    const disableVaultBtn = $('#btn-disable-vault-pass');
    if (disableVaultBtn) {
      disableVaultBtn.classList.toggle('hidden', !secInfo.vaultPasswordEnabled);
    }

    const gBox = $('#gemini-keys-list');
    if (sec.gemini.previews && sec.gemini.previews.length > 0) {
      gBox.innerHTML = sec.gemini.previews.map((p, idx) => `
        <span class="masked-pill">
          <span>${escapeHtml(p)}</span>
          <button class="icon-mini-btn" title="Xem lại Key (tự ẩn 20s)" data-reveal-provider="gemini" data-reveal-index="${idx}">👁</button>
          <button class="icon-mini-btn danger" title="Xóa Key này" data-del-gemini="${idx}">×</button>
        </span>
      `).join('');
    } else {
      gBox.textContent = 'Chưa có Gemini Key nào.';
    }
    if (sec.gemini.model) $('#set-gemini-model').value = sec.gemini.model;

    const pages = Array.isArray(sec.meta.pages) && sec.meta.pages.length > 0
      ? sec.meta.pages
      : (sec.meta.configured ? [{ pageId: sec.meta.pageId, pageName: sec.meta.pageName || '', tokenPreview: sec.meta.tokenPreview }] : []);

    $('#meta-saved-status').innerHTML = pages.length > 0
      ? `<span class="badge badge-green">Đã lưu ${pages.length} Fanpage (${escapeHtml(pages[0].pageName || pages[0].pageId)})</span>`
      : '<span class="badge badge-slate">Chưa cấu hình Meta API</span>';
    $('#btn-reveal-meta').classList.toggle('hidden', pages.length === 0);

    const pagesBox = $('#meta-pages-list');
    if (pagesBox) {
      if (pages.length > 0) {
        pagesBox.innerHTML = pages.map((p, idx) => `
          <span class="masked-pill">
            <span>${String(idx + 1).padStart(2, '0')}. ${escapeHtml(p.pageName || p.pageId)} (${escapeHtml(p.tokenPreview)})</span>
            <button type="button" class="icon-mini-btn" title="Kiểm tra kết nối Page" data-test-meta-page="${escapeHtml(p.pageId)}">🔌</button>
            <button type="button" class="icon-mini-btn" title="Xem Token (tự ẩn 20s)" data-reveal-provider="meta" data-reveal-index="${idx}">👁</button>
            <button type="button" class="icon-mini-btn danger" title="Xóa Fanpage này" data-del-meta-page="${escapeHtml(p.pageId)}">×</button>
          </span>
        `).join('');
      } else {
        pagesBox.textContent = 'Chưa có Fanpage nào.';
      }
    }

    const pageSelect = $('#meta-page-select');
    const comboPageSelect = $('#combo-meta-page');
    [pageSelect, comboPageSelect].forEach((sel) => {
      if (!sel) return;
      const prevPage = sel.value;
      if (pages.length > 0) {
        sel.innerHTML = pages.map((p, idx) => `
          <option value="${escapeHtml(p.pageId)}">${String(idx + 1).padStart(2, '0')}. ${escapeHtml(p.pageName || `Fanpage ${p.pageId}`)} (ID: ${escapeHtml(p.pageId)})</option>
        `).join('');
        if (prevPage && pages.some((p) => p.pageId === prevPage)) {
          sel.value = prevPage;
        }
      } else {
        sel.innerHTML = '<option value="">-- Chưa cấu hình Fanpage (vào Cài Đặt để thêm) --</option>';
      }
    });

    const ytLabel = sec.youtube.connected
      ? (sec.youtube.channelTitle ? `${sec.youtube.channelTitle} (Đã kết nối)` : `Đã kết nối OAuth (${sec.youtube.clientIdPreview})`)
      : sec.youtube.hasClient
        ? 'Đã lưu JSON OAuth — Vào Cài đặt bấm Kết nối Google YouTube'
        : 'Chưa cấu hình YouTube OAuth trong Cài đặt';

    $('#yt-saved-status').innerHTML = sec.youtube.connected
      ? `<span class="badge badge-green">Đã kết nối: ${escapeHtml(sec.youtube.channelTitle || sec.youtube.clientIdPreview)}</span>`
      : sec.youtube.hasClient
        ? `<span class="badge badge-amber">Đã lưu OAuth (${escapeHtml(sec.youtube.clientIdPreview)}) — Hãy bấm Kết nối Google</span>`
        : '<span class="badge badge-slate">Chưa cấu hình YouTube OAuth</span>';
    $('#btn-reveal-yt').classList.toggle('hidden', !sec.youtube.hasClient);

    if ($('#yt-active-channel')) {
      $('#yt-active-channel').innerHTML = sec.youtube.connected
        ? `<span class="badge badge-green">${escapeHtml(ytLabel)}</span>`
        : `<span class="badge badge-amber">${escapeHtml(ytLabel)}</span>`;
    }
    if ($('#combo-yt-status')) {
      $('#combo-yt-status').innerHTML = sec.youtube.connected
        ? `<span class="badge badge-green">${escapeHtml(ytLabel)}</span>`
        : `<span class="badge badge-slate">${escapeHtml(ytLabel)}</span>`;
    }

    $('#sheets-saved-status').innerHTML = sec.sheets.configured
      ? `<span class="badge badge-green">Đã lưu & ẩn: ${escapeHtml(sec.sheets.webhookPreview)}</span>`
      : '<span class="badge badge-slate">Chưa cấu hình Webhook</span>';
    $('#btn-reveal-sheets').classList.toggle('hidden', !sec.sheets.configured);

    $('#set-headless-toggle').checked = sec.settings ? sec.settings.headless !== false : true;
  }

  function closeVaultModal() {
    if (state.revealTimer) {
      clearInterval(state.revealTimer);
      state.revealTimer = null;
    }
    $('#vault-modal-body').innerHTML = '';
    $('#vault-modal').classList.add('hidden');
  }

  function openSetVaultPasswordModal() {
    const enabled = Boolean(state.secretsSummary && state.secretsSummary.security && state.secretsSummary.security.vaultPasswordEnabled);
    $('#vault-modal-title').textContent = enabled ? '🔐 Đổi Mật Khẩu Két API' : '🔐 Đặt Mật Khẩu Két API';
    $('#vault-modal-body').innerHTML = `
      <p class="stat-sub" style="margin-bottom:12px;">
        Mật khẩu két bảo vệ thao tác xem lại API Key. Nhập sai quá 5 lần sẽ tự khóa két 5 phút để chống dò mật khẩu.
      </p>
      ${enabled ? '<div class="field"><label>Mật khẩu két hiện tại:</label><input id="vp-cur" type="password" class="input" autocomplete="off" /></div>' : ''}
      <div class="field"><label>Mật khẩu két mới (tối thiểu 6 ký tự):</label><input id="vp-new" type="password" class="input" autocomplete="off" /></div>
      <div class="field"><label>Nhập lại mật khẩu mới:</label><input id="vp-confirm" type="password" class="input" autocomplete="off" /></div>
      <div id="vp-err" class="stat-sub" style="color:var(--rose);margin-bottom:10px;"></div>
      <div class="row-gap" style="justify-content:flex-end;">
        <button id="vp-save" class="btn btn-primary">Lưu Mật Khẩu Két</button>
      </div>
    `;
    $('#vault-modal').classList.remove('hidden');
    $('#vp-save').onclick = async () => {
      const newPassword = $('#vp-new').value;
      const confirmPass = $('#vp-confirm').value;
      const currentPassword = $('#vp-cur') ? $('#vp-cur').value : '';
      if (newPassword !== confirmPass) {
        $('#vp-err').textContent = 'Mật khẩu nhập lại không khớp.';
        return;
      }
      try {
        const res = await api('/api/settings/vault-password', {
          method: 'POST',
          body: JSON.stringify({ newPassword, currentPassword })
        });
        closeVaultModal();
        renderSecrets(res.secrets);
        toast(res.message);
      } catch (err) {
        $('#vp-err').textContent = err.message;
      }
    };
  }

  function openDisableVaultPasswordModal() {
    $('#vault-modal-title').textContent = '🔓 Tắt Mật Khẩu Két';
    $('#vault-modal-body').innerHTML = `
      <p class="stat-sub" style="margin-bottom:12px;">
        Sau khi tắt, phần mềm sẽ khóa hoàn toàn tính năng xem lại API Key (chỉ hiện dạng che ẩn).
      </p>
      <div class="field"><label>Nhập Mật khẩu két hiện tại để xác nhận:</label><input id="vp-disable-cur" type="password" class="input" autocomplete="off" /></div>
      <div id="vp-disable-err" class="stat-sub" style="color:var(--rose);margin-bottom:10px;"></div>
      <div class="row-gap" style="justify-content:flex-end;">
        <button id="vp-disable-ok" class="btn btn-danger">Xác nhận tắt</button>
      </div>
    `;
    $('#vault-modal').classList.remove('hidden');
    $('#vp-disable-ok').onclick = async () => {
      try {
        const res = await api('/api/settings/vault-password', {
          method: 'DELETE',
          body: JSON.stringify({ currentPassword: $('#vp-disable-cur').value })
        });
        closeVaultModal();
        renderSecrets(res.secrets);
        toast(res.message);
      } catch (err) {
        $('#vp-disable-err').textContent = err.message;
      }
    };
  }

  function openRevealSecretModal(provider, index = 0) {
    const enabled = Boolean(state.secretsSummary && state.secretsSummary.security && state.secretsSummary.security.vaultPasswordEnabled);
    if (!enabled) {
      toast('Đang khóa xem lại Key. Hãy bấm "Đặt Mật Khẩu Két" trước nếu muốn bật tính năng xem lại!', true);
      openSetVaultPasswordModal();
      return;
    }

    $('#vault-modal-title').textContent = '👁 Xác Thực Xem Lại API Key';
    $('#vault-modal-body').innerHTML = `
      <p class="stat-sub" style="margin-bottom:12px;">
        Nhập Mật khẩu két để giải mã tạm thời. Key sẽ <strong>tự động ẩn sau 20 giây</strong> và không ghi vào Console.
      </p>
      <div class="field"><label>Mật khẩu két:</label><input id="rv-pass" type="password" class="input" autocomplete="off" /></div>
      <div id="rv-err" class="stat-sub" style="color:var(--rose);margin-bottom:10px;"></div>
      <div class="row-gap" style="justify-content:flex-end;">
        <button id="rv-submit" class="btn btn-cyan">Giải mã & Xem (20s)</button>
      </div>
    `;
    $('#vault-modal').classList.remove('hidden');
    $('#rv-pass').focus();

    const submitReveal = async () => {
      try {
        $('#rv-err').textContent = '';
        const res = await api('/api/settings/secrets/reveal', {
          method: 'POST',
          body: JSON.stringify({ password: $('#rv-pass').value, provider, index })
        });
        const totalSec = res.autoHideSeconds || 20;
        let remain = totalSec;

        $('#vault-modal-title').textContent = `👁 ${res.label}`;
        $('#vault-modal-body').innerHTML = `
          <div class="row-gap" style="justify-content:space-between;">
            <span class="badge badge-amber" id="rv-countdown">Tự động ẩn sau ${remain}s</span>
            <button id="rv-copy" class="btn btn-sm btn-cyan">📋 Copy Key</button>
          </div>
          <div class="countdown-track"><div id="rv-bar" class="countdown-fill" style="width:100%;"></div></div>
          <div id="rv-val" class="reveal-box selectable"></div>
        `;
        $('#rv-val').textContent = res.value;
        $('#rv-copy').onclick = async () => {
          await navigator.clipboard.writeText(res.value || '').catch(() => {});
          toast('Đã copy API Key vào clipboard!');
        };

        if (state.revealTimer) clearInterval(state.revealTimer);
        state.revealTimer = setInterval(() => {
          remain--;
          if (remain <= 0) {
            closeVaultModal();
            toast('Đã tự động ẩn lại API Key để bảo mật.');
            return;
          }
          const cd = $('#rv-countdown');
          const bar = $('#rv-bar');
          if (cd) cd.textContent = `Tự động ẩn sau ${remain}s`;
          if (bar) bar.style.width = `${Math.max(0, (remain / totalSec) * 100)}%`;
        }, 1000);
      } catch (err) {
        $('#rv-err').textContent = err.message;
      }
    };

    $('#rv-submit').onclick = submitReveal;
    $('#rv-pass').onkeydown = (ev) => {
      if (ev.key === 'Enter') submitReveal();
    };
  }

  function openConfirmClearAllSecretsModal() {
    $('#vault-modal-title').textContent = '🗑️ Xóa TẤT CẢ API Keys?';
    $('#vault-modal-body').innerHTML = `
      <p style="color:var(--text-main);margin-bottom:14px;">
        Hành động này sẽ xóa sạch toàn bộ <strong>Gemini Keys, Meta Token, YouTube OAuth và Google Sheets Webhook</strong> đang lưu trong két. Bạn chắc chắn chứ?
      </p>
      <div class="row-gap" style="justify-content:flex-end;">
        <button id="ca-cancel" class="btn btn-sm btn-ghost">Hủy bỏ</button>
        <button id="ca-confirm" class="btn btn-sm btn-danger">Xóa toàn bộ API Keys</button>
      </div>
    `;
    $('#vault-modal').classList.remove('hidden');
    $('#ca-cancel').onclick = closeVaultModal;
    $('#ca-confirm').onclick = async () => {
      const res = await api('/api/settings/secrets/all', { method: 'DELETE' });
      closeVaultModal();
      renderSecrets(res.secrets);
      toast(res.message);
    };
  }

  // --- ACCOUNT MODALS ---
  function openAddSingleModal() {
    const plat = state.accPlatform;
    $('#acc-modal-title').textContent = `Thêm 1 tài khoản ${plat === 'facebook' ? 'Facebook' : 'TikTok'}`;
    $('#acc-modal-body').innerHTML = `
      <div class="field"><label>${plat === 'facebook' ? 'UID hoặc Email Facebook' : 'Username TikTok (@...)'}:</label><input id="m-acc-id" class="input" /></div>
      <div class="field"><label>Mật khẩu (tùy chọn nếu nạp Cookie/QR):</label><input id="m-acc-pass" type="password" class="input" /></div>
      ${plat === 'facebook' ? '<div class="field"><label>Mã 2FA Base32 (tùy chọn):</label><input id="m-acc-2fa" class="input" /></div>' : ''}
      <div class="field"><label>Proxy (tùy chọn, ip:port hoặc ip:port:user:pass):</label><input id="m-acc-proxy" class="input" /></div>
      <button id="m-acc-save" class="btn btn-primary">Lưu vào Vault</button>
    `;
    $('#account-modal').classList.remove('hidden');
    $('#m-acc-save').onclick = async () => {
      try {
        await api(`/api/accounts/${plat}`, {
          method: 'POST',
          body: JSON.stringify({
            identifier: $('#m-acc-id').value,
            password: $('#m-acc-pass').value,
            twoFaSecret: $('#m-acc-2fa') ? $('#m-acc-2fa').value : '',
            proxy: $('#m-acc-proxy').value
          })
        });
        $('#account-modal').classList.add('hidden');
        toast('Đã thêm tài khoản!');
        await refreshAll();
      } catch (e) {
        toast(e.message, true);
      }
    };
  }

  function openBulkImportModal() {
    const plat = state.accPlatform;
    $('#acc-modal-title').textContent = `Nhập hàng loạt ${plat === 'facebook' ? 'Facebook (tối đa 50)' : 'TikTok (tối đa 50)'}`;
    $('#acc-modal-body').innerHTML = `
      <p class="stat-sub" style="margin-bottom:8px;">
        Mỗi dòng 1 nick theo định dạng: <code>${plat === 'facebook' ? 'UID|MAT_KHAU|2FA|EMAIL|PROXY' : 'USERNAME|MAT_KHAU|EMAIL|PROXY'}</code>
      </p>
      <textarea id="m-bulk-txt" class="textarea" rows="7" placeholder="Dán danh sách tài khoản vào đây..."></textarea>
      <div class="row-gap" style="margin-top:10px;justify-content:flex-end;">
        <button id="m-bulk-save" class="btn btn-primary">Nhập danh sách</button>
      </div>
    `;
    $('#account-modal').classList.remove('hidden');
    $('#m-bulk-save').onclick = async () => {
      try {
        const res = await api(`/api/accounts/${plat}/import`, {
          method: 'POST',
          body: JSON.stringify({ text: $('#m-bulk-txt').value })
        });
        $('#account-modal').classList.add('hidden');
        toast(`Đã thêm ${res.result.addedCount}, cập nhật ${res.result.updatedCount} (tổng ${res.result.total}/50).`);
        await refreshAll();
      } catch (e) {
        toast(e.message, true);
      }
    };
  }

  function openCookieModal(accId) {
    $('#acc-modal-title').textContent = 'Nạp Cookie vào Session Vault (Siêu nhẹ)';
    $('#acc-modal-body').innerHTML = `
      <p class="stat-sub" style="margin-bottom:8px;">Dán chuỗi Cookie (vd: <code>c_user=...; xs=...</code>) hoặc JSON mảng Cookie. Cookie sẽ được mã hóa lưu gọn nhẹ.</p>
      <textarea id="m-cookie-txt" class="textarea" rows="5" placeholder="Dán Cookie hoặc JSON..."></textarea>
      <div class="row-gap" style="margin-top:10px;justify-content:flex-end;">
        <button id="m-cookie-save" class="btn btn-cyan">Lưu Cookie vào Vault</button>
      </div>
    `;
    $('#account-modal').classList.remove('hidden');
    $('#m-cookie-save').onclick = async () => {
      try {
        await api(`/api/accounts/id/${accId}/cookies`, {
          method: 'POST',
          body: JSON.stringify({ cookies: $('#m-cookie-txt').value })
        });
        $('#account-modal').classList.add('hidden');
        toast('Đã nạp Cookie vào Session Vault!');
        await refreshAll();
      } catch (e) {
        toast(e.message, true);
      }
    };
  }

  // --- EVENT BINDING ---
  function bindEvents() {
    // Nav tabs
    $$('.nav-item').forEach((btn) => {
      btn.onclick = () => switchTab(btn.dataset.tab);
    });
    $$('[data-jump]').forEach((btn) => {
      btn.onclick = () => switchTab(btn.dataset.jump);
    });
    $('#btn-go-settings').onclick = () => switchTab('settings');

    // 3-Theme Switcher & Noel FX Toggle
    $$('.theme-opt').forEach((btn) => {
      btn.onclick = () => applyTheme(btn.dataset.setTheme);
    });
    $('#btn-toggle-noel').onclick = () => {
      const cur = document.documentElement.getAttribute('data-noel') !== 'off';
      applyNoelFx(!cur);
    };

    // Vault Modal & Reveal triggers
    $('#btn-close-vault-modal').onclick = closeVaultModal;
    $('#btn-set-vault-pass').onclick = openSetVaultPasswordModal;
    $('#btn-disable-vault-pass').onclick = openDisableVaultPasswordModal;
    $('#btn-clear-all-secrets').onclick = openConfirmClearAllSecretsModal;

    document.body.addEventListener('click', (e) => {
      const helpTrigger = e.target.closest('[data-help]');
      if (helpTrigger) {
        openHelpDrawer(helpTrigger.dataset.help);
      }
      const extTrigger = e.target.closest('[data-ext]');
      if (extTrigger) {
        openExternalUrl(extTrigger.dataset.ext);
      }
      const revealTrigger = e.target.closest('[data-reveal-provider]');
      if (revealTrigger) {
        openRevealSecretModal(
          revealTrigger.dataset.revealProvider,
          Number(revealTrigger.dataset.revealIndex || 0)
        );
      }
    });
    $('#btn-close-help').onclick = () => $('#help-drawer').classList.add('hidden');

    // Tour
    $('#btn-open-tour').onclick = () => showTour(0);
    $('#btn-tour-skip').onclick = () => {
      localStorage.setItem('torisu_tour_seen', '1');
      $('#tour-modal').classList.add('hidden');
    };
    $('#btn-tour-prev').onclick = () => {
      if (state.tourIndex > 0) {
        state.tourIndex--;
        renderTourStep();
      }
    };
    $('#btn-tour-next').onclick = () => {
      if (state.tourIndex < TOUR_STEPS.length - 1) {
        state.tourIndex++;
        renderTourStep();
      } else {
        localStorage.setItem('torisu_tour_seen', '1');
        $('#tour-modal').classList.add('hidden');
      }
    };

    // License activation (Trial 3 days + Telegram 1-Tap + Manual Key)
    $('#btn-copy-hwid').onclick = async () => {
      await navigator.clipboard.writeText($('#lic-hwid').textContent).catch(() => {});
      toast('Đã copy Mã máy (HWID)!');
    };
    $('#btn-claim-trial').onclick = async () => {
      try {
        $('#lic-error').textContent = '';
        const res = await api('/api/license/trial', {
          method: 'POST',
          body: JSON.stringify({
            name: $('#lic-req-name').value || 'Trial User',
            contact: $('#lic-req-contact').value || ''
          })
        });
        toast(res.message || 'Đã mở khóa Dùng thử 3 ngày!');
        await onLicenseUnlocked();
      } catch (e) {
        $('#lic-error').textContent = e.message;
      }
    };
    $('#btn-send-lic-req').onclick = async () => {
      try {
        $('#lic-error').textContent = '';
        const res = await api('/api/license/request', {
          method: 'POST',
          body: JSON.stringify({
            name: $('#lic-req-name').value,
            contact: $('#lic-req-contact').value
          })
        });
        $('#lic-poll-status').textContent = '⏳ Đang chờ Torisu chạm duyệt trên Telegram...';
        $('#lic-poll-status').style.color = 'var(--cyan)';
        toast(res.message || 'Đã gửi yêu cầu!');
        startLicensePolling();
      } catch (e) {
        $('#lic-error').textContent = e.message;
      }
    };
    $('#btn-poll-lic-now').onclick = () => pollOnceForApproval(false);
    $('#btn-activate-lic').onclick = async () => {
      try {
        $('#lic-error').textContent = '';
        await api('/api/license/activate', {
          method: 'POST',
          body: JSON.stringify({ key: $('#lic-key-input').value })
        });
        toast('Kích hoạt bản quyền thành công!');
        await onLicenseUnlocked();
      } catch (e) {
        $('#lic-error').textContent = e.message;
      }
    };

    // Donate Popup
    $('#btn-open-donate').onclick = openDonateModal;
    $('#btn-close-donate').onclick = () => $('#donate-modal').classList.add('hidden');
    $$('.donate-amt-btn').forEach((btn) => {
      btn.onclick = () => {
        $$('.donate-amt-btn').forEach((b) => b.classList.toggle('btn-cyan', b === btn));
        loadDonateQr(Number(btn.dataset.amt || 0));
      };
    });
    $('#btn-copy-stk').onclick = async () => {
      await navigator.clipboard.writeText($('#donate-stk').textContent).catch(() => {});
      toast('Đã copy STK Techcombank: 5566778110');
    };
    $('#btn-copy-donate-msg').onclick = async () => {
      await navigator.clipboard.writeText($('#donate-msg').textContent).catch(() => {});
      toast('Đã copy nội dung chuyển khoản!');
    };

    // Accounts subtabs & actions
    $$('[data-acc-platform]').forEach((btn) => {
      btn.onclick = () => {
        state.accPlatform = btn.dataset.accPlatform;
        $$('[data-acc-platform]').forEach((b) => b.classList.toggle('active', b === btn));
        renderAccountsTable();
      };
    });
    $('#btn-add-single-acc').onclick = openAddSingleModal;
    $('#btn-import-bulk-acc').onclick = openBulkImportModal;
    $('#btn-close-acc-modal').onclick = () => $('#account-modal').classList.add('hidden');

    $('#accounts-tbody').onclick = async (e) => {
      const btn = e.target.closest('[data-acc-act]');
      if (!btn) return;
      const act = btn.dataset.accAct;
      const id = btn.dataset.id;
      try {
        if (act === 'cookie') return openCookieModal(id);
        if (act === 'qr') {
          const res = await api(`/api/accounts/id/${id}/interactive-login`, { method: 'POST' });
          toast(res.message);
        } else if (act === 'check') {
          const res = await api(`/api/accounts/id/${id}/check-live`, { method: 'POST' });
          toast(res.message);
        } else if (act === 'autologin') {
          const res = await api(`/api/accounts/id/${id}/auto-login`, { method: 'POST' });
          toast(res.message);
        } else if (act === 'del') {
          await api(`/api/accounts/id/${id}`, { method: 'DELETE' });
          toast('Đã xóa tài khoản & phiên Session.');
          await refreshAll();
        }
      } catch (err) {
        toast(err.message, true);
      }
      return undefined;
    };

    // Farm
    $('#btn-run-fb-farm').onclick = async () => {
      const ids = Array.from($('#farm-fb-select').selectedOptions).map((o) => o.value);
      try {
        const res = await api('/api/farm/run', {
          method: 'POST',
          body: JSON.stringify({
            platform: 'facebook',
            accountIds: ids,
            options: {
              feedRounds: Number($('#farm-fb-rounds').value || 4),
              likeProbability: Number($('#farm-fb-like').value || 0.15),
              targetUrl: $('#farm-fb-target').value
            }
          })
        });
        toast(res.message);
      } catch (e) { toast(e.message, true); }
    };

    $('#btn-run-tt-farm').onclick = async () => {
      const ids = Array.from($('#farm-tt-select').selectedOptions).map((o) => o.value);
      try {
        const res = await api('/api/farm/run', {
          method: 'POST',
          body: JSON.stringify({
            platform: 'tiktok',
            accountIds: ids,
            options: {
              videoCount: Number($('#farm-tt-videos').value || 6),
              likeProbability: Number($('#farm-tt-like').value || 0.2),
              searchTopic: $('#farm-tt-topic').value
            }
          })
        });
        toast(res.message);
      } catch (e) { toast(e.message, true); }
    };

    // Publish subtabs & multi-select quick actions
    $$('[data-pub-tab]').forEach((btn) => {
      btn.onclick = () => switchPublishSubtab(btn.dataset.pubTab);
    });
    $$('[data-sel-acc]').forEach((btn) => {
      btn.onclick = () => selectAccountsByMode(btn.dataset.selAcc, btn.dataset.selPlat, btn.dataset.selMode);
    });
    $('#pub-fb-account').onchange = updateSelectedCountBadges;
    $('#pub-tt-account').onchange = updateSelectedCountBadges;
    if ($('#pub-prof-account')) $('#pub-prof-account').onchange = updateSelectedCountBadges;
    if ($('#pub-story-account')) $('#pub-story-account').onchange = updateSelectedCountBadges;
    if ($('#seed-tt-select')) $('#seed-tt-select').onchange = updateSelectedCountBadges;
    if ($('#combo-tt-account')) $('#combo-tt-account').onchange = updateSelectedCountBadges;

    // Seeding Target TikTok Channel
    $('#btn-run-tt-seeding').onclick = async () => {
      const accountIds = getSelectedValues('seed-tt-select');
      try {
        const res = await api('/api/tiktok/seeding', {
          method: 'POST',
          body: JSON.stringify({
            accountIds,
            targetChannel: $('#seed-tt-target').value,
            searchKeyword: $('#seed-tt-keyword').value,
            videoCount: Number($('#seed-tt-videos').value || 2),
            doFollow: $('#seed-tt-follow').checked,
            doLike: $('#seed-tt-like').checked,
            doComment: $('#seed-tt-comment').checked,
            comments: $('#seed-tt-comments').value
          })
        });
        toast(res.message);
      } catch (e) { toast(e.message, true); }
    };

    // File pickers
    $('#btn-pick-meta-imgs').onclick = async () => {
      const files = await pickLocalFiles({ multiple: true, filters: [{ name: 'Images', extensions: ['jpg', 'jpeg', 'png', 'webp'] }] });
      if (files.length) $('#meta-post-imgs').value = files.join('\n');
    };
    $('#btn-pick-fb-imgs').onclick = async () => {
      const files = await pickLocalFiles({ multiple: true, filters: [{ name: 'Images', extensions: ['jpg', 'jpeg', 'png', 'webp'] }] });
      if (files.length) $('#pub-fb-imgs').value = files.join('\n');
    };
    if ($('#btn-pick-prof-imgs')) {
      $('#btn-pick-prof-imgs').onclick = async () => {
        const files = await pickLocalFiles({ multiple: true, filters: [{ name: 'Images', extensions: ['jpg', 'jpeg', 'png', 'webp'] }] });
        if (files.length) $('#pub-prof-imgs').value = files.join('\n');
      };
    }
    if ($('#btn-pick-story-imgs')) {
      $('#btn-pick-story-imgs').onclick = async () => {
        const files = await pickLocalFiles({ multiple: false, filters: [{ name: 'Images', extensions: ['jpg', 'jpeg', 'png', 'webp'] }] });
        if (files.length) $('#pub-story-imgs').value = files[0];
      };
    }
    $('#btn-pick-tt-video').onclick = async () => {
      const files = await pickLocalFiles({ multiple: false, filters: [{ name: 'Videos', extensions: ['mp4', 'mov', 'webm'] }] });
      if (files.length) $('#pub-tt-video').value = files[0];
    };
    $('#btn-pick-yt-video').onclick = async () => {
      const files = await pickLocalFiles({ multiple: false, filters: [{ name: 'Videos', extensions: ['mp4', 'mov', 'mkv'] }] });
      if (files.length) $('#pub-yt-video').value = files[0];
    };

    // Meta API Fanpage slots & batch scheduler
    if ($('#btn-meta-manage-pages')) {
      $('#btn-meta-manage-pages').onclick = () => switchTab('settings');
    }
    if ($('#meta-start-date') && !$('#meta-start-date').value) {
      const d = new Date();
      $('#meta-start-date').value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }
    $$('[data-slot-preset]').forEach((btn) => {
      btn.onclick = () => {
        const preset = META_SLOT_PRESETS[btn.dataset.slotPreset];
        if (preset) {
          state.metaSlots = [...preset];
          renderMetaSlots();
        }
      };
    });
    if ($('#btn-add-meta-slot')) {
      $('#btn-add-meta-slot').onclick = () => {
        const val = ($('#meta-new-slot-input') && $('#meta-new-slot-input').value || '').trim();
        if (!/^\d{2}:\d{2}$/.test(val)) {
          toast('Vui lòng chọn giờ hợp lệ (HH:mm).', true);
          return;
        }
        state.metaSlots.push(val);
        renderMetaSlots();
      };
    }
    if ($('#btn-clear-meta-slots')) {
      $('#btn-clear-meta-slots').onclick = () => {
        state.metaSlots = [];
        renderMetaSlots();
      };
    }
    if ($('#meta-slots-container')) {
      $('#meta-slots-container').onclick = (e) => {
        const delBtn = e.target.closest('[data-del-slot]');
        if (!delBtn) return;
        state.metaSlots = state.metaSlots.filter((s) => s !== delBtn.dataset.delSlot);
        renderMetaSlots();
      };
    }
    if ($('#meta-spread-days')) {
      $('#meta-spread-days').oninput = renderMetaSlots;
    }

    $('#btn-pub-meta-now').onclick = async () => {
      const pageId = ($('#meta-page-select') && $('#meta-page-select').value) || '';
      const type = $('#meta-post-type').value;
      const imgs = $('#meta-post-imgs').value.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
      try {
        if (type === 'story') {
          await api('/api/publish/meta-story', {
            method: 'POST',
            body: JSON.stringify({ pageId, mediaPath: imgs[0] || '' })
          });
        } else {
          await api('/api/publish/meta-post', {
            method: 'POST',
            body: JSON.stringify({
              pageId,
              message: $('#meta-post-msg').value,
              imagePaths: imgs
            })
          });
        }
        toast('Đã đăng lên Fanpage qua Meta API thành công!');
      } catch (e) { toast(e.message, true); }
    };

    $('#btn-pub-meta-schedule').onclick = async () => {
      const pageId = ($('#meta-page-select') && $('#meta-page-select').value) || '';
      const type = $('#meta-post-type').value;
      const imgs = $('#meta-post-imgs').value.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
      const deliveryMode = ($('#meta-sched-delivery') && $('#meta-sched-delivery').value) || 'meta_api';
      const scheduleTimes = buildScheduledIsoList();
      try {
        const res = await api('/api/publish/meta-batch-schedule', {
          method: 'POST',
          body: JSON.stringify({
            pageId,
            type,
            message: $('#meta-post-msg').value,
            imagePaths: imgs,
            scheduleTimes,
            deliveryMode
          })
        });
        toast(res.message, !res.success);
        await refreshAll();
      } catch (e) { toast(e.message, true); }
    };

    // FB Groups (Multi-account Batch)
    $('#btn-pub-fb-now').onclick = async () => {
      const accountIds = getSelectedValues('pub-fb-account');
      const content = $('#pub-fb-content').value;
      const imagePaths = $('#pub-fb-imgs').value.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
      const groupUrls = getSelectedValues('pub-fb-groups-select');
      const splitGroups = Boolean($('#pub-fb-split-groups') && $('#pub-fb-split-groups').checked);
      const delaySec = Number(($('#pub-fb-delay') && $('#pub-fb-delay').value) || 15);
      try {
        const res = await api('/api/publish/fb-groups', {
          method: 'POST',
          body: JSON.stringify({ accountIds, groupUrls, content, imagePaths, delaySec, splitGroups })
        });
        toast(res.message);
      } catch (e) { toast(e.message, true); }
    };

    $('#btn-sched-fb').onclick = async () => {
      const accountIds = getSelectedValues('pub-fb-account');
      const content = $('#pub-fb-content').value;
      const imagePaths = $('#pub-fb-imgs').value.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
      const groupUrls = getSelectedValues('pub-fb-groups-select');
      const splitGroups = Boolean($('#pub-fb-split-groups') && $('#pub-fb-split-groups').checked);
      const delaySec = Number(($('#pub-fb-delay') && $('#pub-fb-delay').value) || 15);
      if (accountIds.length === 0) {
        toast('Vui lòng chọn ít nhất 1 nick Facebook.', true);
        return;
      }
      try {
        await api('/api/schedules', {
          method: 'POST',
          body: JSON.stringify({
            channel: 'fb_group',
            title: `Đăng ${groupUrls.length} nhóm (${accountIds.length} nick)`,
            accountId: accountIds[0],
            scheduledAt: new Date(Date.now() + 60000).toISOString(),
            data: { accountIds, groupUrls, content, imagePaths, splitGroups, delaySec }
          })
        });
        toast('Đã thêm vào Lịch Đăng Tổng Hợp!');
        await refreshAll();
      } catch (e) { toast(e.message, true); }
    };

    // FB Personal Profile (Multi-account Batch)
    $('#btn-pub-prof-now').onclick = async () => {
      const accountIds = getSelectedValues('pub-prof-account');
      const content = $('#pub-prof-content').value;
      const imagePaths = $('#pub-prof-imgs').value.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
      try {
        const res = await api('/api/publish/fb-profile-story', {
          method: 'POST',
          body: JSON.stringify({ accountIds, mode: 'profile', content, imagePaths })
        });
        toast(res.message);
      } catch (e) { toast(e.message, true); }
    };

    $('#btn-sched-prof').onclick = async () => {
      const accountIds = getSelectedValues('pub-prof-account');
      const content = $('#pub-prof-content').value;
      const imagePaths = $('#pub-prof-imgs').value.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
      const schedVal = $('#pub-prof-sched').value;
      if (accountIds.length === 0) {
        toast('Vui lòng chọn ít nhất 1 nick Facebook.', true);
        return;
      }
      try {
        await api('/api/schedules', {
          method: 'POST',
          body: JSON.stringify({
            channel: 'fb_profile_story',
            title: `Tường cá nhân (${accountIds.length} nick FB)`,
            accountId: accountIds[0],
            scheduledAt: schedVal ? new Date(schedVal).toISOString() : new Date(Date.now() + 60000).toISOString(),
            data: { mode: 'profile', accountIds, content, imagePaths }
          })
        });
        toast('Đã hẹn giờ đăng tường cá nhân!');
        await refreshAll();
      } catch (e) { toast(e.message, true); }
    };

    // FB Personal Story (Multi-account Batch)
    $('#btn-pub-story-now').onclick = async () => {
      const accountIds = getSelectedValues('pub-story-account');
      const rawImg = ($('#pub-story-imgs').value || '').trim();
      const imagePaths = rawImg ? [rawImg] : [];
      try {
        const res = await api('/api/publish/fb-profile-story', {
          method: 'POST',
          body: JSON.stringify({ accountIds, mode: 'story', imagePaths })
        });
        toast(res.message);
      } catch (e) { toast(e.message, true); }
    };

    $('#btn-sched-story').onclick = async () => {
      const accountIds = getSelectedValues('pub-story-account');
      const rawImg = ($('#pub-story-imgs').value || '').trim();
      const imagePaths = rawImg ? [rawImg] : [];
      const schedVal = $('#pub-story-sched').value;
      if (accountIds.length === 0) {
        toast('Vui lòng chọn ít nhất 1 nick Facebook.', true);
        return;
      }
      try {
        await api('/api/schedules', {
          method: 'POST',
          body: JSON.stringify({
            channel: 'fb_profile_story',
            title: `Story cá nhân (${accountIds.length} nick FB)`,
            accountId: accountIds[0],
            scheduledAt: schedVal ? new Date(schedVal).toISOString() : new Date(Date.now() + 60000).toISOString(),
            data: { mode: 'story', accountIds, imagePaths }
          })
        });
        toast('Đã hẹn giờ đăng Story cá nhân!');
        await refreshAll();
      } catch (e) { toast(e.message, true); }
    };

    // TikTok publish & schedule (Multi-account Batch)
    $('#btn-pub-tt-now').onclick = async () => {
      try {
        const accountIds = getSelectedValues('pub-tt-account');
        const res = await api('/api/publish/tiktok', {
          method: 'POST',
          body: JSON.stringify({
            accountIds,
            videoPath: $('#pub-tt-video').value,
            caption: $('#pub-tt-caption').value
          })
        });
        toast(res.message);
      } catch (e) { toast(e.message, true); }
    };

    $('#btn-sched-tt').onclick = async () => {
      const schedVal = $('#pub-tt-sched').value;
      const accountIds = getSelectedValues('pub-tt-account');
      if (accountIds.length === 0) {
        toast('Vui lòng chọn ít nhất 1 nick TikTok.', true);
        return;
      }
      try {
        await api('/api/schedules', {
          method: 'POST',
          body: JSON.stringify({
            channel: 'tiktok_video',
            title: `TikTok (${accountIds.length} nick): ${$('#pub-tt-video').value.split(/[\\/]/).pop() || 'Video'}`,
            accountId: accountIds[0],
            scheduledAt: schedVal ? new Date(schedVal).toISOString() : new Date(Date.now() + 60000).toISOString(),
            data: { accountIds, videoPath: $('#pub-tt-video').value, caption: $('#pub-tt-caption').value }
          })
        });
        toast('Đã hẹn giờ đăng video TikTok hàng loạt!');
        await refreshAll();
      } catch (e) { toast(e.message, true); }
    };

    // YouTube API
    if ($('#btn-yt-go-settings')) {
      $('#btn-yt-go-settings').onclick = () => switchTab('settings');
    }
    if ($('#btn-yt-check-channel')) {
      $('#btn-yt-check-channel').onclick = async () => {
        try {
          const res = await api('/api/settings/youtube/test', { method: 'POST' });
          renderSecrets(res.secrets);
          toast(res.message, !res.ok);
        } catch (e) { toast(e.message, true); }
      };
    }
    $('#btn-pub-yt').onclick = async () => {
      try {
        const res = await api('/api/publish/youtube', {
          method: 'POST',
          body: JSON.stringify({
            filePath: $('#pub-yt-video').value,
            title: $('#pub-yt-title').value,
            description: $('#pub-yt-desc').value,
            privacyStatus: $('#pub-yt-privacy').value
          })
        });
        toast(`Đã tải lên YouTube: ${res.videoUrl}`);
      } catch (e) { toast(e.message, true); }
    };

    // Combo Folder Scanner & Cross-platform Scheduler
    if ($('#combo-date') && !$('#combo-date').value) {
      const d = new Date();
      $('#combo-date').value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }

    function getActiveCombo() {
      const id = ($('#combo-select') && $('#combo-select').value) || '';
      return state.scannedCombos.find((c) => c.id === id) || state.scannedCombos[0] || null;
    }

    function resolveComboClientCaption(item, format, target) {
      const mode = ($('#combo-caption-mode') && $('#combo-caption-mode').value) || 'scanned';
      const manTitle = ($('#combo-manual-title') && $('#combo-manual-title').value || '').trim();
      const manDesc = ($('#combo-manual-desc') && $('#combo-manual-desc').value || '').trim();
      const title = mode === 'manual' ? (manTitle || item.title) : item.title;
      const desc = mode === 'manual' ? manDesc : (item.description || '');
      if (target === 'youtube' && format === '16:9') {
        return { title, description: desc || title };
      }
      return { title, description: '' };
    }

    function renderComboPreview() {
      const box = $('#combo-preview-list');
      if (!box) return;
      const combo = getActiveCombo();
      if (!combo) {
        box.innerHTML = '<div class="stat-sub" style="padding:12px;">Chưa có video nào trong bộ Combo này.</div>';
        return;
      }
      const rows = [
        ...(combo.videos16x9 || []).map((v, i) => ({ ...v, format: '16:9', idx: i })),
        ...(combo.videos9x16 || []).map((v, i) => ({ ...v, format: '9:16', idx: i }))
      ];
      box.innerHTML = rows.map((v, rowIdx) => `
        <div class="combo-video-card">
          <div class="row-gap" style="justify-content:space-between;margin-bottom:4px;">
            <strong style="font-size:12.5px;">[${v.format}] ${escapeHtml(v.fileName)}</strong>
            <span class="badge badge-cyan">${v.txtName ? escapeHtml(v.txtName) : 'Chưa thấy .txt'}</span>
          </div>
          <div class="stat-sub" style="margin-bottom:4px;"><strong>Title:</strong> ${escapeHtml(v.title)}</div>
          ${v.format === '16:9' && v.description ? `<div class="stat-sub" style="margin-bottom:6px;"><strong>Desc (cho YT 16:9):</strong> ${escapeHtml(v.description.slice(0, 90))}${v.description.length > 90 ? '...' : ''}</div>` : ''}
          <div class="row-gap">
            <button type="button" class="btn btn-sm btn-emerald" data-combo-send="youtube" data-combo-idx="${rowIdx}">→ YouTube</button>
            ${v.format === '9:16' ? `<button type="button" class="btn btn-sm btn-cyan" data-combo-send="tiktok" data-combo-idx="${rowIdx}">→ TikTok</button>` : ''}
            <button type="button" class="btn btn-sm" data-combo-send="meta" data-combo-idx="${rowIdx}">→ Fanpage</button>
          </div>
        </div>
      `).join('');
    }

    if ($('#btn-pick-combo-folder')) {
      $('#btn-pick-combo-folder').onclick = async () => {
        const folder = await pickLocalFolder({ title: 'Chọn thư mục chứa video Combo & file .txt' });
        if (folder) {
          $('#combo-folder-path').value = folder;
          $('#btn-scan-combo').click();
        }
      };
    }

    if ($('#btn-scan-combo')) {
      $('#btn-scan-combo').onclick = async () => {
        try {
          const folderPath = ($('#combo-folder-path').value || '').trim();
          const res = await api('/api/combo/scan', {
            method: 'POST',
            body: JSON.stringify({ folderPath })
          });
          state.scannedCombos = res.combos || [];
          const sel = $('#combo-select');
          if (state.scannedCombos.length === 0) {
            sel.innerHTML = '<option value="">-- Không tìm thấy video (.mp4/.mov) trong thư mục này --</option>';
          } else {
            sel.innerHTML = state.scannedCombos.map((c) => `
              <option value="${escapeHtml(c.id)}">${escapeHtml(c.folderName)} (${c.videos16x9.length} ngang 16:9 • ${c.videos9x16.length} dọc 9:16)</option>
            `).join('');
            if (state.scannedCombos[0].isoDate && $('#combo-date')) {
              $('#combo-date').value = state.scannedCombos[0].isoDate;
            }
          }
          renderComboPreview();
          toast(`Đã quét xong: ${state.scannedCombos.length} bộ Combo!`);
        } catch (e) { toast(e.message, true); }
      };
    }

    if ($('#combo-select')) {
      $('#combo-select').onchange = () => {
        const c = getActiveCombo();
        if (c && c.isoDate && $('#combo-date')) $('#combo-date').value = c.isoDate;
        renderComboPreview();
      };
    }

    if ($('#combo-caption-mode')) {
      $('#combo-caption-mode').onchange = () => {
        const isManual = $('#combo-caption-mode').value === 'manual';
        $('#combo-manual-box').classList.toggle('hidden', !isManual);
      };
    }

    if ($('#combo-preview-list')) {
      $('#combo-preview-list').onclick = (e) => {
        const btn = e.target.closest('[data-combo-send]');
        if (!btn) return;
        const combo = getActiveCombo();
        if (!combo) return;
        const rows = [
          ...(combo.videos16x9 || []).map((v) => ({ ...v, format: '16:9' })),
          ...(combo.videos9x16 || []).map((v) => ({ ...v, format: '9:16' }))
        ];
        const item = rows[Number(btn.dataset.comboIdx)];
        if (!item) return;
        const target = btn.dataset.comboSend;
        const cap = resolveComboClientCaption(item, item.format, target);
        if (target === 'youtube') {
          $('#pub-yt-video').value = item.videoPath;
          $('#pub-yt-title').value = String(cap.title || '').slice(0, 100);
          $('#pub-yt-desc').value = cap.description || '';
          switchPublishSubtab('youtube');
          toast(`Đã nạp video ${item.format} sang tab YouTube!`);
        } else if (target === 'tiktok') {
          $('#pub-tt-video').value = item.videoPath;
          $('#pub-tt-caption').value = cap.title || '';
          switchPublishSubtab('tiktok');
          toast('Đã nạp video 9:16 + Title sang tab TikTok!');
        } else if (target === 'meta') {
          $('#meta-post-msg').value = cap.title || '';
          switchPublishSubtab('meta');
          toast('Đã nạp Title sang tab Lên Lịch Fanpage!');
        }
      };
    }

    if ($('#btn-schedule-combo')) {
      $('#btn-schedule-combo').onclick = async () => {
        const combo = getActiveCombo();
        if (!combo) {
          toast('Vui lòng chọn và quét thư mục Combo trước.', true);
          return;
        }
        try {
          const res = await api('/api/combo/schedule', {
            method: 'POST',
            body: JSON.stringify({
              combo,
              date: $('#combo-date').value,
              slots: {
                longTime: $('#combo-time-long').value || '19:00',
                short1Time: $('#combo-time-short1').value || '11:30',
                short2Time: $('#combo-time-short2').value || '18:00'
              },
              captionMode: $('#combo-caption-mode').value,
              manualTitle: $('#combo-manual-title').value,
              manualDescription: $('#combo-manual-desc').value,
              platforms: {
                fanpage: $('#combo-chk-fb').checked,
                youtube: $('#combo-chk-yt').checked,
                tiktok: $('#combo-chk-tt').checked
              },
              metaPageId: $('#combo-meta-page').value,
              tiktokAccountIds: getSelectedValues('combo-tt-account')
            })
          });
          toast(res.message);
          await refreshAll();
        } catch (e) { toast(e.message, true); }
      };
    }

    // Schedules actions
    $('#btn-refresh-schedules').onclick = refreshAll;
    $('#schedules-tbody').onclick = async (e) => {
      const runBtn = e.target.closest('[data-sch-run]');
      const delBtn = e.target.closest('[data-sch-del]');
      try {
        if (runBtn) {
          await api(`/api/schedules/${runBtn.dataset.schRun}/run`, { method: 'POST' });
          toast('Đã chạy lịch đăng thành công!');
          await refreshAll();
        } else if (delBtn) {
          await api(`/api/schedules/${delBtn.dataset.schDel}`, { method: 'DELETE' });
          await refreshAll();
        }
      } catch (err) { toast(err.message, true); }
    };

    // Groups
    $('#grp-check-all').onchange = (e) => {
      $$('.grp-chk').forEach((c) => { c.checked = e.target.checked; });
    };
    $('#btn-scan-groups').onclick = async () => {
      try {
        const res = await api('/api/groups/scan', {
          method: 'POST',
          body: JSON.stringify({ accountId: $('#grp-fb-account').value, keyword: $('#grp-keyword').value, maxGroups: 15 })
        });
        toast(res.message);
      } catch (e) { toast(e.message, true); }
    };
    $('#btn-join-selected-groups').onclick = async () => {
      const urls = $$('.grp-chk:checked').map((c) => c.value);
      try {
        const res = await api('/api/groups/join', {
          method: 'POST',
          body: JSON.stringify({ accountId: $('#grp-fb-account').value, groupUrls: urls, delaySec: 12 })
        });
        toast(res.message);
      } catch (e) { toast(e.message, true); }
    };
    $('#btn-add-groups-manual').onclick = async () => {
      try {
        await api('/api/groups/add', { method: 'POST', body: JSON.stringify({ urls: $('#grp-manual-urls').value }) });
        $('#grp-manual-urls').value = '';
        toast('Đã lưu danh sách nhóm!');
        await refreshAll();
      } catch (e) { toast(e.message, true); }
    };
    $('#groups-tbody').onclick = async (e) => {
      const del = e.target.closest('[data-del-grp]');
      if (!del) return;
      await api('/api/groups', { method: 'DELETE', body: JSON.stringify({ url: del.dataset.delGrp }) });
      await refreshAll();
    };

    // News Radar
    $('#btn-scan-news').onclick = async () => {
      const btn = $('#btn-scan-news');
      const cat = $('#news-category').value || 'hot_society';
      const kw = $('#news-keyword').value || '';
      btn.disabled = true;
      btn.textContent = '⏳ Đang quét...';
      try {
        const res = await api(`/api/news/scan?category=${encodeURIComponent(cat)}&keyword=${encodeURIComponent(kw)}&limit=24`);
        state.newsItems = res.items || [];
        renderNewsList();
        toast(`Đã quét được ${state.newsItems.length} tin mới!`);
      } catch (e) {
        toast(e.message, true);
      } finally {
        btn.disabled = false;
        btn.textContent = '🔍 Quét tin mới nhất';
      }
    };

    $('#news-list').onclick = async (e) => {
      const openBtn = e.target.closest('[data-news-open]');
      if (openBtn) {
        openExternalUrl(openBtn.dataset.newsOpen);
        return;
      }
      const rwBtn = e.target.closest('[data-news-rewrite]');
      if (!rwBtn) return;
      const item = state.newsItems[Number(rwBtn.dataset.newsRewrite)];
      if (!item) return;

      const badge = $('#news-gen-badge');
      badge.className = 'badge badge-amber';
      badge.textContent = '⏳ Đang đọc báo & biên tập...';
      rwBtn.disabled = true;
      try {
        const res = await api('/api/news/rewrite', {
          method: 'POST',
          body: JSON.stringify({
            title: item.title,
            summary: item.summary,
            link: item.link,
            thumb: item.thumb,
            source: item.source,
            style: $('#news-style').value || 'storytelling'
          })
        });
        state.activeNewsResult = res;
        $('#news-output').value = res.content || '';
        badge.className = `badge ${res.generationMode === 'ai' ? 'badge-green' : 'badge-cyan'}`;
        badge.textContent = res.generationMode === 'ai' ? `Gemini AI • ${res.styleLabel}` : `Tổng hợp • ${res.styleLabel}`;

        const prevBox = $('#news-preview-box');
        if (res.previewUrl && res.localImagePath) {
          const tokenQ = state.apiToken ? `?token=${encodeURIComponent(state.apiToken)}` : '';
          $('#news-img-preview').src = `${res.previewUrl}${tokenQ}`;
          $('#news-img-path').textContent = res.localImagePath;
          prevBox.classList.remove('hidden');
        } else {
          prevBox.classList.add('hidden');
        }
        toast('Đã biên tập xong bài tin nóng!');
      } catch (err) {
        badge.className = 'badge badge-red';
        badge.textContent = 'Lỗi biên tập';
        toast(err.message, true);
      } finally {
        rwBtn.disabled = false;
      }
    };

    $('#btn-news-copy').onclick = async () => {
      await navigator.clipboard.writeText($('#news-output').value || '').catch(() => {});
      toast('Đã copy bài tin tức!');
    };
    $('#btn-news-send-meta').onclick = () => {
      $('#meta-post-msg').value = $('#news-output').value || '';
      if (state.activeNewsResult && state.activeNewsResult.localImagePath) {
        $('#meta-post-imgs').value = state.activeNewsResult.localImagePath;
      }
      switchTab('publish');
      switchPublishSubtab('meta');
      toast('Đã chuyển bài & ảnh tin tức sang Fanpage API!');
    };
    $('#btn-news-send-groups').onclick = () => {
      $('#pub-fb-content').value = $('#news-output').value || '';
      if (state.activeNewsResult && state.activeNewsResult.localImagePath) {
        $('#pub-fb-imgs').value = state.activeNewsResult.localImagePath;
      }
      switchTab('publish');
      switchPublishSubtab('groups');
      toast('Đã chuyển bài & ảnh sang Đăng Hàng Loạt FB!');
    };

    // Topics & AI
    $('#btn-save-topic').onclick = async () => {
      try {
        await api('/api/topics', {
          method: 'POST',
          body: JSON.stringify({ title: $('#topic-title').value, content: $('#topic-content').value })
        });
        toast('Đã lưu chiến dịch!');
        await refreshAll();
      } catch (e) { toast(e.message, true); }
    };
    $('#topics-list').onclick = async (e) => {
      const load = e.target.closest('[data-load-topic]');
      const del = e.target.closest('[data-del-topic]');
      if (load) {
        const found = state.topics.find((t) => t.id === load.dataset.loadTopic);
        if (found) {
          $('#topic-title').value = found.title;
          $('#topic-content').value = found.content;
        }
      } else if (del) {
        await api(`/api/topics/${del.dataset.delTopic}`, { method: 'DELETE' });
        await refreshAll();
      }
    };
    $('#btn-ai-generate').onclick = async () => {
      try {
        const res = await api('/api/ai/generate', {
          method: 'POST',
          body: JSON.stringify({
            topicText: $('#topic-content').value,
            contentType: $('#ai-content-type').value,
            tone: $('#ai-tone').value,
            customPrompt: $('#ai-custom-prompt').value
          })
        });
        $('#ai-output').value = res.text;
        toast('AI đã viết xong nội dung!');
      } catch (e) { toast(e.message, true); }
    };
    $('#btn-ai-copy').onclick = async () => {
      await navigator.clipboard.writeText($('#ai-output').value || '');
      toast('Đã copy nội dung!');
    };
    $('#btn-ai-send-meta').onclick = () => {
      $('#meta-post-msg').value = $('#ai-output').value;
      switchTab('publish');
      switchPublishSubtab('meta');
      toast('Đã chuyển nội dung sang Lên Lịch Fanpage!');
    };
    $('#btn-ai-send-groups').onclick = () => {
      $('#pub-fb-content').value = $('#ai-output').value;
      switchTab('publish');
      switchPublishSubtab('groups');
      toast('Đã chuyển nội dung sang Hội Nhóm FB!');
    };

    // Settings & Secrets Vault
    $('#btn-save-gemini').onclick = async () => {
      try {
        const res = await api('/api/settings/gemini', {
          method: 'POST',
          body: JSON.stringify({ key: $('#set-gemini-key').value, model: $('#set-gemini-model').value })
        });
        $('#set-gemini-key').value = '';
        renderSecrets(res.secrets);
        toast(res.message);
      } catch (e) { toast(e.message, true); }
    };
    $('#gemini-keys-list').onclick = async (e) => {
      const del = e.target.closest('[data-del-gemini]');
      if (!del) return;
      const res = await api(`/api/settings/gemini/${del.dataset.delGemini}`, { method: 'DELETE' });
      renderSecrets(res.secrets);
      toast('Đã xóa Gemini Key.');
    };
    $('#btn-test-gemini').onclick = async () => {
      try {
        const res = await api('/api/settings/gemini/test', { method: 'POST' });
        toast(res.message, !res.ok);
      } catch (e) { toast(e.message, true); }
    };

    $('#btn-save-meta').onclick = async () => {
      try {
        const res = await api('/api/settings/meta', {
          method: 'POST',
          body: JSON.stringify({ pageId: $('#set-meta-pageid').value, accessToken: $('#set-meta-token').value })
        });
        $('#set-meta-token').value = '';
        renderSecrets(res.secrets);
        toast(res.message);
      } catch (e) { toast(e.message, true); }
    };
    if ($('#meta-pages-list')) {
      $('#meta-pages-list').onclick = async (e) => {
        const testBtn = e.target.closest('[data-test-meta-page]');
        const delBtn = e.target.closest('[data-del-meta-page]');
        try {
          if (testBtn) {
            const res = await api('/api/settings/meta/test', {
              method: 'POST',
              body: JSON.stringify({ pageId: testBtn.dataset.testMetaPage })
            });
            renderSecrets(res.secrets);
            toast(res.message, !res.ok);
          } else if (delBtn) {
            const res = await api(`/api/settings/meta/${encodeURIComponent(delBtn.dataset.delMetaPage)}`, { method: 'DELETE' });
            renderSecrets(res.secrets);
            toast(res.message);
          }
        } catch (err) { toast(err.message, true); }
      };
    }
    $('#btn-test-meta').onclick = async () => {
      try {
        const res = await api('/api/settings/meta/test', { method: 'POST' });
        renderSecrets(res.secrets);
        toast(res.message, !res.ok);
      } catch (e) { toast(e.message, true); }
    };
    $('#btn-clear-meta').onclick = async () => {
      const res = await api('/api/settings/meta', { method: 'DELETE' });
      renderSecrets(res.secrets);
      toast('Đã xóa hết Fanpage Meta Token.');
    };

    $('#btn-save-yt').onclick = async () => {
      try {
        const res = await api('/api/settings/youtube', {
          method: 'POST',
          body: JSON.stringify({ rawJson: $('#set-yt-json').value })
        });
        $('#set-yt-json').value = '';
        renderSecrets(res.secrets);
        toast(res.message);
      } catch (e) { toast(e.message, true); }
    };
    $('#btn-connect-yt').onclick = async () => {
      try {
        const res = await api('/api/settings/youtube/auth-url');
        openExternalUrl(res.url);
        toast('Đã mở trình duyệt đăng nhập Google YouTube.');
      } catch (e) { toast(e.message, true); }
    };
    $('#btn-clear-yt').onclick = async () => {
      const res = await api('/api/settings/youtube', { method: 'DELETE' });
      renderSecrets(res.secrets);
      toast('Đã xóa YouTube OAuth.');
    };

    $('#btn-save-sheets').onclick = async () => {
      try {
        const res = await api('/api/settings/sheets', {
          method: 'POST',
          body: JSON.stringify({ url: $('#set-sheets-url').value })
        });
        $('#set-sheets-url').value = '';
        renderSecrets(res.secrets);
        toast(res.message);
      } catch (e) { toast(e.message, true); }
    };
    $('#btn-test-sheets').onclick = async () => {
      try {
        const res = await api('/api/settings/sheets/test', { method: 'POST' });
        toast(res.message, !res.ok);
      } catch (e) { toast(e.message, true); }
    };
    $('#btn-clear-sheets').onclick = async () => {
      const res = await api('/api/settings/sheets', { method: 'DELETE' });
      renderSecrets(res.secrets);
      toast(res.message);
    };
    $('#set-headless-toggle').onchange = async (e) => {
      await api('/api/settings/engine', {
        method: 'POST',
        body: JSON.stringify({ headless: e.target.checked })
      });
      toast(e.target.checked ? 'Đã bật chế độ Chạy ngầm hoàn toàn.' : 'Đã bật hiện cửa sổ trình duyệt để quan sát.');
    };

    // Console & Global stop
    $('#btn-cancel-all').onclick = async () => {
      const res = await api('/api/tasks/cancel-all', { method: 'POST' });
      toast(res.message);
    };
    $('#btn-clear-logs').onclick = () => { $('#console-logs').innerHTML = ''; };
    $('#btn-toggle-console').onclick = () => $('#console-logs').classList.toggle('collapsed');
  }

  function startLogStream() {
    const tokenQuery = state.apiToken ? `?token=${encodeURIComponent(state.apiToken)}` : '';
    const es = new EventSource(`/api/logs/stream${tokenQuery}`);
    es.onmessage = (ev) => {
      try {
        const data = JSON.parse(ev.data);
        appendLog(data.timestamp, data.message);
      } catch {
        // Ignore parse error
      }
    };
  }

  async function init() {
    applyTheme(localStorage.getItem('torisu_theme') || 'midnight');
    applyNoelFx(localStorage.getItem('torisu_noel_fx') !== '0');
    if (window.torisuDesktop && window.torisuDesktop.getApiToken) {
      state.apiToken = await window.torisuDesktop.getApiToken().catch(() => '');
    }
    bindEvents();
    startLogStream();
    await loadHelpTopics().catch(() => {});
    const licensed = await checkLicense();
    if (!licensed) {
      await pollOnceForApproval(true);
      return;
    }
    renderMetaSlots();
    await loadNewsMeta().catch(() => {});
    await refreshAll();
    if (!localStorage.getItem('torisu_tour_seen')) {
      showTour(0);
    }
    setInterval(() => refreshAll().catch(() => {}), 15000);
  }

  init();
})();
