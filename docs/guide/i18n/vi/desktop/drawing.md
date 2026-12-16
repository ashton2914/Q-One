# Q-One Desktop — Bản vẽ & Chú thích

[← Quay lại Tài liệu Q-One](../README.md)

Hai mô-đun **Bản vẽ** và **Chú thích** tạo nên không gian kiểm tra kỹ thuật cốt lõi trong Q-One Desktop, biến bản vẽ PDF 2D tĩnh thành các **Annotset** (bộ chú thích) có cấu trúc và được theo dõi theo phiên bản.

---

## 1. Quy trình làm việc với bản vẽ từ đầu đến cuối

Q-One được thiết kế xoay quanh vòng đời phiên bản lặp lại được:

1. **Tải lên phiên bản bản vẽ**: Đính kèm bản vẽ PDF 2D vào chi tiết đang kích hoạt và gán nhãn phiên bản (ví dụ: `A`, `B`, `C`).
2. **Thiết lập lưới (Tùy chọn)**: Định nghĩa vùng khung tọa độ theo từng trang (`A1`, `B3`, v.v.) trong chế độ **Lưới** để thảo luận và vị trí có thể tham chiếu theo tọa độ bản vẽ chuẩn.
3. **Tạo & Nhập liệu Annotset**: Đánh số bóng và ghi nhận toàn bộ kích thước, khung GD&T, yêu cầu, ghi chú, chuẩn (datum) và điểm kiểm tra—trực tiếp trên khung PDF hoặc hàng loạt qua **Chế độ bảng** (mô-đun **Chú thích**).
4. **Rà soát & Thảo luận vấn đề**: Dùng **Rà soát (`K`)** để đối chiếu chú thích với văn bản PDF và chế độ **Thảo luận** để ghi nhận câu hỏi gắn thẻ `@` và theo dõi từ `Mở` đến `Đã giải quyết`.
5. **Chọn & Khóa Annotset**: Đánh dấu annotset chính thức là **Đã chọn** và **Khóa** để tạo bản chụp bất biến cho **Thiết kế đo lường (MTD)** và bộ dữ liệu **Đo lường**.
6. **Cập nhật khi có phiên bản mới**: Khi có bản sửa đổi PDF mới, tải lên phiên bản mới, **Sao chép** annotset trước đó và **Dán** sang bản vẽ mới, **Di chuyển (`M`)** các bóng bị lệch vị trí, **So sánh (`L`)** song song, **Rà soát (`K`)** đối chiếu với văn bản PDF mới, cập nhật rồi **Khóa** annotset mới.

### Các chế độ không gian Annotset & Hiển thị PDF

Trong **Bản vẽ**, thanh chuyển chế độ phía trên cung cấp bốn chế độ xem cho annotset đang hoạt động:

- **Trang**: Trình xem trang PDF gọn gàng, không gây xao nhãng (`PDF sạch`).
- **Lưới**: Cấu hình vùng khung hàng/cột theo từng trang (`+ Đường X`, `+ Đường Y`, `Lưới tự động`, `Tự động tất cả`, `Sao chép lưới` / `Dán lưới`, hướng nhãn hàng/cột và tên tùy chỉnh).
- **Chú thích**: Khung vẽ PDF tương tác với lớp phủ bóng, thanh bên **Chú thích** bên phải và các công cụ tạo/chỉnh sửa.
- **Thảo luận**: Luồng vấn đề gắn với annotset. Gõ `@` để nhắc tới một trang (`@P1`), ô lưới (`@P1-A1`) hoặc chú thích (`@#1`), nhấp vào thẻ nhắc bất kỳ để nhảy tới và làm nổi bật trên PDF, đồng thời chuyển trạng thái luồng giữa **Mở** và **Đã giải quyết**.

Dùng bảng bật **Hiển thị** trên thanh công cụ Bản vẽ để chỉnh **Giao diện nền** (`Sáng` / `Tối`), **Độ dày nét** (`Gốc` / `Mảnh` / `Tùy chỉnh`), **Tương phản cao** (đơn sắc cho nét và hình ảnh) và **Hiện lưới**.

---

## 2. Tải lên & Quản lý phiên bản bản vẽ

Mở thanh bên **Bản vẽ** ở phía trái mô-đun **Bản vẽ** (chuyển giữa **Bản vẽ** và **Chú thích** bằng tiêu đề thanh bên):

- **Tải lên**: Nhấp **Tải lên bản vẽ PDF** để nhập tệp `.pdf` cho chi tiết đang kích hoạt. Mỗi tệp tải lên có thẻ phiên bản riêng hiển thị số trang và số annotset.
- **Sửa nhãn phiên bản**: Nhấp đúp vào huy hiệu `Phiên bản:` (hoặc mở menu `⋯` của phiên bản → **Sửa phiên bản**) để đặt mã sửa đổi như `A`, `B`, `Rev 02`.
- **Sắp xếp phiên bản**: Chuyển giữa **Tùy chỉnh** (kéo để sắp xếp lại), **A → Z** và **Z → A**.
- **Đánh dấu mới nhất**: Nhấp **Đặt làm mới nhất** (hoặc **Đặt làm mới nhất** trong menu `⋯`) để gán huy hiệu **Mới nhất** cho phiên bản bản vẽ chính thức hiện tại.
- **Xóa bản vẽ**: Mở menu `⋯` của phiên bản → **Xóa bản vẽ**. Không thể xóa bản vẽ đang được bộ dữ liệu Đo lường tham chiếu.

---

## 3. Tạo & Chỉnh sửa Annotset và Chỉnh sửa hàng loạt trong Chế độ bảng

### Quản lý Annotset

Mỗi phiên bản bản vẽ có thể chứa nhiều **Annotset** (ví dụ: bản nháp đang làm, bản nháp AI tạo và bản phát hành đã khóa):

- **Annotset mới**: Nhấp **Annotset mới** trên thẻ bản vẽ để tạo annotset trống.
- **Đổi tên / Nhân bản / Xóa**: Nhấp đúp vào tên annotset để đổi tên, hoặc dùng menu tác vụ `⋯` để **Nhân bản Annotset**, **Đổi tên** hoặc **Xóa Annotset**. (Không thể xóa annotset duy nhất còn lại trên bản vẽ, annotset đã khóa hoặc annotset đang được bộ dữ liệu đo tham chiếu.)

### Sáu loại chú thích

| Loại | Huy hiệu / Màu | Trường chính |
| --- | --- | --- |
| **Tuyến tính (Linear)** | `LINEAR` (xanh ngọc) | ID bóng, Loại (ví dụ: `CTF`), SL, Danh nghĩa, `+Tol`, `-Tol`, Đơn vị (`mm`/`in`/`deg`), Mô tả, Điểm & Ghi chú liên kết |
| **GD&T** | `GD&T` (xanh lơ) | 14 đặc tính ISO/ASME (Hình dáng, Biên dạng, Hướng, Vị trí, Độ đảo), vùng trụ `⌀`, Dung sai, Điều kiện vật liệu (`MMC`/`LMC`/`RFS`), Chuẩn 1/2/3, Điểm & Ghi chú liên kết |
| **Yêu cầu (Requirement)** | `REQ` (hổ phách) | Thông số phi tuyến tính (ví dụ: Khối lượng, Mô-men xoắn, Góc) với **Loại đầu vào** cấu hình được (`Số`, `Văn bản`, `PASS / FAIL`) cho Đo lường |
| **Ghi chú (Note)** | `NOTE` (xanh trời) | Số ghi chú `#` (ví dụ: `N1`) và Nội dung ghi chú; có thể liên kết với kích thước |
| **Chuẩn (Datum)** | `DATUM` (hổ phách) | Ký hiệu chuẩn toàn cục (ví dụ: `A`, `B`, `C`) và mô tả; chọn được trong các ô chuẩn của GD&T và Điểm |
| **Điểm (Point)** | `POINT` (tím) | Số điểm `#` (ví dụ: `P1`), tọa độ `X / Y / Z`, Chuẩn tọa độ; có thể gom thành **Nhóm điểm** |

### Công cụ khung vẽ tương tác & Phím tắt

- **Di chuyển (`C`) & Văn bản (`V`)**: Kéo hoặc dùng `WASD` để di chuyển vùng nhìn, thu phóng bằng `Q` / `E`, vừa khung bằng `R`, hoặc chuyển sang **Văn bản (`V`)** để chọn và sao chép văn bản từ PDF.
- **Đánh dấu vùng / Đánh dấu điểm & Tự nhận diện (`G`)**: Kéo trên PDF để khoanh vùng kích thước (**Đánh dấu vùng** / **Vẽ lại**) hoặc nhấp để đặt điểm (**Đánh dấu điểm** / **Đặt lại vị trí**), sau đó nhấn **`G`** (**Tự động**) để trích xuất văn bản PDF và tự điền Danh nghĩa, Dung sai, GD&T hoặc tọa độ Điểm. Các ô số cũng hỗ trợ tính biểu thức `=công thức` (ví dụ: `=50/2` + `Enter`).
- **Nhập điểm (`P`)**: Ghi nhận nhanh điểm tọa độ trên một trang:
  1. Đánh dấu đường thẳng đứng **`X = 0`**, đường nằm ngang **`Y = 0`** và một **Điểm neo** ở xa với giá trị thực `Ref X` và `Ref Y`.
  2. Nhấp **Đặt điểm** và nhấp lần lượt trên bản vẽ—Q-One tự động tăng ID điểm và tính tọa độ thực tế.
  3. Dùng **Sao chép / Dán** hiệu chuẩn sang các trang khác hoặc **Tính lại** để tạo lại tọa độ cho Nhóm điểm hiện có.
- **Điểm liên kết & Bộ định nghĩa chung (Joint Definition Sets)**: Trong trình chỉnh sửa Linear hoặc GD&T, liên kết các Điểm và Ghi chú cùng trang. Khi nhiều điểm cùng định nghĩa một đặc trưng duy nhất (ví dụ: 15 điểm xác định 1 mặt phẳng Độ phẳng), tạo **Bộ định nghĩa chung** (`Bộ mới`) và kéo các điểm vào đó để cả bộ chỉ tính là `1` trong `Qty`.
- **Di chuyển hàng loạt (`M`)**: Nhấp hoặc kéo khung chọn nhiều điểm đánh dấu, nhấn `Space` để xác nhận lựa chọn, kéo cả nhóm cùng lúc và nhấn `Enter` để hoàn tất.
- **Rà soát (`K`)**: Chạy **Tự động rà soát** (mục đã chọn hoặc **Tự động rà soát tất cả**) để so sánh thông số chú thích đã lưu với văn bản PDF gốc, gắn cờ `Đã xác minh`, `Nghi ngờ` hoặc `Gắn cờ`, hoặc đính kèm ghi chú **Rà soát thủ công**.
- **Tạo hỗ trợ bởi AI (MCP)**: Khi được bật trong **Tệp > Tùy chọn… > MCP**, các AI client bên ngoài có thể đọc annotset hiện có và tạo annotset `AI Generate - ` mới mà không bao giờ sửa đổi hay xóa annotset hiện có.

### Chỉnh sửa hàng loạt trong Chế độ bảng (`Chú thích` / `Xem bảng`)

Nhấp **Xem bảng** trong thanh bên Chú thích—hoặc chuyển sang mô-đun **Chú thích** trên Thanh hoạt động—để kiểm tra và chỉnh sửa hàng loạt chú thích trong lưới bảng tính:

- **Chế độ Xem so với Chế độ Sửa**: Duyệt an toàn ở chế độ **Xem**, hoặc chuyển sang chế độ **Sửa** để chỉnh sửa trực tiếp từng ô.
- **Thẻ danh mục & Tìm kiếm**: Lọc theo `Tất cả`, `Linear`, `GD&T`, `Requirement`, `Note`, `Datum` hoặc `Point`, cùng bộ lọc toàn văn theo ID, giá trị hoặc ghi chú.
- **Thao tác bảng tính**:
  - `Enter` hoặc `F2` để sửa ô; `⌘/Ctrl+Z` và `⌘/Ctrl+⇧+Z` để Hoàn tác/Làm lại.
  - `⌘/Ctrl+C` / `X` / `V` để sao chép/cắt/dán TSV với Excel hoặc bảng tính ngoài (menu ngữ cảnh còn có **Sao chép kèm tiêu đề** và **Sao chép kèm tiêu đề & thông số**).
  - `⌘/Ctrl+D` (**Điền xuống**) hoặc kéo góc ô để điền giá trị xuống dưới.
  - **Thêm hàng**, **Chèn hàng trên/dưới**, **Nhân bản hàng**, **Xóa hàng** và **Định vị trên bản vẽ** (nhảy về đúng bóng trên PDF).
  - **Bảo vệ chống trùng ID**: Nếu ID được dán hoặc sửa bị trùng với chú thích hiện có, Q-One nhắc bạn chọn **Từ chối nhập** hoặc **Tự động đổi tên** thành ID duy nhất.

---

## 4. Chọn, Khóa và Sao chép Annotset giữa các phiên bản bản vẽ

### Đánh dấu là Đã chọn

Mỗi phiên bản bản vẽ có thể có một annotset **Đã chọn** (hiển thị huy hiệu **Đã chọn**), đại diện cho bộ chú thích chính thức của phiên bản bản vẽ đó. Mở menu `⋯` của annotset và nhấp **Đánh dấu là Đã chọn**.

### Khóa Annotset

Nhấp **Khóa** (hoặc **Khóa Annotset** trong menu `⋯`) để đóng băng vĩnh viễn một annotset:

- Annotset đã khóa hiển thị biểu ngữ **Đã khóa (Chỉ đọc)** và không thể chỉnh sửa hoặc xóa.
- **Vì sao cần khóa?** Cả **Thiết kế đo lường (MTD)** và **Bộ dữ liệu đo lường** đều neo độc quyền vào **Annotset đã khóa**, đảm bảo thông số đo và ID bóng không bao giờ bị trôi lệch sau khi kiểm tra hoặc MSA bắt đầu.
- **Cần sửa đổi sau này?** Nhấp **Nhân bản để chỉnh sửa** trên annotset đã khóa để tạo bản sao có thể chỉnh sửa.

### Sao chép Annotset sang phiên bản bản vẽ khác

Khi một bản sửa đổi mới (`Rev B`) được tải lên:

1. Ở phiên bản bản vẽ trước (`Rev A`), mở menu `⋯` của annotset nguồn và chọn **Sao chép Annotset**.
2. Chuyển sang phiên bản bản vẽ đích (`Rev B`) và nhấp **Dán** (hoặc `⋯` → **Dán "<tên>"**).
3. Dùng **Di chuyển (`M`)** để chỉnh vị trí các bóng bị dịch chuyển, **So sánh (`L`)** để xem diff song song kiểu Git (`Đồng bộ PDF` / `PDF tự do`, bộ lọc `Tất cả` / `Thay đổi`), và **Rà soát (`K`)** để kiểm tra mọi kích thước với văn bản PDF mới trước khi khóa.

---

**Trước**: [← Dự án & Cây chi tiết](./project.md) · **Tiếp theo**: [Thiết kế đo lường (MTD) →](./metrology.md)
