<div align="center">
  <img src="../../../../src-tauri/icons/q-one-icon.svg" alt="Q-One Logo" width="72" height="72" />

  <h1>Tài liệu Q-One</h1>

  <p><strong>Hướng dẫn sử dụng công khai, tài liệu triển khai và tài liệu tham khảo nền tảng cho hệ sinh thái Q-One</strong></p>

  <p>
    <a href="../../README.md">English</a> ·
    <a href="../zh-CN/README.md">简体中文</a> ·
    <a href="../zh-TW/README.md">繁體中文</a> ·
    <strong>Tiếng Việt</strong> ·
    <a href="../ja/README.md">日本語</a> ·
    <a href="../ko/README.md">한국어</a> ·
    <a href="../fr/README.md">Français</a> ·
    <a href="../de/README.md">Deutsch</a> ·
    <a href="../es/README.md">Español</a>
  </p>
</div>

---

Chào mừng đến với trung tâm tài liệu công khai của **Q-One**. Khu vực này lưu trữ hướng dẫn sử dụng, hướng dẫn triển khai và tài liệu tham khảo nền tảng cho ba thành phần cốt lõi của Q-One.

## Mục lục

### Q-One Desktop

Ứng dụng desktop đa nền tảng đóng vai trò là trạm làm việc chính cho bản vẽ kỹ thuật, đánh số bóng & bộ chú thích (annotset), thiết kế đo lường (MTD) và phân tích dữ liệu đo.

- **[Dự án & Cây chi tiết](./desktop/project.md)** — Cấu trúc tệp lưu trữ `.qone`, mã hóa, khóa ghi đơn và tạo cây chi tiết BOM lắp ráp.
- **[Bản vẽ & Chú thích](./desktop/drawing.md)** — Vòng đời phiên bản bản vẽ, soạn thảo annotset, chỉnh sửa hàng loạt dạng bảng, thảo luận, khóa, sao chép và so sánh.
- **[Thiết kế đo lường (MTD)](./desktop/metrology.md)** — Kế hoạch đo phòng Lab & Dụng cụ xưởng (Gage), hình vẽ CAD, nhập dữ liệu xác minh GRR/ARR và bảng điều khiển phân tích MSA.
- **[Đo lường & Phân tích](./desktop/measurement.md)** — Bộ dữ liệu FAI/CPK/General, Phạm vi đo lường không phá hủy, biểu đồ phân tích thống kê và báo cáo Tổng quan CPK.

### Q-One Server

Máy chủ tự lưu trữ (self-hosted) cho lưu trữ dự án đám mây, cộng tác nhiều người dùng theo thời gian thực, truyền tải RPC/WebSocket mã hóa đầu cuối (`E2EE`), tùy chọn mã hóa `.qone` phía máy chủ với Chuỗi khóa máy chủ (Server Keychain), Nhóm (Teams) lồng nhau và kiểm soát truy cập ở cấp độ chi tiết.

- **[Hướng dẫn triển khai Q-One Server](./qone-server-deployment.md)** — Tập lệnh cài đặt một bước cho Linux, macOS, Windows và Docker Compose, cùng thiết lập giao diện Web ban đầu.

### Q-One SFC

Hệ thống Kiểm soát xưởng sản xuất (SFC) phục vụ thực thi sản xuất, theo dõi chất lượng trong quá trình sản xuất và tích hợp sản xuất cấp doanh nghiệp.

- *Hướng dẫn triển khai và tích hợp doanh nghiệp sẽ được công bố tại đây.*
