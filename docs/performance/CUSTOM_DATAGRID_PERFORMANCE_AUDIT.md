# Điều tra hiệu năng DataGrid của Church CMS

**Phiên bản báo cáo** r1 · **Mã nguồn** `08c9455e0cecd261262f58f65c9cf5b88565b819` (`main`) · **Trạng thái** Khiêm đã duyệt báo cáo. Mốc kiểm cho gói cải thiện đầu tiên là **500 hàng đã nạp**.

## 1. Tóm tắt

**Hai nút thắt lớn nhất đã xác minh** là số hàng và hai giao diện responsive cùng được gắn, và việc render toàn lưới khi sửa một ô. Với bản build ứng dụng và dữ liệu tổng hợp, Thuộc viên mở ở 25 hàng trong khoảng **106–119 ms**. Sau khi nạp **500 hàng**, một ký tự tới khung hình đo được có trung vị **186 ms**, so với **26 ms** ở 25 hàng. Phép thử lưới tổng hợp 1.000 × 20 có **175.174 phần tử DOM** và mở trong **3,03 s**. Số đo Thuộc viên dùng phân trang, còn fixture đưa toàn bộ dữ liệu vào lưới ngay khi mở.

Phạm vi đã rà gồm React, DOM, trình duyệt, sự kiện, luồng chính, sửa ô, bộ nhớ và mạng. Báo cáo đề xuất ba bước đầu là giới hạn lượng giao diện được gắn, giảm công việc khi gõ hoặc di chuyển chọn ô, rồi giảm số lần đo văn bản. Thứ tự chi tiết phụ thuộc số hàng mà Hội Thánh cần giữ trên cùng một màn hình. Chưa có mục tiêu tải được duyệt cho 5.000 hoặc 10.000 hàng gắn đồng thời.

## 2. Kiến trúc và các điểm gọi

React 19.2.0 dựng bảng bằng `table`, `thead`, `tbody`, `tr` và `td`. CSS dùng `table-layout: fixed` với độ rộng cột theo CSS. Khung cuộn giới hạn chiều cao hiển thị. Trình duyệt vẫn gắn tất cả các hàng mà màn cha chuyển vào. Mép trái của cột thao tác luôn được ghim. Người dùng có thể ghim thêm hàng và cột. Mỗi bảng có tối đa một khung sửa **riêng ô desktop** đang mở. Chế độ sửa dòng mới hoặc sửa cả dòng có thể tạo nhiều control của **dòng đang sửa**. [Lưới](../../web/ui/components/workbook-grid.tsx#L155) · [CSS](../../web/ui/components/workbook-grid.css#L57) · [Tùy chọn ghim](../../web/workbook-sheet-grid.tsx#L88).

`WorkbookGrid` nhận dữ liệu, callback sắp xếp, đổi cột và sửa ô. Các màn nghiệp vụ sở hữu trang dữ liệu, sắp xếp, bản nháp, phiên bản và lưu. `WorkbookSheetGrid` là lớp ghép bảng desktop với thẻ mobile và dùng `useWorkbookLayout` để quản lý cấu hình. Thuộc viên, nghiệp vụ và tài khoản ghép hai giao diện trực tiếp. ExcelJS nằm ở máy chủ cho trao đổi tệp. [Giao diện ghép](../../web/workbook-sheet-grid.tsx#L129) · [Xử lý XLSX](../../api/data-exchange/files.ts#L140).

```mermaid
flowchart TD
  App["ChurchApp hoặc Owner"] --> P["ProfileWorkbook"]
  P --> O["OperationalWorkbook · 8 bảng nghiệp vụ"]
  P --> A["AccountWorkbook · Tài khoản"]
  P --> H["Lịch giảng và sinh hoạt"]
  P --> T["Chương trình ban"]
  P --> R["Cầu thay"]
  P --> F["Tài chính"]
  H --> S["WorkbookSheetGrid và useWorkbookLayout"]
  T --> PG["ProgramWorkbookGrid"]
  R --> RG["PrayerWorkbookGrid"]
  PG --> S
  RG --> S
  F --> S
  P --> G["WorkbookGrid · bảng HTML"]
  O --> G
  A --> G
  S --> G
  P --> M["Danh sách hoặc thẻ mobile"]
  O --> M
  A --> M
  S --> M
  G --> C["WorkbookCellText · đo và rút gọn"]
  M --> C
  G --> E["WorkbookInlineEditor · một khung theo ô"]
  E --> I["WorkbookTextEditor hoặc control theo kiểu"]
  P --> N["tenantRequest / useTenantMutation"]
  O --> N
  A --> N
  H --> N
  T --> N
  R --> N
  F --> N
  N --> DB["API nghiệp vụ · MongoDB"]
```

| Nơi dùng | Trạng thái và cách tải | Cách sửa đặc trưng và phạm vi xác minh |
|---|---|---|
| **Thuộc viên, Thân hữu** | `ProfileWorkbook` giữ trang, tìm chung, cột, ghim, sắp xếp, bản nháp. API sắp xếp/lọc, nối trang bằng **Xem thêm**. Có 18 cột và 13 cột dữ liệu tương ứng. | Sửa ô, sửa cả dòng hoặc thêm dòng. Khi thành công đọc lại trang đầu. Đã đo với phản hồi API tổng hợp. [Màn](../../web/profile-workbook.tsx#L213) · [Cột](../../web/profile-sheet-fields.tsx#L49) |
| **Chăm sóc** gồm Ca thăm viếng, Lần thăm, Nhu cầu, Gợi ý. **Lễ nghi, Hôn phối, Tang lễ, Gia đình** | `OperationalWorkbook` giữ bản nháp, trang và cấu hình. Gọi `/workbook/:table` và nối trang. Gợi ý có bước đánh giá phân lô riêng. | Có sửa ô tùy quyền, loại cột và trạng thái. Có ô tra cứu, thông báo dạng danh sách và thao tác nghiệp vụ. Phân tích mã. [Màn](../../web/operational-workbook.tsx#L141) · [Danh mục bảng](../../api/workbook/columns.ts#L1) |
| **Tài khoản** | `AccountWorkbook` quản lý phân trang, sắp xếp, bản nháp thêm dòng và hành động tài khoản. API Owner. | Lưới xem không bật `canEdit` cho ô. Tạo dòng và các thao tác tài khoản có control riêng. Phân tích mã. [Màn](../../web/account-workbook.tsx#L182) · [Lưới](../../web/account-workbook.tsx#L484) |
| **Lịch giảng và sinh hoạt** | `Scheduling` giữ danh sách sáu tuần, tuần và cursor của từng danh sách. Lưới dùng phần lịch đang chọn. | Hành động mở chi tiết hoặc sửa theo biểu mẫu. Phân tích mã, gồm tái tải hai khung thời gian. [Tải dữ liệu](../../web/scheduling.tsx#L252) · [Lưới](../../web/scheduling.tsx#L630) |
| **Chương trình ban** | Danh sách bản nháp qua API. Lưới tiết mục nhận mảng của một bản đang mở. API giới hạn **50 tiết mục** khi ghi. | Sửa ô trong bản nháp chỉ cập nhật mảng cục bộ. Xem trước và xác nhận mới đi qua luồng ghi chương trình. Phân tích mã. [Lưới](../../web/program-workbook-grid.tsx#L89) · [Điểm gọi](../../web/programs.tsx#L652) · [Giới hạn](../../api/programs/validation.ts#L27) |
| **Cầu thay** | `Prayers` điều khiển lọc, thứ tự, phân trang và quyền. POST truy vấn sheet. Nối các trang bằng `Map`. | Lưới xem. Sửa theo luồng phiếu và xác nhận. Tìm chung gọi chế độ `shared-search`. Phân tích mã. [Truy vấn](../../web/prayers.tsx#L207) · [Lưới](../../web/prayer-workbook-grid.tsx#L23) · [API](../../api/prayers/service.ts#L213) |
| **Tài chính** gồm Tên quỹ, Thu/dâng hiến, Đề xuất chi, Chi, Sổ quỹ, Kỳ | `FinanceWorkbook` dùng trang Trước/Tiếp thay vì nối hàng. Kỳ dùng danh sách giới hạn theo năm rồi lọc và đổi chiều tại máy khách. | Lưới xem và mở biểu mẫu nghiệp vụ. Trường tiền trong phiếu nằm ngoài lưới dùng chung. Phân tích mã. [Tải và lọc](../../web/finance-workbook.tsx#L203) · [Lưới](../../web/finance-workbook.tsx#L364) · [Nhánh tài chính](../../web/profile-workbook.tsx#L1263) |

## 3. Luồng trạng thái và một lần sửa ô

```mermaid
flowchart LR
  Ctx["Ngữ cảnh và quyền"] --> Q["Query · sheet, sắp xếp, bộ lọc, cursor"]
  Q --> Api["Đọc trang từ API"]
  Api --> Page["page.items · bản dữ liệu đã lưu"]
  Page --> Draw["Định dạng hàng và ô"]
  Draw --> D["Bảng desktop"]
  Draw --> M["Thẻ mobile"]
  Sel["selected · ID hàng và cột"] --> D
  Off["offsets · vị trí ghim"] --> D
  Draft["draft · giá trị đang nhập và version"] --> E["Khung sửa ô"]
  Draft --> Draw
  E --> Save["Yêu cầu lưu khi rời ô"]
  Save --> ApiWrite["Ghi với If-Match và Idempotency-Key"]
  ApiWrite -->|Thành công| Api
  ApiWrite -->|Ô lỗi hoặc xung đột| Issue["Giữ giá trị lỗi và cho Hoàn tác"]
  Issue --> Draw
```

```mermaid
sequenceDiagram
  actor U as Người dùng
  participant G as WorkbookGrid
  participant P as ProfileWorkbook
  participant E as WorkbookInlineEditor
  participant B as Trình duyệt
  participant A as API Thuộc viên
  U->>G: Nhấp đúp vào ô hoặc Enter
  G->>G: Giữ td trong anchor
  G->>P: onEdit · tìm hàng theo ID, tạo draft
  P->>E: Render editor theo kiểu
  E->>B: Commit DOM, đo ô và khung, focus control
  U->>E: Gõ ký tự
  E->>P: onChange · cập nhật draft và lỗi trường
  P->>G: Render lại cả hai nhánh với props mới
  G->>B: React chỉ commit các thay đổi DOM cần thiết
  E->>B: Layout effect · độ cao textarea, vị trí khung
  U->>E: Enter hoặc rời khung
  E->>P: onSave một lần khi hợp lệ
  P->>A: PATCH với If-Match và Idempotency-Key
  A-->>P: Kết quả sau ghi hoặc lỗi
  P->>A: Thành công thì đọc lại trang đầu
  A-->>P: Hàng và cursor mới
```

1. **Chọn và mở.** Focus gọi `setSelected`. Phím hướng lấy ô theo chỉ số trong bảng và chuyển focus. Enter bỏ qua IME đang ghép chữ và lần lặp. `activate` kiểm khả năng sửa, lưu anchor rồi gọi màn cha. Màn cha tìm hàng và tạo draft. `useLayoutEffect` đặt vị trí và focus sau commit. [Điều hướng](../../web/ui/components/workbook-grid.tsx#L107) · [Bản nháp](../../web/profile-workbook.tsx#L606) · [Focus](../../web/ui/components/workbook-inline-editor.tsx#L76).
2. **Gõ.** Textarea điều khiển nhận input, chuẩn hóa xuống dòng đối với trường một dòng rồi gọi `onChange`. Thuộc viên cập nhật cả `draft.values` và đối tượng lỗi trường. React có thể gộp các cập nhật trong một sự kiện. Mỗi lượt render vẫn dựng props, hàng, ô và cả nhánh mobile. React so sánh key/props để tái sử dụng DOM. Ước lượng render bằng số callback và React Profiler. Phép đếm mutation cho biết DOM thực sự đổi ở đâu. [Textarea](../../web/ui/components/workbook-cell-text.tsx#L73) · [Cập nhật draft](../../web/profile-workbook.tsx#L902) · [Hai nhánh](../../web/profile-workbook.tsx#L1419).
3. **Rời khung.** `requested`, `locked` và guard của mutation chống gọi lưu lặp từ blur, click và thao tác đang xử lý. `input:invalid` được kiểm khi rời ô. Tên rỗng được kiểm khi lưu. Chuỗi gõ văn bản thông thường không gọi API. Ô tra cứu có timer 200 ms và hủy tìm cũ. [Khung sửa](../../web/ui/components/workbook-inline-editor.tsx#L132) · [Lưu](../../web/profile-workbook.tsx#L745) · [Tra cứu](../../web/workbook-fields.tsx#L98).
4. **Ghi và xác nhận.** Mutation chờ kết quả API. Dùng `If-Match`, khóa gửi và khóa idempotency. Lần gọi ghi đầu có thể lấy CSRF nếu chưa có. API Thuộc viên xác định quyền, kiểm version trong thao tác ghi, ghi lịch sử và trả kết quả. Khi đọc lại trang, draft không còn. Với lỗi ô có thể khôi phục, Hoàn tác đọc hàng hiện tại trước khi xóa lỗi. Khi mất phản hồi, cơ chế đối soát giữ ý định và khóa đã dùng. [Client](../../web/tenant-mutation.ts#L108) · [CSRF](../../web/api.ts#L40) · [Router](../../api/app.ts#L1865) · [Ghi](../../api/members/service.ts#L723) · [Hoàn tác](../../web/profile-workbook.tsx#L644).

## 4. Độ phức tạp và luồng trình duyệt

Ký hiệu `R` là số hàng đang giữ trong giao diện, `C` là cột dữ liệu, `P` là kích thước trang thêm, `T` là số phiên bản `WorkbookCellText` đang gắn, `L` là độ dài chữ, `K` là số phần tử word/grapheme và `B` là số hàng ghim.

| Phần việc | Chi phí theo mã nguồn | Bằng chứng và phạm vi |
|---|---|---|
| Tạo hàng, ô desktop | `Θ(R × C)` lượt tạo ô, cùng chi phí render nội dung. `R × (C+1)` ô body gồm cột thao tác. Desktop có ít nhất `R + R × (C+1) + (C+1) + 3` phần tử cấu trúc từ table xuống. Chưa gồm wrapper, button, SVG, span. | `position` là O(1) mỗi ô. `selected` tìm hàng `O(R)` ở trường hợp xấu. Handler mới theo mỗi ô làm tăng phân bổ và so sánh props. React DOM có cơ chế sự kiện của React. Việc tạo closure không chứng minh có 4 native listeners riêng trên từng `td`. [Vòng lặp](../../web/ui/components/workbook-grid.tsx#L239) |
| Nhánh mobile song song | `Θ(R × C)` trường. Mỗi trường của adapter thêm 3 phần tử `div/dt/dd` trước phần hiển thị. Mỗi ô chữ thường thêm 2 span, thêm 1 span cho trình đọc màn hình khi rút gọn. | Nếu mọi ô đi qua `WorkbookCellText`, hai nhánh có khoảng `2RC + R` instance. Với văn bản lồng trong ô thông báo có thể cao hơn. `display:none` giảm phần hiển thị của nhánh ẩn. React, DOM và đăng ký observer vẫn tồn tại. [Adapter](../../web/workbook-sheet-grid.tsx#L168) · [CSS mobile](../../web/profile-workbook.css#L68) |
| Định dạng và đo chữ | Chuẩn hóa khoảng trắng `O(L)`. Ca tràn tạo ranh giới `O(K)` và thử `O(log K)` lần đo prefix. Mỗi lần đo xử lý chuỗi có thể dài đến `L`, cho mô hình bảo thủ `O(L log K)` với giả định chi phí đo tuyến tính. Thuật toán nội bộ Canvas chưa đo riêng. | Mỗi ô có layout effect và nguồn notification cỡ `O(T)`. Nếu chiều rộng bằng 0, bỏ qua đọc font và canvas. Giá trị `visible` bằng như cũ trả lại state cũ. [Đo chữ](../../web/ui/components/workbook-cell-text.tsx#L20) · [Cắt chữ](../../web/ui/components/workbook-text.ts#L9) |
| Ghim, kéo thả và cuộn | Mỗi lần effect ghim chạy, `Array.from(...rows).slice(0,B)` duyệt `O(R)`. Đo callback `O(C+B)`. Thay offsets bằng object mới yêu cầu render lưới. `dragover` chỉ kiểm ref và gọi `preventDefault`. Đổi cột diễn ra khi thả hoặc Alt+mũi tên. | CSS native scroll/sticky. Khung sửa mở thì có thêm listener scroll capture và resize trực tiếp. Có đo lại vị trí ở mọi commit editor. [Đo ghim](../../web/ui/components/workbook-grid.tsx#L72) · [Kéo thả](../../web/ui/components/workbook-grid.tsx#L189) · [Khung sửa](../../web/ui/components/workbook-inline-editor.tsx#L80) |
| Lọc/sắp xếp | Hầu hết các lưới gửi API theo cursor. MongoDB dùng lọc, khóa sắp xếp, `_id` làm khóa phụ và giới hạn `limit + 1`. Trường tính hoặc trường liên kết có thể cần pipeline trước sort. | Trường hợp MongoDB dùng index hay sort blocking cần `explain executionStats` trên DB tổng hợp và dữ liệu đại diện. Tiết mục và Kỳ là ngoại lệ client. [Thuộc viên](../../api/members/queries.ts#L214) · [Nghiệp vụ](../../api/workbook/read.ts#L418) · [Kỳ](../../web/finance-workbook.tsx#L245) |
| Tra cột và nối trang | `useWorkbookLayout` tra danh sách cột theo ID bằng `flatMap/filter` tối đa `O(C²)`. `OperationalWorkbook` tra cột bằng `find/some` trong đường render từng ô, tối đa `O(RC²)`. Nối trang Thuộc viên, nghiệp vụ và tài khoản chống trùng bằng `filter/some`, xấu nhất `O(RP)` mỗi lượt cộng sao chép `O(R+P)`. | Quy mô cột thật nhỏ. Tách chi phí thuật toán khỏi chi phí render khi quyết định sửa. Lịch và Cầu thay đã dùng `Map` cho nối trang. [Layout](../../web/workbook-sheet-grid.tsx#L26) · [Tra cột](../../web/operational-workbook.tsx#L686) · [Nối trang](../../web/profile-workbook.tsx#L567) |
| Tiết mục | `rows.indexOf(row)` và `rows.findIndex` cho vị trí dẫn đến `O(R²)` mỗi lượt trước phần so sánh sắp xếp. Sắp theo vị trí giảm dần có upper bound `O(R² log R)` nếu sort cần `O(R log R)` so sánh. Tên người chế độ member có thể tra tuyến tính trong `people` cho mỗi lần so sánh. | 50 tiết mục là giới hạn ghi. Chưa đủ bằng chứng về độ trễ ở giới hạn này. [Định dạng và sort](../../web/program-workbook-grid.tsx#L117) · [Ánh xạ](../../web/program-workbook-grid.tsx#L208) · [Tra tên](../../api/workbook/worship-columns.ts#L34) |
| Sao chép/dán hàng loạt | Grid lưu tối đa 1 tọa độ chọn. Không có mô hình vùng chọn, xử lý clipboard ma trận, serialize TSV hay đổi độ rộng cột bằng tay. | Chọn chữ native, clipboard thông tin tài khoản, paste vào trường tiền và nhập/xuất CSV/XLSX là luồng riêng. Import `WorkbookTransfer` render preview theo giới hạn hiển thị và chờ ghi từng dòng ở chế độ ghi qua API. [Chọn ô](../../web/ui/components/workbook-grid.tsx#L61) · [Clipboard tài khoản](../../web/account-workbook-fields.tsx#L143) · [Ghi từng dòng](../../web/workbook-transfer.tsx#L118) |

### Phân biệt render, commit, layout và paint

Luồng chính nhận sự kiện, chạy qua handler và React render. Trong commit, React cập nhật các nút/thuộc tính thay đổi, sau đó chạy layout effects. `getBoundingClientRect()`, `getComputedStyle()`, `getClientRects()` và `scrollHeight` có thể buộc trình duyệt cập nhật hình học khi CSS đang chờ tính. Khung sửa có đường đọc ô → ghi độ rộng/chiều cao tối đa → đọc chiều cao khung → ghi vị trí. Textarea đọc chiều rộng và CSS, ghi chiều cao `auto`, đọc `scrollHeight`, rồi ghi chiều cao mới. Hai đường này được kiểm với trace. `offsetWidth/offsetHeight/clientWidth/clientHeight/scrollWidth/scrollHeight` trong báo cáo đo kích thước dùng riêng trong bộ đo, ngoại trừ `input.scrollHeight` trong mã ứng dụng của năm file chính. Các helper đo tooltip và feedback nằm ngoài vòng lặp hiển thị ô thường. [Vị trí khung](../../web/ui/components/workbook-inline-editor.tsx#L80) · [Độ cao textarea](../../web/ui/components/workbook-cell-text.tsx#L84).

CSS `sticky`, lớp nền khi hover cả hàng và shadow khung sửa có thể làm tăng paint. `table-layout: fixed` tránh mô hình auto tính bề rộng cột từ nội dung toàn bảng. Rà CSS thấy span trợ năng bị ẩn bằng style, icon đổi cột có thể trong suốt và nút Hoàn tác tồn tại trong ô đã lỗi. Chưa quy mức độ chậm chung cho các chi tiết đó khi chưa cô lập được. [CSS](../../web/ui/components/workbook-grid.css#L62) · [CSS Hoàn tác](../../web/ui/components/workbook-grid.css#L126) · [CSS khung sửa](../../web/ui/components/workbook-grid.css#L245).

## 5. Ma trận độ phủ

| Nhóm | Phép kiểm | Kết quả hoặc giới hạn |
|---|---|---|
| A. React | Theo dõi props, keys, state, effect, context, input và phím hướng. Đo callback ô, Profiler và mutation. | Key hàng ID, key cột ID. Không thấy key theo index cho hàng hoặc cột chính. Khi màn bỏ trang hoặc chuyển module, mount/unmount là hành vi quan sát được/được chỉ ra ở nơi sở hữu trang. Không có store chọn ô ngoài component. Context phản hồi do màn cha dùng, không thấy cascade toàn ô từ React context riêng của Grid. |
| B. DOM | Đếm hàng, ô, nút gồm text và phần tử, nhánh ẩn, editor và chiều rộng/vùng cuộn. | Hai chiều đều không ảo hóa. Một editor overlay desktop khi hoạt động. Cỡ lớn kiểm trong fixture với nhánh được nêu ở bảng đo. |
| C. Trình duyệt | Đọc CSS, DOM read/write, native scroll, resize/observer. CDP layout và trace Paint. | Phân tích được đường đọc sau ghi lúc sửa. Hiệu ứng sticky riêng và cuộn khi đang mở khung cần so sánh thêm nếu tiếp cận phần đó. |
| D. Sự kiện | Wheel, scroll ngang/dọc, phím hướng, input, kéo/thả và Alt+mũi tên. Rà listener và cleanup. | Không thấy `pointermove`/`mousemove` cho lưới. `pointerdown/up/cancel/click` chỉ ở khung đang mở. Không có thao tác resize cột do người dùng. `ResizeObserver` phản ứng khi kích thước thực thay đổi. |
| E. Luồng chính | Đo long task >50 ms, sắp xếp, lọc, định dạng và khởi tạo. | Sort/filter của fixture là điều khiển tổng hợp để quan sát phản ứng của lưới. Đo màn Thuộc viên đi qua API fixture, chưa đo truy vấn thực. Không áp dụng sao chép/dán ma trận. |
| F. Sửa ô | Mở, focus, gõ liên tục, lưu, đọc lại và đổi sheet. Rà version, dễ lặp và đối soát. | Đã quan sát yêu cầu thật của mã frontend với phản hồi tổng hợp. Luồng ghi đồng thời, mất ACK và xung đột được rà mã. Kiểm tích hợp backend chưa dùng để xác thực số đo. |
| G. Bộ nhớ | Đo heap, số nút và listeners sau lặp mount/unmount có GC. Rà cleanup, khung lỗi và cache. | Phép kiểm bộ đếm hữu hạn. Chưa phân tích heap snapshot/dominator hoặc tải kéo dài với dữ liệu đại diện. |
| H. Mạng | Ghi method/path/query và kích thước phản hồi dữ liệu tổng hợp. Rà 12 sheet, loại quyền, phân trang và lệnh ghi. | Xác định lượt đọc phản hồi sau PATCH, tìm nhiều sheet và nhánh có thể gửi lại lượt đọc. Chưa có RTT, kích thước nén hoặc query plan sản xuất. |

## 6. Đo trên trình duyệt

### Cách đo

- **Môi trường.** Chrome headless 159.0.8154.113 trên macOS ARM64, viewport chính 1440 × 1000 px. Playwright 1.56.1. React 19.2.0, Vite production, không bọc Strict Mode. Mỗi lượt dùng browser context mới. Phép đo React dùng bundle profiling riêng. Thời gian ở bundle profiling có chi phí instrumentation.
- **Bản build ứng dụng.** Điều hướng đến `/FIXTURE/workbook`, chạy ChurchApp/Thuộc viên thật và lấy dữ liệu qua route Playwright tại localhost giả lập. Mọi URL ngoài origin tổng hợp đều bị chặn. Có 1.000 hồ sơ tổng hợp cho từng loại, 25 hàng mỗi trang. Đo khi mở ở 25 hàng, nạp bốn trang đến 100 và 20 trang đến 500. Tên và cột đơn giản để lặp lại phép đo. Thời gian mạng và quyền backend nằm ngoài mô hình fixture.
- **Lưới tổng hợp.** Dùng `WorkbookSheetGrid` để đo hai nhánh và `WorkbookGrid` để đo chỉ bảng. Cứ bốn ô có một ô chữ tiếng Việt dài. Đối chứng `plain` thay cụm đo chữ bằng hai span có CSS tương tự, không đo/rút gọn. Ở phép đối chứng chính 1.000 × 20, hai cấu hình một và hai nhánh đều để 0 hàng/cột ghim thêm. Hai cấu hình core/stress khác được ghi riêng trong dữ liệu.
- **Chỉ số.** Mở bảng tính từ navigation đến lần animation frame thứ hai sau khi thấy hàng đầu qua MutationObserver. Chỉ số gồm tải bundle fixture và thời gian tới khung hình kế tiếp. CPU, layout và style lấy delta CDP, còn Paint lấy từ trace của renderer. `JSHeapUsedSize` đo heap JS tại điểm lấy mẫu và có thể dao động theo GC, không đại diện cả bộ nhớ tiến trình. Long task lấy từ PerformanceObserver, ngưỡng trên 50 ms. Khi gõ, `event.timeStamp` đến sau hai rAF là chỉ báo độ trễ có cả thời gian đợi frame, không phải INP. Với các thao tác khác, thời gian đầu-cuối có cả đợi trong trình điều khiển Playwright. Số lần render/commit và số mutation là các chỉ số riêng.
- **Cuộn.** Wheel tổng hợp rồi cuộn hai chiều trong khoảng 420 ms trên các frame, ghi p95 khoảng cách giữa hai rAF và xác nhận scroll position. Kết quả mô tả nhịp frame của phép thử headless, không đại diện FPS hiển thị trên thiết bị. Đo mở editor và đổi kích thước viewport riêng. Thao tác kéo đổi độ rộng cột, chọn vùng và clipboard ma trận được đánh dấu **Không áp dụng**.
- **Tái hiện.** Dùng gói bằng chứng đi cùng báo cáo, chạy lệnh trong README và sử dụng các mẫu JSONL theo tên phép đo. Gói có fixture, script đo, script tóm tắt và kết quả từng lượt. Vào `full` để đo luồng ứng dụng, `matrix` và `compare` để đối chứng DOM/ô chữ, `profileclean` để đo React, `traceforces` để quy Layout cho phép đọc DOM. Các lần lỗi và giới hạn timeout được giữ trong số liệu gốc.

### Bốn tải được yêu cầu

Các số thời gian đơn trong bảng là **trung vị** nếu có n ≥ 3. Số nút gồm text node và phần tử HTML/SVG thuộc root fixture. Ô dữ liệu chưa gồm 1 ô thao tác mỗi hàng.

| Tải và biến thể | n | Mở lưới, ms (min–max) | Hàng / ô | Phần tử / nút DOM | JS heap, MiB | Layout / style, ms | Long task dài nhất, ms |
|---|---:|---:|---:|---:|---:|---:|---:|
| 100 × 10, hai nhánh với ô chữ | 3 | 121 (110–124) | 100 / 1.000 | 9.344 / 12.917 | 9,62 | 15,5 / 4,3 | 56 |
| 100 × 10, chỉ bảng với ô chữ, ghim thêm 1 hàng/cột | 3 | 100 (96–106) | 100 / 1.000 | 3.641 / 5.014 | 6,92 | 14,5 / 4,3 | 0 |
| 1.000 × 20, hai nhánh với ô chữ | 3 | 3.030 (3.020–3.064) | 1.000 / 20.000 | 175.174 / 243.217 | 125,75 | 191,6 / 69,0 | 2.628 |
| 1.000 × 20, chỉ bảng với ô chữ, không ghim thêm | 3 | 1.397 (1.378–1.398) | 1.000 / 20.000 | 68.171 / 94.214 | 84,07 | 198,1 / 56,9 | 993 |
| 1.000 × 20, chỉ bảng với span thuần, không ghim thêm | 3 | 352 (348–353) | 1.000 / 20.000 | 63.171 / 84.214 | 39,61 | 122,2 / 43,0 | 247 |
| 5.000 × 30, chỉ bảng với ô chữ | 1 | Chờ mốc ready quá 50.000 ms | Chưa đo | Chưa đo | Chưa đo | Chưa đo | Chưa đo |
| 5.000 × 30, chỉ bảng với span thuần, ghim thêm 1 hàng/cột | 1 | 2.324 | 5.000 / 150.000 | 465.251 / 620.314 | 275,76 | 922,1 / 348,1 | 1.743 |
| 10.000 × 50, chỉ bảng với span thuần, ghim thêm 1 hàng/cột | 1 | 7.427 | 10.000 / 500.000 | 1.530.411 / 2.040.514 | 889,16 | 2.920,3 / 1.132,3 | 5.650 |

`0` long task nghĩa là không thu được sự kiện trên 50 ms trong cửa sổ đo. Mẫu 5.000 × 30 với ô chữ hết thời gian chờ của phép đo. Không có mốc ready hợp lệ để báo thời gian render hay phân tích nguyên nhân riêng cho mẫu này. Hai mẫu lớn với span chỉ đo lúc mở. Dùng span thuần làm đối chứng để thấy chi phí nền của HTML table và DOM tại tải lớn. Giá trị không đại diện cách ứng dụng cắt chữ trong sản phẩm. CPU ScriptDuration ban đầu ở 1.000 × 20 lần lượt là khoảng **2.646 ms**, **1.019 ms** và **126 ms** cho các cấu hình hai nhánh, một nhánh có ô chữ và một nhánh span. Ở 1.000 × 20, 107.001 phần tử trong lưới tổng hợp nằm ở nhánh mobile ẩn. Tính theo phần tử hiển thị ở root phải tra đúng nhánh dữ liệu, tránh chọn nhầm nhãn CSS tương tự ở header.

### Luồng Thuộc viên qua bản build ứng dụng

Dùng số của các lượt `full`. Mọi kỳ đo tiếp theo giữ định dạng tên và mảng dữ liệu tổng hợp tương đương. **Thời gian mở** 106,1–118,6 ms ở nhóm ba lượt dành cho 25 hàng, trung vị **115,2 ms**. CDP layout ban đầu của toàn bộ tám lượt full khoảng **11,2 ms**, style khoảng **3,8 ms**. Không có long task từ lúc điều hướng tới lúc thấy bảng đầu tiên trong tám lượt full.

| Mẫu Thuộc viên | 25 hàng, n=3 | 100 hàng sau nạp, n=3 | 500 hàng sau nạp, n=2 |
|---|---:|---:|---:|
| Số ô dữ liệu và phần tử root | 450 / 4.398 | 1.800 / 16.773 | 9.000 / 82.773 |
| Heap JS, MiB (khoảng) | 6,67–6,68 | 23,51–23,56 | 98,25–178,54 |
| Lượt **Xem thêm** cuối đến khi đếm đủ hàng, ms | — | 64,2 | 290,1 |
| p95 khoảng cách rAF khi cuộn, ms | 16,7–16,8 | 16,7–16,8 | 16,7–16,8 |
| Phím phải đến sau hai rAF, ms | 23,1 | 21,1 | 29,7 |
| Nhấp đúp mở editor đến sau hai rAF, ms | 26,8 | 30,1 | 94,8 |
| Ký tự đến sau hai rAF, ms | 25,6 | 31,9 | 186,2 |
| Gõ 5 ký tự, long task / dài nhất, ms | 0 / — | 0 / — | 10 / 71 |
| Enter đến khi thấy dữ liệu lưu và khung đóng, ms | 63,5 | 115,3 | 799,3 |
| Sắp xếp đến khi thấy thứ tự từ API fixture, ms | 98,6 | 98,8 | 96,2 |
| Tìm đến khi hiện nhóm kết quả, gồm debounce 250 ms, ms | 331,7 | 332,1 | 331,1 |
| Đổi sang Thân hữu, ms | 66,0 | 65,7 | 66,7 |

Cột 500 hàng có 10 mẫu ký tự qua hai lượt, biên **96,8–253 ms** và 10 long task **54–71 ms** trong giai đoạn gõ. Bảng desktop không có mutation theo observer trong giai đoạn gõ. Hai lượt có 5 mutation `childList` ở editor đang mở và 5 ở nhánh mobile. Mẫu đơn giao diện 25 hàng cho thấy width editor **300 px**, textarea **278 px**, focus vào textarea, một editor overlay. **Xem thêm**, drag/drop ở fixture và Alt+mũi tên đều có kết quả trong JSONL. Phép cuộn khi đang sửa chưa chạy. Đo kéo/thả trên fixture và một lượt trên bản build ứng dụng. Ở lượt ứng dụng sau khi chuyển Thân hữu, Alt+mũi tên đưa Giới tính lên trước và kéo/thả đưa Họ và tên về vị trí đầu.

Mẫu Thuộc viên 25 hàng lúc mở có **2.576 phần tử** trong nhánh mobile đang ẩn, thuộc 4.398 phần tử root. Sau khi đổi sang Thân hữu và nạp tới 50 hàng, nhánh desktop có **2.462 phần tử**, nhánh mobile có **3.901 phần tử**. Các đếm giữ nguyên ở 901, 900, 390 và 1440 px. CSS đổi nhánh hiển thị đúng mốc 900 px. Đối chiếu cột thấy **Họ và tên**, **Giới tính** và tên nghiệp vụ theo cấu hình. ID được giữ trong dữ liệu. [Cột mặc định](../../web/profile-sheet-fields.tsx#L49).

Ở fixture 100 × 10 và 1.000 × 20 có hai nhánh, p95 khoảng cách rAF khi cuộn là **16,7–16,8 ms** và **33,4–50 ms**. Ba lần gõ ở 1.000 × 20 cho trung vị **277,2 ms** mỗi mốc ký tự đến sau hai rAF. Sort và filter tổng hợp có trung vị đầu-cuối **561,4 ms** và **2.378,0 ms**. Phép filter tháo hàng và gây đo lại cả lưới. Ở fixture 100 × 10 các giá trị tương ứng **28,3 ms** cho ký tự, **81,9 ms** cho sort và **48,9 ms** cho filter. Kéo/thả trên fixture lưới hai nhánh ở 1.000 × 20 có một lượt **627,5 ms** tính cả driver. Đổi bảng tổng hợp ở tải này vượt timeout thao tác 4 giây của Playwright. Đổi sheet thật ở Thuộc viên thành công trong cả ba nhóm 25, 100 và 500 hàng trước khi đổi sheet.

### React render, commit, layout và paint

React Profiler báo `actualDuration` của subtree theo lần commit. Đo thời gian commit qua mốc `Commit` từ bộ profiling cài sẵn của React, gồm các layout effect chạy trong giai đoạn đó. Ngưỡng phân giải thời gian và instrumentation có thể làm thiếu commit cực ngắn. Các giá trị là khoảng của hai lượt đo nối tiếp trong bundle profiling, không dùng để so tuyệt đối với build chuẩn. Nhóm này dùng `ProfileWorkbook` trực tiếp cho Thuộc viên.

| Phép đo profiling (2 lượt mỗi tải) | Tổng React render, ms | Tổng React commit, ms | Số commit được ghi |
|---|---:|---:|---:|
| Thuộc viên · mở 25 hàng | 14,0–15,7 | 12,4–12,7 | 7 |
| Thuộc viên · gõ 5 ký tự ở 25 hàng | 16,0–17,9 | 8,4–9,6 | 11 |
| Thuộc viên · gõ 5 ký tự ở 100 hàng đã nạp | 46,7–47,9 | 27,8–27,9 | 11 |
| Fixture hai nhánh · mở 1.000 × 20 | 231,3–236,0 | 2.570,3–2.597,0 | 3 |

Ở lượt thứ hai của fixture hai nhánh 1.000 × 20, bộ đếm callback hiển thị tăng từ **220.000 lên 540.000** trong giai đoạn gõ năm ký tự. **320.000 lượt gọi** tương đương tám lượt duyệt **40.000** ô qua hai nhánh. Trình quan sát bảng không ghi nhận mutation trong giai đoạn này. Một lần phím phải ghi **4 mutation thuộc tính** của bảng. Kết quả xác minh React có công việc render dù phần lớn DOM của bảng được giữ.

Trace một lượt 100 hàng trên `ProfileWorkbook` cho thấy **20 Layout · 3,02 ms**, và **12 Paint · 1,23 ms** trong giai đoạn gõ năm ký tự. Giai đoạn mở editor có **6 Layout · 3,29 ms**, **121 Paint · 6,97 ms**. Cửa sổ cuộn có **915 Paint · 78,64 ms** trên luồng chính của renderer và không thấy sự kiện Layout trong phạm vi trace đó. Sắp xếp, tìm và đổi sheet trong nhóm 100/500 được thực hiện sau lần lưu đã đưa lưới về 25 hàng. Số đếm Paint là các sự kiện Paint, có thể có nhiều sự kiện trên một frame. Chưa dùng số này để kết luận shadow hoặc sticky là nguyên nhân riêng.

Ở trace riêng bọc phép đọc DOM, có **5/5** lần đọc textarea `scrollHeight` chạy Layout ngay trong lời gọi khi gõ, tổng khoảng **0,87 ms**. Có **5/17** lần đo rect của ô anchor chạy Layout trong lời gọi, tổng khoảng **0,47 ms**. Khi mở editor có **1/5** lần đo rect của panel chạy Layout trong lời gọi. Đây là bằng chứng ép layout trong các phép đọc cụ thể. Mức chi phí đo được ở 100 hàng nhỏ hơn thời gian render toàn lưới trong các tải lớn.

### Yêu cầu mạng và vòng đời

- **Mở.** Bản full gửi GET `auth/me`, GET `auth/csrf`, GET `context`, GET trang `members`. Lượt auth mở đường cho màn, còn context mở đường cho danh sách. Đo lượt đầu không có GET trang trùng. Một số lượt phím đầu tiên có các yêu cầu hoạt động phiên do ChurchApp khởi tạo, không cùng endpoint danh sách. Dữ liệu fixture trang 25 hàng có thân JSON khoảng **11,3 kB** chưa nén.
- **Gõ/lưu.** Không có request trong năm ký tự của trường Họ và tên ở các lượt full. Khi lưu có một PATCH với `If-Match: "1"` và khóa idempotency, rồi một GET trang đầu. JSON fixture của PATCH khoảng **508 byte**, GET khoảng **11.270 byte**. Thiết lập chỉ render `ProfileWorkbook` trực tiếp có thêm GET CSRF lần ghi đầu vì không đi qua bootstrap của ChurchApp.
- **Tìm.** Vai trò fixture chỉ có quyền hồ sơ gửi **2 GET** mỗi đợt tìm. Khi fixture có cả quyền Lịch, Chương trình, Cầu thay và 8 nghiệp vụ, ghi nhận **12 GET + 1 POST** trong một đợt tìm. Vai trò đầy đủ ở Owner có thêm GET Tài khoản theo mã nguồn. Các response ngoài hồ sơ là rỗng có chủ đích. Không dùng kích thước hoặc thời gian fixture để ước lượng tải production.
- **Vòng đời.** Fixture 100 × 10, năm vòng mở/đóng trên cùng renderer. CDP GC sau mỗi mẫu. Baseline trước khi mở có 22 nút, 159 listener và heap 1,78 MiB. Sau mỗi lần đóng, số đếm ổn định ở 23 nút và 159 listener. Heap sau đóng ở khoảng 2,62–2,84 MiB. Mẫu cuối sau khi chờ 150 ms có 23 nút, 159 listener và heap 2,84 MiB. Số đếm CDP thuộc renderer, khác phép đếm DOM thành phần. Cần heap snapshot để quy đối tượng còn giữ cho thư viện hoặc DOM đã tách.

## 7. Phát hiện theo thứ tự xử lý

Quy ước **Đã xác minh** với phép đo hoặc chứng cứ mã nguồn trực tiếp. **Nghi vấn** có cơ chế khả dĩ nhưng cần đo thêm. **Không áp dụng** là thao tác lưới hiện tại không cung cấp. **Chưa xác minh** là bằng chứng chưa đủ. Mức P0/P1 chỉ áp dụng khi có biểu hiện nghiêm trọng hoặc độ trễ lặp lại trong điều kiện được nêu. Độ tin cậy của cơ chế và mức độ tác động có thể khác nhau.

| ID | Vấn đề | Vị trí | Mức | Trạng thái | Bằng chứng / độ tin cậy | Sửa đề xuất |
|---|---|---|---|---|---|---|
| DG-01 | DOM tăng theo toàn bộ hàng và gắn nhánh responsive ẩn | [Adapter](../../web/workbook-sheet-grid.tsx#L144) · [Lưới](../../web/ui/components/workbook-grid.tsx#L239) | P1 ở tải 1.000 × 20 tổng hợp | Đã xác minh | 175.174 phần tử, mở 3,03 s. Gắn thêm dữ liệu ở luồng Thuộc viên thật đã xác minh. Cao. | Chỉ gắn nhánh hiện hành, giới hạn hàng gắn theo tải đã duyệt. |
| DG-02 | Gõ và chọn ô làm lưới dựng lại hàng/ô | [Draft và callback](../../web/profile-workbook.tsx#L902) · [Chọn ô](../../web/ui/components/workbook-grid.tsx#L260) | P1 ở 500 hàng đã nạp | Đã xác minh | 10 tác vụ 54–71 ms trong hai lần gõ 5 ký tự trên Thuộc viên, gần như không có DOM cập nhật ở table khi gõ. Cao. | Cô lập draft/input, hàng và ô; giữ cột/offsets ổn định. |
| DG-03 | Đo văn bản với observer và trạng thái theo ô | [Ô chữ](../../web/ui/components/workbook-cell-text.tsx#L20) | P2 | Đã xác minh | Tải 1.000 × 20 một nhánh, 1.397 ms với ô chữ so với 352 ms với span đối chứng. Cao trong fixture. | Dùng chung nguồn quan sát và đo theo lô, giữ kết quả ngắt chữ và trợ năng. |
| DG-04 | PATCH một ô rồi đọc lại trang đầu và bỏ hàng đã nối | [Thuộc viên](../../web/profile-workbook.tsx#L334) · [Nghiệp vụ](../../web/operational-workbook.tsx#L218) | P2 | Đã xác minh | Một PATCH + một GET, về 25 dù đã nạp 100/500 trên Thuộc viên. Cao. | Hợp nhất phản hồi đã xác nhận ở ca an toàn hoặc đọc lại phạm vi phù hợp. |
| DG-05 | Đọc hình học sau ghi style trong editor | [Đặt vị trí](../../web/ui/components/workbook-inline-editor.tsx#L80) · [Textarea](../../web/ui/components/workbook-cell-text.tsx#L84) | P3 trong tải đo | Đã xác minh | Trace 100 hàng xác nhận Layout ngay trong phép đọc, chi phí thấp ở ca đo. Cao về cơ chế. | Giảm ghi lặp và batch vị trí theo frame khi cần. |
| DG-06 | Tìm nhiều nguồn một lượt; đường lặp đọc ở Lịch/Cầu thay | [Tìm chung](../../web/profile-workbook.tsx#L463) · [Lịch](../../web/scheduling.tsx#L255) · [Cầu thay](../../web/prayers.tsx#L218) | P2 có điều kiện | Đã xác minh nhóm tìm. Tác động và lượt lặp ở backend là nghi vấn. | Hai tập quyền fixture gửi 2 hoặc 13 yêu cầu. Cao về luồng, thấp về độ trễ/tải DB. | Đo từng tuyến, tách tải theo cursor, cập nhật sort và cursor đồng thời khi đổi. |
| DG-07 | Tra cứu tuyến tính lặp khi dựng ô, nối trang và sắp thứ tự tiết mục | [Nghiệp vụ](../../web/operational-workbook.tsx#L686) · [Tiết mục](../../web/program-workbook-grid.tsx#L117) | P3 có điều kiện | Nghi vấn | Độ phức tạp từ nguồn. Chưa cô lập chi phí ở tải hợp lệ. | Dùng cấu trúc tra theo ID và chỉ số khi profile ủng hộ. |
| DG-08 | Churn listener theo callback và tham chiếu sau khi đóng editor | [Listener](../../web/ui/components/workbook-inline-editor.tsx#L132) · [Anchor](../../web/ui/components/workbook-grid.tsx#L107) | P3 có điều kiện | Nghi vấn | Có cleanup và bộ đếm vòng đời. Chưa xác minh rò rỉ detached DOM hoặc cache tăng dài hạn. | Đo retained paths trước khi thay callback hoặc giải phóng anchor. |
| — | Resize cột bằng tay, chọn/dán ma trận | [Hành vi lưới](../../web/ui/components/workbook-grid.tsx#L107) · [Tay nắm](../../web/ui/components/workbook-grid.tsx#L189) | — | Không áp dụng | UI có thao tác đổi vị trí cột và chọn một ô. Soát event không thấy điều khiển resize hay ma trận. | — |
| — | Tỷ trọng sticky/paint, query plan, thời gian ghi và snapshot giữ node dài hạn | [CSS](../../web/ui/components/workbook-grid.css#L57) · [Truy vấn](../../api/members/service.ts#L307) | — | Chưa xác minh | Có trace renderer cục bộ. Chưa có phép cô lập CSS, database thực, thời lượng vận hành dài hoặc máy mục tiêu. | Tách phép kiểm trong gói thay đổi liên quan. |

## 8. Nguyên nhân gốc

### DG-01 · Gắn cả hai giao diện và tất cả hàng được nạp

- **Vị trí và đoạn mã.** `WorkbookGrid` dùng `rows.map(... columns.map(...))`. `WorkbookSheetGrid` render cả `<div className="profile-workbook-desktop">` và `<div className="profile-workbook-mobile">`. Quy tắc CSS ẩn nhánh còn lại sau khi gắn. [Bảng](../../web/ui/components/workbook-grid.tsx#L239) · [Adapter](../../web/workbook-sheet-grid.tsx#L144) · [CSS](../../web/profile-workbook.css#L68).
- **Kích hoạt, luồng và tái hiện.** Mở Bảng tính ở 1440 px. Đếm DOM trong hai nhánh trước và sau các lượt **Xem thêm**. Thực hiện cùng phép kiểm ở 390 px. Tăng R trên fixture với cùng C, dữ liệu và viewport. Số hàng hiển thị trong vùng cuộn bị giới hạn, còn cả hai cấu trúc tiếp tục tăng.
- **Tác động.** Ở 1.000 × 20, nhánh mobile ẩn có **107.001 phần tử**. Lưới hai nhánh mở **3,03 s**. Đối chứng chỉ bảng có cùng ô chữ và số hàng/cột mở **1,40 s**. Độ chênh gồm cả điều phối trong adapter và cây mobile, như đo chữ và React render. Chứng cứ mã nguồn xác minh không có ảo hóa hai chiều. Tác động được đo trên tải tổng hợp. Số hàng cần đáp ứng ở Hội Thánh thực tế chưa biết.
- **Giải pháp và hồi quy.** Trước hết chỉ gắn nhánh đang dùng, giữ draft ở chủ sở hữu và xử lý focus khi qua 900/901 px. Nếu mục tiêu cần nhiều hàng cùng màn hình, giữ lưới native và thử giữ cửa sổ hàng hoặc chuyển sang trang thay thế theo nghiệp vụ đã duyệt. Giữ thứ tự, ID, ghim, tab stop, thao tác thêm dòng, IME và đọc màn hình.

### DG-02 · Cập nhật ô và focus làm render lại cả lưới

- **Vị trí và đoạn mã.** `setDraft((old) => old && { ...old, values: { ...old.values, [id]: value } }); mutation.setFields(...)` và `columns={columnIds.map(getColumn)}` trong Thuộc viên. Lưới có `setSelected({ row: row.id, column: column.id })` trên focus, rồi áp dụng `rows.map` và `columns.map`. [Input](../../web/profile-workbook.tsx#L902) · [Props](../../web/profile-workbook.tsx#L1419) · [Focus](../../web/ui/components/workbook-grid.tsx#L260).
- **Kích hoạt, luồng và tái hiện.** Nhấp đúp Họ và tên rồi gõ năm ký tự. Sau đó hủy/lưu và dùng mũi tên. Đối chiếu React Profiler, số lần gọi `row.cell`, số mutation trong table và API. Mỗi input tạo draft mới. Props mới làm lưới dựng lại expression và chạy lại effect offset của grid với mảng cột mới. Effect ghi offset mới ngay cả khi tọa độ giữ nguyên. Sự kiện focus có thể chạy render riêng dù cuối cùng chỉ đổi ô được chọn và tab stop.
- **Tác động.** Thuộc viên 500 hàng có **10 long task** khi gõ **10 ký tự qua hai lượt**. Trung vị độ trễ chỉ báo là **186,2 ms**/ký tự. Phép đo 25 hàng cho **25,6 ms**. Các lượt gõ này đều không phát sinh yêu cầu ghi. Trên lưới tổng hợp, việc render toàn lưới thể hiện trong số callback ngay khi bảng gần như không đổi DOM. Việc bắt đầu và kết thúc sửa có thể đổi thuộc tính quyền sửa nhiều ô ở màn Thuộc viên. Có ý nghĩa trợ năng, phải giữ khi giảm công việc.
- **Giải pháp và hồi quy.** Đưa nháp ký tự vào phạm vi editor để bảng không nhận props thay đổi mỗi lần gõ. Tách row/cell bằng props ổn định, dùng ID nghiệp vụ và trả lại offsets cũ nếu không đổi. Đo từng bước. Kiểm liền mạch lựa chọn, nhãn lỗi, trạng thái quyền, Esc, IME, Tab, Enter, phím lặp, xung đột, Hoàn tác và sheet.

### DG-03 · Đo và theo dõi chữ theo từng ô

- **Vị trí và đoạn mã.** `const observer = new ResizeObserver(update); observer.observe(element); document.fonts.addEventListener("loadingdone", update)`. Mỗi ô giữ state riêng và gọi Canvas khi width > 0. Canvas context dùng chung một biến cấp module. [Ô chữ](../../web/ui/components/workbook-cell-text.tsx#L13) · [Effect](../../web/ui/components/workbook-cell-text.tsx#L20).
- **Kích hoạt, luồng và tái hiện.** Mở bảng chữ ngắn/dài, thay viewport hoặc tải font, quan sát layout effect và lần gọi observer. Đối chứng một lưới bảng-only với cùng số ô, nội dung và wrapper nhưng dùng span thuần. Các bản bị cắt sinh thêm span trợ năng. Chênh lệch đo bao gồm toàn bộ cụm đo chữ, state cập nhật và DOM dấu cắt.
- **Tác động.** Ở 1.000 × 20 một nhánh, lần mở có ô chữ **1.397 ms**, so với **352 ms** khi dùng span. Heap ở thời điểm đo là **84,07 MiB** và **39,61 MiB** tương ứng. `loadingdone` phát lại cho nhiều ô cùng lúc. Trường hợp một callback gây long task riêng chưa được phân lập. Không thấy cache kết quả đo tăng không giới hạn trong ô chữ dùng chung.
- **Giải pháp và hồi quy.** Dùng chung nguồn sự kiện font/resize, batching đọc hình học rồi tính và cập nhật theo cột/khung nhìn. Đo thử cache có giới hạn chỉ khi có tỷ lệ lặp cao. Giữ cắt ở ranh giới từ/grapheme, nguyên văn trong tooltip và tên trợ năng, font có dấu, chữ có dấu cách và token dài.

### DG-04 · Lưu ô xong đọc lại trang đầu và thay tập hàng đang thấy

- **Vị trí và đoạn mã.** `retainPageOnRefresh.current = true; setDraft(null); setRefresh((n) => n + 1)` rồi `tenantRequest(...${path}?${query})`, `setPage(r.data)`. Nghiệp vụ dùng cùng mô hình. [Thành công](../../web/profile-workbook.tsx#L334) · [Trang](../../web/profile-workbook.tsx#L439) · [Nghiệp vụ](../../web/operational-workbook.tsx#L218).
- **Kích hoạt, luồng và tái hiện.** Nạp từ ba trang, đổi một ô hiển thị, nhấn Enter. Quan sát mạng khi gõ và khi lưu, version, response và số hàng sau xác nhận. Cờ giữ trang trì hoãn việc xóa trang cũ trong lúc đọc. Khi response về, danh sách đã nối được thay bằng trang đầu. Đổi sort/filter và bản ghi thay đổi có thể làm việc đọc lại đúng về nghiệp vụ.
- **Tác động.** Ở toàn bộ lượt full, một PATCH kèm một GET danh sách. Các lượt tại 100 và 500 hàng đều về 25 hàng. Thời gian đầu-cuối 500 hàng khoảng **799 ms** trên fixture, bao gồm thao tác người dùng, xử lý browser, phản hồi giả lập và việc tháo hàng. Lượt đọc bổ sung và mất các trang đã nối được xác minh trong các ca nêu ở bảng đo. Không đo thời gian MongoDB hay RTT. Khi vẫn nhập cùng giá trị, mã hủy sửa thay vì gửi PATCH. Khi sửa tiết mục, lưới chỉ cập nhật bản nháp.
- **Giải pháp và hồi quy.** Cân nhắc hợp nhất DTO chuẩn sau khi backend đã xác nhận cho trường không ảnh hưởng sort/filter/ràng buộc liên dòng. Các trường ảnh hưởng vị trí hàng, quan hệ hoặc quyền cần revalidate phạm vi có chủ đích. Giữ thứ tự, cursor, lịch sử, kiểm soát phiên bản, xung đột, trường hợp hàng rời lọc và đối soát khi mất phản hồi. Tránh ghi lạc quan khi chưa xác định quy tắc.

### DG-05 · Đo vị trí và chiều cao đồng bộ trong lúc sửa

- **Vị trí và đoạn mã.** `panel.style.inlineSize = ...; panel.style.maxBlockSize = ...; const height = panel.getBoundingClientRect().height`. Textarea dùng `input.style.blockSize = "auto"; input.style.blockSize = (input.scrollHeight + border) + "px"`. Có `useLayoutEffect(() => { reposition.current?.(); });` và listener scroll capture/resize. [Đặt vị trí](../../web/ui/components/workbook-inline-editor.tsx#L76) · [Mọi commit editor](../../web/ui/components/workbook-inline-editor.tsx#L121) · [Đổi độ cao](../../web/ui/components/workbook-cell-text.tsx#L84).
- **Kích hoạt, luồng và tái hiện.** Bật trace layout, mở ô và nhập chữ. Resize viewport và cuộn khi khung mở trong đợt đo tiếp theo. So timestamp script và Layout, stack của Layout khi có. Đo sau ghi buộc trình duyệt làm mới hình học nếu ghi làm invalidation. `style.top/left` còn có thể làm phát sinh cập nhật hình học tiếp sau. Listener capture không có batch theo frame. Không suy rằng lần scroll nào cũng buộc layout nếu số đo giữ nguyên.
- **Tác động.** Trace 100 hàng ghi nhận Layout ngay trong **5 lần đọc scrollHeight** và **5 lần đo rect của ô** khi gõ. Hai nhóm cộng khoảng **1,34 ms**. Xác minh đọc đồng bộ gây Layout, chưa có dấu hiệu đây là nguồn chính của mức trễ tại 500 hàng. Độ tin cậy cao về trình tự đọc/ghi. Phần chi phí quy riêng cho scroll khi editor mở và thay width chưa có số đo ngang bằng.
- **Giải pháp và hồi quy.** Cập nhật kích thước khi dữ liệu hoặc container cần đổi, tránh ghi giá trị giữ nguyên, gom đo vị trí theo frame và tách đọc/ghi. Kiểm mép màn hình, ô ghim, dòng dài, nhiều dòng, icon lỗi, tooltip và focus. Giữ kích thước input theo RETRO-WORKBOOK-001.

### DG-06 · Tìm chung gửi một nhóm yêu cầu, tải Lịch và Cầu thay có đường lặp

- **Vị trí và đoạn mã.** Tìm chung dùng `limit: "8"`, `setTimeout(..., 250)` và `Promise.all([profiles, sheets, accounts, schedule, programs, prayers])`. Lịch dùng một effect có đồng thời `cursor` và `weekCursor`, gửi cả hai lịch và context. Cầu thay khi cursor cũ lệch sort gọi `setCursor(null)` trong effect đã chuẩn bị request trang đầu. [Tìm chung](../../web/profile-workbook.tsx#L463) · [Tải Lịch](../../web/scheduling.tsx#L255) · [Cầu thay](../../web/prayers.tsx#L218).
- **Kích hoạt, luồng và tái hiện.** Gõ rồi ngừng hơn 250 ms trong Tìm trong các sheet, lần lượt với quyền Thuộc viên và tập quyền rộng. Đối với Lịch, nạp thêm một danh sách để xem hai danh sách và context có cùng được yêu cầu. Đối với Cầu thay, nạp trang tiếp theo rồi sắp xếp theo cột khác. Xem request bị hủy và request đến API. Hủy ở client không tự bảo đảm backend ngừng nếu đã nhận.
- **Tác động.** Phép tìm một lần đo được **2** yêu cầu ở tập quyền hồ sơ và **13** yêu cầu ở tập quyền Church tổng hợp mở rộng. Chứng cứ cho lặp Lịch và Cầu thay dựa trên luồng effect. Chưa đo bao nhiêu yêu cầu thực sự đến server trong ca Cầu thay bị hủy. Giới hạn theo mã là **14 yêu cầu đọc nghiệp vụ** mỗi đợt ở Owner đủ quyền (2 hồ sơ + 8 nghiệp vụ + Tài khoản + Lịch + Chương trình + Cầu thay). Có thể thêm CSRF khi POST truy vấn Cầu thay và token chưa có. `Promise.all` đợi đủ nhóm. Chưa đo tải backend, kế hoạch truy vấn hoặc cả 14 tuyến trong phiên ứng dụng đã xác thực thật.
- **Giải pháp và hồi quy.** Đo tỷ lệ hủy/thời gian chờ và nguyên nhân của route nặng trước. Tách tải các nguồn của Lịch theo tham số riêng hoặc gộp query ở phía có sở hữu. Cập nhật sort + cursor của Cầu thay như một trạng thái. Với tìm chung, ưu tiên giảm công việc từng nguồn trước khi cân nhắc điều phối ở server. Giữ quyền theo Hội Thánh và chỉ đưa lời cầu thay chung nội bộ vào tìm chung.

### DG-07 · Công việc tuyến tính lặp lại trong tra cột, ghép trang và tiết mục

- **Vị trí và đoạn mã.** `filter((r) => !old.items.some(...))` khi nối trang. `columns.find(...)` bên trong callback ô nghiệp vụ. `rows.indexOf(row)` và `rows.findIndex(...)` trong lưới tiết mục, cùng comparator gọi `text` nhiều lần. [Nối nghiệp vụ](../../web/operational-workbook.tsx#L285) · [Nối tài khoản](../../web/account-workbook.tsx#L210) · [Ô nghiệp vụ](../../web/operational-workbook.tsx#L686) · [Tiết mục](../../web/program-workbook-grid.tsx#L173).
- **Kích hoạt, luồng và tái hiện.** Nối nhiều trang với ID giao nhau, hoặc mở chương trình 50 tiết mục với người đảm nhiệm, sắp giảm dần và sửa một ô. Profile giá trị lặp hoặc chạy CPU profile để tách chi phí tra cứu khỏi React/DOM. Phép đo hiện tại chưa cô lập ba đường này.
- **Tác động ước tính.** Chi phí xấu nhất như mục 4. Chưa có bằng chứng phần tra cứu là long task độc lập trong tải hợp lệ. Độ tin cậy cao về vòng lặp, thấp về mức độ ảnh hưởng thực tế.
- **Giải pháp và hồi quy.** Tách thử mỗi tối ưu sau khi profile cho thấy đủ chi phí. Chuẩn bị Map theo ID/tên người, chỉ số thứ tự và khóa sắp xếp một lần theo dữ liệu đầu vào. Giữ thứ tự nối trang, cách phân xử trùng, thứ tự gốc chương trình và chữ tiếng Việt.

### DG-08 · Đăng ký lại listener và giữ tham chiếu cần kiểm có trọng tâm

- **Vị trí và đoạn mã.** Effect pointer/click phụ thuộc `saveOnExit`, mà callback phụ thuộc `onSave` mới ở mỗi render màn cha. Khung cuộn và resize có cleanup theo anchor. `anchor.current = cell` chỉ được gán lại khi bắt đầu ô khác, chưa thấy xóa sau hủy/lưu. `useWorkbookCellIssues` giữ ô lỗi theo khóa sheet/hàng/cột. `ProgramWorkbookGrid.choices` giữ Map ID người được chọn đến khi đổi tài liệu/phiên bản hoặc unmount. [Listener](../../web/ui/components/workbook-inline-editor.tsx#L132) · [Anchor](../../web/ui/components/workbook-grid.tsx#L107) · [Ô lỗi](../../web/workbook-cell-issues.ts#L18) · [Choices](../../web/program-workbook-grid.tsx#L77).
- **Kích hoạt, luồng và tái hiện.** Gõ trong editor để callback thay đổi. Đóng editor, bỏ trang hoặc sắp xếp để rời hàng trước khi Grid unmount. Lặp lỗi ở nhiều ô và thay đổi mục người đảm nhiệm trong một phiên dài. Xem listener count và heap retainers. Thu gom bộ nhớ sau khi unmount cho biết tình trạng vòng đời ngắn, chưa kiểm trường hợp Grid còn sống và ô cũ bị tháo.
- **Tác động.** Fixture 100 × 10, năm vòng mở/đóng trên cùng renderer. CDP GC sau mỗi mẫu. Baseline trước khi mở có 22 nút, 159 listener và heap 1,78 MiB. Sau mỗi lần đóng, số đếm ổn định ở 23 nút và 159 listener. Heap sau đóng ở khoảng 2,62–2,84 MiB. Mẫu cuối sau khi chờ 150 ms có 23 nút, 159 listener và heap 2,84 MiB. Số đếm CDP thuộc renderer, khác phép đếm DOM thành phần. Cần heap snapshot để quy đối tượng còn giữ cho thư viện hoặc DOM đã tách. Churn đăng ký/hủy có bằng chứng mã nguồn. Khả năng giữ `td` đã tách, map tăng theo phiên hay chi phí listener kéo dài cần heap snapshot và phép thử riêng. Canvas dùng chung tồn tại theo vòng đời trang.
- **Giải pháp và hồi quy.** Chỉ sửa sau khi xác minh giữ tham chiếu hoặc churn có chi phí. Nếu cần, tách listener theo vòng đời editor với callback hiện hành và giải phóng anchor sau điểm phục hồi focus. Với lỗi và nhãn lựa chọn, đặt giới hạn theo vòng đời nghiệp vụ sau khi duyệt cách giữ bản nháp lỗi. Giữ click/blur chỉ lưu một lần và cập nhật version mới.

## 9. Thứ tự remediations và tiêu chí trước/sau

Phần này là **đề xuất**. Chốt mục tiêu số hàng đồng thời, thao tác phải hỗ trợ và trình duyệt mục tiêu trước khi đặt ngưỡng sản phẩm. Các ngưỡng dưới đây là tiêu chí so sánh ban đầu với cùng revision, dữ liệu, máy, viewport, theme, phiên bản Chrome và cách đo.

| Ưu tiên | Thay đổi đề xuất, kỳ vọng | Độ khó và file liên quan | Tiêu chí nghiệm thu và đo đối chứng | Rủi ro/phụ thuộc |
|---|---|---|---|---|
| 1 · DG-01 | Chỉ dựng nhánh responsive hiện hành. Theo dõi nhu cầu đổi sang trang thay thế hoặc thử cửa sổ hàng nếu R vẫn vượt ngân sách. | Vừa. `workbook-sheet-grid.tsx`, `profile-workbook.tsx`, `operational-workbook.tsx`, `account-workbook.tsx`. Cửa sổ hàng có độ khó cao hơn vì bảng HTML, chiều cao hàng, ghim, bàn phím và trợ năng. | Ở 901/900/390 px, nhánh ẩn có 0 phần tử DOM và 0 observer từ các ô, hàng và cột hiển thị giữ đúng nghiệp vụ. So số node, heap sau GC, thời điểm hiển thị, task >50 ms ở 25/100/500 hàng thực tế tổng hợp và 100×10/1.000×20 ở fixture. | Đổi breakpoint khi đang sửa, chọn ô, cuộn và focus. Không đổi native table hoặc thêm thư viện. Column virtualization chỉ đánh giá nếu chiều rộng thực có bằng chứng; lưới hồ sơ 13–18 cột. |
| 2 · DG-02 | Cô lập draft nhập và render của vùng chọn. Ổn định mảng cột. Chỉ cập nhật offsets khi giá trị đổi. | Vừa đến cao do các màn có luồng lưu khác nhau. `workbook-grid.tsx`, `workbook-inline-editor.tsx`, `workbook-sheet-grid.tsx`, các caller sửa ô. | Một ký tự không gọi lại `row.cell` của hàng khác trong trạng thái đang sửa. Giảm React actualDuration, số commit và event-to-next-frame so với số đo cùng 25/100/500 hàng. Kiểm các ô hợp lệ/lỗi, phím lặp, IME, pointer, không phát sinh ghi khi gõ. | Áp dụng đầu tiên cho Thuộc viên và nghiệp vụ. Không làm mất cập nhật dữ liệu server, trạng thái readonly hay thông báo lỗi. |
| 3 · DG-03 và DG-05 | Gom đo chữ/resize theo giao diện đang hiển thị. Giảm số lần ghi style và ép layout trong editor. Có thể giao hai thay đổi riêng để tách tác động. | Vừa. `workbook-cell-text.tsx`, `workbook-text.ts`, `workbook-inline-editor.tsx`, `workbook-grid.tsx`. Giữ native table và các field theo kiểu. | So số observer/callback, thời gian Script/Layout, Paint và số long task khi mở, thay kích thước và gõ. Trace xác minh giảm Layout trong sự kiện. Chuỗi hiển thị phải giữ ranh giới chữ, nội dung đầy đủ cho trợ năng, hình học bình thường/lỗi/tooltip giữ theo retro. | Cần thử font lần đầu, font đổi và độ rộng đổi. rAF có thể trễ một frame trước khi khung bám đúng. Cache phải có giới hạn và key width/font/nội dung. |
| 4 · DG-04 | Hợp nhất DTO đã xác nhận trong ca an toàn. Revalidate có phạm vi khi ảnh hưởng thứ tự hoặc quyền. | Cao. `profile-workbook.tsx`, `operational-workbook.tsx`, các DTO và service ghi có thể đổi theo từng nghiệp vụ. | Khi đổi trường trung tính trên hàng cuối trang đã nối, giữ hàng và vị trí cuộn. Đo yêu cầu, bytes, DOM được giữ, thời gian từ Enter tới dữ liệu xác nhận. Khi đổi cột đang sort, hàng di chuyển đúng và không trùng/bỏ sót qua cursor. | Kiểm xung đột 412, hủy, mất ACK, phân quyền thay đổi, lọc, refresh ngoài luồng, ghi có side effect. Không làm yếu If-Match/idempotency. |
| 5 · DG-06 đến DG-08 | Làm riêng từng mục khi số đo cho thấy tác động. Dùng query plan trước đề xuất index. Dùng Map khi chi phí so sánh có ý nghĩa. | Nhỏ đến cao theo mục. `scheduling.tsx`, `prayers.tsx`, `profile-workbook.tsx`, `program-workbook-grid.tsx`, `workbook-cell-issues.ts`, query và API liên quan. | Đếm request theo thao tác và role, parse/CPU, row count, cursor, heap sau GC/retainer. MongoDB dùng `executionStats` theo các kiểu sort/filter và tenant tổng hợp. Đo từng thay đổi với A/B và lặp tối thiểu 3 lần, tăng mẫu nếu phân tán lớn. | Kết quả tìm chung, dữ liệu riêng tư, trùng hoặc thiếu hàng và ngữ nghĩa của phiên. 50 tiết mục và số cột có giới hạn, nên tối ưu sau. |

**Batching, chia phần việc và Web Worker.** Batch phép đo DOM hoặc cập nhật theo frame khi chi phí trong layout. Nếu vẫn phải xử lý dữ liệu lớn tại máy khách, cân nhắc chia việc thuần dữ liệu và chỉ chạy worker khi profile cho thấy tính toán vượt chi phí truyền dữ liệu. Worker không sở hữu DOM, focus, CSS layout hay React commit. Sắp xếp và tìm kiếm phần lớn đã đi về API. Chuyển thêm việc về server chỉ khi có query plan và điều kiện dữ liệu đại diện. Phân trang là lựa chọn đầu tiên để giới hạn DOM. Nếu cần ảo hóa hàng, thử với ghim và quy tắc focus trên bảng HTML hiện có.

## 10. Hồi quy và giới hạn

- **Thao tác.** Đo mở bảng, bàn phím, gõ, sắp xếp, tìm, đổi cột, cuộn và mở/đóng tại 25/100/500 hàng. Dùng vị trí đầu/giữa/cuối và bảng có chiều rộng vượt khung. Ghi trung vị, biên min–max, mẫu, số task >50 ms và ảnh/trace của trạng thái chậm. Chốt ngưỡng cho môi trường CI từ baseline đo nhiều lần. Chạy bộ số đo không kèm test suite hoặc tải nền vào cùng thời điểm.
- **Ghim và trợ năng.** So cuộn với 0 và 3 hàng/cột ghim, RTL chỉ khi có yêu cầu sản phẩm, focus Home/End/mũi tên qua cột đã đổi, giữ `aria-sort`, `aria-selected`, `aria-readonly`, chỉ một tab stop và nội dung ô rút gọn đầy đủ cho trình đọc màn hình. Kiểm IME tiếng Việt, focus bên trong tooltip/tra cứu, nhập nhiều dòng, Escape và click lưu một lần.
- **RETRO-WORKBOOK-001.** Đo cùng ô, cùng viewport và cuộn ở trạng thái thường, có lỗi và mở tooltip. Cần giữ độ rộng vùng nhập, kích thước khung và chiều cao hàng khi xuất hiện icon. So viền, mép viewport và vị trí khi cuộn. Bảng đo ghi số liệu cơ sở cho editor thường. Phép đối chiếu đủ ba trạng thái thường/lỗi/tooltip còn chờ ở gói sửa. [Retro](../retro/workbook-inline-editor.md).
- **RETRO-WORKBOOK-002.** Đối chiếu danh sách cột Thuộc viên từ mã và render fixture, giữ Họ và tên và tên nghiệp vụ của Hội Thánh. Giữ ID nội bộ làm key. Khi sửa responsive/paging, kiểm cùng tiêu chí ở mobile, các sheet còn lại, kết quả tìm và bản xem trước có liên quan. [Retro](../retro/workbook-columns-church-language.md).
- **Dữ liệu và mạng.** Kiểm version, submit một lần, PATCH thành công, ACK mất, stale read sau khi sửa, tải thêm đang chạy, ẩn hàng khi lọc, hai cuộc ghi cùng hàng, thay tenant/quyền. Chạy với MongoDB/Redis tổng hợp trong môi trường riêng cho trước/sau của DG-04/DG-06. So network theo mẫu 25 hàng và các DTO lồng. Kiểm sự khác biệt tài khoản Owner, Mục sư và quyền Cầu thay riêng.
- **Bộ nhớ.** Chạy nhiều vòng mở/đóng bảng, sửa/hủy, đổi sheet, thay viewport và sửa ô lỗi. So heap sau GC trong cùng renderer, listener và snapshot retainers. Nếu snapshot còn detached `td`, xác định đường giữ từ ref hoặc ứng dụng trước khi báo rò rỉ.
- **Giới hạn.** Một máy Mac và Chrome headless. Firefox, Safari, trình đọc màn hình và thiết bị vật lý chưa đo. API, MongoDB, Redis, quyền thật, nhập/xuất tệp lớn, mạng WAN và query plans chưa được benchmark. Chưa có số liệu phân bố dữ liệu hoặc tải sử dụng thật. Nhóm 5.000 và 10.000 chỉ có một lượt đo hợp lệ với span thuần mỗi tải. Ngưỡng tải mục tiêu cần Khiêm xác nhận. Các lượt chồng thời gian trong thử nghiệm đầu đo React commit được loại khỏi bảng. Các số commit dùng lượt đo nối tiếp chạy lại thành công.

### Kiểm chứng hồ sơ

- Bản build Vite production chạy thành công với đầu ra ở thư mục tạm. Vite ghi cảnh báo annotation của Zod và kích thước bundle. Các phép đo sử dụng bundle đã build.
- `bun test tests/workbook-text.test.ts` đạt **3/3**. `bun run ui:check` đạt **UI-STD-r1** và kiểm cấu trúc **UI-COMPOSITION-r1**.
- Gói đi kèm `custom-datagrid-audit-evidence.zip` gồm công cụ tái hiện và mẫu JSONL. `unzip -t` đạt. SHA-256 của gói là `f2ba8383ebe320c92e7ee29904bb17eb22bbf208eec374f9b37d22fe71cc00eb`.

## 11. Kết luận

1. **DG-01.** Số lượng DOM và nhánh mobile ẩn là nguồn tăng chi phí đã đo được. Giảm nhánh được gắn trước. Kiểm chuyển breakpoint và giữ focus.
2. **DG-02.** Cập nhật draft lan đến các ô khác. Cô lập editor, focus và props tính vị trí. Kiểm nhập theo kiểu và truy vết mutation.
3. **DG-03.** Đo chữ từng ô tốn thêm thời gian và heap ở tải lớn. Đo theo lô và giảm observer riêng sau khi đã thu hẹp cây render. Giữ nguyên giá trị đầy đủ và trợ năng.
4. **DG-04.** Lưu một ô có lượt đọc danh sách và mất trang đã nạp. Cần thống nhất điều kiện giữ trang và đối chiếu version trước khi đổi giao thức tái tải.
5. **DG-05.** Đã xác nhận Layout đồng bộ trong lúc nhập, với chi phí thấp trong ca 100 hàng. Xử lý sau phần render và DOM, kết hợp đo cuộn lúc khung mở.

Trước khi chọn ảo hóa, đo tải đại diện theo các mức hàng Khiêm cần sử dụng và so với giải pháp giới hạn trang. Trước khi tối ưu truy vấn, đo MongoDB tổng hợp cho các cột sort liên kết, tìm nhiều sheet và phản hồi sau lưu. Trước khi sửa vòng đời tham chiếu, chụp heap snapshot ở trường hợp Grid còn gắn sau khi bỏ hàng và sau khi đổi sheet. Có thể xử lý DG-01/DG-02 trước khi điều tra sâu truy vấn nếu chốt được tải mục tiêu.

**Quyết định của Khiêm.** Dùng mốc **500 hàng** cho kế hoạch DG-01 và DG-02. Gói đầu chỉ gắn kiểu hiển thị đang dùng và cô lập cập nhật khi gõ, với hồi quy bàn phím, ghim cột và lưu ô. Kế hoạch triển khai chờ Khiêm duyệt.
