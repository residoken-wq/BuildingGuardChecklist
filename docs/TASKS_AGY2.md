# Giao việc cho agy2 — BuildingGuardChecklist (An Ninh Ca Trực)

> Người giao: Claude Code (review ngày 2026-12-07). Người duyệt cuối: owner repo.
> Tuân thủ PACE AI Policy: **không đọc/commit `.env`, mật khẩu SMTP, key**; mock data dùng tên giả (`Bảo vệ Test 01`, `@example.com`); mọi thay đổi phải được owner duyệt trước khi merge/deploy.

## 0. Bối cảnh

App hiện là bản export từ Google AI Studio: React 19 + Vite + Tailwind 4, **chạy hoàn toàn client-side trên Firebase** (Google Sign-In + Firestore, không có backend). Nghiệp vụ đã khá đủ: checklist 2 ca (A sáng / B tối, 8 mục), ảnh sự cố, dashboard admin, xuất PDF/PNG, danh sách người nhận báo cáo, roster bảo vệ.

Mục tiêu mới:
- Tự host bằng Docker trên VPS **192.168.250.40**, public qua **Nginx Proxy Manager 192.168.250.10**.
- **Bỏ Firebase / Google login** → tài khoản local theo email (email + mật khẩu).
- **Gửi email thật qua SMTP** (thay cho `mailto:` hiện tại).
- Mini app nội bộ: bảo mật vừa đủ, không cần rườm rà. Chạy mượt desktop + mobile.

## 1. Kiến trúc đích (đã chốt — làm theo, không cần bàn lại)

```
[Browser] ──HTTPS──> NPM (192.168.250.10) ──HTTP──> VPS 192.168.250.40:8080
                                                     └─ container "guard-checklist"
                                                        Node 22 + Express
                                                        ├─ /api/*   (REST JSON)
                                                        ├─ /*       (serve dist/ của Vite, SPA fallback)
                                                        ├─ SQLite   /app/data/app.db
                                                        ├─ Ảnh      /app/data/uploads/
                                                        └─ node-cron (tổng hợp ngày/tuần) + nodemailer (SMTP)
```

- **1 container duy nhất**, 1 volume `./data:/app/data`. Không Postgres, không Redis.
- DB: `better-sqlite3` (đồng bộ, đơn giản). Migration bằng file SQL chạy lúc khởi động.
- Auth: bcrypt hash + session cookie `httpOnly`, `SameSite=Lax`, `Secure` khi sau proxy (`app.set('trust proxy', 1)`), hạn 30 ngày (bảo vệ dùng điện thoại, không bắt đăng nhập lại mỗi ca). Dùng `express-session` + store SQLite, hoặc JWT ký bằng `SESSION_SECRET` trong cookie — chọn 1, ưu tiên đơn giản.
- Phân quyền giữ nguyên 3 role: `admin`, `recipient`, `guard` — **kiểm tra ở server** (middleware), không tin client.
- Múi giờ: `TZ=Asia/Ho_Chi_Minh` trong container; `submittedAt`, `onTime`, `createdAt/updatedAt` do **server** tính.

## 2. Các vấn đề phát hiện khi review

| # | Vấn đề | Vị trí |
|---|--------|--------|
| R1 | Toàn bộ dữ liệu & phân quyền phụ thuộc Firebase/Firestore rules → phải thay bằng backend | `src/firebase.ts`, `src/services/firestoreService.ts`, `firestore.rules` |
| R2 | Email admin cá nhân hard-code trong code & docs (PII trong repo) | `src/constants/checklist.ts:3`, `security_spec.md` |
| R3 | "Gửi email" chỉ là `mailto:` mở app mail của máy → không gửi được tự động, không gửi được tới nhiều người trên mobile ổn định | `ExportCenterView.tsx:162`, `ReportDetailModal.tsx:159`, `AdminDashboardView.tsx:320`, `utils/exporter.ts:181` |
| R4 | Cấu hình "tự động xuất khi nộp / tổng hợp ngày-tuần-tháng" và tần suất người nhận (`instant_issue`, `daily`…) chỉ được lưu, **không có gì thực thi** | `ExportConfig`, `RecipientFrequency` |
| R5 | `submittedAt`/`onTime` tính bằng giờ máy client → bảo vệ chỉnh giờ điện thoại là gian lận được | `submitShiftReport` |
| R6 | Ảnh lưu base64 trong document (≤220KB/ảnh) → DB phình, tải chậm trên mobile | `uploadIncidentPhoto`, `utils/image.ts` |
| R7 | Admin chỉ lấy tối đa 200 báo cáo, recipient `issues_only` không sort → dashboard tháng có thể thiếu dữ liệu | `listShiftReportsForRole` |
| R8 | Nút "Tạo dữ liệu mẫu" (`seedSampleShiftData`) có trong UI production | `AdminDashboardView.tsx:169` |
| R9 | Dependency thừa: `firebase`, `@google/genai` (không dùng), `@firebase/eslint-plugin-security-rules`; tool build nằm trong `dependencies`; tên package `react-example` | `package.json` |
| R10 | File đặc thù AI Studio: `metadata.json`, `firebase-*.json`, plugin copy `src/assets` + comment DISABLE_HMR trong `vite.config.ts` | root |

## 3. Danh sách task (làm theo thứ tự, mỗi task 1 commit/PR nhỏ)

### T1 — Dọn dẹp & khung backend
- Tạo `server/` (TypeScript, chạy bằng `tsx` khi dev, build bằng `esbuild` ra `dist-server/index.js`).
- Express: `GET /api/health` → `{ok:true}`; serve `dist/` + SPA fallback; `express.json({limit:'1mb'})`.
- Vite dev proxy `/api` → `http://localhost:3001`. Scripts: `dev` (chạy song song vite + server), `build` (vite build + esbuild server), `start` (`node dist-server/index.js`).
- Xoá: `firebase`, `@google/genai`, `@firebase/eslint-plugin-security-rules`, `firebase-applet-config.json`, `firebase-blueprint.json`, `firestore.rules`, `metadata.json`. Viết lại `security_spec.md` theo backend mới (không ghi email thật). Chuyển vite/tailwind/typescript… sang `devDependencies`. Đổi tên package → `building-guard-checklist`.
- Cập nhật `.env.example` (chỉ tên biến + giá trị giả): `PORT, APP_URL, SESSION_SECRET, ADMIN_EMAIL, SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS, MAIL_FROM, TZ`.
- **Done khi:** `npm run build && npm start` mở được app (UI có thể chưa đăng nhập được).

### T2 — Database SQLite
- Bảng: `users` (id, email UNIQUE lowercase, password_hash, display_name, role, assigned_shift, phone, active, created_at, updated_at), `password_tokens` (token_hash, user_id, purpose `invite|reset`, expires_at, used_at), `shift_reports` (giữ đúng field trong `src/types.ts`, `items` lưu JSON), `incident_photos` (id, report_id FK, item_index, caption, file_path, captured_at, uploaded_by), `report_recipients`, `export_config` (1 dòng), `export_history`, `email_log` (to, subject, status, error, created_at).
- `guardRoster` hợp nhất vào `users` (role=guard + assigned_shift). `report_recipients` liên kết theo email.
- Index: `shift_reports(date)`, `shift_reports(guard_uid)`, `UNIQUE(date, shift_type, guard_uid)`.
- Khởi động: nếu chưa có admin → tạo user `ADMIN_EMAIL` role admin, gửi email mời đặt mật khẩu (hoặc in link ra log nếu SMTP chưa cấu hình).

### T3 — Auth local theo email
- API: `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me` (trả user + role + recipientAccess + assignedShift — thay `hydrateUserRole`), `POST /api/auth/forgot` (luôn trả 200), `POST /api/auth/set-password` (token + mật khẩu mới, tối thiểu 8 ký tự).
- Không có đăng ký tự do: **admin tạo tài khoản** (thêm bảo vệ / người nhận) → hệ thống gửi email mời có link `APP_URL/set-password?token=...` (hạn 72h; reset hạn 1h; lưu hash của token).
- Rate-limit nhẹ cho login/forgot (vd. 10 lần/15 phút/IP, `express-rate-limit`).
- Frontend: thay `AuthContext` (bỏ Firebase), `AuthGate` → form email + mật khẩu + "Quên mật khẩu"; thêm trang `/set-password`. Input `type="email"`, `autocomplete` đúng để điện thoại tự điền.

### T4 — API nghiệp vụ & thay `firestoreService`
- Viết `src/services/api.ts` giữ **cùng tên hàm & chữ ký** như `firestoreService.ts` để component sửa tối thiểu; sau đó xoá `firestoreService.ts`, `firebase.ts`.
- Endpoint (server kiểm role):
  - `GET /api/reports?from=&to=` — admin: tất cả; recipient: tất cả hoặc chỉ `issue_count>0`; guard: của mình. Lọc theo khoảng ngày thay cho `limit 200` (sửa R7).
  - `PUT /api/reports/:id/draft`, `POST /api/reports/:id/submit` — guard chỉ sửa báo cáo của mình khi `in_progress`; server tính `submittedAt`, `onTime`, summary (sửa R5).
  - `PATCH /api/reports/:id/followup`, `DELETE /api/reports/:id` — admin.
  - `GET/POST/DELETE /api/reports/:id/photos` — upload `multipart/form-data` (multer, ≤5MB, chỉ image/*), lưu file vào `data/uploads/`, phục vụ qua `GET /api/photos/:id` có kiểm quyền (sửa R6). Client vẫn nén ảnh trước khi gửi (`utils/image.ts`, có thể nâng `maxDimension` lên 1280).
  - `/api/users` (CRUD bảo vệ/admin), `/api/recipients` (CRUD), `/api/export-config` (GET/PUT), `/api/export-history` (GET/POST).
- Ẩn `seedSampleShiftData` khi `import.meta.env.PROD` (sửa R8); nếu giữ thì dữ liệu mẫu dùng tên giả.

### T5 — Gửi email qua SMTP
- `server/mail.ts` dùng `nodemailer`, cấu hình từ env; mọi lần gửi ghi `email_log`. Template HTML đơn giản, tiếng Việt, đọc tốt trên mobile.
- Các loại email:
  1. Mời đặt mật khẩu / quên mật khẩu (T3).
  2. **Gửi báo cáo thủ công**: thay các nút `mailto:` bằng `POST /api/email/send-report` (`reportIds` hoặc `periodType+anchorDate`, danh sách recipient). Nội dung = bảng tóm tắt (tái dùng logic `buildPeriodSummaryText`) + đính kèm PDF client đã tạo bằng `exporter.ts` (gửi lên dạng base64/multipart, ≤10MB). Giữ nút "Sao chép nội dung" cho Zalo.
  3. **Cảnh báo tức thì**: khi guard submit báo cáo có `issueCount>0` → gửi cho recipient `active` có `frequency='instant_issue'` (và scope phù hợp). Gửi async, lỗi SMTP không được làm hỏng việc submit.
  4. **Tổng hợp định kỳ** (`node-cron`, theo `export_config`): daily lúc `dailySummaryTime`, weekly theo `weeklySummaryDay`, monthly ngày 1 — gửi cho recipient có `frequency` tương ứng. Email HTML + link về app (không cần PDF server-side).
- Trang admin: nút "Gửi email thử" (`POST /api/email/test`) để kiểm tra cấu hình SMTP; hiển thị 20 dòng `email_log` gần nhất.
- **Không** commit thông tin SMTP thật; owner tự điền vào `.env` trên VPS.

### T6 — Mobile & UX
- Kiểm tra ở 360×640, 390×844, 768, 1366: checklist, chụp ảnh (`capture="environment"`), modal chi tiết, bảng dashboard (cuộn ngang), bottom nav `lg:hidden` không che nút "Nộp báo cáo" (thêm `pb-16`/safe-area `env(safe-area-inset-bottom)`).
- Nút chạm ≥44px, `inputmode`/`type` đúng, không zoom khi focus input (font-size ≥16px trên mobile).
- Thêm `manifest.webmanifest` + icon để "Thêm vào màn hình chính" (PWA cơ bản, chưa cần offline).
- Code-split `recharts`, `jspdf`, `html-to-image` bằng `React.lazy`/dynamic import để giảm bundle đầu trên mobile.
- Trạng thái loading/lỗi mạng rõ ràng khi submit; tránh mất dữ liệu đang nhập (lưu nháp tự động khi đổi trạng thái mục).

### T7 — Docker & triển khai
- `Dockerfile` multi-stage: `node:22-alpine` build (cần `python3 make g++` cho better-sqlite3, hoặc dùng `node:22-bookworm-slim`) → runtime chỉ chứa `dist/`, `dist-server/`, `node_modules` production. Chạy user non-root, `HEALTHCHECK` gọi `/api/health`.
- `.dockerignore` (node_modules, dist, .git, data, .env*).
- `docker-compose.yml`:
  ```yaml
  services:
    app:
      build: .
      image: guard-checklist:latest
      container_name: guard-checklist
      restart: unless-stopped
      env_file: .env
      environment:
        - TZ=Asia/Ho_Chi_Minh
        - PORT=3000
      ports:
        - "8080:3000"          # NPM 192.168.250.10 trỏ vào 192.168.250.40:8080
      volumes:
        - ./data:/app/data
  ```
- `deploy/README.md` hướng dẫn (owner tự chạy các bước cần mật khẩu):
  1. Trên VPS 192.168.250.40: `git clone` → `cp .env.example .env` → owner điền SMTP/secret → `docker compose up -d --build`.
  2. Mở firewall cổng 8080 **chỉ cho 192.168.250.10** (vd. `ufw allow from 192.168.250.10 to any port 8080`).
  3. NPM (192.168.250.10) → Proxy Host: domain `<DOMAIN do owner cung cấp>`, scheme `http`, forward `192.168.250.40:8080`, bật Block Common Exploits, SSL Let's Encrypt + Force SSL + HTTP/2. Tab Advanced: `client_max_body_size 20m;`.
  4. `APP_URL=https://<DOMAIN>` (dùng cho link trong email).
  5. Backup: cron hằng ngày `sqlite3 data/app.db ".backup data/backup/app-$(date +%F).db"` + copy `data/uploads`, giữ 14 bản.
  6. Cập nhật: `git pull && docker compose up -d --build`.

### T8 — Kiểm thử & bàn giao
- Test API tối thiểu (vitest + supertest): login, guard không sửa được báo cáo người khác / báo cáo đã nộp, recipient `issues_only` không thấy báo cáo không lỗi, guard không gọi được API admin.
- Smoke test thủ công trên điện thoại thật qua domain HTTPS: đăng nhập → làm checklist → chụp ảnh → nộp → recipient nhận email cảnh báo.
- `npm run lint` (tsc) sạch. Cập nhật `README.md` (chạy dev, biến môi trường, deploy).
- Mở PR, mô tả rõ thay đổi; **không tự merge / deploy** — chờ owner duyệt.

## 4. Thông tin owner cần cung cấp (agy2 hỏi lại nếu thiếu, không tự đoán)
- Domain public cho NPM.
- SMTP host/port/TLS và địa chỉ `MAIL_FROM` (owner tự điền mật khẩu vào `.env` trên VPS).
- Email admin bootstrap (đặt qua `ADMIN_EMAIL` trong `.env`, không ghi vào code).
- Có cần migrate dữ liệu cũ từ Firestore không (mặc định: **không**, bắt đầu DB mới).
