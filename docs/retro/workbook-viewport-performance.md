# RETRO-WORKBOOK-003 · Đo đúng thao tác và kiểm lớp vẽ ở vùng ghim

**Trạng thái** — Áp dụng. Khiêm đã duyệt ghi bài học sau PR #13.

**Dấu hiệu áp dụng** — Tối ưu hiệu năng Workbook hoặc thay bộ hiển thị, cách dựng vùng nhìn, khối đệm khi cuộn hay lớp hiển thị của hàng và cột ghim.

## 1. Diễn biến

Gói sort ưu tiên vùng đọc đã kiểm thời gian hiện vùng mới, giữ vị trí và đủ 500 hàng, rồi dùng **Xem thêm** để nối đến 525. Trong lượt nghiệm thu trên Edge với 500 hàng đã nạp, Khiêm báo bảng còn giật khi cuộn. Phép đo theo quãng cuộn cố định ghi nhận chi phí tính bố cục tăng từ 36,8 ms ở 100 hàng lên 70,0 ms ở 500 hàng, với 0 yêu cầu API trong lúc cuộn. Ở lượt 500 hàng, DOM có 45 hàng đầy đủ và 455 hàng giữ chỗ. [Bằng chứng gói sort](../tasks/CHURCH-WORKBOOK.md#datagrid--sort-ưu-tiên-vùng-đọc) · [Báo cáo điều tra](../performance/CUSTOM_DATAGRID_PERFORMANCE_AUDIT.md).

Bản Canvas 2D dùng chung giảm số hàng đệm xuống hai trong lượt đo Thuộc viên. Ở 2.000 hàng, p95 khoảng cách giữa hai khung hình giảm từ 16,7 ms xuống 8,8 ms. Ở 500 hàng, p95 gần như giữ nguyên, còn tổng thời gian tính bố cục trên quãng cuộn giảm từ 46,7 ms xuống 6,2 ms. Trước khi bàn giao, ảnh Edge cho thấy chữ trong thân bảng từng bị vẽ đè lên tiêu đề ghim. Đã sửa vùng cắt và thêm ca kiểm pixel. [Kết quả Canvas](../tasks/CHURCH-WORKBOOK.md#datagrid--canvas-2d-dùng-chung) · [PR #13](https://github.com/khiemnd777/church-cms/pull/13).

## 2. Nguyên nhân

Phép đo sort kết thúc khi vùng mới hiện hoặc khi dữ liệu đủ hàng. Phép đo đó bỏ sót nhịp khung hình khi cuộn liên tục qua dữ liệu đã nạp. Bản sort giữ một hàng HTML đệm cho mỗi vị trí ngoài vùng nhìn nên DOM và công việc tính bố cục vẫn tăng theo số hàng. Phép đo cuộn xác nhận chi phí ở trình duyệt tăng. Tỷ trọng riêng của hàng đệm so với đo chữ chưa được tách trong lượt đó.

Lỗi Canvas xuất phát từ cách chọn mốc cắt. Hàng tiêu đề tiếp tục di chuyển theo nội dung cuộn, còn từng ô `th` được ghim. Dùng biên hàng khiến Canvas vẽ vào vùng của ô tiêu đề. Bản sửa lấy biên dưới từ ô tiêu đề đang ghim. [Vùng cắt Canvas](../../web/ui/components/workbook-canvas.ts#L52) · [Ca kiểm pixel](../../scripts/browser-members.ts#L743).

## 3. Phòng ngừa và kiểm chứng

1. Tách phép đo mở bảng, cuộn trên dữ liệu có sẵn, đổi thứ tự và chỉnh sửa theo phần hành vi bị thay đổi. Khi tối ưu vùng đọc desktop, so bản trước và sau trên cùng trình duyệt, viewport, tập dữ liệu và quãng cuộn. Kiểm ở 500 hàng và thêm mốc 2.000 hàng khi đánh giá khả năng mở rộng. Ghi p95 khoảng cách khung hình, tổng thời gian tính bố cục, số hàng DOM và số yêu cầu trong lúc cuộn.
2. Khi đổi lớp vẽ hoặc ghim, xem kết quả ở giao điểm hàng và cột ghim sau cuộn dọc, cuộn ngang và đổi kích thước. Ca hồi quy phải xác nhận chữ thân bảng dừng ở biên dưới của tiêu đề đang ghim. Kiểm thêm vị trí ghim, bàn phím và lưu đúng một lần ở các điểm gọi đại diện.
3. Báo riêng hiệu năng đã đo, trợ năng đã kiểm và nghiệm thu của Khiêm. Cây trợ năng và bàn phím đã được kiểm ở PR #13. VoiceOver/NVDA chưa chạy. Giữ nguyên phạm vi bằng chứng khi dùng lại kết quả.

## 4. Việc tiếp theo

Áp dụng các phép kiểm trên khi thay đổi `WorkbookGrid`, `WorkbookRecordWindow` hoặc bộ hiển thị tương đương. Giữ quy tắc rà điểm gọi trong [RETRO-ENGINEERING-001](fix-scope-and-reuse.md). Bằng chứng thời gian và ảnh ở `output/` thuộc phiên local. Dùng biên bản trong repo để tra điều kiện đo và trạng thái nghiệm thu.
