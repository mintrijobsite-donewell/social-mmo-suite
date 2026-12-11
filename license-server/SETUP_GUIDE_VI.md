# Hướng dẫn triển khai Máy chủ Cấp Key Tự Động (Cloudflare Workers + Telegram)

Chỉ mất khoảng **5 phút cài đặt 1 lần**, hoàn toàn **miễn phí (gói Free 100.000 lượt/ngày)**, chạy **24/7 không cần bật máy tính của bạn**.

---

## Bước 1: Tạo Bot Telegram & Lấy Chat ID của bạn
1. Mở Telegram, nhắn tin cho **`@BotFather`** → gõ `/newbot` → đặt tên Bot → nhận **`TELEGRAM_BOT_TOKEN`**.
2. Nhắn tin cho **`@userinfobot`** để lấy **`TELEGRAM_ADMIN_CHAT_ID`** (dãy số ID tài khoản Telegram của riêng bạn).
3. Mở chat với con Bot bạn vừa tạo ở bước 1 và bấm **Start** (rất quan trọng để Bot gửi tin nhắn cho bạn được).

---

## Bước 2: Tạo Cloudflare D1 (SQLite) & Worker miễn phí
1. Đăng nhập [Cloudflare Dashboard](https://dash.cloudflare.com/) (tạo tài khoản miễn phí).
2. Mở terminal trong thư mục `license-server/`, copy `wrangler.example.toml` thành `wrangler.toml`, rồi chạy:
   ```powershell
   npm install
   npx wrangler login
   npx wrangler d1 create torisu-licenses-db --location apac
   ```
3. Copy `database_id = "..."` vừa tạo dán vào mục `[[d1_databases]]` trong `license-server/wrangler.toml`, sau đó chạy tạo bảng:
   ```powershell
   npx wrangler d1 execute torisu-licenses-db --remote --file=./schema.sql
   ```

---

## Bước 3: Nạp 4 bí mật (Secrets) lên Cloudflare
Chạy từng lệnh sau trong `license-server/` (tuyệt đối KHÔNG ghi các giá trị này vào code):
```powershell
npx wrangler secret put TELEGRAM_BOT_TOKEN
npx wrangler secret put TELEGRAM_ADMIN_CHAT_ID
npx wrangler secret put TELEGRAM_WEBHOOK_SECRET
npx wrangler secret put TORISU_PRIVATE_KEY_PEM
```
- `TELEGRAM_WEBHOOK_SECRET`: tự bịa 1 chuỗi mật khẩu ngẫu nhiên bất kỳ (vd: `torisu_hook_998877`).
- `TORISU_PRIVATE_KEY_PEM`: copy toàn bộ nội dung file `tools/keygen-private/torisu-private.pem` dán vào.

---

## Bước 4: Deploy Worker & Gắn Webhook Telegram
1. Chạy lệnh đẩy lên Cloudflare:
   ```powershell
   npx wrangler deploy
   ```
   Cloudflare sẽ trả về URL dạng: `https://torisu-license-worker.<ten-cua-ban>.workers.dev`
2. Gắn URL đó vào Telegram Webhook (thay `<BOT_TOKEN>`, `<WORKER_URL>`, `<WEBHOOK_SECRET>`):
   ```powershell
   Invoke-RestMethod -Method Post -Uri "https://api.telegram.org/bot<BOT_TOKEN>/setWebhook" -Body (@{ url = "<WORKER_URL>/telegram/webhook"; secret_token = "<WEBHOOK_SECRET>" } | ConvertTo-Json) -ContentType "application/json"
   ```

---

## Bước 5: Gắn URL Worker vào App & Đóng gói `Setup.exe`
1. Mở file `src/core/licenseConfig.js`, điền URL Worker của bạn vào `DEFAULT_LICENSE_SERVER_URL`:
   ```js
   DEFAULT_LICENSE_SERVER_URL: process.env.TORISU_LICENSE_SERVER_URL || 'https://torisu-license-worker.<ten-cua-ban>.workers.dev'
   ```
2. Chạy `npm run build:win` ở thư mục gốc dự án để xuất file `Social-MMO-Suite-Setup-1.0.0.exe` mới và chia sẻ cho mọi người!
