# Security Specification — An Ninh Ca Trực (Self-Hosted Backend)

## 1. Architecture & Trust Boundaries

- **Single Container**: Node.js 22 + Express serving `/api/*` and static SPA (`dist/`), backed by SQLite (`/app/data/app.db`) and local photo storage (`/app/data/uploads/`).
- **Reverse Proxy**: Nginx Proxy Manager terminates HTTPS and forwards HTTP to the container (`app.set('trust proxy', 1)`).
- **Timezone & Clock Integrity**: Container runs with `TZ=Asia/Ho_Chi_Minh`. All authoritative timestamps (`submittedAt`, `onTime`, `createdAt`, `updatedAt`) are computed on the server, never trusted from the client.

## 2. Authentication & Session Security

- **Local Email + Password**: Passwords hashed with `bcrypt`. No open self-registration; only `admin` can create user accounts.
- **Session Cookie**: `httpOnly`, `SameSite=Lax`, `Secure` when behind HTTPS proxy, 30-day expiry.
- **Password Invite / Reset Tokens**: Cryptographically random tokens stored as SHA-256 hashes in `password_tokens`. Invite tokens expire in 72 hours; reset tokens expire in 1 hour; single-use (`used_at`).
- **Rate Limiting**: Login and forgot-password endpoints are rate-limited per IP (e.g., 10 requests per 15 minutes).

## 3. Server-Side RBAC (3 Roles)

1. **`admin`**:
   - Bootstrapped from `ADMIN_EMAIL` env var on first startup if no admin exists.
   - Full access to reports, followup updates, report deletion, user/guard roster management, recipient management, export config/history, and SMTP testing.
2. **`recipient`**:
   - Active user or matching active entry in `report_recipients`.
   - Read-only access to reports. If `scope == 'issues_only'`, server filters out reports with `issue_count == 0` on both list and detail endpoints (including photo access).
3. **`guard`**:
   - Can only create/read/update their own `shift_reports` (`guard_uid == currentUser.id`) while `status == 'in_progress'`.
   - Once `status == 'submitted'`, guards cannot modify or delete the report or its incident photos.
   - Guards cannot modify `incidentResolved`, `adminNote`, or access admin/recipient endpoints or other guards' PII.

## 4. Input & Upload Validation

- JSON body limit: `1mb` (with explicit higher limit only where needed for PDF email attachments, capped at `10mb`).
- Incident photo uploads: `multipart/form-data` via `multer`, max `5MB`, `image/*` MIME types only, stored on disk under `/app/data/uploads/` and served via `GET /api/photos/:id` with RBAC checks.
- Parameterized SQL queries via `better-sqlite3` to prevent SQL injection.
