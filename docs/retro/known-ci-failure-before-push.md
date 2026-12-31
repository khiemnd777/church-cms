# RETRO-ENGINEERING-002 · Xử lý lỗi CI đã biết trước khi push

**Trạng thái** — Áp dụng. Khiêm đã duyệt ghi bài học sau PR #13.

**Dấu hiệu áp dụng** — Chuẩn bị commit, push hoặc merge khi kết quả kiểm local đã ghi nhận một ca lỗi thuộc bộ CI, đặc biệt là fixture dựa vào ngày hệ thống hoặc múi giờ nghiệp vụ.

## 1. Diễn biến

Trước khi mở PR #13, bộ tích hợp Workbook mở rộng đã ghi nhận một ca số dư đầu kỳ Tài chính trả `0` thay vì `500`. Ca lỗi tái hiện trên cả bản gốc lẫn bản tối ưu. PR được mở khi lỗi còn tồn tại. Lượt CI đầu có 528 ca đạt và dừng vì đúng ca Tài chính này. Commit `6fd8b44` sửa cách chọn kỳ trong fixture. Bộ Tài chính local sau sửa đạt 19/19. CI trên đầu PR mới đạt 529 ca, 0 lỗi, rồi PR được merge vào `main`. [Đối chứng trên bản gốc](../tasks/CHURCH-WORKBOOK.md#datagrid--sort-ưu-tiên-vùng-đọc) · [CI lượt đầu](https://github.com/khiemnd777/church-cms/actions/runs/52921994660) · [Commit sửa](https://github.com/khiemnd777/church-cms/commit/6fd8b44fb1c44c07a58221d8ee249848a5d7280f) · [CI đạt](https://github.com/khiemnd777/church-cms/actions/runs/52923015845).

## 2. Nguyên nhân

Fixture dùng `setUTCMonth()` để lùi tháng mà giữ nguyên ngày trong tháng. Ngày 31 tháng 12 trừ một tháng đưa ngày sang 1 tháng 12, vì tháng 11 không có ngày 31. Khoản thu nằm trong kỳ đang đọc nên ca kiểm thấy số dư đầu kỳ bằng `0`. Bản sửa lấy ngày nghiệp vụ qua `businessDay()` và tính tháng trước bằng `monthPeriod()`. Hàm tính kỳ đặt mốc ở ngày đầu tháng trước khi lùi tháng. Các assertion số dư giữ nguyên. [Hàm tính kỳ](../../api/members/dates.ts#L37) · [Fixture](../../tests/integration/finance-payments.test.ts#L629).

Việc xác minh lỗi có sẵn đã giúp phân loại đúng phạm vi. Bước bị bỏ sót là đối chiếu lỗi đó với các bài kiểm bắt buộc của PR trước khi push. Việc này dẫn đến một lượt CI thất bại có thể dự đoán từ kết quả local.

## 3. Phòng ngừa và kiểm chứng

1. Trước khi push, rà các ca lỗi đã biết và xác định ca nào thuộc workflow của PR. Đối chiếu bản gốc với bản định gửi ở cùng điều kiện để phân biệt lỗi có sẵn và hồi quy. Nếu lỗi sẽ chặn bước merge, xử lý trong phạm vi được phép hoặc báo rõ phần cần duyệt trước khi tiếp tục.
2. Nếu fixture cần kỳ nghiệp vụ trước hoặc sau, dùng hàm tính kỳ và múi giờ ứng dụng đã có. Kiểm các mốc ngày 28–31 và chuyển năm khi phép tính phụ thuộc độ dài tháng. Kết quả mong đợi là dữ liệu fixture luôn nằm đúng kỳ mà assertion đang kiểm.
3. Sau khi sửa, chạy lại bộ liên quan trên dữ liệu tổng hợp và giữ nguyên các assertion nghiệp vụ. Kiểm kết quả workflow theo đúng SHA mới nhất của PR trước khi merge.

## 4. Việc tiếp theo

Áp dụng bài học này khi chuẩn bị merge thay đổi có lỗi CI đã biết hoặc kiểm thử phụ thuộc lịch. Rà phạm vi các fixture cùng hành vi theo [RETRO-ENGINEERING-001](fix-scope-and-reuse.md) trước khi sửa.
