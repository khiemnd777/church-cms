# RETRO-WORKBOOK-001 · Diện tích vùng nhập khi sửa ô

**Trạng thái** — Áp dụng theo chuẩn UI hiện hành.

**Dấu hiệu áp dụng** — Task thay bố cục khung sửa riêng ô desktop, trường nhập, icon báo lỗi, Hoàn tác hoặc tooltip của Bảng tính.

## 1. Diễn biến

Khung lỗi ban đầu đặt Hoàn tác cạnh vùng nhập và thông báo lỗi ở một khối bên dưới. Prototype tiếp theo thu nhỏ icon và chuyển lỗi sang tooltip, nhưng cụm icon vẫn chiếm một cột bên phải. Sau phản hồi, Khiêm duyệt prototype đặt `!` và `↶` trên viền trên, chừa viền hai bên để vùng nhập dùng trọn chiều ngang bên trong.

Giữ cách cho người dùng xem prototype và thao tác trước khi duyệt thay đổi bố cục.

## 2. Nguyên nhân

Cột dành cho thao tác bên cạnh vùng nhập làm giảm chiều rộng hữu dụng ngay cả khi icon nhỏ. Khối thông báo chiếm một hàng riêng nên làm khung cao thêm. Review bố cục cần đối chiếu kích thước thật của vùng nhập, khung sửa và hàng bảng khi trạng thái lỗi thay đổi. [Chuẩn UI và bài học từ prototype](../ui-system.md#giữ-diện-tích-nội-dung-trong-khung-sửa-ô).

## 3. Phòng ngừa và kiểm chứng

Đặt cụm thao tác trên viền trên, ở ngoài vùng gõ. Mở chi tiết lỗi qua tooltip khi hover hoặc focus `!`. Ở prototype và bản render, giữ nguyên nội dung và kích thước màn hình để so ba trạng thái: thường, có icon lỗi, tooltip đang mở. Chiều rộng vùng nhập, kích thước khung và chiều cao hàng phải giữ nguyên. Tooltip phải tránh che vùng gõ. Kiểm câu ngắn, văn bản nhiều dòng, ô sát mép màn hình và chế độ sáng/tối.

Lần sửa trước đo được trường nhập 278 px trong khung 300 px. Kích thước giữ nguyên khi ẩn cụm icon hoặc mở tooltip. Đây là số đo của bản đã kiểm, còn task sau cần đo trên bản mình giao. [Bằng chứng kiểm thử](../tasks/CHURCH-WORKBOOK.md#đặt-thao-tác-trên-viền-khung-sửa).

## 4. Việc tiếp theo

Khi task khớp dấu hiệu, đưa phép đo này vào tiêu chí duyệt prototype và kiểm thử render. Ghi số đo, trạng thái đã kiểm và mọi giới hạn ở bàn giao. Chuẩn UI đã có quy tắc tương ứng, nên retro này lưu nguồn gốc và cách tìm lại bài học.
