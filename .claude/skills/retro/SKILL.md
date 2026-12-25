---
name: retro
description: "Thực hiện retro khi Khiêm yêu cầu nhìn lại một task, thread hoặc lần sửa lỗi để rút bài học. Ghi note repo-local có bằng chứng, cách phòng tránh và tiêu chí kiểm chứng để agent áp dụng cho task sau. Tra cứu note ở task thường theo AGENTS.md."
---

# Retro

Kho note và dấu hiệu áp dụng nằm trong [mục lục retro](../../../docs/retro/README.md). Dùng yêu cầu đã chốt, lịch sử thay đổi, ảnh, kết quả kiểm tra và phản hồi có liên quan. Nếu tài liệu thiếu, ghi rõ phần chưa xác minh.

## Bốn việc

1. **Dựng lại diễn biến.** Đối chiếu yêu cầu ban đầu, quyết định đã duyệt và kết quả thực tế. Ghi chỗ lệch, các lần phải làm lại, và cách làm đáng giữ.
2. **Tìm nguyên nhân.** Chỉ ra quyết định hoặc cách làm gây lỗi và điểm kiểm tra đã bỏ sót hoặc phát hiện muộn. Gắn bằng chứng với nhận định. Đánh dấu giả thuyết nếu chưa đủ căn cứ.
3. **Chốt quy tắc phòng ngừa.** Ưu tiên lỗi lặp lại hoặc có tác động lớn. Nêu dấu hiệu để task sau nhận ra bài học, bước cần thay đổi và phép kiểm có kết quả mong đợi cụ thể.
4. **Đề xuất việc cần sửa.** Nêu nơi cần cập nhật và điều kiện làm tiếp. Sửa code hoặc đổi chuẩn theo phạm vi đã duyệt.

## Ghi và dùng lại

- Tìm note cùng bài học trước khi tạo mới. Trong phạm vi ghi đã duyệt, cập nhật note đang dùng hoặc tạo note mới trong `docs/retro/`. Gắn mã ổn định, dấu hiệu áp dụng, trạng thái, nguồn, bốn mục trên và mã note thay thế nếu có. Cập nhật mục lục trong cùng lượt.
- Dùng trạng thái **Áp dụng** khi biện pháp dựa trên bằng chứng và phù hợp với yêu cầu hoặc chuẩn hiện hành đã duyệt. Bài học còn là giả thuyết hoặc đề xuất dùng **Tham khảo**. Khi bài học được thay thế, giữ liên kết đến note kế nhiệm.
- Dẫn nguồn có thể kiểm trong repo. Chỉ lưu diễn biến và dữ kiện cần thiết. Bỏ thông tin cá nhân, bí mật, nội dung chat thô và dữ liệu thật.
- Khi bàn giao retro, dẫn note đã lưu và nêu phần nào còn cần quyết định. Với phạm vi chỉ đọc, trình bản note đề xuất trong chat để duyệt.

## Ví dụ kiểm

Nếu lỗi là nút cạnh ô Ghi chú chiếm bề ngang, note cần nêu rằng cột phụ gây mất diện tích. Task sửa khung nhập phải so kích thước vùng nhập, khung và hàng ở cùng nội dung trước và sau khi hiện icon lỗi hoặc tooltip. Task chỉnh báo cáo không liên quan chỉ cần tra mục lục. [Note mẫu](../../../docs/retro/workbook-inline-editor.md).
