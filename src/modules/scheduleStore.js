const fs = require('fs');
const path = require('path');
const { ensureDataDirs } = require('../core/paths');

class ScheduleStore {
  constructor(dataDir, executors = {}) {
    this.dirs = ensureDataDirs(dataDir);
    this.filePath = path.join(this.dirs.schedules, 'items.json');
    this.executors = executors;
    this.items = this._load();
    this.timer = null;
    this.ticking = false;
  }

  _load() {
    try {
      if (!fs.existsSync(this.filePath)) return [];
      const data = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
      return Array.isArray(data) ? data : [];
    } catch {
      return [];
    }
  }

  _save() {
    fs.writeFileSync(this.filePath, JSON.stringify(this.items, null, 2), 'utf8');
  }

  list() {
    return this.items;
  }

  create(payload = {}) {
    const channel = String(payload.channel || '').trim();
    if (!channel) throw new Error('Thiếu kênh đăng lịch (channel).');
    const scheduledAt = payload.scheduledAt || new Date().toISOString();
    const item = {
      id: `sch_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      channel, // 'meta_post' | 'meta_story' | 'fb_group' | 'fb_profile_story' | 'tiktok_video' | 'youtube_video'
      title: String(payload.title || channel),
      accountId: payload.accountId || '',
      scheduledAt,
      status: 'pending',
      payload: payload.data || {},
      lastResult: '',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    this.items.unshift(item);
    this._save();
    return item;
  }

  remove(id) {
    const before = this.items.length;
    this.items = this.items.filter((x) => x.id !== id);
    if (this.items.length !== before) this._save();
    return this.items.length !== before;
  }

  async runById(id) {
    const item = this.items.find((x) => x.id === id);
    if (!item) throw new Error('Không tìm thấy lịch đăng.');
    item.status = 'running';
    item.updatedAt = new Date().toISOString();
    this._save();

    try {
      const fn = this.executors[item.channel];
      if (!fn) throw new Error(`Kênh chưa hỗ trợ thực thi: ${item.channel}`);
      const res = await fn(item);
      item.status = 'done';
      item.lastResult = (res && res.message) || 'Hoàn tất';
      item.updatedAt = new Date().toISOString();
      this._save();
      return item;
    } catch (err) {
      item.status = 'failed';
      item.lastResult = err.message;
      item.updatedAt = new Date().toISOString();
      this._save();
      throw err;
    }
  }

  async tickDueItems() {
    if (this.ticking) return;
    this.ticking = true;
    try {
      const now = Date.now();
      const due = this.items.filter(
        (x) => x.status === 'pending' && Date.parse(x.scheduledAt) <= now
      );
      for (const item of due) {
        await this.runById(item.id).catch(() => {});
      }
    } finally {
      this.ticking = false;
    }
  }

  startWorker(intervalMs = 30000) {
    if (this.timer) return;
    this.timer = setInterval(() => {
      this.tickDueItems().catch(() => {});
    }, intervalMs);
  }

  stopWorker() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}

module.exports = {
  ScheduleStore
};
