/**
 * Cấu hình URL Cloudflare Worker cấp License tự động (Dùng thử 3 ngày & Duyệt 1 chạm Telegram).
 * Xem hướng dẫn deploy trong file: license-server/SETUP_GUIDE_VI.md
 * Sau khi deploy Cloudflare Worker, dán URL (vd: https://torisu-license-worker.yourname.workers.dev) vào đây trước khi chạy npm run build:win.
 */
module.exports = {
  DEFAULT_LICENSE_SERVER_URL: process.env.TORISU_LICENSE_SERVER_URL || 'https://torisu-license-worker.social-mmo-torisu.workers.dev'
};
