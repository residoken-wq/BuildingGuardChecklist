# BuildingGuardChecklist — An Ninh Ca Trực

Hệ thống checklist kiểm tra ca trực bảo vệ (2 ca/ngày: Ca A sáng & Ca B tối, 8 hạng mục), đính kèm ảnh hiện trường, dashboard tổng hợp theo ngày/tuần/tháng, xuất PDF/PNG và gửi email tự động qua SMTP.

Kiến trúc self-host: **1 container Docker** (`Node.js 22 + Express + SQLite + Vite React SPA`).

---

## 1. Chạy phát triển (Local Dev)

Yêu cầu: Node.js 22+ và npm.

```bash
npm install
cp .env.example .env   # Tuỳ chọn: chỉnh ADMIN_EMAIL hoặc biến môi trường local
npm run dev
```

- Frontend Vite: `http://localhost:3000` (proxy `/api/*` sang `http://localhost:3001`).
- Backend Express: `http://localhost:3001`.
- Nếu chưa cấu hình SMTP, link kích hoạt mật khẩu cho tài khoản `ADMIN_EMAIL` sẽ được in ra console log khi khởi động.

## 2. Biến môi trường (`.env.example`)

| Biến | Mô tả |
|------|-------|
| `PORT` | Cổng Express server (mặc định `3001` dev, `3000` trong Docker) |
| `APP_URL` | URL public của ứng dụng (vd. `https://<DOMAIN>`) dùng cho link trong email |
| `TZ` | Múi giờ server (`Asia/Ho_Chi_Minh`) |
| `SESSION_SECRET` | Chuỗi bí mật ký cookie phiên đăng nhập (khuyến nghị 64 ký tự hex) |
| `ADMIN_EMAIL` | Email tài khoản Admin khởi tạo lần đầu nếu DB chưa có admin |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_SECURE` | Cấu hình máy chủ SMTP gửi email |
| `SMTP_USER` / `SMTP_PASS` / `MAIL_FROM` | Tài khoản SMTP và địa chỉ người gửi |

## 3. Kiểm tra & Build

```bash
npm run lint    # Kiểm tra TypeScript (tsc --noEmit)
npm test        # Chạy unit/API tests (vitest + supertest)
npm run build   # Build Vite client (dist/) + esbuild server (dist-server/index.js)
npm start       # Chạy bản production local
```

## 4. Triển khai Docker & Nginx Proxy Manager

Xem hướng dẫn chi tiết tại [deploy/README.md](deploy/README.md).
