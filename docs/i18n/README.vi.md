<div align="center">
  <img src="../../src-tauri/icons/q-one-icon.svg" alt="Q-One Logo" width="96" height="96" />

  <h1>Q-One</h1>

  <p><strong>Trung tâm quản lý chất lượng toàn diện cho MỌI NGƯỜI</strong></p>

  <p>
    <a href="https://github.com/ashton2914/Q-One/releases/latest">
      <img src="https://img.shields.io/github/v/release/ashton2914/Q-One?label=stable&style=flat-square&color=10b981" alt="Latest Stable Release" />
    </a>
    <a href="https://github.com/ashton2914/Q-One/releases">
      <img src="https://img.shields.io/github/v/release/ashton2914/Q-One?include_prereleases&label=pre-release&style=flat-square&color=f59e0b" alt="Latest Pre-release" />
    </a>
    <a href="../../LICENSE">
      <img src="https://img.shields.io/github/license/ashton2914/Q-One?style=flat-square&color=525252" alt="MIT License" />
    </a>
  </p>

  <p>
    <a href="../../README.md">English</a> ·
    <a href="./README.zh-CN.md">简体中文</a> ·
    <a href="./README.zh-TW.md">繁體中文</a> ·
    <strong>Tiếng Việt</strong> ·
    <a href="./README.ja.md">日本語</a> ·
    <a href="./README.ko.md">한국어</a> ·
    <a href="./README.fr.md">Français</a> ·
    <a href="./README.de.md">Deutsch</a> ·
    <a href="./README.es.md">Español</a>
  </p>
</div>

## Triết lý thiết kế

**Q-One** là viết tắt của **Quality in One**. Triết lý thiết kế cốt lõi của hệ thống là hợp nhất các yêu cầu và kết quả chất lượng đầu-cuối (End-to-End) vào một không gian làm việc duy nhất, kết nối theo hai chiều:

- **Theo chiều thời gian**: Liên kết mọi giai đoạn trong vòng đời sản phẩm—từ thiết kế kiểm soát sản phẩm và phân tích dạng lỗi (FMEA), đến bản vẽ kỹ thuật và từng yêu cầu cụ thể, đến thiết kế, xác nhận và phân tích hệ thống đo lường, đến xác nhận và phân tích quy trình, và cuối cùng là kiểm soát trong quá trình sản xuất, theo dõi tỷ lệ đạt (yield) và cải tiến liên tục.
- **Theo chiều không gian**: Bao quát mọi cấp độ cấu trúc và công đoạn sản xuất—từ nguyên vật liệu thô đến linh kiện và cụm hệ thống, bao phủ từng chi tiết và mọi bước từ kiểm tra đầu vào đến thành phẩm.

Được xây dựng với mức phụ thuộc tối thiểu, yêu cầu phần cứng thấp, hỗ trợ đa nền tảng và khả năng hoạt động hoàn toàn ngoại tuyến, Q-One sẵn sàng vận hành tin cậy trong những môi trường sản xuất đa dạng, khắt khe và nhạy cảm về bảo mật.

## Thành phần cốt lõi

Hệ sinh thái Q-One gồm ba thành phần tích hợp:

- **Q-One**: Ứng dụng desktop đóng vai trò giao diện chính cho toàn bộ quy trình và tương tác của người dùng.
- **Q-One Server**: Ứng dụng máy chủ cung cấp lưu trữ đám mây cho tệp dự án, cộng tác nhiều người dùng và quản lý phân quyền.
- **Q-One SFC**: Hệ thống kiểm soát xưởng sản xuất (Shop-Floor Control - SFC) do Q-One phát triển.

Cùng nhau, ba thành phần này tạo nên nền tảng Q-One hoàn chỉnh.

## Sứ mệnh

Sứ mệnh của chúng tôi là trao cho các chuyên gia quản lý chất lượng sản xuất trên toàn thế giới một giải pháp hiệu quả, thiết thực và hoàn toàn tự chủ—giúp các đội ngũ nâng cao năng suất và giảm thiểu rủi ro chất lượng.

**Q-One** là phần mềm tự do (libre software) và sẽ tiếp tục được mở mã nguồn theo Giấy phép MIT. **Q-One Server** sẽ giữ các tính năng cốt lõi ở dạng mã nguồn mở, với kế hoạch cung cấp gói cấp phép doanh nghiệp trả phí trong tương lai. **Q-One SFC** được thiết kế cho doanh nghiệp và yêu cầu giấy phép thương mại.

## Tài liệu & Triển khai

Khám phá trung tâm tài liệu công khai để xem hướng dẫn sử dụng, triển khai và tài liệu nền tảng:

- **[Tài liệu Q-One](../guide/README.md)** — Trung tâm tài liệu cho Q-One Desktop, Q-One Server và Q-One SFC.
- **[Hướng dẫn triển khai Q-One Server](../guide/qone-server-deployment.md)** — Script cài đặt một lần cho Linux, macOS, Windows, Docker Compose và thiết lập ban đầu.

## Giấy phép

Dự án này được phát hành theo [MIT License](../../LICENSE).
