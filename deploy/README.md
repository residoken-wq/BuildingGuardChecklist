# Triển khai An Ninh Ca Trực lên VPS (Docker + GHCR + Nginx Proxy Manager)

Luồng: push lên `main` → GitHub Actions (`.github/workflows/build-image.yml`) build image và đẩy lên
`ghcr.io/residoken-wq/building-guard-checklist` (tag `latest` + `sha-<commit>`). **Workflow không tự deploy.**
Owner chạy `deploy/deploy.sh` trên VPS để pull image về.

- VPS: `192.168.250.40` (cần Docker + docker compose plugin + curl)
- Nginx Proxy Manager: `192.168.250.10`
- Thư mục trên VPS: `/opt/guard-checklist` (đổi bằng biến `DEPLOY_DIR`)
- Production: https://guard-app.pace.edu.vn → NPM → `192.168.250.40:3201`. Cổng đặt một lần bằng `APP_PORT=3201` khi chạy script, các lần sau script tự nhớ (lưu trong `release.env`).

## 1. Lần đầu

```bash
sudo mkdir -p /opt/guard-checklist && sudo chown "$USER" /opt/guard-checklist
curl -fsSL https://raw.githubusercontent.com/residoken-wq/BuildingGuardChecklist/main/deploy/deploy.sh | bash
```

Lần chạy đầu script tạo `/opt/guard-checklist/app.env` rồi dừng. Mở file đó điền giá trị thật:

- `APP_URL=https://<domain>`
- `SESSION_SECRET` = kết quả của `openssl rand -hex 32` (app **không chạy** nếu để giá trị mẫu)
- `ADMIN_EMAIL` = email quản trị viên đầu tiên
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`

Chạy lại lệnh `curl ... | bash` ở trên. Admin nhận email "đặt mật khẩu" (hạn 72 giờ). Nếu SMTP chưa
cấu hình, link in trong `docker logs guard-checklist`.

Firewall: chỉ cho NPM vào cổng của app (production: 3201)

```bash
sudo ufw allow from 192.168.250.10 to any port 3201 proto tcp
```

## 2. Nginx Proxy Manager (192.168.250.10)

Proxy Host mới:

- Domain Names: `<domain>` · Scheme `http` · Forward `192.168.250.40` port `3201` (cổng `APP_PORT`)
- Bật Block Common Exploits
- SSL: Let's Encrypt + Force SSL + HTTP/2
- Tab Advanced: `client_max_body_size 20m;` (upload ảnh + PDF đính kèm email)

## 3. Cập nhật / rollback

```bash
# bản mới nhất trên main
curl -fsSL https://raw.githubusercontent.com/residoken-wq/BuildingGuardChecklist/main/deploy/deploy.sh | bash
# một bản cụ thể (tag lấy ở GitHub → Actions → build-image → Summary)
curl -fsSL .../deploy/deploy.sh | bash -s -- sha-<commit>
# quay về bản trước
curl -fsSL .../deploy/deploy.sh | bash -s -- --rollback
```

Mỗi lần deploy, script: tải `compose.yaml` mới nhất → pull image (ghim theo digest) → backup
`data/app.db` vào `backup/` (giữ 14 bản) → khởi động lại → kiểm tra `http://127.0.0.1:$APP_PORT/api/health`.
Health check lỗi thì **tự rollback** về bản đang chạy trước đó. Nhật ký: `/opt/guard-checklist/deploy.log`.

Nếu package GHCR là private, chạy một lần `docker login ghcr.io` (dùng PAT quyền `read:packages`).

## 4. Backup định kỳ

Dữ liệu nằm hết trong `/opt/guard-checklist/data` (SQLite `app.db` + `uploads/`). Cron hằng ngày 02:00:

```cron
0 2 * * * cd /opt/guard-checklist && docker run --rm -v "$PWD/data:/data" -v "$PWD/backup:/backup" alpine:3 sh -c 'apk add -q sqlite && sqlite3 /data/app.db ".backup /backup/daily-$(date +\%F).db" && tar -czf /backup/uploads-$(date +\%F).tar.gz -C /data uploads' && find backup \( -name 'daily-*' -o -name 'uploads-*' \) -mtime +14 -delete
```

## 5. Chạy thử local bằng Docker

```bash
docker build -t guard-checklist:dev .
docker run --rm -p 8080:3000 --env-file .env -e NODE_ENV=production -v "$PWD/data:/app/data" guard-checklist:dev
```
