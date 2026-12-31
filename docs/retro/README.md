# Bài học triển khai Church CMS

Agent tra mục lục này trước khi lập kế hoạch hoặc bắt đầu task chỉ đọc, rồi mở các note có dấu hiệu khớp với công việc. Khi phạm vi thay đổi đáng kể, tra lại. Quy tắc bắt buộc nằm trong [AGENTS.md](../../AGENTS.md).

| Mã | Dấu hiệu áp dụng | Trạng thái | Retro note |
| --- | --- | --- | --- |
| RETRO-ENGINEERING-001 | Sửa lỗi hoặc chỉnh hành vi có điểm gọi chung, có luồng tương tự, hoặc có nguy cơ lặp bản sửa | Áp dụng | [Rà phạm vi và chọn chỗ dùng chung trước khi sửa](fix-scope-and-reuse.md) |
| RETRO-ENGINEERING-002 | Chuẩn bị push hoặc merge khi đã biết lỗi thuộc bộ CI, nhất là fixture phụ thuộc lịch | Áp dụng | [Xử lý lỗi CI đã biết trước khi push](known-ci-failure-before-push.md) |
| RETRO-WORKBOOK-001 | Khung sửa riêng ô trên desktop, chiều rộng vùng nhập, icon báo lỗi/Hoàn tác hoặc tooltip trong Bảng tính | Áp dụng | [Diện tích vùng nhập khi sửa ô](workbook-inline-editor.md) |
| RETRO-WORKBOOK-002 | Phác hoặc đổi cột, nhãn, thao tác, kết quả tìm kiếm hay bản xem trước nhập/xuất của Bảng tính | Áp dụng | [Mã nội bộ và cách gọi của Hội Thánh](workbook-columns-church-language.md) |
| RETRO-WORKBOOK-003 | Tối ưu cuộn, đổi bộ hiển thị hoặc thay lớp vẽ ở vùng ghim của Workbook | Áp dụng | [Đo đúng thao tác và kiểm lớp vẽ ở vùng ghim](workbook-viewport-performance.md) |

- **Áp dụng** — Đưa bài học vào kế hoạch và phép kiểm của task phù hợp. Khi bàn giao, nêu mã, phép kiểm và kết quả thực tế.
- **Tham khảo** — Dùng bằng chứng để điều tra hoặc cân nhắc đề xuất. Áp dụng yêu cầu và chuẩn hiện hành của repo.
- **Đã thay thế** — Giữ lịch sử và theo liên kết đến note kế nhiệm.

Khi ghi retro mới, dùng [skill retro](../../.agents/skills/retro/SKILL.md). Mỗi note có mã ổn định và nguồn kiểm được. Thêm hoặc cập nhật dòng mục lục cùng lượt ghi note.
