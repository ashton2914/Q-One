# Q-One Server — Hướng dẫn triển khai

[← Quay lại Tài liệu Q-One](./README.md)

Lưu trữ **Q-One Server** trên mạng nội bộ hoặc máy ảo đám mây với truyền tải RPC/WebSocket mã hóa đầu cuối (`E2EE`), tùy chọn mã hóa `.qone` phía máy chủ bằng Chuỗi khóa máy chủ (Server Keychain), Nhóm (Teams) lồng nhau và kiểm soát truy cập ở cấp độ chi tiết.

## Triển khai một bước

### Linux / macOS

```bash
curl -fsSL https://raw.githubusercontent.com/ashton2914/Q-One/dev/deploy/qone-server/install.sh | bash
```

Tùy chỉnh host/cổng/thư mục dữ liệu hoặc biên dịch từ mã nguồn:

```bash
curl -fsSL https://raw.githubusercontent.com/ashton2914/Q-One/dev/deploy/qone-server/install.sh | bash -s -- --host 0.0.0.0 --port 8742 --from-source
```

### Windows (PowerShell)

```powershell
irm https://raw.githubusercontent.com/ashton2914/Q-One/dev/deploy/qone-server/install.ps1 | iex
```

### Docker Compose

```bash
docker compose -f deploy/qone-server/docker-compose.yml up -d --build
```

## Thiết lập lần đầu

Sau khi khởi động:

1. Mở `http://<server-ip>:8742/web/` trong trình duyệt của bạn.
2. Tạo tài khoản **Root Admin** ban đầu.
3. Mở khóa **Server Keychain** (nếu chế độ mã hóa `.qone` phía máy chủ được bật).
4. Kết nối từ **Q-One Desktop** qua **Trình quản lý Q-One Server**.

## Tài nguyên triển khai

Tất cả tập lệnh triển khai và định nghĩa container nằm trong [`deploy/qone-server/`](../../../../deploy/qone-server/):

- [`install.sh`](../../../../deploy/qone-server/install.sh) — Trình cài đặt Linux / macOS
- [`install.ps1`](../../../../deploy/qone-server/install.ps1) — Trình cài đặt Windows PowerShell
- [`Dockerfile`](../../../../deploy/qone-server/Dockerfile) & [`docker-compose.yml`](../../../../deploy/qone-server/docker-compose.yml) — Triển khai bằng container
