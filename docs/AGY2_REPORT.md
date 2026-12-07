# Báo cáo tiến độ agy2 — BuildingGuardChecklist (Self-host)

> Nhánh làm việc: `agy2/self-host`
> Trạng thái: **Hoàn thành T1 → T8** (chờ owner duyệt, không tự merge/deploy/push).

## Tóm tắt kết quả cuối cùng

Toàn bộ 8 task (`T1`–`T8`) đã được triển khai trên nhánh `agy2/self-host`:
- **Kiến trúc self-host 1 container:** Node.js 22 + Express (`server/`) phục vụ cả REST API `/api/*` và static Vite SPA (`dist/`), lưu dữ liệu tại `./data/app.db` (SQLite `better-sqlite3` + migration SQL) và ảnh hiện trường tại `./data/uploads/` (`multer`).
- **Xác thực & Phân quyền server-side:** Bỏ hoàn toàn Firebase / Google Sign-In; chuyển sang đăng nhập email + mật khẩu (`bcryptjs`, cookie JWT `httpOnly` `SameSite=Lax` hạn 30 ngày, rate-limit `express-rate-limit`), trang `/set-password` với token mời (72h) / đặt lại mật khẩu (1h). Kiểm tra 3 role (`admin`, `recipient`, `guard`) và thời gian nộp (`submittedAt`, `onTime`) hoàn toàn trên server.
- **Email SMTP & Lịch tổng hợp:** Tích hợp `nodemailer` + `node-cron` (`Asia/Ho_Chi_Minh`) thay thế `mailto:`, hỗ trợ gửi báo cáo kèm PDF, cảnh báo tức thì khi có sự cố, tổng hợp ngày/tuần/tháng, nút "Gửi email thử" và nhật ký `email_log`.
- **Mobile & Đóng gói:** Hỗ trợ `manifest.webmanifest`, safe-area bottom nav, cỡ chữ input 16px tránh zoom iOS, code-splitting (`React.lazy` + dynamic import `jspdf`/`html-to-image` giảm bundle chính xuống 301 kB), `Dockerfile` multi-stage non-root, `docker-compose.yml`, `deploy/README.md`, và `README.md`.
- **Kiểm thử sau chỉnh sửa cuối:**
  - `npm test` (`vitest run`): 1 file, 5/5 tests pass (`tests/api.test.ts`).
  - `npm run lint` (`tsc --noEmit`): pass.
  - `npm run build`: pass (`dist/` và `dist-server/index.js`).
  - Lưu ý: Chưa chạy Docker trên host thật, chưa gửi email SMTP thật, và chưa smoke test trên điện thoại thật qua domain HTTPS (chờ owner điền `.env` và deploy lên VPS).

---

## Nhật ký theo task

### T1 — Dọn dẹp & khung backend
- **Đã làm:**
  - Tạo [server/index.ts](file:///server/index.ts) với Express (`trust proxy`, `express.json({ limit: '1mb' })`), endpoint `GET /api/health` trả `{ ok: true }`, phục vụ static `dist/` và SPA fallback cho route non-`/api/*`.
  - Cập nhật [vite.config.ts](file:///vite.config.ts): thêm proxy `/api` → `http://localhost:3001`, bỏ plugin copy `src/assets` và comment `DISABLE_HMR` của AI Studio.
  - Cập nhật [package.json](file:///package.json): đổi tên thành `building-guard-checklist`, xóa `firebase`, `@google/genai`, `@firebase/eslint-plugin-security-rules`, chuyển build tools sang `devDependencies`, thêm scripts `dev` (chạy song song `vite` + `tsx watch server/index.ts`), `build` (`vite build` + `esbuild` ra `dist-server/index.js`), `start` (`node dist-server/index.js`).
  - Xóa các file đặc thù Firebase/AI Studio: `firebase-applet-config.json`, `firebase-blueprint.json`, `firestore.rules`, `metadata.json`, `eslint.config.mjs`.
  - Viết lại [security_spec.md](file:///security_spec.md) theo kiến trúc backend mới (không chứa email thật).
  - Xóa email admin cá nhân hard-code trong [src/constants/checklist.ts](file:///src/constants/checklist.ts).
  - Tạo stub tạm thời trong [src/firebase.ts](file:///src/firebase.ts) để giữ `tsc` và `vite build` xanh trước khi thay thế ở T3/T4.
  - Cập nhật [.env.example](file:///\.env.example) với đầy đủ biến môi trường và giá trị giả (`<DOMAIN>`, `smtp.example.com`, `admin@example.com`).
- **Kiểm chứng:**
  - `npm run lint` (`tsc --noEmit`): pass.
  - `npm run build`: pass (`dist/` và `dist-server/index.js`).
  - Chạy `node dist-server/index.js`: `GET /api/health` trả `{"ok":true}`, `GET /` trả HTTP 200.

### T2 — Database SQLite
- **Đã làm:**
  - Cài `better-sqlite3` và `@types/better-sqlite3`.
  - Tạo migration SQL [server/migrations/001_init.sql](file:///server/migrations/001_init.sql) với 8 bảng: `users` (gộp `guardRoster` bằng `role='guard'` + `assigned_shift`), `password_tokens`, `shift_reports` (kèm index `date`, `guard_uid`, `UNIQUE(date, shift_type, guard_uid)`), `incident_photos`, `report_recipients`, `export_config` (1 dòng mặc định), `export_history`, `email_log`.
  - Tạo [server/db.ts](file:///server/db.ts): chạy migration lúc khởi động (`schema_migrations`), bật `WAL` và `foreign_keys`, khởi tạo dòng mặc định `export_config`, và `bootstrapAdmin()` tự tạo user admin từ `ADMIN_EMAIL` + sinh invite token (72h) in link ra log (sẽ nối với SMTP ở T5).
  - Gọi `initDb()` và `bootstrapAdmin()` trong [server/index.ts](file:///server/index.ts).
- **Kiểm chứng:**
  - `npm run lint` (`tsc --noEmit`): pass.
  - `npm run build`: pass.
  - Chạy `node dist-server/index.js` với `DB_PATH=:memory:` và `ADMIN_EMAIL=admin@example.com`: migration chạy thành công, log `[bootstrap] Admin account created for admin@example.com. Set password link: ...`, `GET /api/health` trả `{"ok":true}`.

### T3 — Auth local theo email
- **Đã làm:**
  - Cài `bcryptjs`, `cookie-parser`, `jsonwebtoken`, `express-rate-limit` (và `@types/*`).
  - Tạo [server/auth.ts](file:///server/auth.ts): JWT ký bằng `SESSION_SECRET` lưu trong cookie `gc_session` (`httpOnly`, `SameSite=Lax`, `Secure` khi sau HTTPS proxy, hạn 30 ngày); kiểm tra DB live trong `hydrateAuthPayload`; rate-limit 10 lần/15 phút/IP cho `/api/auth/login` và `/api/auth/forgot`.
  - Các endpoint: `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`, `POST /api/auth/forgot` (luôn trả 200), `POST /api/auth/set-password` (tối thiểu 8 ký tự, token dùng 1 lần, hash SHA-256).
  - Cập nhật [src/context/AuthContext.tsx](file:///src/context/AuthContext.tsx), [src/components/AuthGate.tsx](file:///src/components/AuthGate.tsx) (form email + mật khẩu + quên mật khẩu, `type="email"`, `autocomplete`, cỡ chữ `text-base` tránh zoom trên mobile), thêm [src/components/SetPasswordView.tsx](file:///src/components/SetPasswordView.tsx) cho route `/set-password` trong [src/App.tsx](file:///src/App.tsx).
- **Kiểm chứng:**
  - `npm run lint` (`tsc --noEmit`): pass.
  - `npm run build`: pass.
  - Smoke test `/api/auth/set-password` → `/api/auth/me` → `/api/auth/forgot`: trả `SetPwdOk=True Role=admin Email=admin@example.com ForgotOk=True`.

### T4 — API nghiệp vụ & thay `firestoreService`
- **Đã làm:**
  - Cài `multer` và `@types/multer`.
  - Tạo [server/routes/api.ts](file:///server/routes/api.ts) và gắn vào `/api` trong [server/index.ts](file:///server/index.ts):
    - `GET /api/reports?from=&to=`: phân quyền theo role (`admin` toàn bộ, `recipient` lọc `issue_count > 0` nếu `scope === 'issues_only'`, `guard` chỉ của mình), hỗ trợ lọc khoảng ngày thay cho `limit(200)` (sửa R7).
    - `PUT /api/reports/:id/draft` và `POST /api/reports/:id/submit`: kiểm tra quyền sở hữu và trạng thái `in_progress`, server tự tính `submittedAt`, `onTime`, `completedCount`, `okCount`, `issueCount` (sửa R5).
    - `PATCH /api/reports/:id/followup` (kèm mở khóa báo cáo) và `DELETE /api/reports/:id` (admin).
    - `GET/POST/DELETE /api/reports/:id/photos` và `GET /api/photos/:photoId`: upload `multipart/form-data` (≤5MB, chỉ `image/*`), lưu file vào `data/uploads/`, kiểm tra quyền khi xem ảnh (sửa R6).
    - `/api/users` (CRUD + `PATCH /api/users/me/shift`), `/api/recipients` (CRUD, đồng bộ tạo user `recipient`), `/api/export-config` (GET/PUT), `/api/export-history` (GET/POST).
  - Nâng `maxDimension = 1280` trong [src/utils/image.ts](file:///src/utils/image.ts).
  - Tạo [src/services/api.ts](file:///src/services/api.ts) giữ nguyên tên hàm và chữ ký như `firestoreService.ts`, cập nhật các component sang `api.ts`, ẩn nút tạo dữ liệu mẫu khi `import.meta.env.PROD` trong [src/components/AdminDashboardView.tsx](file:///src/components/AdminDashboardView.tsx) (sửa R8).
  - Xóa `src/services/firestoreService.ts` và `src/firebase.ts`.
- **Kiểm chứng:**
  - `npm run lint` (`tsc --noEmit`): pass.
  - `npm run build`: pass.

### T5 — Gửi email qua SMTP
- **Đã làm:**
  - Cài `nodemailer`, `node-cron` (và `@types/*`).
  - Tạo [server/mail.ts](file:///server/mail.ts) cấu hình SMTP qua env (`SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`), ghi toàn bộ lịch sử vào bảng `email_log` (`sent`/`failed`/`skipped`), template HTML tiếng Việt đọc tốt trên mobile.
  - Tạo [server/cron.ts](file:///server/cron.ts) chạy lịch tổng hợp tự động theo `export_config` (daily/weekly/monthly) với múi giờ `Asia/Ho_Chi_Minh`.
  - Gửi email mời đặt mật khẩu (bootstrap admin, tạo user/recipient), email đặt lại mật khẩu, cảnh báo tức thì async khi bảo vệ nộp báo cáo có `issueCount > 0` cho recipient `instant_issue`.
  - Thêm các endpoint: `POST /api/email/send-report` (hỗ trợ đính kèm PDF base64 ≤10MB), `POST /api/email/test`, `GET /api/email/logs` (20 dòng gần nhất).
  - Thay thế toàn bộ nút `mailto:` trong [src/components/AdminDashboardView.tsx](file:///src/components/AdminDashboardView.tsx), [src/components/ExportCenterView.tsx](file:///src/components/ExportCenterView.tsx), [src/components/ReportDetailModal.tsx](file:///src/components/ReportDetailModal.tsx) bằng gọi API gửi email thật (giữ nút Sao chép cho Zalo).
  - Thêm nút "Gửi email thử" và bảng 20 dòng `email_log` gần nhất trong [src/components/RecipientsAdminView.tsx](file:///src/components/RecipientsAdminView.tsx).
- **Kiểm chứng:**
  - `npm run lint` (`tsc --noEmit`): pass.
  - `npm run build`: pass.
  - (Chưa gửi email thật vì không có thông tin SMTP thật — `isSmtpConfigured()` tự động ghi log `skipped` khi `SMTP_HOST` là placeholder).

### T6 — Mobile & UX
- **Đã làm:**
  - Thêm [public/manifest.webmanifest](file:///public/manifest.webmanifest) và [public/icon.svg](file:///public/icon.svg), gắn link manifest + `viewport-fit=cover` + `theme-color` vào [index.html](file:///index.html) để hỗ trợ "Thêm vào màn hình chính" (PWA cơ bản).
  - Thêm rule `@media (max-width: 767px) { input, select, textarea { font-size: 16px !important; } }` trong [src/index.css](file:///src/index.css) để tránh tự động zoom khi focus input trên iOS.
  - Thêm `pb-24 lg:pb-6` trên `<main>` và `pb-[env(safe-area-inset-bottom)]` trên bottom nav `lg:hidden` trong [src/App.tsx](file:///src/App.tsx) để không che nút "Nộp báo cáo" ở màn hình nhỏ (360×640, 390×844); nâng nút header mobile lên `min-h-[44px] min-w-[44px]`.
  - Code-split `AdminDashboardView` (`recharts`), `ExportCenterView`, `RecipientsAdminView` bằng `React.lazy` + `Suspense` trong [src/App.tsx](file:///src/App.tsx), và dynamic import `html-to-image` + `jspdf` trong [src/utils/exporter.ts](file:///src/utils/exporter.ts).
  - Kiểm tra `capture="environment"` và tự động lưu nháp khi đổi trạng thái mục đã có sẵn trong [src/components/GuardChecklistView.tsx](file:///src/components/GuardChecklistView.tsx).
- **Kiểm chứng:**
  - `npm run lint` (`tsc --noEmit`): pass.
  - `npm run build`: pass — bundle chính giảm từ ~1,192 kB xuống 301 kB (89.99 kB gzip); `AdminDashboardView` (445 kB), `jspdf` (399 kB), `ExportCenterView`, `RecipientsAdminView` được tách chunk riêng.

### T7 — Docker & triển khai
- **Đã làm:**
  - Tạo [Dockerfile](file:///Dockerfile) multi-stage (`node:22-alpine`), build client + server, chạy user non-root `node`, `TZ=Asia/Ho_Chi_Minh`, `HEALTHCHECK` gọi `/api/health`.
  - Tạo [.dockerignore](file:///\.dockerignore) loại trừ `node_modules`, `dist`, `dist-server`, `.git`, `data`, `.env*`.
  - Tạo [docker-compose.yml](file:///docker-compose.yml) mapping `8080:3000`, volume `./data:/app/data`, `env_file: .env`.
  - Tạo [deploy/README.md](file:///deploy/README.md) hướng dẫn chi tiết cho owner: khởi chạy trên VPS `192.168.250.40`, cấu hình `ufw` chỉ mở 8080 cho `192.168.250.10`, cấu hình Nginx Proxy Manager (`<DOMAIN>`, SSL, `client_max_body_size 20m`), backup cron giữ 14 bản, cập nhật phiên bản mới.
- **Kiểm chứng:**
  - `npm run lint` (`tsc --noEmit`): pass.
  - `npm run build`: pass.
  - (Không chạy docker build/deploy trên host theo quy tắc).

### T8 — Kiểm thử & bàn giao
- **Đã làm:**
  - Cài `vitest`, `supertest`, `@types/supertest` và thêm script `"test": "vitest run"` trong [package.json](file:///package.json).
  - Tạo [tests/api.test.ts](file:///tests/api.test.ts) kiểm thử: `/api/health`, login/set-password/sai mật khẩu, guard bị chặn gọi API admin (403), guard không sửa được báo cáo người khác hoặc báo cáo đã nộp (403), recipient `issues_only` chỉ thấy báo cáo có `issueCount > 0`.
  - Cập nhật [README.md](file:///README.md) hướng dẫn chạy dev, biến môi trường, kiểm thử và liên kết tới [deploy/README.md](file:///deploy/README.md).
- **Kiểm chứng:**
  - `npm test`: 5/5 tests pass (`tests/api.test.ts`).
  - `npm run lint` (`tsc --noEmit`): pass.
  - `npm run build`: pass.

---

## Câu hỏi cho owner
1. **Domain public cho Nginx Proxy Manager:** Owner sẽ dùng domain nào để điền vào `APP_URL=https://<DOMAIN>` và cấu hình Proxy Host trên NPM (`192.168.250.10`)?
2. **Thông tin SMTP:** Owner cung cấp/điền trực tiếp vào `.env` trên VPS các giá trị `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`.
3. **Email Admin bootstrap:** Owner điền email admin ban đầu vào `ADMIN_EMAIL` trong `.env` trên VPS (mặc định placeholder hiện tại là `admin@example.com`).
4. **Dữ liệu cũ từ Firestore:** Mặc định hiện tại là bắt đầu database SQLite mới; xác nhận giúp không cần script migrate dữ liệu từ Firestore cũ.
5. **Smoke test thực tế:** Sau khi owner deploy lên VPS và trỏ domain HTTPS, cần test thủ công trên điện thoại thật: đăng nhập → làm checklist → chụp ảnh → nộp → kiểm tra recipient nhận email cảnh báo.
