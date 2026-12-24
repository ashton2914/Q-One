# Q-One Desktop — Thiết kế đo lường (MTD)

[← Quay lại Tài liệu Q-One](../README.md)

Mô-đun **Metrology (MTD)** kết nối bản vẽ kỹ thuật với dữ liệu chất lượng sản xuất. Mô-đun này cho phép bạn thiết kế cách đo từng kích thước trong phòng thí nghiệm và tại xưởng, xác nhận năng lực hệ thống đo qua **Phân tích hệ thống đo lường (MSA)**, và xem xét chẩn đoán thống kê trước khi tin cậy dữ liệu đo sản xuất.

---

## 1. MTD là gì & Cách xác minh, phân tích hệ thống đo lường

### Mục đích của Thiết kế đo lường (MTD)

Bản vẽ xác định *cái gì* là dung sai của chi tiết; **Thiết kế đo lường** xác định *cách thức* đo chúng nhất quán qua hai kênh bổ trợ:

- **Quy trình đo phòng Lab (`Lab`)**: Phương pháp phòng thí nghiệm độ chính xác cao (ví dụ: CMM, máy chiếu quang học, đồ gá chuyên dụng).
- **Dụng cụ đo tại xưởng (`Gage`)**: Dụng cụ kiểm tra trên dây chuyền sản xuất (ví dụ: dưỡng chốt, dưỡng đạt/không đạt, panme) kèm tần suất kiểm tra xác định.

### Hai phương pháp xác minh MSA

Trước khi đưa hệ thống đo vào sản xuất, **Verify** và **Analyze** xác nhận độ lặp lại, độ tái lập và độ chính xác:

| Nghiên cứu | Áp dụng cho | Phương pháp | Chỉ số chính |
| --- | --- | --- | --- |
| **GRR** (Gage R&R) | **Biến số** (đầu ra số liên tục) | ANOVA hai chiều | Tổng GR&R `% Tol`, Tổng Gage R&R `% SV`, Số danh mục phân biệt (`ndc`), biến thiên Lặp lại so với Tái lập so với Giữa các mẫu |
| **ARR** (Đánh giá thuộc tính) | **Thuộc tính** (đầu ra đạt/không đạt `OK` / `NG`) | Phân tích thỏa thuận & Fleiss' Kappa | % Trong nội bộ người đo, % Giữa các người đo, % Tất cả so với Chuẩn, Fleiss' `κ`, Tỷ lệ bỏ sót (`β`), Tỷ lệ báo động giả (`α`), cùng Vùng xám & %GRR giải tích khi có giá trị chuẩn dạng số |

### Vòng đời mô-đun

MTD tuân theo quy trình ba giai đoạn có cổng kiểm soát:

1. **Thiết kế đo lường**: Soạn thảo kế hoạch Lab & Gage, hình vẽ CAD hình học và các bước đo, sau đó nhấp **Khóa thiết kế**.
2. **Verify**: Sau khi khóa, nhập hoặc nhập khẩu các lần thử của nghiên cứu GRR / ARR.
3. **Analyze**: Xem các KPI tự động, kết luận (`PASS`, `MARGINAL`, `FAIL`) và biểu đồ chẩn đoán cho từng kích thước.

---

## 2. Tạo Thiết kế đo lường trong Q-One

### Điều kiện tiên quyết & Tạo thiết kế

- Đảm bảo bạn có một **Chi tiết đang kích hoạt** với ít nhất một **Annotset đã khóa** trong **Bản vẽ**.
- Mở **Metrology** trên Thanh hoạt động và nhấp **Thiết kế mới**.
- Nhập **Tên thiết kế** và chọn **Annotset đã khóa** để liên kết.

### Chọn kích thước

Báo cáo MTD mới bắt đầu trống để bạn khoanh vùng gọn gàng:

1. Nhấp **Thêm kích thước** trong danh sách Kích thước.
2. Chọn thủ công hoặc chọn hàng loạt bằng bộ lọc: **Trang**, **Loại** chú thích, dải **Số bóng #** (ví dụ: `1-10, 15`) và **Ẩn mục đã thêm**.
3. Nhấp **Thêm mục đã chọn** để đưa vào. Xóa một kích thước sau đó sẽ ẩn nó khỏi báo cáo mà không làm mất dữ liệu thiết kế đo đã soạn nếu bạn thêm lại sau.

### Soạn thảo kế hoạch phòng Lab & Dụng cụ xưởng

Với mỗi kích thước đã chọn, soạn thông số trong hai khung **Quy trình đo phòng Lab** và **Dụng cụ đo tại xưởng**:

- **Nhiều kế hoạch (`+ Plan`)**: Thêm nhiều phương án cho mỗi kênh, bật/tắt phương án đang kích hoạt/chọn (phải giữ ít nhất một phương án được chọn), đổi tên hoặc xóa kế hoạch.
- **Siêu dữ liệu kênh**:
  - *Lab*: **Tên thiết bị** (ví dụ: `Zeiss Contura CMM`) và **Tên đồ gá** (ví dụ: `Datum A-B Nest`).
  - *Gage*: **Tên dụng cụ đo** (ví dụ: `Pin Gage 25.00`) và **Tần suất kiểm tra** (ví dụ: `100%`, `5 pcs / shift`).
- **Loại đầu ra**: Chọn **Biến số** (định tuyến tới **GRR** trong Verify/Analyze) hoặc **Thuộc tính** (định tuyến tới **ARR**).
- **Trạng thái ràng buộc**: Chọn `Free`, `Restrict` hoặc `Constraint`.
- **Các bước đo**: Nhập bước và nhấn `⌘/Ctrl+Enter` (hoặc nhấp **Thêm**). Sắp xếp bước lên/xuống và gõ `@` để liên kết **Phần tử MTD** (`P1`, `L1`, đường tròn, elip) hoặc **Kích thước / Điểm Annot** trực tiếp trong hướng dẫn bước.

### Soạn thảo hình vẽ Lab & Gage

Dùng hai khung **Hình vẽ Lab** và **Hình vẽ Gage** để minh họa gá đặt, chuẩn và đường chạy đầu đo:

- **Thêm nguồn**: Nhấp **Thêm bản vẽ liên kết** để kéo bản vẽ PDF đã gắn, **Thêm ảnh** để nhập ảnh chụp/ảnh CAD, hoặc dán trực tiếp từ bảng nhớ tạm (`⌘/Ctrl+V`).
- **Công cụ lớp phủ hình học CAD**:
  - **Chọn / Khung chọn** và **Bàn tay / Di chuyển** (`Phóng to/Thu nhỏ`, `Đặt lại khung nhìn`, **Tập trung vào kích thước**).
  - **Đặt điểm (`P1…`)**: Nhấp để đặt điểm, hoặc gõ `@` để tham chiếu một điểm từ hình vẽ khác hay chú thích `POINT` trong Bản vẽ.
  - **Vẽ đường phụ (`L1…`)**: Nối các điểm hoặc chạy **Khớp đường thẳng**.
  - Công cụ dựng **Đường tròn (3+ điểm)**, **Elip (4+ điểm)** và **Đường trung bình (2 đường hoặc 2 điểm)**.
  - **Di chuyển & Thu phóng** để căn chỉnh lớp phủ, và **Khóa / Mở khóa hình vẽ** để bảo vệ hình đã hoàn thiện.

### Liên kết lại & Khóa thiết kế

- **Liên kết lại**: Khi có Annotset đã khóa mới hơn, mở menu `⋯` của thiết kế → **Liên kết lại** để tạo bản sao mới gắn với Annotset đã khóa đích. Các bước Lab/Gage chuyển sang trực tiếp, còn hình vẽ PDF sẽ mở khóa kèm nhắc nhở `Đã liên kết lại: kiểm tra căn chỉnh`.
- **Khóa thiết kế**: Khi kế hoạch đo và hình vẽ đã hoàn tất, nhấp **Khóa thiết kế**. Việc khóa sẽ đóng băng vĩnh viễn toàn bộ thông số và hình vẽ Design (dùng **Nhân bản để chỉnh sửa** nếu cần sửa sau) và mở khóa **Verify** cùng **Analyze**.

---

## 3. Nhập dữ liệu xác minh hệ thống đo (`Verify`)

Chuyển bộ chọn mô-đun con phía trên sang **Verify** (yêu cầu Design đã khóa):

1. **Chọn nghiên cứu & kênh**: Chọn **GRR** (Biến số) hoặc **ARR** (Thuộc tính), và chuyển giữa **Lab** và **Gage**. Chỉ các kích thước có Loại đầu ra kênh khớp với nghiên cứu được chọn mới hiển thị thành cột.
2. **Cấu hình cài đặt nghiên cứu**: Nhấp **Cài đặt nghiên cứu** để thiết lập:
   - *Mặc định GRR*: `10` Mẫu × `3` Người đo × `3` Lần thử, biến thiên nghiên cứu `6σ`, Đạt `≤ 10%`, Biên `≤ 30%`.
   - *Mặc định ARR*: `30` Mẫu × `3` Người đánh giá × `3` Lần thử, Độ đồng thuận Đạt `≥ 90%`, Fleiss' `κ` tối thiểu `≥ 0.75`, Tỷ lệ bỏ sót tối đa `β ≤ 2%`, Báo động giả tối đa `α ≤ 5%`.
3. **Tạo hàng**: Nhấp **Áp dụng & Tạo hàng** để dựng sẵn các hàng `Mẫu × Người đo × Lần thử` có cấu trúc (giá trị hiện có được giữ nguyên khi tạo lại).
4. **Nhập hoặc nhập khẩu dữ liệu**:
   - Nhập trực tiếp hoặc dán dữ liệu TSV từ Excel/máy CMM.
   - Dùng **Điền xuống**, **Thêm hàng** hoặc **Xóa hàng**.
   - Với **ARR**, điền hàng **Chuẩn tham chiếu (`OK / NG`)** cho từng Mẫu (hoặc nhập giá trị chuẩn dạng số để mở khóa chẩn đoán vùng xám giải tích). Bạn cũng có thể nhấp chuột phải hoặc dùng **Đặt vùng chọn OK** / **Đặt vùng chọn NG** hàng loạt.
   - Nhấp **Nhập từ thiết kế…** để kéo các cột xác minh tương ứng từ Thiết kế đo lường khác, hoặc **Xóa sạch dữ liệu nghiên cứu** để đặt lại giá trị nhưng vẫn giữ cài đặt.

---

## 4. Phân tích dữ liệu xác minh (`Analyze`)

Chuyển sang **Analyze** và chọn kích thước bất kỳ trong nghiên cứu/kênh tương ứng để xem kết quả MSA trực tiếp và **Kết luận** tổng thể (`PASS`, `MARGINAL`, `FAIL` hoặc `NO DATA`).

### Bảng điều khiển GRR (Biến số)

- **Thẻ KPI**: **Tổng GR&R (% Tol)**, **Tổng Gage R&R (% SV)**, **Số danh mục phân biệt (`ndc`)**, **% Tol quan sát** và **% Giá trị lặp lại**.
- **Biểu đồ chẩn đoán**:
  1. **Thành phần biến thiên** (`Repeat` / `Repro` / `Part`)
  2. **Giá trị đo theo mẫu**
  3. **Giá trị đo theo người đo**
  4. **Tương tác Mẫu × Người đo**
  5. **Biểu đồ R (Khoảng biến thiên)**
  6. **Biểu đồ X̄ (Trung bình)**

### Bảng điều khiển ARR (Thuộc tính)

- **Thẻ KPI**: **Trong nội bộ người đo**, **Giữa các người đo**, **Tất cả so với Chuẩn**, **Fleiss' Kappa (`κ`)**, **Tỷ lệ bỏ sót (`β`)** và **Báo động giả (`α`)**.
- **Chẩn đoán chuẩn dạng số** (khi nhập giá trị chuẩn dạng số trong Verify): **Vùng xám (%Tol)**, **Khoảng biên (%Tol)**, **%GRR giải tích**, **Đường cong xác suất phát hiện** và nhận xét chẩn đoán tự động (phân biệt năng lực dụng cụ mạnh với dải mẫu rộng hoặc năng lực yếu).
- **Biểu đồ & Bảng**: **Độ đồng thuận người đánh giá (%)** và **Ma trận đồng thuận theo từng mẫu**.

Dùng **Xem trong Bản vẽ**, **Xem trong Design** và **Xem trong Analyze** để chuyển liền mạch giữa vị trí kích thước trên bản vẽ, kế hoạch đo và kết quả MSA.

---

**Trước**: [← Bản vẽ & Chú thích](./drawing.md) · **Tiếp theo**: [Đo lường & Phân tích →](./measurement.md)
