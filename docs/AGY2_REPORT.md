# Báo cáo tiến độ agy2 — BuildingGuardChecklist (Self-host)

> Nhánh làm việc: `agy2/self-host`
> Cập nhật liên tục theo từng task T1 → T8.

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

---

## Câu hỏi cho owner
- Chưa có câu hỏi phát sinh ở T1. (Thông tin domain public, SMTP host/port/TLS, `MAIL_FROM`, và `ADMIN_EMAIL` sẽ dùng placeholder trong `.env.example` để owner điền trực tiếp vào `.env` trên VPS).
