# Bảng tính Church CMS

## Ảnh đại diện Thuộc viên và Thân hữu

Khiêm chốt MongoDB và duyệt triển khai local cho hồ sơ có sẵn ở hai sheet. Phạm vi kiểm thử sử dụng dữ liệu tổng hợp. [Kế hoạch đã duyệt](../project-plan.md#ảnh-đại-diện-thuộc-viên-và-thân-hữu).

- `member_avatars` lưu ảnh WebP dạng BSON Binary cùng với Hội Thánh, hồ sơ, người tải và checksum. Trong Docker local, MongoDB ghi vào volume `mongo_data` tại `/data/db`. Schema `members` chấp nhận `avatarId` tùy chọn nên hồ sơ cũ dùng ảnh dự phòng mà không cần backfill.
- Trường ảnh dùng chế độ lưu tường minh. **Lưu ảnh** tải JPEG/PNG lên `POST .../members/{id}/avatar` rồi gửi `avatarUploadId` qua PATCH hồ sơ. API dùng quyền Members, CSRF, `If-Match` và sổ thao tác chống ghi lặp hiện có. `GET .../members/{id}/avatar?v={avatarId}` kiểm quyền, Hội Thánh và tham chiếu ảnh hiện hành trước khi trả dữ liệu ảnh.

### Sao lưu và phục hồi ảnh

1. Dừng nhận yêu cầu ghi và chờ các giao dịch đang chạy xong. Dùng `mongodump --db <nguồn> --archive --gzip` lấy cùng lúc `members`, `member_avatars`, lịch sử và dữ liệu thao tác. Với production, archive cần lưu ngoài máy chủ cơ sở dữ liệu, mã hóa và giới hạn quyền đọc. Lịch và thời hạn giữ áp dụng theo chính sách vận hành production sau khi được chốt.
2. Dùng `mongorestore --archive --gzip` với ánh xạ namespace vào database đích trống, cách ly. Đối chiếu tham chiếu ảnh, Hội Thánh, hồ sơ, checksum nội dung, schema và index TTL. Sau đối chiếu, dọn ảnh tạm và thu hồi phiên mang sang từ bản sao trước khi mở ứng dụng.
3. Đăng nhập mới để kiểm ảnh Thuộc viên và Thân hữu. Ảnh từng được thay vẫn có thể tồn tại trong bản backup cũ đến hết thời hạn giữ. Kịch bản local chỉ thực hiện trên database UUID tổng hợp do lượt chạy tạo ra.

Chạy `bash scripts/browser-check.sh browser-member-avatars.ts` để kiểm tải ảnh, giao diện, cuộn 500 hàng và restore qua Firefox. Chạy `CHURCH_AVATAR_MONGO_TOOLS_CONTAINER=church-cms-local-mongo-1 bun test ./tests/integration/members.test.ts ./tests/integration/workbook.test.ts` để đối chiếu dữ liệu phục hồi và hồi quy hợp đồng.

### Chỉnh mức zoom ảnh đại diện

Khiêm duyệt **50–200%**, mặc định **100%** cho Thuộc viên và Thân hữu. Hai sheet dùng chung `AvatarField` với thanh trượt và nút **Thu nhỏ** / **Phóng to**. Đổi tệp đặt lại mức zoom. Khi bấm **Lưu ảnh**, `X-Avatar-Zoom` đi cùng tệp gốc. Máy chủ kiểm giới hạn, xử lý hướng EXIF và dùng cùng phép căn khung với canvas xem trước. Client cũ gửi ảnh không kèm header nhận cách cắt giữa ở 100%.

Firefox local kiểm **23 ca**. Ảnh Thuộc viên 200% có cùng mép ảnh và sai khác kênh màu 0/255 tại 7 điểm. Ảnh Thân hữu 50% có cùng vùng đệm và sai khác tối đa 3/255 tại 7 điểm sau tải lại, với JPEG có EXIF xoay 90°. Đã kiểm chiều cao hàng khi chỉnh, chế độ sáng và tối, và hiển thị cả hai ảnh sau restore. Tích hợp Members/Workbook đạt **30/30** với 637 assertion, gồm từ chối giá trị zoom sai. [Kết quả Firefox](../../output/member-avatar-zoom/browser-results.json) · [Log tích hợp](../../output/member-avatar-zoom/integration.log) · [Ảnh mobile 50%](../../output/member-avatar-zoom/mobile-dark.png).

Phiên nghiệm thu tại `https://localhost:3488` dùng database tổng hợp riêng, đăng nhập đúng luồng và kiểm HTTP 201 khi tải ảnh ở 50%. Chưa kiểm Safari hoặc thiết bị thật. Phiên local này dùng bộ khởi động kiểm thử riêng.

**Kết quả local.** Tích hợp Members/Workbook đạt 30/30 bài với 627 assertion. Đã kiểm từ chối sai loại, quá dung lượng, quá số điểm ảnh, ảnh hết hạn, sai người tải, sai hồ sơ, sai Hội Thánh, xung đột phiên bản và thử lại khóa chống ghi lặp. Bản restore khớp checksum và giữ validator cùng TTL index. Firefox đạt 15 kiểm tra, gồm đọc ảnh ở cả hai sheet sau restore và tự lưu ô Điện thoại. Ở 500 hàng, phép thử ghi nhận 28 URL ảnh khác nhau và giữ vị trí cuộn 23.887 px. Theo `RETRO-WORKBOOK-001`, mở khung, chọn ảnh và rời focus giữ nguyên chiều cao hàng. Theo `RETRO-WORKBOOK-002`, nhãn hiển thị là **Ảnh đại diện** trên desktop/mobile sáng và tối. [Log tích hợp](../../output/member-avatar/integration.log) · [Kết quả Firefox](../../output/member-avatar/browser-results.json) · [Ảnh desktop](../../output/member-avatar/desktop-light.png) · [Ảnh mobile sau restore](../../output/member-avatar/restored-mobile.png).

### Mở lại và chỉnh mức zoom đã lưu

Khiêm đã nghiệm thu luồng mở lại và chỉnh mức zoom đã lưu trên hai sheet ở bản local **3490** với dữ liệu tổng hợp. Phạm vi nghiệm thu là local. Chưa deploy. [Biên bản nghiệm thu](../engineering/skill-usage/records/MEMBER-AVATAR/reedit-human-review-1.json).

- `member_avatars.edit` lưu bản WebP chưa cắt dưới dạng BSON Binary, checksum và mức zoom đã lưu. Máy chủ chỉnh hướng ảnh, bỏ metadata, giới hạn cạnh dài **1.024 px** và dung lượng **256 KiB**. Tệp tải lên được dùng để chuẩn hóa trong yêu cầu hiện hành. MongoDB lưu bản đã chuẩn hóa cùng ảnh hiển thị **192 × 192 px**.
- `GET .../avatar?v={avatarId}&edit=1` trả bản dùng để chỉnh cùng `X-Avatar-Zoom` khi người dùng có quyền sửa hồ sơ hiện tại trong Hội Thánh. Luồng xem ảnh thông thường chỉ tải ảnh hiển thị. Nếu ảnh cũ thiếu bản dùng để chỉnh, API trả `204` và khung hiện **Chọn lại ảnh để chỉnh zoom**. Không cần backfill.
- Khi đổi zoom trên ảnh đang có, client gửi `{sourceAvatarId, zoom}` qua `POST .../avatar`. Máy chủ kiểm ảnh nguồn còn hiện hành, tạo ảnh hiển thị mới từ cùng bản WebP chưa cắt và nối vào luồng gắn ảnh bằng PATCH có `If-Match`. Hủy bỏ phần chỉnh đang xem và giữ ảnh đã lưu.
- Firefox đạt **34/34** kiểm tra. Cả hai sheet mở đúng **150%** sau tải lại và sau khi hủy, rồi lưu tiếp ở **100%**. Sau phục hồi, phiên mới vẫn mở ảnh ở **100%**. Tích hợp đạt **31/31** với 684 assertion, gồm từ chối truy cập sai quyền và đối chiếu checksum ảnh hiển thị, bản dùng để chỉnh cùng mức zoom sau restore. Bản nghiệm thu `https://localhost:3489` dùng database tổng hợp riêng. Safari và thiết bị thật `NOT_RUN`. [Kết quả Firefox](../../output/member-avatar-reedit/browser-results.json) · [Log tích hợp](../../output/member-avatar-reedit/integration.log) · [Ảnh mobile ở 150%](../../output/member-avatar-reedit/reopen-mobile-150.png).

### Tải JPEG/PNG đến 5 MiB qua `bun start`

`Bun.serve` nhận request tối đa **5 MiB**. Chỉ `POST .../members/{id}/avatar` gửi JPEG hoặc PNG mới được dùng hạn mức này, trên cả tuyến Owner và tài khoản Hội Thánh. Điểm khởi động giữ mức **16 KiB** cho JSON chỉnh zoom và các tuyến còn lại, kể cả khi thân request truyền theo từng phần. API ảnh tiếp tục kiểm quyền, CSRF, dung lượng, loại ảnh và số điểm ảnh.

Lượt Firefox chạy `bun start` trên Bun **1.3.1** với MongoDB tổng hợp. Đạt **40/40** kiểm tra, gồm HTTP 201 cho PNG **5.242.880 byte** ở Thuộc viên và JPEG **5.242.880 byte** ở Thân hữu. HTTP 413 được xác nhận ở **5.242.881 byte**, JSON vượt **16 KiB** và ảnh lớn gửi vào tuyến tạo hồ sơ. Lượt kiểm cũng đi qua lưu, mở lại zoom và phục hồi MongoDB. [Kết quả Firefox](../../output/member-avatar-start/browser-results.json) · [Log tích hợp](../../output/member-avatar-start/integration.log) · [PR #15](https://github.com/khiemnd777/church-cms/pull/15).

## Gói 1 · Bảng tính và hai sheet hồ sơ

Khiêm duyệt roadmap và bản phác UI qua chat, mở gói 1 và yêu cầu hoàn thiện mã trước khi test UI. Phạm vi kiểm chứng local với dữ liệu tổng hợp. [Roadmap](../project-plan.md#roadmap-bảng-tính-church-cms).

- Điểm vào là nút **Mở bảng tính** ở màn Thuộc viên của Owner và người dùng Hội Thánh có quyền đọc.
- Profile Thuộc viên truy vấn `believer`. Profile Thân hữu truy vấn `visitor`. Tìm ở header xem trước 8 kết quả mỗi sheet. Chọn hồ sơ để lọc theo mã. Khi có thêm kết quả, mở toàn bộ kết quả của sheet bằng nút riêng.
- API Members nhận cột sắp xếp trong allowlist và hướng tăng/giảm. Cursor riêng cho thứ tự đã chọn, phân trang theo khóa cột và ID. CSV/XLSX xuất đúng bộ lọc và thứ tự của sheet.
- Desktop ghim tiêu đề và tối đa 3 hàng, 3 cột đầu theo vị trí sau sắp xếp. Thay đổi bố trí giữ trong phiên mở bảng. Mobile hiển thị dọc và sửa từng dòng.
- Dòng mới yêu cầu xác nhận lưu dữ liệu cá nhân và chạy tạo hồ sơ cùng hộ qua Members. Sửa dùng phiên bản của dòng. Thay đổi trạng thái sinh hoạt, chuyển giai đoạn hiện hữu và các trường ngoài cột bảng dùng **Mở hồ sơ**.
- Profile dùng Text, danh sách chọn, Date và checkbox xác nhận khi tạo. DateTime nghiệp vụ thuộc gói 2.

## Checklist nghiệm thu gói 1

- [ ] Tìm hồ sơ từ cả hai sheet, mở đúng mã, sắp xếp và xem thêm theo đúng thứ tự.
- [ ] Tạo và sửa dòng, xem lỗi theo trường, xử lý khi dữ liệu đã đổi hoặc kết quả ghi chưa rõ.
- [ ] Desktop kéo thả và ghim khi cuộn. Mobile tại 390 px đọc dọc, mở và lưu một dòng. Kiểm light/dark và tab bàn phím.
- [ ] Nhập và xuất CSV/XLSX dùng quyền và quy trình đối soát hiện hành. Tài khoản thiếu quyền không đọc hoặc ghi được ngoài phạm vi.

## G1-r1 · Bàn giao local với dữ liệu tổng hợp

- API và định dạng file đạt 49 test, 685 assertions trên MongoDB replica set/Members, Data Exchange, ngày và CSV/XLSX. [Log](../../output/workbook/g1/integration-final.log).
- Firefox Members và Bảng tính đạt 690 kiểm tra. Firefox hồi quy nhập/xuất đạt 517 kiểm tra trước lần chỉnh bố cục cuối của bảng tính. [Members và Bảng tính](../../output/workbook/g1/browser-4/browser-results.json) · [Nhập/xuất](../../output/workbook/g1/browser-exchange/browser-results.json).
- Kiểm responsive light/dark tại 1440, 901, 900, 560 và 390 px. Tại 390 px không tràn ngang, khoảng cách giữa nhóm thao tác và ô tìm là 6 px. Hàng, cột và tiêu đề được đo giữ nguyên vị trí khi cuộn 220 px ngang và 180 px dọc. [Desktop](../../output/workbook/g1/browser-4/workbook-1440-light.png) · [Mobile sửa dòng](../../output/workbook/g1/browser-4/workbook-mobile-edit-390-light.png).
- Build, typecheck, lint, UI standard và diff check đạt. Lint giữ 10 cảnh báo ở CSS nguồn. Build có cảnh báo kích thước bundle.
- Safari, thiết bị thật, UAT và production chưa chạy. MongoDB/Redis tổng hợp đã dọn. Gói 1 chờ Khiêm nghiệm thu. Gói 2–3 chờ mở theo roadmap.


## G1-r2 · Thiết kế lại giao diện

Khiêm yêu cầu bỏ phần giải thích dư và khôi phục nhãn chữ. Sau khi xem bản phác desktop/mobile, Khiêm duyệt triển khai bản sửa trong gói 1. Quy tắc hiển thị hiện hành ghi tại [chuẩn UI bảng tính](../ui-system.md#bảng-tính-church-cms--nhãn-và-bố-cục).

- Hai tiêu đề hiển thị là **Hồ sơ thuộc viên** và **Hồ sơ thân hữu**. Tab ngắn **Thuộc viên** và **Thân hữu**.
- Desktop dùng tên cột để sắp xếp và nút chính **Thêm dòng**. Mobile dùng bút chì để sửa, nút chữ **Hủy** và **Lưu** ở cuối editor. **Nhập**, **Xuất** và **Sắp xếp** nằm trong nhóm thao tác phụ trên mobile.
- Kiểm chứng nhãn hiển thị, mật độ bảng, nút nhập/xuất, ghim và thao tác bàn phím, hồ sơ dài và chỉnh sửa trên mobile. Kết quả G1-r1 ở trên là bằng chứng lịch sử.

### Bàn giao G1-r2

- Firefox đạt 702 kiểm tra cho hồ sơ và bảng tính, gồm nhãn chữ, bàn phím, đổi cột, ghim, sửa/lưu và tên dài ở 390 px. Kiểm light/dark tại 1440, 901, 900, 560 và 390 px. [Bằng chứng](../../output/workbook/g1-r2/browser/browser-results.json) · [Ảnh desktop](../../output/workbook/g1-r2/browser/workbook-1440-light.png) · [Ảnh mobile](../../output/workbook/g1-r2/browser/workbook-mobile-edit-390-light.png).
- Cùng bản build, Firefox nhập/xuất đạt 517 kiểm tra. API và định dạng file đạt 49 test với 685 assertions trên MongoDB tạm. [Firefox nhập/xuất](../../output/workbook/g1-r2/browser-exchange/browser-results.json) · [Log test](../../output/workbook/g1-r2/integration.log).
- Build, typecheck, lint, UI standard và diff check đạt. Lint giữ 10 cảnh báo CSS có sẵn. Build có cảnh báo kích thước bundle.
- Đã dọn MongoDB/Redis tổng hợp. Safari, thiết bị thật, UAT và production chưa chạy. G1-r2 chờ Khiêm nghiệm thu.

### Bổ sung icon Nhập/Xuất

Khiêm duyệt mẫu icon kèm chữ cho cả **Thuộc viên** và **Thân hữu**. Áp dụng trong header desktop và menu **Thao tác bảng** trên mobile. **Nhập** dùng icon tải lên. **Xuất** dùng icon tải xuống.

Firefox đạt 707 kiểm tra. Có bốn ca kiểm icon và nhãn theo sheet/thiết bị, cùng một phép đo căn lề trong menu mobile. Build, lint, typecheck và UI standard đạt. Kiểm chứng local trên dữ liệu tổng hợp. [Kết quả Firefox](../../output/workbook/g1-r2-icons/final/browser-results.json) · [Desktop](../../output/workbook/g1-r2-icons/final/workbook-1440-light.png) · [Menu mobile](../../output/workbook/g1-r2-icons/final/workbook-transfer-390-light.png).

## G1-r3 · Hai sheet hồ sơ và nhập liệu linh hoạt

Khiêm duyệt bản cột và quy tắc lưu G1-r3. Công việc gói này gồm Thuộc viên, Thân hữu và các luồng hồ sơ, gia đình, ban, nhập/xuất liên quan. Gói 2 vẫn có điểm mở riêng sau nghiệm thu G1-r3.

| Sheet | Cột mặc định |
|---|---|
| Thuộc viên | Họ và tên, Giới tính, Ngày sinh, Tuổi, Điện thoại, Tình trạng tín hữu, Sinh hoạt, Khu vực, Gia đình, Ban sinh hoạt, Ban phục vụ, Tình trạng Báp-têm, Ngày Báp-têm, Nơi Báp-têm, Ngày đầu đến Hội Thánh, Ngày tin Chúa, Người giới thiệu, Người chăm sóc, Thao tác |
| Thân hữu | Họ và tên, Giới tính, Ngày sinh, Tuổi, Điện thoại, Sinh hoạt, Khu vực, Gia đình, Ban sinh hoạt, Ban phục vụ, Ngày đầu đến Hội Thánh, Người giới thiệu, Người chăm sóc, Thao tác |

- Tạo hồ sơ chỉ cần họ tên. Có thể cập nhật thông tin khi biết thêm. Các mốc ngày hợp lệ được lưu theo giá trị người nhập. Tuổi để trống khi ngày sinh ở tương lai.
- Tình trạng tín hữu có ba giá trị `not_baptized` → Chưa Báp-têm, `member` → Thuộc viên, `excommunicated` → Dứt phép thông công. Trường có thể để trống. Người dùng cập nhật tình trạng. Việc ghi Báp-têm lưu thông tin nghi lễ riêng.
- Tìm gia đình bằng tên hoặc tên thành viên. Chọn, bỏ chọn hoặc tạo gia đình trong ô của dòng. Gia đình và hồ sơ được ghi trong cùng giao dịch. Khu vực đọc từ gia đình. Có thể chọn khu vực khi tạo gia đình từ dòng.
- Hai ô ban tìm theo tên. Người có quyền quản lý tổ chức tạo ban trực tiếp trong bảng. Các ban là lựa chọn thủ công. Sửa ngày sinh không xếp hoặc đổi ban.
- Bỏ khỏi hồ sơ hiện hành vai trò trong hộ, điều kiện một đại diện, xác nhận lưu, ngày chuyển thành tín hữu, giai đoạn thân hữu và cấu hình xếp ban. Mã và thời điểm ghi tự động phục vụ liên kết và lịch sử. Báo cáo tổng quan đếm chuyển đổi từ sự kiện lịch sử.
- Mẫu CSV/XLSX dùng loại hồ sơ của sheet khi mở từ bảng tính. File chỉ cần họ tên. Đối chiếu, xem trước và nút xác nhận nhập lô giữ quyền, phiên bản, kiểm tra kết quả khi gửi lại và đối soát hồ sơ tương đồng.
- Mẫu báo cáo Hội Thánh hiện dùng giá trị Chưa Báp-têm cho chỉ tiêu cũ `preparatory_members`. Chỉ tiêu Thiếu nhi hiển thị dấu gạch và thông báo nguồn đã bỏ. Báo cáo đã phát hành giữ dữ liệu cũ.

### Nâng dữ liệu cũ

G1-r3 thay schema hiện hành. Dùng DB tổng hợp để diễn tập trước. Trước khi nâng DB local cũ cần dừng tiến trình ghi, giữ bản sao dữ liệu và dùng tùy chọn `bun run db:init --upgrade-workbook-profiles` theo [runbook](../engineering/P1.1-local-runbook.md#g1-r3--nâng-hồ-sơ-bảng-tính). Bước nâng giữ liên kết gia đình, danh sách ban, mã và lịch sử. Giá trị cũ `preparatory` và `child` chỉ chuyển sang Chưa Báp-têm khi tình trạng Báp-têm đã ghi rõ là chưa Báp-têm. Các trường hợp còn lại để trống để người quản lý điền. Giữ kết quả `member`. Bước nâng được thiết kế để chạy lại sau gián đoạn. Quyền nâng dữ liệu đang sử dụng và phát hành xác nhận riêng.

### Bàn giao G1-r3

- Hồi quy mã hiện hành đạt 506 bài, 0 lỗi, 1 bài TTL và backup/restore tệp đề xuất chi thuộc P7.2 được bỏ qua theo điều kiện kiểm thử. Có bài diễn tập nâng hồ sơ cũ, kiểm phiên bản, quyền giữa các Hội Thánh và nhập file chỉ có họ tên. [Log hồi quy](../../output/workbook/g1-r3/regression.log).
- Firefox đạt 710 kiểm tra. Đã kiểm thêm gia đình, cả hai loại ban, lưu thiếu dữ liệu, nhập vào đúng sheet và cột đầy đủ trên mobile. Giao diện kiểm light/dark ở 1440, 901, 900, 560 và 390 px. [Kết quả Firefox](../../output/workbook/g1-r3/verified/browser-results.json) · [Desktop](../../output/workbook/g1-r3/verified/workbook-1440-light.png) · [Mobile](../../output/workbook/g1-r3/verified/workbook-mobile-edit-390-light.png).
- Typecheck, lint, build, chuẩn UI và diff check đạt. Lint còn 10 cảnh báo CSS nguồn. Build còn cảnh báo kích thước bundle.
- Kiểm chứng local với dữ liệu tổng hợp. Thiết bị thật, Safari, dữ liệu đang sử dụng và production chưa kiểm chứng.

### Nghiệm thu G1-r3

Khiêm xác nhận nghiệm thu G1-r3 và mở G2 để chốt bản xem trước bốn sheet Chăm sóc, Lễ nghi, Hôn phối và Tang lễ. Quyền triển khai G2 theo kế hoạch được duyệt sau bản xem trước. [Biên bản nghiệm thu](../engineering/skill-usage/records/CHURCH-WORKBOOK/human-review-2.json).

## G2 — Chăm sóc, Lễ nghi, Hôn phối và Tang lễ

Khiêm duyệt bản cột và luồng thao tác G2. Bảng tính mở từ màn Thuộc viên. Thanh tìm kiếm ở đầu trang tra cứu sáu sheet theo quyền. Chăm sóc hiển thị bốn bảng theo từng mục. Khi đổi mục, nội dung dùng toàn bộ chiều rộng vùng bảng.

| Sheet hoặc mục | Cột mặc định |
|---|---|
| Chăm sóc · Ca thăm viếng | Người hoặc gia đình, Nhu cầu, Nội dung chăm sóc, Mức ưu tiên, Ngày giờ hẹn, Người phụ trách, Tình trạng, Thao tác |
| Chăm sóc · Lần thăm | Ca thăm viếng, Người hoặc gia đình, Ngày thăm, Người đi thăm, Kết quả, Ghi chú, Thao tác |
| Chăm sóc · Nhu cầu | Người hoặc gia đình, Nhu cầu, Ngày phát sinh, Ghi chú, Tình trạng, Thao tác |
| Chăm sóc · Gợi ý | Người hoặc gia đình, Lý do gợi ý, Nguồn gợi ý, Tình trạng, Ca thăm viếng, Thao tác |
| Lễ nghi | Loại lễ, Ngày lễ, Tình trạng buổi lễ, Người được Báp-têm, Trẻ được dâng, Cha, Mẹ, Người giám hộ, Người cử hành, Địa điểm, Số người dự Tiệc Thánh, Ghi chú, Thao tác |
| Hôn phối | Chú rể, Cô dâu, Ngày thành hôn, Người cử hành, Nơi cử hành, Thông báo lễ thành hôn, Tình trạng buổi lễ, Ghi chú, Thao tác |
| Tang lễ | Người qua đời, Ngày qua đời, Tuổi khi qua đời, Ngày an táng, Nơi an táng, Tình trạng buổi lễ, Ghi chú, Thao tác |

- Desktop dùng cùng bảng với hồ sơ để sắp xếp, kéo cột, ghim hàng/cột và nhập theo dòng. Mobile trình bày đủ trường theo chiều dọc và mở sửa từ biểu tượng bút.
- Ca có thể lấy một người chưa có gia đình. Có thể có nhiều ca cùng người hoặc gia đình. Có thể hoàn tất ca khi chưa có lần thăm và tiếp tục bổ sung sau. Ngày hẹn có thể lưu riêng ngày hoặc kèm giờ địa phương Việt Nam. Gợi ý dùng nguồn Chăm sóc hiện có. Người dùng có thể tạo ca, gắn với ca đã có hoặc bỏ qua. Gợi ý hỗ trợ xuất file.
- Lễ nghi gồm Báp-têm, Dâng con và Tiệc Thánh. Báp-têm đã cử hành và có liên kết cập nhật thông tin Báp-têm trong cùng giao dịch với dòng lễ. Tình trạng tín hữu do người dùng cập nhật. Dòng Hôn phối lưu được với một tên và nhiều thông báo. Tang lễ lưu được với tên người qua đời. Việc ghi Tang lễ để nguyên tình trạng sinh hoạt hồ sơ.
- CSV/XLSX có mẫu theo bảng và bản xem trước. Khi nhiều người hoặc ca trùng tên, người dùng chọn ở bản xem trước. Chức năng nhập thêm dòng. Mỗi dòng có khóa gửi lại theo file, sheet và vị trí trong file. Xuất theo bộ lọc và thứ tự hiện hành, tối đa 1.000 dòng mỗi file.
- Phiên bản dữ liệu, quyền Hội Thánh và lịch sử thay đổi nằm trong các phân hệ nghiệp vụ hiện có. Thao tác nhập và xuất cần quyền tương ứng. Tải mẫu và nhập đều kiểm tra quyền quản lý của bảng.

### Bàn giao G2

- Hồi quy thực tế đạt 511 bài, 0 lỗi. Một bài TTL và backup/restore tệp đề xuất chi P7.2 được bỏ qua theo điều kiện kiểm thử. Đã kiểm quyền theo Hội Thánh, trùng tên khi nhập, gửi lại sau gián đoạn, và nâng dữ liệu trên database tổng hợp. [Hồi quy](../../output/workbook/g2/regression-final.log) · [Kiểm tra dữ liệu cũ và giấy chứng nhận](../../output/workbook/g2/workbook-certificate-final.log).
- Firefox đạt 730 kiểm tra Bảng tính và hồ sơ, 448 kiểm tra Thăm viếng và 888 kiểm tra Lễ nghi. Bảng tính đã kiểm light/dark ở 1440, 901, 900, 560 và 390 px, sửa dòng Hôn phối và giữ thiết lập khi chuyển sheet. [Bảng tính](../../output/workbook/g2/verified/browser-results.json) · [Thăm viếng](../../output/workbook/g2/browser-visitation.log) · [Lễ nghi](../../output/workbook/g2/browser-rites.log).
- Typecheck, lint, chuẩn UI, build ứng dụng, build chuẩn UI và diff check đạt. Lint còn 10 cảnh báo CSS có sẵn. Build ứng dụng báo kích thước bundle.
- Phạm vi đối soát là bản local và dữ liệu tổng hợp. Thiết bị thật, Safari, dữ liệu đang sử dụng và production chưa kiểm chứng. Khi bàn giao, G2 được trình Khiêm nghiệm thu trước khi mở G3.

### Nghiệm thu G2

Khiêm xác nhận “Nghiệm thu G2, mở G3.” Phạm vi nghiệm thu là bốn sheet trên môi trường local với dữ liệu tổng hợp. G3 mở để chốt bản xem trước sheet Users. [Biên bản nghiệm thu](../engineering/skill-usage/records/CHURCH-WORKBOOK/human-review-3.json).

## G3 · Users

Khiêm duyệt G3-plan-r1. Owner mở **Tài khoản → Mở bảng tính** hoặc chọn tab **Users** trong Bảng tính. Tìm kiếm chung tra họ tên và email trong Hội Thánh đang chọn. Chính sách của Accounts quyết định quyền xem và thay đổi tài khoản. Khi Hội Thánh tạm ngưng, Owner vẫn vào được Users để quản trị tài khoản.

| Cột | Nguồn hoặc thao tác |
|---|---|
| Họ tên | Tên tài khoản. Nhập tại dòng mới. |
| Email | Email đăng nhập. Nhập tại dòng mới. |
| Vai trò | Mục sư, Thư ký Ban Chấp sự, Thủ quỹ, Trưởng ban hoặc Tín hữu. |
| Phạm vi | Toàn Hội Thánh, Ban/Khu vực được giao hoặc Của mình, theo vai trò. |
| Ban/Khu vực được giao | Tìm và chọn nhiều cho Trưởng ban. |
| Trạng thái | Hoạt động hoặc Đã khóa, qua xác nhận quản trị. |
| Hồ sơ liên kết | Tên hồ sơ đang liên kết. Gắn, đổi hoặc gỡ trong luồng Owner hiện hành. |
| Thao tác | Sửa quyền, khóa/mở, liên kết và cấp lại mật khẩu tạm. |

Desktop dùng chung bảng sắp xếp, kéo, ghim và thêm dòng. Mobile hiển thị trường theo chiều dọc và mở sửa bằng biểu tượng bút. Đổi vai trò, khóa, mở, liên kết và cấp lại mật khẩu đi qua các hợp đồng hiện có của Identity. Sắp xếp và tìm kiếm giữ phạm vi Hội Thánh ở nguồn.

CSV/XLSX có mẫu **Họ tên, Email, Vai trò, Ban/Khu vực được giao**. Giá trị vai trò đọc được theo nhãn hoặc key. Tên ban/khu vực nhập nhiều dòng trong một ô. Email trùng được thông báo tại bản xem trước. Khi tên đơn vị có nhiều kết quả, Owner chọn kết quả trước khi xác nhận tạo. Gửi lại cùng file, dòng và dữ liệu đã xác nhận trong thời hạn đối soát dùng cùng khóa thao tác.

File xuất chứa bảy cột dữ liệu theo bộ lọc và thứ tự hiện tại. Mật khẩu tạm chỉ có ở phản hồi đầu sau lần tạo hoặc cấp lại đã xác định thành công. Trong bảng, thông tin đăng nhập nằm trong hộp thoại tạm. File, biên nhận và nhật ký dùng dữ liệu quản trị không kèm thông tin bí mật. Các thao tác tài khoản giữ kiểm tra phiên, xác nhận, đồng thời và quyền theo luồng Accounts hiện hành.

### Bàn giao G3

- Hồi quy local trên MongoDB replica set, Redis và HTTPS tổng hợp đạt 514 bài, 0 lỗi. Một bài TTL và backup/restore tệp đề xuất chi P7.2 bỏ qua theo điều kiện. Lượt Bảng tính cuối đạt 8 bài, gồm xem trước XLSX, quyền Owner, phân cách Hội Thánh, hồ sơ liên kết và đối soát khi mất phản hồi. [Hồi quy](../../output/workbook/g3/regression.log) · [Bảng tính](../../output/workbook/g3/workbook-final.log).
- Firefox đạt 756 kiểm tra Bảng tính và hồ sơ, 499 kiểm tra màn Tài khoản. Đã kiểm quyền hiện tab, thêm tài khoản tại bảng, sửa quyền và khóa trên mobile, thao tác gửi lại sau khi commit mất phản hồi, xuất CSV và responsive light/dark ở 1440, 901, 900, 560 và 390 px. [Bằng chứng Bảng tính](../../output/workbook/g3/verified/browser-results.json) · [Bằng chứng Tài khoản](../../output/workbook/g3/accounts/browser-results.json).
- Typecheck, lint, chuẩn UI, build ứng dụng, build chuẩn UI và diff check đạt. Lint còn 10 cảnh báo CSS có sẵn. Build báo kích thước bundle. Tính năng dùng schema tài khoản hiện hành.
- Phạm vi đối soát là local với dữ liệu tổng hợp. Thiết bị thật, Safari, UAT và production chưa kiểm chứng. Khi bàn giao, G3 được trình Khiêm nghiệm thu để chốt Bảng tính.

### Nghiệm thu G3 và chốt Bảng tính

Khiêm xác nhận “Nghiệm thu G3.” G3 · Users và toàn bộ roadmap Bảng tính đã chốt ở phạm vi local với dữ liệu tổng hợp. Bảy sheet gồm Thuộc viên, Thân hữu, Chăm sóc, Lễ nghi, Hôn phối, Tang lễ và Users. Phát hành được quyết định riêng. [Biên bản nghiệm thu G3](../engineering/skill-usage/records/CHURCH-WORKBOOK/human-review-4.json).

## Chữ dài trong ô

Khiêm duyệt điều chỉnh hiển thị cho cả bảy sheet. Giá trị trong ô khi xem nằm trên một dòng. Bộ hiển thị đo theo độ rộng thật của ô và dành chỗ cho đúng ba dấu chấm `...`. Cụm có nhiều từ dừng ở cuối từ trọn vẹn cuối cùng còn vừa. Chuỗi liền có thể cắt ở ranh giới ký tự hiển thị, kể cả chữ tiếng Việt có dấu. Nếu từ đầu tiên chưa vừa, ô chỉ hiện dấu `...`.

Khi sửa, trình nhập lấy nguyên giá trị và tự xuống dòng. Dữ liệu dạng tên, email, điện thoại vẫn có giá trị một dòng. Trường ghi chú giữ ngắt dòng do người dùng nhập. Văn bản rất dài cuộn trong khung nhập. Thông báo lễ thành hôn hiển thị gọn theo ô desktop và giữ từng thông báo có nhãn trong danh sách mobile.

Kiểm chứng local với dữ liệu tổng hợp. Kiểm thử tập trung đạt 11 bài, 0 lỗi. Firefox đạt 766 kiểm tra, gồm hai ngưỡng độ rộng trước và sau chữ “thứ”, cắt chuỗi liền, giữ chiều cao hàng, đọc toàn văn trên desktop và mobile, và lưu lại toàn văn. Typecheck, lint, chuẩn UI, build và diff check đạt. [Kiểm thử tập trung](../../output/workbook/cell-text/focused.log) · [Firefox](../../output/workbook/cell-text/verified/browser-results.json).

### Nghiệm thu chữ dài trong ô

Khiêm xác nhận nghiệm thu bản sửa hiển thị và nhập chữ dài trên cả bảy sheet trong phạm vi local với dữ liệu tổng hợp. [Biên bản nghiệm thu](../engineering/skill-usage/records/CHURCH-WORKBOOK/human-review-5.json).

## Sửa riêng ô trên desktop

Khiêm duyệt tách thao tác chọn ô và sửa ô. Bấm một lần hoặc dùng phím mũi tên để chọn ô. Nhấp đúp hoặc nhấn `Enter` trên ô đang chọn để mở khung sửa. Với ô văn bản của dòng có sẵn, khung sửa neo vào ô, hiển thị toàn văn tự xuống dòng và giữ chiều cao của hàng. Khi đang nhập, `Enter` hoặc **Lưu ô** ghi giá trị của ô, `Alt+Enter` thêm ngắt dòng cho trường nhiều dòng, `Esc` hoặc **Hủy** bỏ thay đổi và trả focus về ô. Mobile dùng nút bút để sửa theo dòng.

Khi lưu, trình sửa dùng phiên bản đã đọc lúc mở ô. Nếu có phiên khác vừa cập nhật, máy chủ từ chối yêu cầu cũ và trình sửa giữ nội dung đang nhập. Thử nghiệm với **Chăm sóc → Lần thăm → Ghi chú** xác nhận ngắt dòng được lưu, kết quả thăm và ca liên kết giữ nguyên, và yêu cầu cũ nhận HTTP 412.

Đã kiểm chứng local với dữ liệu tổng hợp. 11 bài tập trung và 777 kiểm tra Firefox đạt. Typecheck, lint, chuẩn UI, build và diff check đạt. Lint ghi 10 cảnh báo CSS có sẵn và build cảnh báo kích thước bundle. Bản sửa chờ Khiêm nghiệm thu. [Kiểm thử tập trung](../../output/workbook/inline-cell/focused.log) · [Firefox](../../output/workbook/inline-cell/verified/browser-results.json) · [Ảnh chế độ sáng](../../output/workbook/inline-cell/verified/workbook-inline-cell-note.png) · [Ảnh chế độ tối](../../output/workbook/inline-cell/verified/workbook-inline-cell-note-dark.png).

### Tự lưu khi rời ô và hoàn tác khi có lỗi

Khiêm duyệt tự lưu ô văn bản trên desktop khi người dùng rời khung sửa. Giá trị đã đổi dùng cùng quy tắc kiểm tra và cùng luồng lưu với **Lưu ô**. Giá trị chưa đổi đóng khung sửa mà không gọi lệnh ghi. Điều hướng bên trong khung sửa giữ bản nháp. `Enter` lưu, `Alt+Enter` nhập ngắt dòng ở trường nhiều dòng và `Esc` hủy lần sửa đang mở.

Khi phát hiện lỗi kiểm tra hoặc máy chủ xác nhận từ chối ghi, khung sửa đóng. Ô hiển thị bản nháp, viền đỏ và nút **Hoàn tác**. Khi mở lại, khung sửa giữ bản nháp, viền đỏ và lỗi của ô. Hoàn tác ở cả hai vị trí đọc lại giá trị đã lưu mới nhất. Nếu chưa xác định được kết quả ghi, bảng giữ yêu cầu đối soát hiện hành.

Kiểm chứng local với dữ liệu tổng hợp đạt 11 bài tập trung và 784 kiểm tra Firefox. Đã kiểm tự lưu một lần khi rời ô, bỏ qua giá trị chưa đổi, giữ nháp khi đổi sheet, sửa lại ô lỗi và Hoàn tác ở cả hai vị trí. Với xung đột phiên bản, máy chủ từ chối yêu cầu cũ và Hoàn tác đọc lại giá trị mới nhất. Typecheck, lint, chuẩn UI, build và diff check đạt. Bản sửa chờ Khiêm nghiệm thu. [Kiểm thử tập trung](../../output/workbook/cell-autosave/focused.log) · [Firefox](../../output/workbook/cell-autosave/verified/browser-results.json) · [Ô sau lỗi](../../output/workbook/cell-autosave/verified/workbook-cell-error-view.png) · [Mở lại ô lỗi](../../output/workbook/cell-autosave/verified/workbook-cell-error-edit.png).

### Thu gọn thao tác ô

Khiêm duyệt bỏ nút **Lưu ô** và hàng nút dưới khung sửa. Rời ô bằng chuột hoặc bàn phím dùng cùng luồng kiểm tra và tự lưu. `Enter` đưa focus về ô trong bảng để kích hoạt luồng này. `Alt+Enter` vẫn chèn ngắt dòng trong trường nhiều dòng. Ô lỗi hiển thị icon **Hoàn tác** sát mép phải trong cả ô hiển thị lẫn khung sửa. Icon có tooltip và dùng được bằng bàn phím.

Bản thu gọn đã qua 11 bài kiểm thử tập trung và 788 kiểm tra Firefox với dữ liệu tổng hợp. Firefox kiểm vị trí và kích thước icon ở cả hai trạng thái, tự lưu qua `Enter` hoặc bấm sang ô khác, và Hoàn tác giá trị bị từ chối do xung đột. Typecheck, lint, chuẩn UI, build và diff check đạt. Bản sửa chờ Khiêm nghiệm thu. [Kiểm thử tập trung](../../output/workbook/cell-autosave-compact/focused.log) · [Firefox](../../output/workbook/cell-autosave-compact/verified/browser-results.json) · [Ô lỗi](../../output/workbook/cell-autosave-compact/verified/workbook-cell-error-view.png) · [Khung sửa](../../output/workbook/cell-autosave-compact/verified/workbook-cell-error-edit.png).

### Đặt thao tác trên viền khung sửa

Khiêm duyệt prototype có cụm `!` và `↶` nằm trên viền trên, chừa viền hai bên. Khung sửa dùng toàn bộ chiều ngang bên trong cho trường nhập. Tooltip lỗi mở khi hover hoặc focus dấu `!` và nằm ngoài khung. Bấm `Esc` khi tooltip đang mở đóng tooltip trước. Luồng rời ô kiểm tra rồi tự lưu và luồng Hoàn tác dùng hợp đồng hiện hành. [Chuẩn UI](../ui-system.md#giữ-diện-tích-nội-dung-trong-khung-sửa-ô).

Đã kiểm 11 bài tập trung và 791 kiểm tra Firefox với dữ liệu tổng hợp. Ở khung rộng 300 px, trường Ghi chú mẫu rộng 278 px và cao một dòng. Ẩn cụm icon hoặc mở tooltip giữ nguyên kích thước trường nhập, khung sửa và hàng. Đã kiểm tooltip sát mép ở 901 px, bàn phím, lưu một lần khi rời ô và Hoàn tác sau xung đột phiên bản. Typecheck, lint, chuẩn UI, build và diff check đạt. Bản sửa chờ Khiêm nghiệm thu. [Báo cáo Firefox](../../output/workbook/cell-editor-rim/verified/browser-results.json) · [Ảnh cận cảnh](../../output/workbook/cell-editor-rim/verified/workbook-cell-rim-detail.png) · [Ảnh tối 901 px](../../output/workbook/cell-editor-rim/verified/workbook-cell-error-edit-dark.png).

### Ghim cột thao tác và sửa riêng DateTime, danh sách tìm chọn

Khiêm duyệt đưa cột thao tác lên đầu mọi lưới dùng chung trên desktop. Cột luôn ghim bên trái, ô tiêu đề để trống trên giao diện và có nhãn cho trình đọc màn hình. Cấu hình ghim tính riêng số cột dữ liệu ở bên phải cột thao tác.

Mở DateTime hoặc danh sách tìm chọn bằng `Enter` hay nhấp đúp dùng khung sửa của đúng ô. Chuyển từ ngày sang giờ hoặc chọn một kết quả vẫn ở trong khung. Giá trị hợp lệ và đã đổi tự lưu một lần khi rời khung. Các nút cấp dòng giữ nguyên trong lúc sửa ô. Khi phát sinh xung đột phiên bản, danh sách tìm chọn giữ lựa chọn đang sửa và `↶` đọc lại giá trị mới nhất.

Đã kiểm 11 bài tập trung và 803 kiểm tra Firefox với dữ liệu tổng hợp. Đã đo cuộn ngang với 0 hoặc 1 cột dữ liệu ghim, kiểm điều hướng bàn phím, tên gia đình kèm khu vực, tự lưu DateTime, lựa chọn người phụ trách và Hoàn tác khi xung đột. Typecheck, lint, chuẩn UI, build và diff check đạt. Bản sửa chờ Khiêm nghiệm thu. [Báo cáo Firefox](../../output/workbook/frozen-actions-inline-fields/verified/browser-results.json) · [Cột thao tác đã ghim](../../output/workbook/frozen-actions-inline-fields/verified/workbook-actions-frozen.png) · [DateTime](../../output/workbook/frozen-actions-inline-fields/verified/workbook-inline-datetime.png) · [Danh sách tìm chọn](../../output/workbook/frozen-actions-inline-fields/verified/workbook-inline-custom-ddl.png).

## G4 · Gia đình

Khiêm duyệt bản phác năm sheet và mở triển khai G4 trước. Phạm vi nghiệm thu lần này là **Gia đình** trên local với dữ liệu tổng hợp. Sau bàn giao, chờ Khiêm nghiệm thu và cho phép mở G5.

- Nút **Mở bảng tính** ở màn Gia đình mở thẳng tab **Gia đình**. Ô tìm chung tìm theo tên gia đình hoặc tên thành viên và mở đúng dòng. Bảng có sáu cột dữ liệu **Tên gia đình**, **Khu vực**, **Thành viên**, **Sinh hoạt từ năm**, **Địa chỉ** và **Ghi chú**. Cột thao tác ghim bên trái và có lệnh **Mở gia đình**.
- Thành viên hiển thị tối đa sáu tên và dấu `…` khi còn người. Mở gia đình để xem đầy đủ. Sửa ô trên desktop, sửa dòng trên mobile. Ô Khu vực dùng danh sách tìm chọn. Ghi chú giữ ngắt dòng. Sửa ô hợp lệ dùng đúng phiên bản và chỉ ghi trường vừa đổi. Hoàn tác khi bị từ chối đọc lại giá trị đã lưu.
- `/api/v1/(owner/)?churches/:churchId/workbook/families` dùng quyền `families:read/manage` của Families. Nhập và xuất áp dụng thêm `data:import/export` tương ứng. Danh sách và bản xem trước áp dụng quyền tại máy chủ. Dữ liệu được sắp xếp và phân trang tại MongoDB. Các lệnh thêm/sửa dùng giao dịch và lịch sử Families hiện có.
- CSV/XLSX dùng cùng luồng tệp của Bảng tính. Tệp mẫu có năm cột có thể nhập. Xem trước kiểm năm sinh hoạt và đối chiếu tên khu vực. Xác nhận chỉ thêm gia đình. Gửi lại cùng tệp và dòng dùng cùng khóa thao tác. Tệp xuất có sáu cột hiển thị theo bộ lọc và thứ tự đang dùng.
- Áp dụng [RETRO-WORKBOOK-001](../retro/workbook-inline-editor.md) để đo ô Ghi chú trước/sau xung đột và với tooltip. Áp dụng [RETRO-WORKBOOK-002](../retro/workbook-columns-church-language.md) để rà cột, tên dòng, kết quả tìm, nút mở gia đình và tệp xuất.

### Bằng chứng G4

- Kiểm thử Bảng tính đạt 10 bài với 161 assertions. Đã kiểm hai Hội Thánh, quyền Thư ký Ban Chấp sự và Thủ quỹ, sắp xếp qua nhiều trang, xung đột phiên bản, lịch sử Families và nhập lại CSV/XLSX. [Kết quả API](../../output/workbook/g4/integration.log)
- Hồi quy 42 tệp kiểm thử được Git theo dõi đạt 519 bài, 0 lỗi, 1 bài TTL và backup/restore ảnh chứng từ P7.2 bỏ qua theo điều kiện. Phép kiểm HTTPS đạt với CA tạm riêng, do chứng chỉ local cũ hết hạn. [Hồi quy](../../output/workbook/g4/regression.log)
- Firefox đạt 821 kiểm tra trên bundle local, trong đó có các luồng hiện có của cả bảy sheet. G4 đã kiểm thêm dòng, ô tìm chọn Khu vực, tìm chung, mở gia đình, sửa trên mobile, nhập và tải tệp. Lưới desktop, danh sách mobile và CSV dùng tên/nhãn hiển thị theo `RETRO-WORKBOOK-002`. [Báo cáo Firefox](../../output/workbook/g4/browser/browser-results.json) · [Desktop](../../output/workbook/g4/browser/g4-family-desktop-light.png) · [Mobile](../../output/workbook/g4/browser/g4-family-mobile-dark.png)
- Theo `RETRO-WORKBOOK-001`, ở 1440 px, vùng nhập Ghi chú đo được 276 × 37 px và hàng cao 49 px. Ba trạng thái thường, có lỗi và mở tooltip giữ các số đo. Hoàn tác đọc lại bản đã lưu từ phiên khác. [Ô Ghi chú khi có xung đột](../../output/workbook/g4/browser/g4-family-cell-error.png)
- Build ứng dụng và mẫu UI, typecheck, lint, `ui:check` và `git diff --check` đạt. Build chạy bằng Bun vì Node đi kèm ứng dụng desktop không nạp được Rollup native. Lint ghi 10 cảnh báo CSS có sẵn. Kiểm chứng dùng dữ liệu tổng hợp và Firefox giả lập kích thước mobile. Thiết bị thật, Safari, UAT và production chưa kiểm chứng.

### Nghiệm thu G4

Khiêm nghiệm thu G4 và cho triển khai G5 · Lịch giảng và sinh hoạt, Chương trình ban. Yêu cầu tiếp tục dùng Bảng tính hiện có, giữ mã trong dữ liệu nội bộ và dùng cách gọi của Hội Thánh. G6 chờ nghiệm thu G5. [Biên bản nghiệm thu G4](../engineering/skill-usage/records/CHURCH-WORKBOOK/human-review-6.json).

## G5 · Lịch giảng và sinh hoạt, Chương trình ban

Hai sheet dùng chung tìm kiếm, tab cuối trang, cột thao tác ghim với tiêu đề trống, sắp xếp, kéo đổi cột và bố cục theo dòng trên mobile. Tìm kiếm, danh sách và tệp dùng quyền của Hội Thánh và ban hiện hành. Cột hiển thị và tệp dùng tên, nhãn và ngày giờ. Khóa nội bộ phục vụ liên kết, kiểm tra phiên bản và lưu lịch sử.

- **Lịch giảng và sinh hoạt** có **Sáu Chúa nhật** và **Lịch tuần**. Một dòng là một buổi. Các cột gồm **Buổi**, **Bắt đầu**, **Kết thúc**, **Người giảng**, **Chủ đề**, **Tình trạng**, **Kinh Thánh**, **Người hướng dẫn**, **Ban hát**, **Địa điểm** và **Dự kiến Tiệc Thánh**. Bộ lọc Ban chọn các buổi của ban. Sửa buổi qua bản xem trước. Sửa chuỗi lặp chọn **Chỉ buổi này** hoặc **Từ buổi này trở đi**. File CSV/XLSX nhập thành buổi một lần ở **Bản nháp**. Người dùng phân công sau khi nhập. Tệp có thể mang tên Ban để nhập buổi cho đúng ban. Tệp xuất lấy các buổi theo bộ lọc đang xem.
- **Chương trình ban** chọn ban và buổi đã xếp lịch. Một dòng là một tiết mục với **Thứ tự**, **Tiết mục**, **Người phụ trách** và **Nội dung**. Nhập tệp và sửa ô cập nhật bản nháp đang soạn. **Lưu nháp** ghi thay đổi qua bản xem trước. **Chốt chương trình** tạo bản chốt theo quyền và nguồn lịch hiện hành. File xuất dùng bản nháp đã lưu hoặc bản chốt đang chọn.

### Bàn giao G5

- Hồi quy local dùng 42 tệp theo dõi trong Git đạt 521 bài, 0 lỗi. Một bài TTL và backup/restore ảnh chứng từ P7.2 bỏ qua theo điều kiện. Lượt API cuối đạt 45 bài, gồm lọc và sắp xếp lịch, phạm vi được xem, nhập CSV/XLSX, gửi lại cùng dòng và xuất đúng bản chương trình. [Hồi quy](../../output/workbook/g5/regression.log) · [Kiểm thử API](../../output/workbook/g5/integration.log)
- Playwright đạt 579 kiểm tra Lịch, 383 kiểm tra Chương trình và 821 kiểm tra Bảng tính hiện có. Đã kiểm tìm trong các sheet, sửa chuỗi từ buổi đã chọn, nhập buổi nháp, sửa tiết mục trên desktop và mobile, lưu nháp, chốt và mở bản chỉ xem. [Lịch](../../output/workbook/g5/lich/browser-results.json) · [Chương trình](../../output/workbook/g5/chuong-trinh/browser-results.json) · [Bảng tính](../../output/workbook/g5/hoi-quy/browser-results.json)
- `RETRO-WORKBOOK-001` kiểm ô Tiết mục với khung 298 × 59 px, vùng nhập 276 × 37 px và hàng 50,5 px. Số đo giữ nguyên khi hiện lỗi và mở tooltip. `RETRO-WORKBOOK-002` kiểm đúng danh sách cột desktop, nhãn dòng mobile và tiêu đề CSV/XLSX. [Ô khi báo lỗi](../../output/workbook/g5/chuong-trinh/g5-program-cell-error.png) · [Lịch trên mobile](../../output/workbook/g5/lich/g5-schedule-mobile-card-dark.png) · [Chương trình trên mobile](../../output/workbook/g5/chuong-trinh/g5-program-mobile-card-dark.png)
- Typecheck, lint, chuẩn UI, hai bản build và diff check đạt. Lint ghi 10 cảnh báo CSS có sẵn. Build báo kích thước bundle và chú thích từ Zod. Dữ liệu dùng để kiểm chứng là dữ liệu tổng hợp, mobile giả lập kích thước. Safari, thiết bị thật, UAT và production chưa kiểm chứng.
- Khi bàn giao, G5 chờ Khiêm nghiệm thu trước khi mở G6.

### Thanh đầu dùng chung và nút Thêm dòng

Khiêm duyệt đưa **+ Thêm dòng** lên thanh đầu của Bảng tính trước khi mở G6. Thanh đầu ở ngoài vùng cuộn. Desktop đặt nút cạnh các thao tác của bảng. Mobile đặt nút dưới ô tìm kiếm và dùng **⋯** cho Nhập, Xuất và Sắp xếp.

`WorkbookHeader` sở hữu vị trí, nhãn và kiểu nút. Sheet truyền thao tác cùng điều kiện quyền và trạng thái. Lịch mở hộp **Tạo lịch**. Các sheet dùng dòng nháp đưa con trỏ đến trường đầu tiên. Với **Chương trình ban**, bấm nút mở ngay dòng tiết mục mới. **Hủy** bỏ dòng đang nhập. **Lưu** ở dòng thêm tiết mục vào bản đang soạn. **Lưu nháp** ghi chương trình qua luồng hiện hành.

- Playwright đạt **825** kiểm tra Bảng tính, **587** kiểm tra Lịch và **396** kiểm tra Chương trình. Đã kiểm vị trí và số lượng nút khi cuộn, mở dòng mới trên desktop và mobile với bảng 30 tiết mục đang sắp xếp theo tên, hủy dòng mới, lưu vào bản nháp và ẩn nút khi xem bản chốt. [Bảng tính](../../output/workbook/g5-add/hoi-quy/browser-results.json) · [Lịch](../../output/workbook/g5-add/lich/browser-results.json) · [Chương trình](../../output/workbook/g5-add/chuong-trinh/browser-results.json)
- `RETRO-WORKBOOK-002` dùng nhãn **Thêm dòng** và kiểm đúng các cột đã duyệt. Phép đo `RETRO-WORKBOOK-001` xác nhận khung sửa, vùng nhập và hàng giữ nguyên kích thước khi báo lỗi và mở tooltip. [Desktop sau khi cuộn](../../output/workbook/g5-add/chuong-trinh/add-program-desktop.png) · [Mobile sau khi cuộn](../../output/workbook/g5-add/chuong-trinh/add-program-mobile.png)
- Typecheck, lint, chuẩn UI, hai bản build và diff check đạt. Lint ghi 10 cảnh báo CSS có sẵn. Kiểm chứng local dùng dữ liệu tổng hợp và kích thước mobile giả lập.

### Nghiệm thu G5

Khiêm xác nhận “Nghiệm thu G5. Chưa qua G6.” G5 đã được nghiệm thu local, gồm hai sheet và bản sửa **Thêm dòng** trên thanh đầu dùng chung. G6 · Cầu thay chưa mở. [Nghiệm thu G5](../engineering/skill-usage/records/CHURCH-WORKBOOK/human-review-7.json) · [Nghiệm thu nút Thêm dòng](../engineering/skill-usage/records/CHURCH-WORKBOOK/human-review-8.json).

## G6 · Cầu thay

Khiêm duyệt triển khai sheet Cầu thay theo bản phác, giữ quyền xem lời cầu thay riêng và để CSV/XLSX ngoài gói này. G7 chờ Khiêm nghiệm thu G6 và cho mở gói.

- Cột gồm **Nội dung cầu thay**, **Người gửi**, **Danh mục**, **Ngày nhận**, **Tình trạng**, **Phạm vi xem**. Desktop dùng lưới dùng chung. Mobile hiện đủ trường theo thẻ. Nút **+ Thêm dòng** do `WorkbookHeader` hiển thị. Nút mở dòng đi vào chi tiết. Thêm, sửa, chia sẻ, kết thúc, hủy và đính chính dùng lại xem trước, xác nhận và lịch sử của Prayers.
- **Owner và Thư ký có quyền** chỉ thấy lời **Chung nội bộ**. **Mục sư cùng Hội Thánh** thấy lời riêng trong sheet Cầu thay. Tìm chung ở sheet khác luôn dùng phạm vi Chung nội bộ. Tìm trong Cầu thay gửi nội dung bằng JSON, để ngoài URL. Máy chủ áp phạm vi xem trước danh sách, tìm kiếm, sắp xếp và số đếm. Tải lại đọc quyền hiện hành. [Hợp đồng G6](../engineering/P4.4-prayers.md#bảng-tính-g6)

### Bàn giao G6

- 42 tệp kiểm thử hồi quy đạt **522 bài**, 0 lỗi. Một bài TTL và backup/restore ảnh chứng từ P7.2 bỏ qua theo điều kiện. Kiểm thử Cầu thay đạt **27 bài**. Đã kiểm ba vai trò, Hội Thánh khác, đổi quyền, CSRF, số đếm theo phạm vi, mốc phân trang và DTO hiển thị. [Hồi quy](../../output/workbook/g6/regression.log) · [Cầu thay](../../output/workbook/g6/prayers-focused.log)
- Playwright đạt **823** kiểm tra Cầu thay, **841** Bảng tính, **587** Lịch và **396** Chương trình trên cùng bản build local. G6 đã kiểm thêm, sửa, xác nhận, lịch sử, quyền xem riêng, ô tìm đúng phạm vi và hai màu giao diện từ 390 đến 1440 px. [Cầu thay](../../output/workbook/g6/cau-thay/browser-results.json) · [Bảng tính](../../output/workbook/g6/bang-tinh/browser-results.json) · [Lịch](../../output/workbook/g6/lich/browser-results.json) · [Chương trình](../../output/workbook/g6/chuong-trinh/browser-results.json)
- `RETRO-WORKBOOK-002` kiểm đúng sáu nhãn cột, không có cột Mã ở desktop/mobile và không hiển thị Mã trong bản xem trước. Hồi quy `RETRO-WORKBOOK-001` qua các sheet dùng sửa riêng ô. Cầu thay dùng trình xem trước hiện có cho thao tác ghi. [Desktop](../../output/workbook/g6/cau-thay/g6-light-1440.png) · [Mobile](../../output/workbook/g6/cau-thay/g6-dark-390.png)
- Typecheck, lint, chuẩn UI, hai bản build và diff check đạt. Lint ghi 10 cảnh báo CSS có sẵn. Kiểm chứng local với dữ liệu tổng hợp, mobile giả lập kích thước. Thiết bị thật, Safari, UAT và production chưa kiểm chứng.

### Nghiệm thu G6

Khiêm xác nhận “Nghiệm thu G6. Chưa mở G7”. G6 · Cầu thay đã nghiệm thu local theo phạm vi đã duyệt. G7 · Tài chính chưa mở. [Biên bản nghiệm thu](../engineering/skill-usage/records/CHURCH-WORKBOOK/human-review-9.json).

### G7 · Tài chính

Khiêm duyệt sáu bảng **Quỹ**, **Thu và dâng hiến**, **Đề xuất chi**, **Phiếu chi**, **Sổ thu chi** và **Kỳ sổ**. Dùng một `CurrencyField` cho VNĐ, tách nhóm hàng nghìn khi gõ, giữ con trỏ và giới hạn cập nhật trong ô đang nhập. Kiểm phiếu 100 dòng trên desktop/mobile. CSV/XLSX ngoài gói.

- Dùng thanh đầu, lưới desktop, thẻ mobile và nút **Thêm dòng** chung. Áp dụng `RETRO-WORKBOOK-002` cho cột, dòng mobile, bảng chọn và bản xem trước tài chính. Nhập tiền trong phiếu thu và đề xuất chi qua biểu mẫu nghiệp vụ.
- Các bảng theo quyền tài chính hoặc quyền xem đề xuất chi hiện hành. Việc lập, duyệt, hủy và khóa sổ đi qua các luồng xác nhận hiện có. Phiếu chi chỉ bắt đầu từ đề xuất đã duyệt.
- Danh sách phiếu chi dùng `GET /finance/payments` theo cùng quyền với chi tiết. Truy vấn bảng giới hạn theo Hội Thánh và kỳ, dùng cursor theo ngày và ID. Quỹ sắp theo tên. Tìm trong Tài chính chỉ truy vấn bảng đang mở. Sổ lấy đầu kỳ, thu ròng, chi ròng và cuối kỳ theo kỳ/quỹ từ API. Kỳ tương lai hiện dấu gạch ngang cho thu ròng.
- `CurrencyField` giữ chuỗi số nguyên đồng trong bản nháp và gửi chuỗi chính xác tới API khi xem trước. Phần phân nhóm là hiển thị của ô. Phiếu chi giữ nguyên số tiền của đề xuất đã duyệt.

#### Kiểm chứng local G7

- Firefox và MongoDB/Redis cô lập, dữ liệu giả. 40 kiểm tra G7 đạt, gồm quyền đọc theo vai trò và Hội Thánh, sáu bộ cột, phép đo khoảng cách giao diện và phiếu thu 100 dòng. Bản xem trước tính **1.000.099 ₫** khi một dòng là **1.000.000 ₫** và 99 dòng còn lại là **1 ₫**. Bản ghi sau lưu giữ đúng 100 dòng và tổng tiền.
- Ở 1440 px và 390 px, ô thứ 100 tách nhóm trong lúc gõ, giữ con trỏ khi chèn hoặc xóa giữa số. Hook React ghi nhận **0 commit** trong chuỗi gõ ở mỗi kích thước. 99 ô còn lại giữ nguyên giá trị. Dán chuỗi VNĐ mô phỏng qua sự kiện trình duyệt. [Desktop](../../output/workbook/g7/browser/g7-receipt-100-1440.png) · [Mobile](../../output/workbook/g7/browser/g7-receipt-100-390.png) · [Kết quả](../../output/workbook/g7/browser/browser-results.json).
- `RETRO-WORKBOOK-002` đạt ở sáu lưới desktop, thẻ mobile, bảng chọn người dâng hiến và xem trước phiếu thu. G7 dùng biểu mẫu nghiệp vụ cho ô tiền. Phép đo khoảng cách áp dụng chuẩn bố trí dùng chung. [Bảng desktop](../../output/workbook/g7/browser/g7-finance-desktop-light.png) · [Bảng mobile](../../output/workbook/g7/browser/g7-finance-mobile-dark.png) · [Số đo](../../output/workbook/g7/browser/composition-geometry.json).
- `bun run typecheck`, `bun run ui:check`, build và `git diff --check` đạt. Lint có 10 cảnh báo CSS sẵn có. Hồi quy 523 bài đạt, một bài TTL/backup P7.2 bỏ qua theo điều kiện, 0 bài lỗi. Hồi quy trình duyệt đạt 499 kiểm tra Thu và dâng hiến và 816 kiểm tra Đề xuất chi. [Hồi quy Bun](../../output/workbook/g7/regression.log) · [Thu và dâng hiến](../../output/workbook/g7/regression-income/browser-results.json) · [Đề xuất chi](../../output/workbook/g7/regression-expenses/browser-results.json).
- Kích thước mobile chạy giả lập trên Firefox. Thiết bị thật, Safari và production chưa kiểm chứng.

#### Nghiệm thu G7

Khiêm xác nhận “Nghiệm thu G7 · Tài chính.” G7 đã nghiệm thu local theo phạm vi đã duyệt. CSV/XLSX ngoài gói. [Biên bản nghiệm thu](../engineering/skill-usage/records/CHURCH-WORKBOOK/human-review-10.json).

## DataGrid · Kiểm chứng gói 1 ở 500 hàng

Khiêm duyệt gói riêng cho DG-01 và DG-02. Từ 901 px, các màn chỉ gắn bảng desktop. Từ 900 px trở xuống, các màn chỉ gắn danh sách mobile. Phiên sửa sống theo hàng/cột qua lần đổi giao diện. Ô văn bản nhận cập nhật tại editor. Luồng lưu đọc bản nháp mới nhất và dùng kiểm tra phiên bản, quyền, và đối soát hiện có. [Kế hoạch đã duyệt](../project-plan.md#datagrid--gói-1--hiển-thị-và-sửa-ô-ở-500-hàng).

### Số đo local

Chrome headless 159, macOS ARM64, bundle production. Thuộc viên tải 500 hàng × 18 cột bằng **Xem thêm**. Mỗi nhóm có 5 lượt × 20 ký tự. Độ trễ đo từ sự kiện gõ đến sau hai frame. Dữ liệu và phản hồi API Chrome là tổng hợp. Phép đo đối chứng cùng đợt dùng bản gốc `08c9455e`, với nhiều mẫu hơn đợt điều tra đầu.

| Bản đo | Trung vị | p95 | Tác vụ > 50 ms lúc gõ | Nhánh dữ liệu ẩn |
|---|---:|---:|---:|---:|
| Desktop bản gốc | 211,65 ms | 284,6 ms | 100 | 500 dòng mobile |
| Desktop 1440 px gói 1 | 24,7 ms | 29,7 ms | 0 | 0 dòng mobile |
| Mobile 390 px gói 1 | 24,0 ms | 34,9 ms | 0 | 0 hàng desktop |

Trong lúc gõ, phép quan sát props của ô HTML ghi nhận **0/9.481** ô ngoài hàng sửa thay đổi ở desktop và **0/8.982** ở mobile trong mỗi lượt. Ca Chrome ở 500 hàng giữ bản nháp và focus qua cả hai chiều 900 ↔ 901 px, giữ Enter khi IME đang ghép trong sự kiện mô phỏng, Home/End, Tab trong khung và Alt+mũi tên để đổi cột. Cột thao tác giữ vị trí khi ghim thêm 0 cột. Lưu sau khi đổi giao diện gửi một PATCH. Ca xung đột riêng giữ bản nháp mới nhất, Hoàn tác tải giá trị đã lưu. [Mẫu desktop](../../output/datagrid-package-1/candidate-500.json) · [Mẫu mobile](../../output/datagrid-package-1/candidate-mobile-500.json) · [Luồng bàn phím và lưu](../../output/datagrid-package-1/smoke-500.json) · [Ảnh desktop](../../output/datagrid-package-1/desktop-edit.png) · [Ảnh mobile](../../output/datagrid-package-1/mobile-edit.png).

### Hồi quy

- Firefox với API local qua 5 kiểm tra trọng tâm về mũi tên/Home/Enter/Escape, đổi 900/901 px và giữ focus, lưu một lần có `If-Match` và idempotency, và vị trí ghim 3 hàng cùng 3 cột dữ liệu khi cuộn. Bộ chuẩn UI qua **314 kiểm tra**. Bun tích hợp API Bảng tính qua **10/10**, ô chữ qua **3/3**. Typecheck, lint, `ui:check`, build production, build UI tham chiếu và `git diff --check` đạt. Lint ghi 10 cảnh báo CSS nguồn có sẵn. [Firefox](../../output/datagrid-package-1/firefox-evidence.json) · [Tích hợp API](../../output/datagrid-package-1/workbook-integration.log).
- **RETRO-WORKBOOK-001.** Firefox đo ô Tiết mục ở ba trạng thái thường, lỗi và tooltip. Khung **298 × 59 px**, vùng nhập **276 × 37 px**, hàng cao **50,5 px**. Cùng nội dung và vị trí cuộn cho kết quả giống nhau. **RETRO-WORKBOOK-002.** Firefox xác nhận bộ cột Chương trình ban và nhãn mobile ở cả hai theme. Ca Thuộc viên kiểm nhãn **Họ và tên** xuyên suốt khi chuyển viewport. [Số đo và kiểm tra](../../output/datagrid-package-1/firefox-evidence.json).
- Tám bộ Firefox diện rộng gồm Thuộc viên, Tài khoản, Chương trình, Lịch, Cầu thay, Thu/dâng hiến, Đề xuất chi và Phiếu chi dừng ở cùng bước chờ menu hoặc tiêu đề điều hướng trên bản gốc và bản sửa. Các bước sau điểm dừng chưa được kiểm bằng những bộ đó. Safari, IME qua bàn phím vật lý, thiết bị thật và production chưa chạy. [Đối chiếu từng bộ](../../output/datagrid-package-1/firefox-evidence.json).

**Trạng thái.** Đạt mục tiêu 80 ms và các ca kiểm tập trung local. Chờ Khiêm nghiệm thu gói 1.

## DataGrid · Kiểm chứng gói 2 · DG-04

Phép đối chứng xác nhận gói 1 đọc lại trang đầu sau khi lưu, làm 500 hàng còn 25. Gói 2 đọc lại riêng hàng sau khi kiểm tra ID và phiên bản của kết quả PATCH. Trường đã lưu và phiên bản mới được cập nhật vào hàng hiện có. Cách này áp dụng cho sửa ô **Điện thoại**, **Giới tính** ở hồ sơ và **Địa chỉ**, **Ghi chú** ở Gia đình, khi trường không chi phối sắp xếp và màn hình không có tìm kiếm hoặc lọc đang áp dụng. Khi kết quả không đủ để đối soát hoặc thay đổi có thể làm đổi tập hàng/thứ tự, màn hình đọc lại danh sách. [Kế hoạch được ủy quyền](../project-plan.md#datagrid--gói-2--giữ-hàng-đã-tải-khi-lưu-ô).

### Số đo local ở 500 hàng

Chrome headless 159 trên macOS ARM64, hai bundle production local trên nền `08c9455e`. Mỗi bản chạy ba lượt, 1440 × 1000 px. Trình duyệt sửa **Điện thoại** ở hàng 490 khi sắp xếp theo tên và dùng API tổng hợp. Giữ cùng điều kiện đo, từ ngay trước khi gửi phím Enter đến khi bảng đạt điều kiện quan sát. Ở gói 1, điều kiện là danh sách tải lại còn 25 hàng. Ở gói 2, điều kiện là ô hiển thị giá trị xác nhận và bảng giữ 500 hàng.

| Quan sát | Gói 1 | Gói 2 |
|---|---:|---:|
| Hàng trước → sau khi lưu | 500 → 25 | 500 → 500 |
| Vị trí cuộn dọc trước → sau | 23.642 → 538 px | 23.642 → 23.642 px |
| Ô Điện thoại ở hàng 490 | Mất ô chọn | Giữ ô chọn và hiện giá trị mới |
| Yêu cầu cho lượt lưu | 1 PATCH + 1 GET danh sách | 1 PATCH + 1 GET hàng đã lưu |
| Cursor lần Xem thêm tiếp theo | 25 | 500 |
| Số hàng sau Xem thêm | 50 | 525 |
| Trung vị Enter đến kết quả hiển thị | 270,8 ms | 160,6 ms |

[Mẫu gói 1](../../output/datagrid-package-2/before.json) · [Mẫu gói 2](../../output/datagrid-package-2/after.json) · [Ảnh sau khi lưu](../../output/datagrid-package-2/after-save-500.png).

### Hồi quy và giới hạn

- **Firefox với API local.** Ca Điện thoại xác nhận giữ trang đã tải và đọc lại đúng hồ sơ. Ca Gia đình xác nhận đọc lại đúng hàng theo ID và hiển thị Ghi chú đã lưu. Năm ca về bàn phím, bản nháp khi đổi viewport, lưu một lần và ghim hàng/cột cũng đạt. Suite Thuộc viên dừng sau các ca này ở tiêu đề **Tổng quan** của luồng điều hướng cũ. Tám suite diện rộng vẫn mang giới hạn đã ghi ở gói 1. [Trích kết quả Firefox](../../output/datagrid-package-2/firefox-focused.txt).
- **Chrome ở 500 hàng.** Chạy lại ca đổi giao diện cả hai chiều trên bundle gói 2. Giữ bản nháp, focus, Enter lúc ghép chữ trong IME mô phỏng, Tab trong editor, Home/End, đổi cột bằng bàn phím và ghim cột thao tác. Lưu sau khi đổi giao diện gửi một PATCH có `If-Match` và khóa idempotency. [Kết quả](../../output/datagrid-package-2/smoke-500.json).
- **Mục tiêu gõ ≤ 80 ms.** Chạy lại phép đo gói 1 trên bundle gói 2, với 100 mẫu mỗi giao diện. Trung vị đạt **25,85 ms** ở desktop và **24,75 ms** ở mobile. Cả hai có 0 tác vụ dài khi gõ. [Desktop](../../output/datagrid-package-2/typing-desktop-500.json) · [Mobile](../../output/datagrid-package-2/typing-mobile-500.json).
- **Chrome với phản hồi tổng hợp.** Bảy ca đạt gồm tải thêm đồng thời rồi tải lại cursor đúng và không lặp ID, `412` giữ bản nháp và cho Hoàn tác, mất phản hồi gửi lại cùng khóa idempotency và chỉ ghi một lần, sửa trường sắp xếp, sửa trường lọc, mất quyền đọc và đọc được phiên bản mới hơn kết quả PATCH. [Kết quả từng ca](../../output/datagrid-package-2/safety.json).
- **RETRO-WORKBOOK-001 và RETRO-WORKBOOK-002.** Kiểm lại vòng đời editor, focus, vị trí ghim và ô sửa theo nhãn **Điện thoại** và **Ghi chú**. `bun run typecheck`, `bun run lint`, `bun run ui:check`, build production và `git diff --check` đạt. Lint ghi 10 cảnh báo CSS có sẵn. `bun test` đạt **3/3** ở `workbook-text.test.ts` và **10/10** ở `integration/workbook.test.ts`. Safari, IME vật lý, thiết bị thật, UAT và production chưa kiểm chứng.

### Đo DG-03 sau gói 2

Đo ba lượt Thuộc viên 500 hàng đã nạp, font đã sẵn sàng, một phần tên tổng hợp dài. Cửa sổ đo gồm bốn khung hình sau thao tác. Lượt đầu có trace luồng chính đã lọc theo thao tác. Cột cuối là mô phỏng bằng cách đổi CSS width của cột Họ và tên. Thời gian Canvas có thể nằm trong callback nên không cộng hai số.

| Thao tác | Trung vị toàn cửa sổ | Lần đăng ký theo dõi / lần gọi callback ô chữ | Trung vị callback / Canvas | Tác vụ dài nhất trong trace |
|---|---:|---:|---:|---:|
| Gắn lại desktop ở 900 → 1440 px | 600,0 ms | 9.000 / 9.000 | 28,9 / 12,9 ms | 501,4 ms |
| Đổi viewport desktop 1440 → 1170 px | 199,0 ms | 0 / 0 | 0 / 5,6 ms | 77,9 ms |
| Mô phỏng đổi độ rộng một cột | 99,9 ms | 0 / 500 | 4,3 / 1,3 ms | 34,4 ms |

Mở lại desktop có tác vụ dài ngay tại 500 hàng. Trace ghi khoảng 422 ms script theo trung vị ở thao tác này, còn thời gian callback quan sát được khoảng 29 ms. Phép đo có bộ đếm gắn thêm và chưa tách riêng chi phí tạo observer trong lúc dựng bảng. Chưa đủ bằng chứng để ưu tiên DG-03 theo phương án chỉ gom đo chữ. [Số đo](../../output/datagrid-package-2/dg03.json) · [Trace](../../output/datagrid-package-2/dg03-trace.json).

**Trạng thái.** DG-04 đạt kiểm chứng trọng tâm local. Gói 1 và gói 2 chờ Khiêm nghiệm thu thủ công.

## DataGrid · Sort ưu tiên vùng đọc

**Phạm vi đã duyệt.** Sort trên Bảng tính theo chuẩn dùng chung từ API đến giao diện. Kết quả local dùng dữ liệu tổng hợp trên nền `08c9455e`. [Kế hoạch](../project-plan.md#datagrid--sort-ưu-tiên-vùng-đọc) · [Chuẩn UI](../ui-system.md#sắp-xếp-ưu-tiên-vùng-đọc).

| Luồng | Điểm dùng chung | Trách nhiệm riêng |
|---|---|---|
| Hồ sơ, các sheet Nghiệp vụ, Tài khoản, Lịch, Cầu thay | Bộ điều phối sort, vùng đọc và tải đệm, API truyền từng phần có vị trí hàng | Mỗi nguồn quyết định trường sort, dữ liệu, quyền và cursor. Lịch truy vấn riêng theo khoảng thời gian. Cầu thay kiểm phạm vi xem trước khi áp dụng vùng ưu tiên và khi chốt kết quả. |
| Tài chính | Giữ bảng và phản hồi đang sắp xếp theo bộ điều phối chung | Đọc theo trang **Trước/Tiếp** và áp dụng kết quả cho trang mới. |
| Tiết mục Chương trình ban | Trạng thái sort và tiêu đề dùng chung với các bảng | Sort toàn bộ tiết mục đã có ở client. |

Khi bấm tiêu đề, client giữ dữ liệu và khung cũ cho đến khi đủ vùng ưu tiên. API áp dụng sort ổn định trong phạm vi quyền và trả vùng nhìn cùng hàng ghim trước. Phần còn lại được gửi theo hướng cuộn, với vùng đệm tính từ kích thước và tốc độ cuộn. Client chốt tập mới và cursor **Xem thêm** khi nhận đủ các vị trí. Lượt đã hủy, vị trí trùng hoặc thiếu, và cursor chưa hoàn tất không được dùng để nối trang. Bảng hiện đưa tối đa 2.000 hàng vào một lượt sort. Nếu đã nạp nhiều hơn, hiện lỗi và giữ tập hiện tại.

### Kiểm chứng local

Chrome chạy bundle production ở 1440 × 1000 và 390 × 844, với dữ liệu tổng hợp và transport HTTP local. Đối chứng giữ cùng dữ liệu, cùng độ trễ 25 ms mỗi phần, rồi gửi các phần cùng lúc. Số đo tính từ thao tác sort đến khi DOM hiện vùng mới hoặc chốt đủ hàng. MongoDB/Redis local được kiểm bằng bộ tích hợp riêng. Các số Chrome không đo thời gian truy vấn của từng nguồn hay độ trễ mạng sản xuất.

| Nguồn | Hiện vùng mới | Đủ 500 hàng | Hiện vùng mới khi giữ phản hồi |
|---|---:|---:|---:|
| Thuộc viên desktop | 57 ms | 359–366 ms | 369 ms |
| Gia đình desktop | 48–55 ms | 340–359 ms | 363 ms |
| Cầu thay desktop | 58–59 ms | 354–365 ms | 354 ms |
| Lịch desktop | 75–77 ms | 403–409 ms | 374 ms |
| Tài khoản desktop | 47–55 ms | 343–344 ms | 365 ms |
| Thuộc viên mobile | 39–41 ms | 356–368 ms | 362 ms |

Mỗi nguồn có hai lượt ưu tiên vùng đọc và một lượt đối chứng. Bảng dựng 26 hàng dữ liệu desktop hoặc 9 thẻ mobile sau khi chốt. Vị trí cuộn ghi được giữ nguyên ở lúc chuyển vùng. [Số đo Chrome](../../output/datagrid-viewport-sort/chrome-500.json) · [Fixture](../../output/datagrid-viewport-sort/chrome-fixture.mjs) · [Ảnh desktop](../../output/datagrid-viewport-sort/desktop-500.png) · [Ảnh mobile](../../output/datagrid-viewport-sort/mobile-500.png).

Chế độ tối được kiểm riêng với Thuộc viên ở 500 hàng trên hai viewport. Desktop hiện vùng mới sau 62 ms, mobile sau 41 ms. [Số đo nền tối](../../output/datagrid-viewport-sort/chrome-dark.json) · [Ảnh mobile nền tối](../../output/datagrid-viewport-sort/chrome-dark-mobile-500.png).

- Sort 500 hàng gửi một yêu cầu cho mỗi tập dữ liệu. Lịch gửi hai yêu cầu song song cho **Sáu Chúa nhật** và **Lịch tuần**. Sau khi chốt đủ 500 hàng, **Xem thêm** dùng cursor mới và lên 525. Kiểm tại vùng gần cuối bảng. Ca bàn phím chuyển bằng mũi tên từ hàng ghim thứ ba sang hàng thứ tư đang nằm ngoài vùng được dựng. Ca lưu **Điện thoại** sau sort giữ đủ 500 hàng, dùng một PATCH có `If-Match` và khóa idempotency, sau đó đọc lại hàng đã xác nhận.
- Tài chính giữ trang cũ trong lúc chờ, hiện 30 hàng mới sau **176–180 ms** với độ trễ phản hồi tổng hợp 140 ms, và kiểm **Trước/Tiếp**. Chương trình ban đổi thứ tự 50 tiết mục tại client sau **34–38 ms**.
- `bun test` đạt **6/6** kiểm tra luồng và text. Ba bộ Bảng tính, Lịch và Cầu thay với MongoDB/Redis local đạt **52/52**. Bộ mở rộng đạt **121/122**. Ca số dư đầu kỳ Tài chính trả `0` thay vì `500` trên cả hai bản, gồm bản gốc `08c9455e`. [Tích hợp tập trung](../../output/datagrid-viewport-sort/viewport-api.log) · [Tích hợp mở rộng](../../output/datagrid-viewport-sort/viewport-api-final.log) · [Đối chiếu bản gốc](../../output/datagrid-viewport-sort/api-finance-base.log).
- Firefox với API local đạt tám ca trọng tâm về focus tiêu đề sort, bàn phím, bản nháp, ghim, lưu một lần và hai ca đọc lại hàng đã xác nhận. Sau đó suite dừng ở tiêu đề **Tổng quan**, cũng là điểm dừng trên bản gốc. `bun run typecheck`, `bun run lint`, `bun run ui:check`, build production và `git diff --check` đạt. Lint ghi 10 cảnh báo CSS có sẵn. [Đối chiếu Firefox](../../output/datagrid-viewport-sort/firefox-focused.txt).
- **RETRO-ENGINEERING-001.** Đối chiếu các nguồn nối trang, nguồn phân trang theo nút và danh sách có đủ dữ liệu trước khi chọn bộ dùng chung. **RETRO-WORKBOOK-001.** Kiểm vị trí cuộn, hàng/cột ghim, mở editor và focus. **RETRO-WORKBOOK-002.** Kiểm theo nhãn **Họ và tên**, **Điện thoại** và **Ghi chú** trên UI thật.

**Trạng thái.** Đã triển khai local, chờ Khiêm nghiệm thu. Phép đo 500 hàng gồm năm nguồn desktop, đại diện cho các nhóm dùng chung, và Thuộc viên ở viewport mobile. Safari, thiết bị thật, IME vật lý, p95 trên mạng thực và môi trường phát hành chưa kiểm. Việc mở rộng DG-04 sang các luồng lưu khác cần quyết định riêng.

## DataGrid · Canvas 2D dùng chung

Khiêm duyệt triển khai bộ hiển thị Canvas 2D desktop và vùng đọc dùng chung cho Workbook. Mã nối trực tiếp Hồ sơ, các bảng Nghiệp vụ và Tài khoản vào `WorkbookGrid`. Lịch, Cầu thay, Tài chính và Chương trình ban nối qua `WorkbookSheetGrid`. Canvas vẽ chữ của các ô đang nhìn. Tiêu đề, bố cục ghim, ô có focus, điều khiển, ô sửa, trạng thái lỗi và lớp ngữ nghĩa dùng HTML. Phần ngoài vùng nhìn được gom thành khối đệm. Mobile dùng thẻ HTML có chiều cao theo nội dung. [Kế hoạch](../project-plan.md#datagrid--canvas-2d-dùng-chung) · [Chuẩn kỹ thuật](../team-policy.md#hiển-thị-vùng-đọc-trong-workbook).

### Edge · Đối chứng trước và sau

Edge headful, cùng máy, cùng dữ liệu tổng hợp và quãng cuộn lập trình 2.100 px trong 60 khung hình. Dùng tần số màn hình hiện hành. Mỗi cấu hình chạy ba lượt. Cột p95 là trung vị của p95 mỗi lượt. Layout và script là tổng thời gian trong cả quãng cuộn, lấy trung vị. Trong lúc cuộn không có yêu cầu API.

| Chỉ số | 500 hàng trước → sau | 2.000 hàng trước → sau |
|---|---:|---:|
| p95 khoảng cách khung hình | 8,9 → 9,0 ms | 16,7 → 8,8 ms |
| Layout | 46,7 → 6,2 ms | 132,0 → 6,9 ms |
| Script | 150,6 → 48,6 ms | 240,3 → 50,5 ms |
| Hàng dữ liệu HTML + hàng đệm | 50 + 450 → 33 + 2 | 50 + 1.950 → 33 + 2 |

Mở trang 25 hàng trên Edge headless đạt trung vị 128 ms ở cả hai bản, năm lượt mỗi bản. Phép đo cuộn kiểm bundle ứng dụng dùng phản hồi API tổng hợp. Phép thử Owner dùng API và MongoDB/Redis local thật với DB tổng hợp riêng. [Trước](../../output/datagrid-canvas/edge-before.json) · [Sau](../../output/datagrid-canvas/edge-after.json) · [Kịch bản đo](../../output/datagrid-canvas/edge-scroll.mjs) · [Trang đầu trước](../../output/datagrid-canvas/open-before.json) · [Trang đầu sau](../../output/datagrid-canvas/open-after.json).

Đo 22 lần gõ ở 500 hàng trên Edge headless. Trung vị từ sự kiện nhập tới sau hai khung hình là **17,2 ms**, mẫu cao nhất **34 ms**. [Số đo gõ](../../output/datagrid-canvas/edge-typing.json).

### Kiểm chứng và nghiệm thu

- Edge Owner nạp 500 hàng, cuộn gần cuối, bấm sort trên tab kiểm riêng. Vị trí cuộn giữ 23.874 px. **Xem thêm** nối đến 525. Kiểm ghim 3 hàng và 3 cột, điều hướng ra ngoài vùng dựng, giữ bản nháp khi đổi desktop/mobile, Enter trong IME mô phỏng, một PATCH có `If-Match` và khóa idempotency. Cây trợ năng Edge có grid và giá trị ô. Tương phản cao dùng HTML. [Bằng chứng Owner](../../output/datagrid-canvas/edge-owner.json) · [Ảnh tab nghiệm thu](../../output/datagrid-canvas/owner-500.png).
- Edge qua năm nguồn phân trang ở 500 hàng, Tài chính **Trước/Tiếp** ở 30 hàng, Chương trình ban sort 50 tiết mục, so desktop/mobile màu tối. Mobile giữ vùng nhìn với offset thay đổi 20 px khi cập nhật chiều cao thẻ. [Các nguồn](../../output/datagrid-canvas/edge-source-smoke.json) · [Màu tối](../../output/datagrid-canvas/edge-dark.json).
- Firefox qua chín ca trọng tâm với API local, gồm lớp Canvas dưới tiêu đề khi cuộn, ghim, focus, đổi giao diện, lưu một lần, sort và định vị hàng xác nhận. Suite dừng tại tiêu đề **Tổng quan**, điểm dừng đã thấy ở bản trước. Unit 8/8, typecheck, lint, `ui:check`, build và `git diff --check` đạt. Lint ghi 10 cảnh báo CSS có sẵn. [Firefox](../../output/datagrid-canvas/firefox-focused.txt).
- Áp dụng `RETRO-ENGINEERING-001` qua danh mục điểm gọi và renderer chung. Ca ghim, focus, đổi giao diện, giữ khung sửa và kiểm chữ nằm dưới tiêu đề áp dụng `RETRO-WORKBOOK-001`. Giữ tên cột và cách gọi của từng nguồn theo `RETRO-WORKBOOK-002`.

**Trạng thái.** Tab Edge Owner chờ Khiêm thử trực tiếp ở 500 hàng. Đã kiểm cây trợ năng và bàn phím. VoiceOver/NVDA, Safari và môi trường phát hành chưa kiểm.
