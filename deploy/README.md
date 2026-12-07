# Hướng dẫn triển khai Self-Host (Docker + Nginx Proxy Manager)

Tài liệu dành cho owner để triển khai **An Ninh Ca Trực (BuildingGuardChecklist)** lên VPS `192.168.250.40` và public qua Nginx Proxy Manager (`192.168.250.10`).

---

## 1. Chuẩn bị trên VPS (`192.168.250.40`)

```bash
git clone <REPO_URL> guard-checklist
cd guard-checklist
cp .env.example .env
```

Mở `.env` và điền các giá trị thật (không commit file `.env`):

- `APP_URL=https://<DOMAIN>` (dùng để tạo link trong email mời & đặt lại mật khẩu)
- `SESSION_SECRET=<chuỗi ngẫu nhiên 64 ký tự hex>` (tạo bằng `openssl rand -hex 32`)
- `ADMIN_EMAIL=<email quản trị viên>`
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`

Tạo thư mục lưu dữ liệu (SQLite + ảnh upload) và khởi chạy container:

```bash
mkdir -p data/uploads data/backup
docker compose up -d --build
```

Kiểm tra container và log bootstrap admin (nếu SMTP chưa cấu hình, link kích hoạt admin sẽ in trong log):

```bash
docker compose ps
docker compose logs -f app
```

---

## 2. Cấu hình Firewall trên VPS (`192.168.250.40`)

Chỉ cho phép Nginx Proxy Manager (`192.168.250.10`) truy cập cổng `8080`:

```bash
sudo ufw allow from 192.168.250.10 to any port 8080 proto tcp
sudo ufw reload
```

---

## 3. Cấu hình Nginx Proxy Manager (`192.168.250.10`)

Tạo **Proxy Host** mới:

- **Domain Names:** `<DOMAIN>` (domain public do owner cung cấp)
- **Scheme:** `http`
- **Forward Hostname / IP:** `192.168.250.40`
- **Forward Port:** `8080`
- **Block Common Exploits:** Bật
- **SSL:** Request a new SSL Certificate (Let's Encrypt) + bật **Force SSL** + **HTTP/2 Support**
- **Tab Advanced** (cho phép upload ảnh sự cố & gửi PDF đính kèm):
  ```nginx
  client_max_body_size 20m;
  ```

---

## 4. Sao lưu định kỳ (Backup)

Thêm cron job hằng ngày trên VPS (ví dụ lúc `02:00`), giữ lại 14 bản gần nhất:

```bash
0 2 * * * cd /path/to/guard-checklist && sqlite3 data/app.db ".backup data/backup/app-$(date +\%F).db" && tar -czf data/backup/uploads-$(date +\%F).tar.gz data/uploads && find data/backup -type f -mtime +14 -delete
```

---

## 5. Cập nhật phiên bản mới

```bash
cd /path/to/guard-checklist
git pull
docker compose up -d --build
```
