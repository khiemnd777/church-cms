# RETRO-ENGINEERING-001 · Rà phạm vi và chọn chỗ dùng chung trước khi sửa

**Trạng thái** — Áp dụng. Khiêm duyệt ghi retro và đưa quy tắc vào chính sách kỹ thuật của Church CMS.

**Dấu hiệu áp dụng** — Mọi bản sửa lỗi hoặc thay đổi hành vi. Đặc biệt chú ý khi ca báo lỗi đi qua thành phần dùng chung, khi các module có luồng giống nhau hoặc khi sửa cùng một việc ở nhiều nơi.

## 1. Diễn biến

Điều tra DataGrid đã liệt kê các điểm gọi và các kiểu tải, sửa và lưu của Workbook. Trong DG-04, ca Thuộc viên đã nạp 500 hàng rồi lưu Điện thoại về còn 25 hàng. Gói 2 dùng một hook để xác nhận lại hàng qua API, kiểm ID và phiên bản rồi hợp nhất vào dữ liệu đang xem. Điều kiện áp dụng được viết riêng trong hai màn. Thuộc viên và Thân hữu hỗ trợ Điện thoại, Giới tính. Gia đình hỗ trợ Địa chỉ, Ghi chú. Giữ cách xác nhận quyền và phiên bản, cùng đường tải lại an toàn khi hàng chưa đủ điều kiện cập nhật tại chỗ. [Danh mục điểm gọi](../performance/CUSTOM_DATAGRID_PERFORMANCE_AUDIT.md#2-kiến-trúc-và-các-điểm-gọi) · [Hook](../../web/workbook-row-confirmation.ts#L32) · [Điều kiện hồ sơ](../../web/profile-workbook.tsx#L387) · [Điều kiện Gia đình](../../web/operational-workbook.tsx#L242).

Ba lượt đo 500 hàng của gói 2 chạy trên Thuộc viên. Firefox với API local kiểm ca Điện thoại và ca Ghi chú Gia đình. Thân hữu dùng cùng mã với Thuộc viên và chưa có ca DG-04 riêng. Khiêm phải hỏi lại để xác định chính xác bảng và trường nào được áp dụng. [Bàn giao và phép đo gói 2](../tasks/CHURCH-WORKBOOK.md#datagrid--kiểm-chứng-gói-2--dg-04).

## 2. Nguyên nhân

Báo cáo điều tra đã có danh mục các điểm gọi. Khi chuyển sang kế hoạch triển khai, tôi dùng ca tái hiện để chọn nơi sửa và chốt danh sách trường trước khi đối chiếu các luồng lưu tương tự. Kế hoạch xác định phần cần làm cho hai màn. Phần còn thiếu là quyết định và lý do cho từng luồng đã khảo sát. Review kiểm kỹ ca được chọn và các tình huống lỗi. Bước đối chiếu phạm vi tích hợp với danh mục ban đầu đã bị bỏ sót.

Hook dùng chung sở hữu bước đọc, kiểm phiên bản và hợp nhất. Hai màn vẫn tự quyết định khi nào được giữ trang bằng điều kiện theo từng trường. Các Workbook khác có luồng ghi và ràng buộc riêng. Ví dụ Cầu thay có thay đổi phạm vi xem, Lịch có hai tập dữ liệu theo thời gian và Chương trình ban sửa bản nháp cục bộ. Những khác biệt này cần được phân tích khi xác định phần nào cùng hợp đồng và phần nào thuộc nghiệp vụ. [Cầu thay](../../web/prayers.tsx#L157) · [Lịch](../../web/scheduling.tsx#L196) · [Chương trình ban](../../web/program-workbook-grid.tsx#L89).

## 3. Phòng ngừa và kiểm chứng

Áp dụng [quy tắc kỹ thuật](../team-policy.md#rà-phạm-vi-và-chọn-chỗ-dùng-chung-trước-khi-sửa) trước khi đề xuất một bản sửa. Kế hoạch phải truy được từ ca báo lỗi đến nơi sở hữu hành vi, các điểm gọi trực tiếp, gián tiếp và các luồng có mã tương tự. Với mỗi nhóm, nêu điểm sẽ dùng chung, điểm giữ logic nghiệp vụ riêng hoặc phần hoãn, kèm lý do dựa trên hợp đồng.

Khi cân nhắc dùng chung cho Workbook, cần đối chiếu cách lưu, dữ liệu trả về, tác dụng phụ, quyền, phiên bản và việc thay đổi thứ tự hay tập hàng. Từ đó chọn phần điều phối có thể dùng lại và để module cung cấp nghiệp vụ riêng. Khi review, rà diff để xác nhận cùng một quy tắc có một nơi sở hữu, các điểm gọi đã nối thực sự đi qua đó và ngoại lệ có lý do rõ. Chạy ca ban đầu, một điểm gọi tương đương khác và các trường hợp khác hợp đồng có rủi ro. Số đo của một sheet chỉ xác nhận sheet và điều kiện đã đo.

## 4. Việc tiếp theo

Áp dụng quy tắc trên khi lập kế hoạch sửa lỗi tiếp theo. Nếu xem lại DG-04 hoặc sắp xếp Workbook, trình danh mục luồng, phương án dùng chung và tiêu chí kiểm để Khiêm duyệt trước khi triển khai. Gói 2 vẫn ở trạng thái chờ nghiệm thu. [Trạng thái hiện hành](../project-state.md#điều-tra-hiệu-năng-datagrid).
