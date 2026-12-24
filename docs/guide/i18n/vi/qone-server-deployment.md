# Hướng dẫn triển khai Q-One Server

[← Quay lại tài liệu Q-One](./README.md)

Lưu trữ **Q-One Server** trên mạng nội bộ hoặc máy ảo đám mây với truyền tải RPC/WebSocket mã hóa đầu cuối (`E2EE`), mã hóa `.qone` phía máy chủ tùy chọn với Server Keychain, nhóm lồng nhau và phân quyền theo chi tiết.

> **Tương thích phiên bản**: Để bảo vệ tối đa tính toàn vẹn dữ liệu dự án, **Q-One Desktop** yêu cầu phiên bản **`major.minor`** của **Q-One Server** phải khớp khi bắt tay kết nối (ví dụ: `0.1.x`; số bản vá có thể khác nhau).

---

## 1. Docker Compose (Khuyên dùng — Image GHCR dựng sẵn)

Trên bất kỳ máy nào đã cài Docker (không cần mã nguồn hay môi trường Rust/Node), kéo trực tiếp image đa kiến trúc (`linux/amd64`, `linux/arm64`) từ GitHub Container Registry (`ghcr.io`):

### Kênh Ổn định (`main` → `stable` / `latest`)

```bash
curl -fsSL https://raw.githubusercontent.com/ashton2914/Q-One/main/deploy/qone-server/docker-compose.yml -o docker-compose.yml
QONE_SERVER_TAG=stable docker compose up -d
```

### Kênh Thử nghiệm (`dev` → `dev`)

```bash
curl -fsSL https://raw.githubusercontent.com/ashton2914/Q-One/dev/deploy/qone-server/docker-compose.yml -o docker-compose.yml
QONE_SERVER_TAG=dev docker compose up -d
```

Để lưu lựa chọn kênh khi chạy `docker compose pull && docker compose up -d`, hãy tạo tệp `.env` cạnh `docker-compose.yml`:

```env
# Dùng `stable` (hoặc `latest` / ví dụ `0.1.1`) cho sản xuất, hoặc `dev` để thử nghiệm
QONE_SERVER_TAG=stable
```

Nếu gói GHCR ở chế độ riêng tư, hãy đăng nhập trước bằng GitHub PAT (`read:packages`):

```bash
docker login ghcr.io -u <github-username>
```

Nếu muốn tự biên dịch cục bộ từ mã nguồn thay vì kéo từ GHCR:

```bash
docker compose -f deploy/qone-server/docker-compose.yml -f deploy/qone-server/docker-compose.build.yml up -d --build
```

---

## 2. Biên dịch từ mã nguồn (Tập lệnh một chạm)

Tệp nhị phân Q-One Server không còn đi kèm GitHub Releases. Tập lệnh một chạm sẽ clone nhánh tương ứng (`main` cho Ổn định, `dev` cho Thử nghiệm) và biên dịch cục bộ (yêu cầu `git`, `cargo`, `npm`):

### Linux / macOS

- **Ổn định (`main`)**:
  ```bash
  curl -fsSL https://raw.githubusercontent.com/ashton2914/Q-One/main/deploy/qone-server/install.sh | bash
  ```
- **Thử nghiệm (`dev`)**:
  ```bash
  curl -fsSL https://raw.githubusercontent.com/ashton2914/Q-One/dev/deploy/qone-server/install.sh | bash -s -- --channel dev
  ```

### Windows (PowerShell)

- **Ổn định (`main`)**:
  ```powershell
  irm https://raw.githubusercontent.com/ashton2914/Q-One/main/deploy/qone-server/install.ps1 | iex
  ```
- **Thử nghiệm (`dev`)**:
  ```powershell
  $env:QONE_SERVER_CHANNEL='dev'; irm https://raw.githubusercontent.com/ashton2914/Q-One/dev/deploy/qone-server/install.ps1 | iex
  ```

---

## Thiết lập lần đầu

Sau khi khởi động:

1. Mở `http://<server-ip>:8742/web/` trên trình duyệt.
2. Tạo tài khoản **Root Admin** ban đầu.
3. Mở khóa **Server Keychain** (nếu bật chế độ mã hóa `.qone` phía máy chủ).
4. Kết nối từ **Q-One Desktop** qua **Server Manager**.

## Tài nguyên triển khai

Mọi tập lệnh và cấu hình container nằm trong [`deploy/qone-server/`](../../../../deploy/qone-server/):

- [`docker-compose.yml`](../../../../deploy/qone-server/docker-compose.yml) & [`Dockerfile`](../../../../deploy/qone-server/Dockerfile) — Triển khai container qua GHCR (Khuyên dùng)
- [`docker-compose.build.yml`](../../../../deploy/qone-server/docker-compose.build.yml) — Cấu hình ghi đè Compose để dựng từ mã nguồn cục bộ
- [`publish-ghcr.sh`](../../../../deploy/qone-server/publish-ghcr.sh) — Công cụ dựng & đẩy GHCR đa kiến trúc
- [`install.sh`](../../../../deploy/qone-server/install.sh) — Trình cài đặt từ mã nguồn Linux / macOS (`main` / `dev`)
- [`install.ps1`](../../../../deploy/qone-server/install.ps1) — Trình cài đặt từ mã nguồn Windows PowerShell (`main` / `dev`)
