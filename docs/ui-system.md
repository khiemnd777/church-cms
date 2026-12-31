# UI-STD-r1 — Bộ UI dùng chung Church CMS

## Nguồn và quyền thay đổi

Chuẩn style là `documents/Quản lý Hội Thánh Tin Lành(1).html` (tên file Unicode có thể decomposed trên macOS), SHA256 `4bdc4ebdb3bcc7ccb98e675162ef9f14568c46bf9b1ad2d38c9a979cda2dc8b6`. Khiêm duyệt UI-STD-r1: dùng bộ chung cho tất cả task tiếp theo, chuyển toàn bộ màn hiện có, kiểm chứng P1.2 và dừng trước P1.3. Không suy ra quyền mở nghiệp vụ mới hay phát hành.

`web/ui/source.json` lưu revision và khác biệt đã duyệt. `prelude.css`, `tokens.css`, `base.css`, `patterns.css` được tách nguyên stylesheet HTML, chỉ format; không sửa tay. `adapters.css` là nơi duy nhất cho điều chỉnh semantic/accessibility/owner đã duyệt. `web/style.css` chỉ là entry import. `web/church-management.css` chỉ bố trí nội dung nghiệp vụ; không định nghĩa lại control/màu/font/border của kit.

## Thứ tự nguồn

1. HTML gốc: màu/theme, typography, spacing, radius, shadows, breakpoint, biểu tượng và common patterns.
2. Các mockup owner/wordless đã duyệt: nội dung, hierarchy, những phần HTML không có.
3. UI-STD-r1: O02 compact info/KPI, unavailable actions thứ yếu, status action riêng; mobile ưu tiên tên Hội Thánh.
4. Khi thiếu mẫu: tìm pattern tương đương trong HTML, đưa adaptation nhỏ vào bộ chung và ghi lý do. Thay đổi đáng kể cần trình lại phạm vi/mẫu; không tự chế style trong màn nghiệp vụ.

HTML không có literal O01/O02 hay A01/A04 hiện tại. Đối chiếu common patterns không có nghĩa mọi pixel của các màn owner tồn tại trong HTML hoặc đã được người dùng nghiệm thu.

## Nền tảng

| Thành phần | Chuẩn từ HTML |
|---|---|
| Theme | `--bg`, `--surface`, `--surface-2`, `--line`, `--fg`, `--muted`, `--primary`, semantic good/warn/bad… giữ nguyên cả hai bảng màu |
| Typography | Be Vietnam Pro 400/500/600/700; Lora 600/700. Font tự phục vụ từ package có sẵn, không tải Google Fonts runtime |
| Shell | sidebar256px; <=900px drawer272px; header title16px/context11px; content padding22/24, gap18 |
| Controls | button13px/600, padding8×13, radius9; input/select padding8×11, radius9 |
| Card | padding18, radius14, border và shadow từ token |
| Form | 2 cột gap12; <=560px một cột; field label12px/600, gap5 |
| Modal | width min720px/viewport−32px, max-height viewport−48px, padding22, radius16 |
| Drawer chi tiết | width min460px/100%; khác drawer điều hướng272px |
| Key-value | label130px / nội dung co giãn, gap6×10; <=560 label110px |
| Table | header/cell/pill theo nguồn; cuộn trong `.tbl-wrap`, không làm tràn trang |
| Icons | SVG path trong `P` của HTML; menu từ HTML, logout giữ bổ sung owner đã duyệt; dùng mũi tên chữ như nguồn |

Theme mặc định theo OS (`prefers-color-scheme`) và cập nhật trực tiếp khi OS đổi. `data-theme=light/dark` có ưu tiên khi host chủ động đặt; chưa thêm theme selector vào sản phẩm. Selector chỉ có trong trang mẫu cục bộ.

## Nhãn điều hướng — điều chỉnh đã duyệt sau phản hồi mất text

Menu dùng **icon + tên hiển thị thường trực** trên desktop và drawer mobile. Tên chỉ có trong aria-label/title/tooltip không đủ nghiệm thu. Giữ nguyên kích thước sidebar/drawer, thứ tự, màu chọn và trạng thái disabled từ nguồn. `AppShell.items` nhận `label` và `description?`; description hiển thị dòng phụ (ví dụ “Chưa khả dụng”), không thay nhãn mục. Rule này thay quy tắc ẩn nhãn menu của bản wordless cũ; các quy tắc wordless khác giữ phạm vi đã duyệt. Mọi caller AppShell kế thừa cùng một renderer, không tự ẩn chữ menu. Menu không cần tooltip trùng nhãn; tránh tooltip từ focus che mục kế tiếp khi mở drawer. Tooltip vẫn dành cho nút chỉ có icon.

## Bảng tính Church CMS · Nhãn và bố cục

Tên bảng đang mở, tiêu đề cột dữ liệu, tên tab và nút chính luôn hiển thị bằng chữ. Ô tiêu đề cột thao tác để trống trên giao diện và có nhãn dành cho trình đọc màn hình. Trên mobile, mỗi dòng hiển thị toàn bộ trường của sheet theo thứ tự cột. Trường đọc và trường chỉnh sửa dùng nhãn chữ. Hướng dẫn chỉ xuất hiện khi cần để nhập đúng, xử lý lỗi hoặc xác nhận. Tooltip dành cho thao tác có icon như kéo cột, mở hồ sơ và sửa dòng.

Bảng tính dùng bố cục toàn chiều rộng, ô tìm trong header, tiêu đề cột dữ liệu kiêm nút sắp xếp và tab chữ dưới bảng. Trên desktop, cột thao tác dòng đứng đầu và luôn ghim ở mép trái. Cấu hình số cột ghim đếm riêng cột dữ liệu kế bên. Nút **Nhập** và **Xuất** có icon tải lên và tải xuống cạnh nhãn chữ. Mobile hiển thị danh sách dọc có đường phân cách và editor ngay tại dòng. Dùng token và thành phần chung, kiểm bố cục desktop/mobile, light/dark, bàn phím và các thao tác với dòng/cột. [Bản sửa G1-r2](tasks/CHURCH-WORKBOOK.md#g1-r2--thiết-kế-lại-giao-diện).

### Sắp xếp ưu tiên vùng đọc

Đổi thứ tự đi qua cơ chế Workbook dùng chung. Các nguồn nối trang chuyển giao toàn bộ tập đã nạp qua các phần có vị trí hàng và chốt cursor khi hoàn tất. Giao diện giữ hàng, khung và focus đến khi vùng ưu tiên sẵn sàng. Vùng đệm dựa trên chiều cao đang thấy, hướng và tốc độ cuộn. Nếu cuộn tới hàng chưa nhận, vị trí đó giữ chỗ. Sau khi nhận đủ, **Xem thêm** dùng cursor mới.

Bảng chuyển từng trang giữ dữ liệu đang xem trong lúc chờ trang mới. Danh sách đã có toàn bộ dữ liệu với bộ so sánh được xác định theo nghiệp vụ có thể sắp xếp ở client. Nếu quyền bị thu hồi hoặc phạm vi phiên thay đổi, hủy lượt đọc của phạm vi cũ. Đọc lại sau khi lưu vẫn theo hợp đồng lưu hiện hành của từng nghiệp vụ. [Phạm vi đã duyệt](project-plan.md#datagrid--sort-ưu-tiên-vùng-đọc).

### Canvas và HTML trong Workbook

Desktop vẽ chữ đọc trên Canvas 2D trong vùng nhìn, dùng kích thước và kiểu chữ từ lưới HTML. Tiêu đề, hàng và cột ghim, nút, khung sửa và ngữ nghĩa ô vẫn dùng HTML. Mỗi hàng đang dựng có vị trí logic để điều hướng và đọc đúng tổng số hàng. Khi Canvas mất ngữ cảnh hoặc bật tương phản cao, lưới hiển thị chữ bằng HTML. Trên mobile, thẻ HTML giữ chiều cao đã đo, và khối đệm tổng hợp thay cho từng hàng ngoài vùng đọc. [Chính sách dùng chung](team-policy.md#hiển-thị-vùng-đọc-trong-workbook).

## Component và contracts

Tất cả caller nhập từ `web/ui/components`; biểu tượng từ cùng export `Icon`. Bộ chung không gọi API, không giữ churchId/owner grants, không xử lý CAS/F22 hoặc tạo số liệu.

| Nhóm | API dùng chung | Trách nhiệm caller |
|---|---|---|
| Khung | AppShell, AuthCard, Brand | title/context/identity/activeId, navigation, logout thực |
| Controls | Button, IconButton, Tooltip | action, accessible label; default button type=button; submit phải chỉ rõ |
| Form | Field, TextInput, Select, TextArea, Choice | value/events, required, validation; Field nối nhãn riêng bằng aria-labelledby; error/hint bằng aria-describedby |
| Nội dung | Card, SectionHeader, Badge, KeyValueList | label/value/tone đã xác định; hiển thị `null` theo nghiệp vụ |
| Số liệu | StatCard, Stats | giá trị thật; unavailable hiển thị “—”, không đổi null thành0 |
| Danh sách | Toolbar, TableFrame, PaginationControl | semantic table, tìm/lọc/paging tại API; kit không tải/lọc dữ liệu |
| Phản hồi | Feedback, ActionFeedbackProvider, useActionFeedback, EmptyState, Loading | lỗi trường, lỗi tải và trạng thái đối soát theo ngữ cảnh. Kết quả thao tác nhất thời phát qua popup dùng chung |
| Tương tác | Tabs, Modal, Drawer, DialogActions | state mở/chọn, quyền, pending/locked, submit/cancel. Native dialog + vòng Tab giữ focus/Escape; locked không cho đóng |

Tabs nhận id riêng, caller nối panel bằng `${id}-panel-${item.id}`/`${id}-tab-${item.id}` để tránh trùng và giữ aria-controls/labelledby. Tabs dùng keyboard Left/Right/Home/End, bỏ qua disabled. Caller cung cấp nội dung theo tab được chọn. Không dựng abstraction data-grid/form engine mới. Modal dùng native `<dialog>` với CSS nguồn; không đóng khi click backdrop để tránh mất intent trong luồng CRUD. Khi đóng trả focus về trigger còn tồn tại. Drawer điều hướng có Escape/Tab vòng/khôi phục focus, background inert và tự đóng khi sang desktop.

## Adaptations có chủ đích

- Popup kết quả thao tác hiện từng thông báo ở góc trên bên phải vùng nhìn. Trên desktop, nếu màn hình có thanh đầu, popup nằm cách mép dưới thanh đầu một khoảng `--space-2` để người dùng vẫn thao tác được trên thanh. Popup dùng lớp nổi của trình duyệt và vùng thông báo thuộc hộp thoại đang mở khi có `Modal` hoặc `Drawer`. Thành công tự đóng sau 5 giây, lỗi và cảnh báo đợi người dùng đóng. Vùng thông báo kế thừa token sáng/tối, giữ focus khi xuất hiện và bị xóa khi phiên hoặc Hội Thánh đổi. [Kế hoạch UI-FEEDBACK-01](project-plan.md#ui-feedback-01).
- Native dialog thay demo div+scrim: giữ geometry/theme nguồn, bỏ UA margin/max-width/border để tránh lệch; mở focus vào field đầu tiên, vòng Tab tường minh và trả focus khi đóng. Heading được focus để định hướng nhưng không vẽ viền control quanh tiêu đề.
- Header action căn phải kế thừa `.card-h .link` của nguồn và mockup owner; caller có thể dùng nút Sửa secondary. Fixture source chỉ dùng common CSS nguyên bản, không tuyên bố pixel-match toàn bộ owner header.
- Tooltip theo token nguồn, tự giới hạn vị trí trong viewport, chỉ xuất hiện khi hover/focus và đóng bằng Escape; không tạo overflow khi ẩn. Wrapper không nhận thao tác thay button.
- Semantic dl/dt/dd thay span/b: giữ cột/gap/font nguồn; label nối field, errors/live feedback và tooltip cho các nút chỉ có icon.
- O02 stat compact dùng Lora24 từ mini patterns, hiển thị unknown trung thực, không thành5card KPI lớn. Cùng một StatCard có variant đầy đủ `.kpi` cho nhu cầu được duyệt sau.
- Các nhóm unavailable/status và bố cục record nằm trong phạm vi owner đã duyệt; không đưa business rules vào kit.
- <=560px controls chạm tối thiểu44px; input16px để giảm auto-zoom mobile. Đây là adaptation mobile đã nêu trong chuẩn, không tuyên bố khớp tuyệt đối kích thước nguồn ở mốc này.
- Các pattern demo tương lai trong stylesheet nguồn được giữ để tra cứu, không có demo business logic/routes trong sản phẩm.
- Các cảnh báo CSS `!important`/print giữ nguyên từ HTML. Không hạ lint gate; kiểm tra source drift khóa nguyên stylesheet. Hai suppression cục bộ có lý do accessibility: vùng bảng cuộn cần Tab và wrapper tooltip chỉ quan sát hover/focus của button.

## Trang mẫu và quy trình task sau

`bun run build:ui` xuất `output/ui-reference-dist/ui-reference.html` riêng; không nằm trong product `dist`, menu hay API routes. Có thể xem cục bộ bằng `bunx --no-install vite --host 127.0.0.1` rồi mở `/ui-reference.html`; không publish. Trang mẫu có controls/states/forms/table/stats/tabs/modal/drawer/theme và dữ liệu minh họa, không truy cập dữ liệu thật. `?fixture=1` là fixture common patterns phục vụ đối chiếu.

Task UI tiếp theo phải: xác định source pattern → dùng component hiện có → cập nhật kit nếu thiếu mẫu nhỏ trong phạm vi đã duyệt → kiểm tra cả light/dark/responsive/keyboard → ghi bằng chứng và giới hạn. Không sao chép CSS sang module khác hoặc thêm UI library/inline colors/fonts. Screen CSS chỉ chứa bố trí nội dung và breakpoint900/560.

## Reference cho checkout và CI

Bản sao nguyên byte của HTML đã duyệt nằm tại `tools/ui-reference/Quản lý Hội Thánh Tin Lành(1).html`. `scripts/ui-standard-check.ts` đọc bản này; `scripts/browser-check.sh` mount cùng thư mục vào `/work/reference` (read-only). Checkout độc lập không cần thư mục `../documents`. SHA256 vẫn phải khớp `web/ui/source.json` và browser gate; không cập nhật hash để vượt source drift.

HTML chỉ là nguồn đối chiếu cho kiểm tra, không được import vào ứng dụng hoặc product build. Nguồn gốc tại `documents/` trong `web/ui/source.json` được giữ nguyên để truy vết. Khi thay revision chuẩn phải duyệt lại trước khi cập nhật snapshot và provenance.

## Kiểm tra

- `bun run ui:check`: source SHA/CSS nguyên bản và cấm feature tự định nghĩa palette/font/breakpoint/component override. Guard này nhỏ, không chứng minh toàn bộ UX; reviewer vẫn phải xem ảnh/runtime.
- `bun run lint`, `bun run typecheck`, `bun run build`, `bun run build:ui`.
- `bun run test:ui`: Firefox local cô lập, common-pattern computed style/geometry, theme live/override, responsive quanh900/560 và keyboard/modal/drawer.
- `bun run test:browser` + `bun run test:browser:p1.2`: luồng thực với Mongo/Redis synthetic, quyền/CAS/idempotency/F22; không thay nghiệm thu thị giác.
- `bun test --timeout 30000 tests`: regression API. Backend phải giữ nguyên trong UI-STD-r1, đối chiếu baseline hash trong output.

Trạng thái thực tế và evidence được ghi trong `docs/project-state.md` và `docs/tasks/UI-STD-r1.md`; tài liệu chuẩn này không tự tuyên bố kiểm tra PASS hoặc human ACCEPTED.

## Caller kế thừa P2.1

P2.1-plan-r1 cho phép W12 Cấu hình dùng cùng renderer cho owner/user; route/context và quyền do caller cung cấp. Hai danh mục ban phục vụ/khu vực dùng Toolbar/TableFrame/Modal/Choice hiện có; CSS feature chỉ grid/gap/flex. Save tường minh và confirmation ngừng/khôi phục là adaptations được duyệt cùng mockup P2.1; không đổi stylesheet/icon nguồn. Browser suite P2.1 kiểm choice label là vùng chạm radio, cả hai theme và1440/901/900/560/390. Contracts tại engineering/P2.1-organization.md.

### Sửa spacing P2.1-r2

Sau human CHANGES_REQUESTED vì components nằm sát nhau, Field phải tự có layout cột và gap5px như `.form label` trong HTML, kể cả khi dùng ngoài `.form`. Input/select bên trong Field không nhận flex sizing từ ancestor toolbar; tránh flex-basis220px trở thành chiều cao. W12 nhóm cấu hình cách nhau18px, tiêu đề/nội dung12px, toolbar/bảng18px, tên ban/độ tuổi10px, dùng spacing tokens hiện có. Không thay source stylesheet/palette/font/breakpoint. Browser phải đo gap và giới hạn chiều cao control một dòng (36–44px thực tế ở ma trận r2), cùng ảnh đối chiếu. Kết quả và giới hạn tại task CHURCH-P2.1.


### P2.4-icon-plan-r1 — switcher dạng icon

Theo kế hoạch Khiêm duyệt, W04 dùng IconButton grid/Card và table/Bảng; table là glyph bổ sung vào shared catalog theo cùng SVG outline24/currentColor renderer. Giữ glyph grid/source CSS/hash, không palette/font/breakpoint mới. Tooltip/aria-label/pressed/disabled theo contracts hiện có; icon-only áp dụng hai nút đổi view, không thay rule menu AppShell icon + tên. Chi tiết và evidence tại task/engineering P2.4.

## W01 — P2.6 Tổng quan

P2.6 dùng hero/4KPI/visitors+birthdays/8quick icons/attendance+care/areas+rites theo HTML chuẩn; `web/ui/components/overview.tsx` là shared adapters, `web/overview.css` chỉ layout. [Contracts và khác biệt đã duyệt](engineering/P2.6-overview-qualification.md#w01-và-nguồn-ui). Tên hồ sơ dùng markup `.li .t b` block rồi detail, tránh tên/ngày dính cùng dòng. Menu Tổng quan active và icon+tên; hai quick actions nối W02/W15, sáu action tương lai disabled. Không chart/count giả, không suy mục sư từ account role. Rendered comparison cùng viewport/theme/local fonts với HTML nguồn; nội dung real synthetic và unavailable sections không phải pixel-identical bản demo.

## W05 — P3.1 điểm danh tay

Theo P3.1-plan-r1 đã duyệt: header/buổi/count/progress/list giữ source W05; shared AttendanceItem dùng semantic button aria-pressed và label trạng thái. AttendanceProgress chuyển inline source height8/surface-2/radius5/good fill vào adapters, width theo count, aria progressbar. Không đổi CSS source/hash. Feature attendance.css chỉ layout; form/modal/candidates/history dùng kit, menu icon+tên. QR scan disabled đến P3.2. [Contracts/runbook](engineering/P3.1-attendance.md). Technical rendered proof và human acceptance ghi riêng trong task/state.

## P4.4 — native list semantics

Theo ASCII P4.4 đã duyệt, `ContentList` dùng nguyên pattern `.list/.li/.t` của HTML nguồn, chuyển div thành ul/li cho semantics. Adapter `.ui-content-list` chỉ reset margin/padding/list-style mặc định của ul để giữ geometry; không đổi tokens/base/patterns, palette hoặc font. Visibility dùng `Choice` radio theo ASCII; feature CSS chỉ bố trí nội dung/actions. Bằng chứng UI thuộc task P4.4, chưa là human acceptance hoặc release.

## UI-COMPOSITION-r1

Khiêm duyệt trong P5.5-ui-r2-plan-r1/ASCII. Đây là adaptation chung cho composition, không đổi HTML source hash/tokens/base/patterns. Shared paragraph/heading margin0 vẫn giữ; container chịu trách nhiệm khoảng cách.

- `Stack` mặc định `space="section"`:18px giữa các nhóm nghiệp vụ. `space="content"`:12px giữa các khối trong nhóm. `space="compact"`:6px giữa các dòng metadata. Dùng token có sẵn, không thêm số spacing riêng ở feature.
- Stack sở hữu toàn bộ vertical rhythm: reset margin-block của con trực tiếp, giữ margin ngang và bố cục bên trong component. Điều này tránh cộng dồn gap với margin standalone của Stats/progress/header/actions; bên ngoài Stack các component giữ contract cũ.
- `ContentSection title` tạo semantic section/heading,12px heading→body và content stack. Nhóm metadata bên trong dùng Stack compact.
- `Card spacing="content|compact|section"` chọn layout rõ ràng cho card nhiều khối. Card có SectionHeader + một body layout hiện hữu giữ12px header/body; card KPI/source pattern, AuthCard (brand/heading/form, gap16 đã có) và grid/table/KeyValueList giữ layout chuyên biệt. Không tự gán gap cho mọi card hay dùng margin đại trà.
- Modal/Drawer dùng shared `ui-dialog-content` Stack section cho các trạng thái/nội dung độc lập. Caller nhóm các dòng mô tả liên quan bằng Stack compact; nhóm hành động dùng DialogActions/layout actions hiện có. Form trong dialog đã có gap12. Heading dialog giữ contract riêng, không đổi Toolbar/Field alignment AFTER_P8.
- Không coi Fragment, conditional, map hoặc một wrapper rỗng là layout. Không dùng br, nbsp hoặc margin theo từng dòng để che lỗi. Không dựng nested Card chỉ để thêm gap.

Gate source sẽ kiểm Card nhiều khối thiếu spacing/layout rõ ràng; exceptions phải có cấu trúc/layout thực và lý do, không blanket disable. Modal/Drawer được bảo đảm ở renderer chung. Gate áp dụng cả shared components/reference; EmptyState có action dùng content gap12 và nhóm action riêng, còn EmptyState không có action giữ markup trước đó. Source guard không hiểu đầy đủ ý nghĩa của mọi nhóm; gate rendered phải đo khoảng cách thật giữa các phần tử đang hiển thị và xem ảnh, bao gồm các nhánh conditional của luồng được thay đổi. Source/functional PASS không là visual acceptance.

Mỗi UI handoff nêu các vùng/states đã đo, actual gaps, ảnh desktop/mobile/light/dark và giới hạn chưa kiểm tra. Giữ technical receipts lịch sử; không rewrite PASS cũ thành bằng chứng cho revision mới.

### Giữ diện tích nội dung trong khung sửa ô

Khung sửa ô văn bản trên desktop dành trọn vùng bên trong cho trường nhập. Trường ngắn dùng một dòng và tự cao lên theo nội dung nhiều dòng. Cụm thao tác nằm trên đường viền trên, chừa đoạn viền ở hai bên và nằm ngoài vùng gõ. Khi ô có lỗi, cụm gồm dấu `!` để xem chi tiết và `↶` để hoàn tác. Tooltip lỗi mở khi hover hoặc focus bàn phím, nằm ngoài khung sửa. Ô lỗi ở chế độ xem chỉ hiện Hoàn tác trên mép khi hover hoặc focus.

Bài học từ prototype đầu là thu nhỏ icon vẫn làm mất chiều ngang nếu dành một cột riêng cho icon. Nới khung để bù chuyển phần diện tích bị chiếm sang bảng xung quanh. Khi duyệt một sửa đổi tương tự, đo chiều rộng vùng nhập, kích thước toàn khung và chiều cao hàng trước và sau khi hiện thao tác hoặc tooltip. Xem ảnh chế độ sáng và tối, kiểm cả câu ngắn, văn bản nhiều dòng và ô sát mép viewport. Cụm thao tác và tooltip phải giữ nguyên các số đo và tránh che vùng gõ.

Cột thao tác giữ các lệnh cấp dòng khi mở khung sửa riêng ô. DateTime và danh sách tìm chọn dùng các điều khiển nằm trong cùng khung. Chuyển focus giữa các điều khiển hoặc chọn một kết quả vẫn thuộc phiên sửa ô. Bảng kiểm tra giá trị và tự lưu một lần khi rời toàn bộ khung.
