# Q-One Desktop — Đo lường & Phân tích

[← Quay lại Tài liệu Q-One](../README.md)

Mô-đun **Đo lường** ghi nhận kết quả kiểm tra thực tế—Kiểm tra mẫu đầu (**FAI**), Năng lực quy trình (**CPK**) và đo **Tổng quát (General)**—neo vào một **Annotset đã khóa** bất biến, đồng thời cung cấp phân tích thống kê theo thời gian thực, biểu đồ phân bố và tổng quan năng lực.

---

## 1. Thêm & Quản lý báo cáo đo (Bộ dữ liệu)

### Điều kiện tiên quyết & Tạo bộ dữ liệu

- Đảm bảo bạn có một **Chi tiết đang kích hoạt** với ít nhất một **Annotset đã khóa** trong **Bản vẽ**.
- Mở **Đo lường** trên Thanh hoạt động và nhấp **Mới** (**Tạo bộ dữ liệu đo mới**).
- Cấu hình:
  - **Loại bộ dữ liệu**: `FAI`, `CPK` hoặc `General` (quyết định các thống kê và chế độ xem tổng quan nào được bật).
  - **Tên bộ dữ liệu**: ví dụ `T1 FAI — 5 pcs` hoặc `MP CPK — 32 pcs`.
  - **Annotset đã khóa neo**: Bản chụp bản vẽ/chú thích bất biến mà bộ dữ liệu này đối chiếu đo lường.

### Tùy chỉnh thuộc tính & Nhập dữ liệu mẫu

- **Cột thuộc tính**: Nhấp **Thêm thuộc tính** để thêm các cột siêu dữ liệu đầu bảng (như `Cavity`, `Lot`, `Operator`, `Date`). Kéo tiêu đề cột để sắp xếp lại, nhấp đúp để đổi tên hoặc xóa cột từ menu của cột.
- **Hàng mẫu**: Nhấp **Thêm hàng** để nối thêm mẫu, nhân bản hàng hoặc xóa hàng (luôn giữ lại ít nhất một hàng). Bạn có thể sao chép/dán khối TSV trực tiếp từ Excel hoặc báo cáo CMM.
- **Chế độ nhập cho Yêu cầu**: Với chú thích `Requirement`, nhấp vào huy hiệu chế độ cột để chuyển giữa **Số (`NUM`)**, **Văn bản (`TXT`)** và **PASS / FAIL (`P/F`)**.

### Quản lý & Liên kết lại bộ dữ liệu

Từ menu tác vụ `⋯` của bộ dữ liệu:

- **Nhân bản bộ dữ liệu**: Sao chép bộ dữ liệu (bao gồm thuộc tính, phạm vi và giá trị mẫu).
- **Đổi loại**: Chuyển bộ dữ liệu hiện có giữa `FAI`, `CPK` và `General`.
- **Liên kết lại Annotset…**: Khi có Annotset đã khóa mới hơn, tạo một **bản sao liên kết lại không phá hủy** neo vào annotset mới. Q-One hiển thị **Xem trước tác động liên kết lại** liệt kê các cột **Đã thêm**, **Đã sửa** và **Đã xóa** cùng số lượng ô được giữ nguyên, bị ảnh hưởng và bị xóa trước khi tạo bản sao mới.
- **Xóa bộ dữ liệu**: Xóa vĩnh viễn bộ dữ liệu sau khi xác nhận.

---

## 2. Cấu hình Phạm vi đo lường (Thẻ `Phạm vi`)

Các bản vẽ lớn thường chứa hàng chục hoặc hàng trăm chú thích, trong khi một báo cáo kiểm tra cụ thể có thể chỉ bao phủ một tập con (ví dụ: kích thước `CTF` hoặc các đặc trưng ở Trang 2). Dùng thẻ **Phạm vi** để kiểm soát chú thích nào xuất hiện thành cột mà không làm mất dữ liệu đã ghi:

- **Bộ lọc đa chiều**: Thu hẹp danh sách theo **Loại** (`Linear`, `GD&T`, `Requirement`), **Kiểu** (kiểu kích thước như `CTF`, hoặc `Chưa phân loại`), **Trang**, **Trạng thái** (`Trong phạm vi`, `Loại trừ`, `Có dữ liệu`) hoặc tìm kiếm toàn văn.
- **Thao tác hàng loạt & theo hàng**:
  - Bật/tắt hộp kiểm từng chú thích, hoặc dùng **Chọn tất cả** / **Bỏ chọn tất cả**.
  - Dùng **Đặt làm phạm vi** (chỉ đưa các chú thích đang khớp vào phạm vi và loại trừ phần còn lại), **Bao gồm mục khớp** hoặc **Loại trừ mục khớp**.
- **Đảm bảo không phá hủy**: Loại trừ một chú thích chỉ ẩn cột của nó khỏi lưới và Tổng quan mà không xóa bất kỳ giá trị nào đã lưu trong `rows[].values`.
- **Điểm bổ sung**: Các cột điểm liên kết trong thẻ **Bổ sung** tự động đi theo các chú thích GD&T nằm trong Phạm vi.
- Nhấp **Mở lưới** để quay thẳng về bảng tính **Kích thước**.

---

## 3. Phân tích dữ liệu đo (`Kích thước`, `Bổ sung` & `Chi tiết kích thước`)

### Lưới bảng tính & Hàng thống kê ghim cố định

Chuyển giữa thẻ **Kích thước** (các kích thước đo chính) và thẻ **Bổ sung** (từng điểm liên kết cho đặc trưng GD&T):

- **Tác vụ cột**: Mở menu của cột bất kỳ để **Xem trong Bản vẽ**, **Xem trong Chú thích** hoặc **Xem điểm bổ sung**.
- **Hàng thống kê ghim cố định**: Ghim hoặc bỏ ghim các hàng thống kê ngay dưới tiêu đề thông số để theo dõi tức thì trên mọi cột:
  - **General**: `Max`, `Min`, `Mean`, `Std Dev`.
  - **FAI**: `Max`, `Min`, `Mean`, `Std Dev`, `Max % Tol`, `Min % Tol`, và **`Judgment`** (`PASS`, `ALERT` khi mức sử dụng dung sai đạt ≥ 65%, hoặc `REJECT`).
  - **CPK**: `Max`, `Min`, `Mean`, `Std Dev`, `Cp`, `CpkU`, `CpkL`, `Cpk`, `Actual Yield`, và `Est. Yield`.

### Thanh bên phải Chi tiết kích thước

Chọn một hoặc nhiều cột kích thước trong lưới để kiểm tra trong thanh bên **Chi tiết kích thước** có thể thu gọn và đổi kích thước:

- **Xem trước bản vẽ**: Ảnh cắt PDF trực tiếp căn giữa vào điểm đánh dấu của kích thước đang chọn. Phóng to/thu nhỏ, đặt lại khung nhìn hoặc xoay vòng tiêu điểm giữa kích thước, điểm liên kết và ghi chú liên kết.
- **Thẻ thống kê**: Hiển thị đầy đủ thống kê CPK, FAI hoặc General cho cột đang chọn.
- **Phân bố & Đường cong hình chuông**: Vẽ biểu đồ tần suất mẫu chồng lên đường cong chuẩn hình chuông cùng các mốc Danh nghĩa / LSL / USL (đường cong hình chuông cần tối thiểu 2 giá trị số phân biệt với `σ > 0`).
- **Biểu đồ hộp (Box Plot)**: Hiển thị tứ phân vị, trung vị và râu biểu đồ. Bật **Chuẩn hóa** để quy đổi giá trị về `% dung sai quy định` (`-100%` LSL đến `+100%` USL), giúp dễ dàng so sánh các kích thước có giá trị danh nghĩa khác nhau trên cùng một thang đo.
- **So sánh đa cột**: Chọn nhiều cột (hoặc nhấp **Mở rộng tất cả** trên các kích thước nhiều đối tượng như `4X` hoặc bộ điểm liên kết) để so sánh biểu đồ hộp và thống kê song song; nhấp vào mục bất kỳ trong danh sách so sánh để kiểm tra riêng mục đó.

---

## 4. Xem báo cáo tổng quan (Thẻ `Tổng quan`)

Đối với bộ dữ liệu **CPK**, thẻ **Tổng quan** tổng hợp năng lực quy trình trên mọi cột kích thước nằm trong phạm vi:

- **Tổng quan năng lực CPK**:
  - Hiển thị **độ phủ đã đánh giá** (`đã đánh giá / tổng số`) và huy hiệu **N/A** (các cột không có `Cpk` hợp lệ—như cột phi số hoặc cột thiếu dữ liệu—được loại khỏi mẫu số tính tỷ lệ phần trăm năng lực).
  - Hiển thị bốn thẻ mức năng lực tương tác:
    - **`≥ 1.33 (4σ)`** — Đạt năng lực (Capable)
    - **`1.00 – 1.33`** — Biên (Marginal)
    - **`< 1.00`** — Không đạt năng lực (Incapable)
    - **`N/A`** — Chưa đánh giá / Phi số
- **Bảng tổng hợp năng lực kích thước**:
  - Nhấp vào thẻ mức năng lực bất kỳ ở trên để lọc bảng theo mức đó (hoặc nhấp **Hiện tất cả**).
  - Sắp xếp cột theo `ID`, `Cpk`, `Cp`, `Mean`, `Std Dev`, `Actual Yield`, `Est. Yield` hoặc Số mẫu (`n`).
  - **Nhấp một lần** vào hàng bất kỳ để xem ảnh cắt bản vẽ và biểu đồ phân bố trong thanh bên **Chi tiết kích thước**, hoặc **nhấp đúp** / nhấp nút **Định vị (`↗`)** để nhảy thẳng tới cột đó trong lưới **Kích thước**.

---

**Trước**: [← Thiết kế đo lường (MTD)](./metrology.md) · [Quay lại Trung tâm tài liệu ↑](../README.md)
