# Social MMO Suite — Made by Torisu

Ứng dụng Windows Desktop All-in-One dành cho **MMO, Nhân sự, Tuyển dụng & HR**, hợp nhất 3 công cụ (`Tuyển Dụng Bot`, `FB Account Manager`, `TikTok Account Manager`) thành một phần mềm cài đặt duy nhất (`Social-MMO-Suite-Setup-1.0.0.exe`).

## Tính năng nổi bật

- **Cửa sổ phần mềm Windows độc lập (Electron):** Cài đặt trực tiếp bằng `Setup.exe`, không cần mở trình duyệt web hay Terminal.
- **Session Vault siêu nhẹ (50 Facebook + 50 TikTok):** Lưu phiên đăng nhập mã hóa AES-256-GCM (~20–100KB/nick) thay cho thư mục Chrome nặng hàng chục GB.
- **Chạy ngầm hoàn toàn (No Chrome Popup):** Sử dụng 1 lõi `playwright-core` kết hợp Chrome/Edge có sẵn trên Windows. Đăng nhập lần đầu bằng Cookie, `UID|Pass|2FA` hoặc quét QR/đăng nhập tạm rồi tự dọn sạch file tạm.
- **Ưu tiên API nhẹ & nhanh + Hỗ trợ truyền thống:**
  - Fanpage & Story Facebook: **Meta Graph API v21.0** (lên lịch & đăng trực tiếp không tốn RAM trình duyệt), kèm fallback trình duyệt.
  - Hội nhóm Facebook & TikTok: tự động hóa chạy ngầm bằng session đã lưu (đăng nhóm FB, nuôi nick FB/TikTok, đăng video TikTok truyền thống).
  - YouTube Shorts / Video: **YouTube Data API v3**.
  - AI Content Studio: **Google Gemini** xoay vòng nhiều key.
- **Thân thiện cho người không rành kỹ thuật:**
  - Nút **`?`** ở mọi màn hình và từng tính năng (trượt mở bảng hướng dẫn từng bước).
  - **Onboarding Tour 4 bước** khi mở app lần đầu.
  - **Trung tâm API Keys & Secrets Vault:** Có hướng dẫn lấy từng loại key, dán vào bấm Lưu là mã hóa & ẩn key tự động, kèm nút **Test kết nối**.
- **Bản quyền Ed25519 (`Made by Torisu`):** Mã nguồn có thể công khai minh bạch dưới giấy phép `PolyForm-Noncommercial-1.0.0`, trong khi khóa bí mật sinh key nằm riêng trên máy tác giả.

## Kiến trúc thư mục

- `electron/`: Vỏ Desktop Electron (`main.js`, `preload.js`)
- `src/core/`: Hạ tầng dùng chung (`paths.js`, `cryptoVault.js`, `licenseManager.js`, `secretsStore.js`, `sessionVault.js`, `browserEngine.js`, `totp.js`)
- `src/modules/`: Các module nghiệp vụ tách biệt (`facebookFarm.js`, `tiktokFarm.js`, `publisherApi.js`, `recruitment.js`, `contentAi.js`, `scheduleStore.js`, `taskRunner.js`, `helpContent.js`)
- `src/server/`: Backend Express nội bộ & SSE logs
- `src/renderer/`: Giao diện Desktop offline (HTML/CSS/JS thuần, không phụ thuộc CDN)
- `tests/`: Bộ kiểm thử tự động (`node --test`)

## Lệnh dành cho nhà phát triển

```bash
npm install          # Cài đặt thư viện
npm run dev          # Mở cửa sổ app chế độ phát triển (~2 giây)
npm test             # Chạy toàn bộ automated tests
npm run build:win    # Đóng gói thành file cài đặt dist/Social-MMO-Suite-Setup-1.0.0.exe
```

## Bản quyền

Phát hành theo giấy phép **PolyForm Noncommercial 1.0.0** — Made by Torisu.
