# Q-One Desktop — Dự án & Cây chi tiết

[← Quay lại Tài liệu Q-One](../README.md)

Mô-đun **Dự án** là nền tảng của mọi không gian làm việc trên Q-One Desktop. Mô-đun này quản lý tệp lưu trữ dự án `.qone`, bảo mật và khóa truy cập, cũng như **Cây chi tiết (BOM lắp ráp)** dùng để tổ chức các chi tiết và bản vẽ kỹ thuật 2D đi kèm.

---

## 1. Cấu trúc tệp dự án `.qone` & Lưu trữ

Mỗi dự án Q-One được lưu dưới dạng một tệp **`.qone`** duy nhất, gọn nhẹ—một tệp lưu trữ ZIP khép kín đóng gói siêu dữ liệu kỹ thuật cùng toàn bộ bản vẽ và hình minh họa đính kèm.

### Bên trong tệp lưu trữ `.qone`

| Thành phần | Nội dung |
| --- | --- |
| `project.json` | Siêu dữ liệu dự án có cấu trúc: `parts`, `drawings`, `dimensions`, `pointGroups`, `measurements`, `metrologyDesigns`, `assets` và `workspaceState` (giúp khôi phục mô-đun đang mở, chi tiết, bản vẽ, mức thu phóng và vị trí cuộn khi mở lại). |
| `drawings/` | Các tệp bản vẽ kỹ thuật PDF nhúng được gắn vào từng chi tiết. |
| `assets/` | Các tệp hình ảnh nhúng (`PNG`, `JPEG`, `WebP`, `GIF`) được nhập hoặc dán vào hình vẽ Thiết kế đo lường (MTD). |

### Lưu & Tự động lưu theo thời gian thực

- **Ghi nguyên tử (Atomic Writes)**: Khi lưu, hệ thống ghi ra tệp tạm rồi thay thế nguyên tử tệp `.qone` đích để sự cố treo máy hoặc mất điện không làm hỏng tệp hiện có.
- **Tự động lưu theo thời gian thực**: Được bật mặc định trong **Tệp > Tùy chọn… > Lưu**. Khi bật trên tệp `.qone` đã lưu, mọi chỉnh sửa được lưu tự động theo thời gian thực.
- **Lưu lần đầu**: Dự án mới chưa từng lưu cần thực hiện **Tệp > Lưu** (`⌘/Ctrl+S`) hoặc **Tệp > Lưu thành…** để chọn đường dẫn `.qone` trên ổ đĩa.

### Bảo vệ khóa ghi đơn (Single-Writer Lock)

Để tránh ghi đè âm thầm khi cùng một tệp `.qone` được mở trong hai cửa sổ Q-One hoặc qua thư mục đồng bộ:

- Khi mở tệp `.qone`, Q-One sẽ chiếm quyền khóa độc quyền ghi lại người dùng, máy tính, mã tiến trình (PID) và dấu thời gian.
- Nếu tiến trình khác đang giữ khóa, Q-One hiển thị hộp thoại **Tệp dự án đang bị khóa** kèm thông tin người giữ khóa.
- Bạn có thể hủy hoặc chọn **Mở khóa ép buộc & Mở** để tiếp quản khóa (nếu tiến trình trước vẫn đang chạy, lần lưu tiếp theo của nó sẽ bị chặn và phải dùng **Lưu thành…**).

### Tùy chọn mã hóa tệp lưu trữ

Bạn có thể bảo vệ các tệp `.qone` nhạy cảm bằng mật khẩu sử dụng thuật toán dẫn xuất khóa **Argon2id** và mã hóa xác thực **XChaCha20-Poly1305**:

1. Mở **Tệp > Mật khẩu dự án…**.
2. Chọn **Đặt mật khẩu**, **Đổi mật khẩu** hoặc **Xóa mật khẩu**.
3. Các tệp `.qone` đã mã hóa hiển thị huy hiệu **Đã mã hóa** và yêu cầu nhập mật khẩu mỗi khi mở.

### Tùy chọn cục bộ so với Dữ liệu dự án

Q-One tách biệt hoàn toàn **tùy chọn người dùng** khỏi **dữ liệu dự án**:

- **Dữ liệu dự án (`.qone`)**: Chi tiết, bản vẽ, chú thích, thiết kế đo lường, bộ dữ liệu đo và trạng thái hiển thị không gian làm việc.
- **Tùy chọn người dùng (`~/.config/qone/settings.json`)**: Ngôn ngữ giao diện (`Tự động` hoặc ngôn ngữ cụ thể), bật/tắt Tự động lưu, chế độ sắp xếp danh sách bản vẽ, mặc định hiển thị PDF (giao diện Sáng/Tối, độ dày nét, tương phản cao, lớp phủ lưới), Thu phóng giao diện (`50%–200%`, `⌘/Ctrl + / - / 0`), cấu hình máy chủ MCP và Kênh cập nhật (`Ổn định` so với `Bản phát hành trước`).

### Mở dự án & Cộng tác từ xa

- **Mở dự án cục bộ**: Dùng **Tệp > Mở dự án…** hoặc kéo thả trực tiếp tệp `.qone` vào cửa sổ Q-One.
- **Dự án máy chủ từ xa**: Dùng **Tệp > Trình quản lý Q-One Server** để kết nối tới **Q-One Server** tự lưu trữ qua truyền tải mã hóa đầu cuối (`E2EE`), cộng tác với thành viên nhóm với quyền kiểm soát truy cập theo từng chi tiết và tùy chọn **Xuất `.qone` ngoại tuyến**.

---

## 2. Cây chi tiết (BOM lắp ráp)

Bảng vẽ **Dự án** cho phép bạn xây dựng cây phân cấp **BOM lắp ráp** trực quan, trong đó mỗi nút đại diện cho một chi tiết hoặc cụm lắp ráp con.

### Tạo & Chỉnh sửa chi tiết

1. Trên dự án trống, nhấp **Thêm chi tiết đầu tiên** (hoặc nhấp **Thêm chi tiết** trên thanh công cụ phía trên).
2. **Chỉnh sửa trực tiếp**: Nhấp đúp vào thẻ chi tiết bất kỳ hoặc nhấp **Chỉnh sửa** để thiết lập:
   - **Tên chi tiết** (ví dụ: `Metal C-Cover`)
   - **Mã chi tiết** (ví dụ: `M1292339`)
   - **Phiên bản sửa đổi** (ví dụ: `Rev B`)
   - **Ghi chú** (vật liệu, quy trình, ghi chú nhà cung cấp)
   - **Bản vẽ**: Nhấp **Đính kèm PDF** để gắn một hoặc nhiều bản vẽ PDF 2D trực tiếp vào chi tiết, nhấp **Mở trong Bản vẽ** để chuyển thẳng tới bản vẽ, hoặc xóa bản vẽ.
3. Nhấp **Xong** để hoàn tất chỉnh sửa thẻ.

### Xây dựng phân cấp Cha–Con

Mỗi thẻ chi tiết có một **cổng trái** (kết nối cha) và một **cổng phải** (kết nối chi tiết con):

- **Gắn chi tiết con**: Kéo dây nối từ **cổng phải** của thẻ cha thả vào thẻ chi tiết khác để đặt thẻ đích làm chi tiết con.
- **Đổi cha hoặc đưa lên cấp gốc**: Kéo **cổng trái** của thẻ con sang thẻ cha khác, hoặc thả vào vùng trống trên bảng vẽ để tách ra và đưa lên thành **Chi tiết gốc**. Bạn cũng có thể nhấp **Gỡ liên kết** trên thẻ hoặc nhấp vào dây nối để ngắt kết nối.
- **Xóa chi tiết cha**: Xóa một chi tiết sẽ xóa chi tiết đó (và các bản vẽ/kích thước đính kèm sau khi xác nhận), trong khi các chi tiết con trực tiếp sẽ được **tách ra và chuyển thành Chi tiết gốc**—chúng không bị xóa.

### Điều hướng bảng vẽ

- Dùng các nút ở góc dưới bên phải để **Thu nhỏ**, **Phóng to** hoặc **Vừa khung** toàn bộ cây BOM trong khung nhìn.
- Kéo vùng trống trên bảng vẽ để di chuyển quanh các cụm lắp ráp lớn.

### Kích hoạt chi tiết & Quy trình đa cửa sổ

Các mô-đun như **Bản vẽ**, **Chú thích**, **Metrology (MTD)** và **Đo lường** hoạt động trên chi tiết đang **Kích hoạt**:

- **Kích hoạt trong cửa sổ này**: Nhấp **Kích hoạt** trên thẻ chi tiết để tải chi tiết đó xuyên suốt các mô-đun của cửa sổ chính.
- **Kích hoạt trong cửa sổ mới / Chuyển tới cửa sổ chi tiết**: Từ các tùy chọn kích hoạt trên thẻ, mở một chi tiết trong cửa sổ độc lập riêng để kiểm tra hoặc chỉnh sửa song song nhiều chi tiết.
- **Tách mô-đun & Thẻ**: Với dự án cục bộ, bạn cũng có thể mở từng mô-đun hoặc thẻ trong cửa sổ riêng (**Mở trong cửa sổ riêng** / **Gắn lại vào cửa sổ chính**); mọi chỉnh sửa được đồng bộ trực tiếp với cửa sổ dự án chính.

---

**Tiếp theo**: [Bản vẽ & Chú thích →](./drawing.md)
