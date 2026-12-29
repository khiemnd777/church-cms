# RETRO-WORKBOOK-002 · Mã nội bộ và cách gọi của Hội Thánh

**Trạng thái** — Áp dụng theo phản hồi trực tiếp của Khiêm về bản phác mở rộng Bảng tính.

**Dấu hiệu áp dụng** — Lập kế hoạch, phác hoặc sửa Bảng tính có cột, nhãn, thao tác, kết quả tìm kiếm hay bản xem trước nhập/xuất mới. Biện pháp về cách gọi cũng áp dụng cho các màn Church CMS có nội dung mới.

## 1. Diễn biến

Bản phác Gia đình đưa `Mã hộ` lên lưới desktop và dùng mã làm tiêu đề dòng mobile. Bản phác còn dùng `Chủ hộ`, `Thêm hộ` và `Mở hồ sơ hộ`. Khiêm yêu cầu tránh cột mã và cách gọi hành chính nhà nước.

Mẫu có sẵn ở Thuộc viên và Thân hữu bắt đầu bằng **Họ và tên**. `code` vẫn tồn tại trong mã nguồn, phục vụ việc nhận diện bản ghi, nhưng không nằm trong danh sách cột mặc định. Hai sheet tìm gia đình theo tên gia đình hoặc tên người trong gia đình. [Cột đang dùng](../../web/profile-sheet-fields.tsx#L50) · [Phạm vi và quyết định G1-r3](../tasks/CHURCH-WORKBOOK.md#g1-r3--hai-sheet-hồ-sơ-và-nhập-liệu-linh-hoạt)

## 2. Nguyên nhân

Khi phác Gia đình, agent lấy trường và cách gọi từ màn nghiệp vụ cũ rồi đưa lên Bảng tính. Bước đối chiếu danh sách cột hiển thị và nhãn từng nút với Bảng tính đã duyệt bị bỏ sót. Có trường trong API hoặc trong màn cũ chưa đủ căn cứ để đưa trường đó lên sheet mới.

## 3. Phòng ngừa và kiểm chứng

- Dùng tên người, tên gia đình, tên ban hoặc mô tả nghiệp vụ mà người dùng nhận ra để hiển thị và chọn dòng. Giữ ID và mã nội bộ trong dữ liệu phục vụ liên kết và lịch sử. Rà lưới desktop, dòng mobile, tiêu đề và kết quả tìm kiếm để phát hiện mọi cột hoặc nhãn `Mã …` hay ID bị lộ từ dữ liệu nội bộ. Khi có xem trước nhập/xuất, rà cả tên cột xem trước theo phạm vi được duyệt.
- Dùng cách gọi Hội Thánh đã duyệt. Đối chiếu từng tiêu đề cột, nút, tiêu đề dòng và thông báo với sheet tương đương và [Bảng thuật ngữ](../glossary.md). Ví dụ sheet **Gia đình** dùng **Tên gia đình**, **Thành viên**, **Thêm dòng**, **Mở gia đình**. Bỏ nhãn hành chính. Chỉ đặt nhãn mới khi từ đó diễn đạt đúng dữ liệu và công việc thực tế của người dùng.
- Trước khi gửi bản phác, đọc lại toàn bộ chữ hiển thị như người dùng sẽ thấy. Bản có `Mã hộ`, `Chủ hộ` hoặc tiêu đề dòng là mã phải được sửa trước khi trình. Sau triển khai, đối chiếu cùng tiêu chí trên bản render desktop, mobile và các trạng thái liên quan. Ghi rõ trang và trạng thái đã kiểm khi bàn giao.

## 4. Việc tiếp theo

Áp dụng phép kiểm trên cho bản phác năm phân hệ đang đề xuất mở rộng Bảng tính. Bản phác cũ cần được thay trước khi dùng làm căn cứ duyệt triển khai.
