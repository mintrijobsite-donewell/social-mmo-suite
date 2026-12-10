class TaskRunner {
  constructor() {
    this.active = new Map();
    this.listeners = new Set();
  }

  onLog(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  log(message, meta = {}) {
    const entry = {
      timestamp: new Date().toLocaleTimeString('vi-VN'),
      iso: new Date().toISOString(),
      message: String(message || ''),
      ...meta
    };
    for (const fn of this.listeners) {
      try {
        fn(entry);
      } catch {
        // Ignore broken SSE listeners
      }
    }
    return entry;
  }

  listActive() {
    const out = [];
    for (const [id, item] of this.active.entries()) {
      out.push({
        id,
        label: item.label,
        accountId: item.accountId || null,
        startedAt: item.startedAt,
        cancelled: item.cancelled
      });
    }
    return out;
  }

  async runTask(taskId, { label, accountId = null }, workerFn) {
    if (this.active.has(taskId)) {
      throw new Error(`Tác vụ "${label || taskId}" đang chạy, vui lòng chờ hoàn tất.`);
    }
    const controller = {
      id: taskId,
      label: label || taskId,
      accountId,
      startedAt: new Date().toISOString(),
      cancelled: false
    };
    this.active.set(taskId, controller);
    const taskLog = (msg) => this.log(msg, { taskId, accountId });

    try {
      const result = await workerFn({
        log: taskLog,
        isCancelled: () => controller.cancelled
      });
      return result;
    } finally {
      this.active.delete(taskId);
    }
  }

  cancelTask(taskId) {
    const item = this.active.get(taskId);
    if (!item) return false;
    item.cancelled = true;
    this.log(`Đã gửi yêu cầu dừng tác vụ: ${item.label}`, { taskId, accountId: item.accountId });
    return true;
  }

  cancelAll() {
    let count = 0;
    for (const [id, item] of this.active.entries()) {
      item.cancelled = true;
      count++;
      this.log(`Đang dừng tác vụ: ${item.label}`, { taskId: id });
    }
    return count;
  }
}

module.exports = {
  TaskRunner
};
