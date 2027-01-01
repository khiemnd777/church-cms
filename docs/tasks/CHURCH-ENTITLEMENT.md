# Church CMS · Entitlement

Khiêm đã nghiệm thu local cả ba gói A–C theo prototype. [Danh mục gói](../project-plan.md#roadmap-entitlement) · [Hiện trạng](../project-state.md#entitlement).

## Gói A · Danh mục và tên hiển thị

- **Nguồn** — `api/entitlements/catalog.ts` khai báo 37 định danh, tên mặc định, nghiệp vụ, điểm vào và các ràng buộc nguồn. Năm mục quản trị hệ thống có phạm vi `platform`. Các ràng buộc nguồn mô tả luồng đã có để đối chiếu khi áp dụng gói C. Quyền hiện hành tiếp tục do các module nghiệp vụ kiểm tra.
- **Quyền** — Chỉ phiên Owner đầy đủ có capability `entitlements:catalog:manage`. Các yêu cầu thay đổi kiểm Origin, CSRF và quyền của phiên tại giao dịch. Màn Owner dùng tên, nhóm và điểm vào để tìm và lọc. Định danh và ràng buộc nguồn phục vụ xử lý nội bộ.
- **Dữ liệu** — MongoDB tạo collection `entitlement_catalog` qua `db:init`. Khi chưa sửa tên, danh mục dùng tên mặc định và phiên bản 1. Một document lưu các tên đã sửa. So sánh tên sau khi chuẩn hóa NFC, khoảng trắng và chữ hoa/thường. Cập nhật phiên bản, nhật ký và biên nhận chống ghi lặp cùng transaction. Audit ghi actor, định danh tính năng qua tóm tắt an toàn và trường thay đổi. Lưu lại đúng tên hiện hành không tăng phiên bản.
- **Lỗi và đối soát** — Tên trùng trả `FEATURE_NAME_EXISTS`, phiên bản cũ trả 412 `VERSION_CONFLICT`. UI cho tải lại danh mục để kiểm trước khi sửa tiếp. Khi kết quả chưa rõ, UI thử lại cùng nội dung, phiên bản và khóa ghi trước đó.

| Method | Path | Contract |
|---|---|---|
| GET | `/api/v1/owner/entitlements/features` | Danh sách 37 mục, phiên bản danh mục và ETag |
| PATCH | `/api/v1/owner/entitlements/features/{featureId}` | Body `{ displayName }`, header `If-Match` và `Idempotency-Key`. Trả định danh, phiên bản và biên nhận thao tác |

## Kiểm chứng và review

- `bun test --timeout 30000` với các đường dẫn tuyệt đối tới `tests/integration/accounts.test.ts`, `owner.test.ts`, `audit.test.ts` — **60 đạt**, 0 lỗi. Ca gói A kiểm Owner và tài khoản Hội Thánh, CSRF, dữ liệu sai, tên trùng, tranh chấp phiên bản, replay và audit. Đường dẫn tuyệt đối tránh các bản sao cũ trong `output/`.
- `scripts/browser-entitlement-catalog.ts` trong Firefox cô lập — **23 kiểm tra bản thường, 23 bản Excel-like**. Kiểm URL trực tiếp sau đăng nhập, sửa và tải lại, lọc theo nhóm, điều hướng mobile, sáng/tối ở 1440, 901, 900 và 390 px.
- `bun run typecheck`, `bun run lint`, `bun run ui:check`, `git diff --check` và hai build đạt. Lint còn 10 cảnh báo CSS dùng chung đã có. Build có cảnh báo annotation của Zod và kích thước bundle.
- **RETRO-WORKBOOK-002** — Kiểm tên, điểm vào và nhãn thao tác trên ảnh desktop/mobile. Bản kiểm dùng tên nghiệp vụ, giữ định danh kỹ thuật trong dữ liệu.
- Ảnh và số đo local ở [bản thường](../../output/entitlement-a-standard/browser-results.json) và [bản Excel-like](../../output/entitlement-a-excel-like/browser-results.json). Safari, thiết bị thật, UAT và phát hành ở trạng thái `NOT_RUN`.

**Khiêm review** — Mở **Entitlement → Danh mục tính năng**, tìm “Hồ sơ tín hữu”, lưu một tên mới và tải lại. Thử nhập tên đã dùng như “Quản lý gia đình” để thấy lỗi tại ô nhập. So sánh mô tả nghiệp vụ và điểm vào trước và sau khi đổi tên.

## Gói B · Quản lý và cấu hình gói

- **Owner** — Mở **Entitlement → Gói tính năng** để thêm gói, sửa giá và tick ma trận. **Danh mục tính năng** tiếp tục hỗ trợ đổi tên. Gói mới chọn trạng thái lúc tạo, mặc định **Đang phát triển**. Starter khởi tạo có thể gán và giá 795.000 đ, Go và Pro đang phát triển với giá 1.150.000 đ và 1.790.000 đ. Lựa chọn của cả ba gói khởi tạo trống. Danh sách Starter cần quyết định nghiệp vụ.
- **Ma trận** — Dùng định danh từ gói A để lưu ô chọn. Có 32 mục nghiệp vụ đủ điều kiện và năm mục quản trị chỉ hiển thị. Đổi tên tính năng giữ lựa chọn vì ma trận tham chiếu định danh.
- **Lưu và lịch sử** — `Lưu ma trận` ghi cùng transaction cấu hình, phiên bản, biên nhận thao tác, lịch sử chênh lệch trước/sau và audit Owner. Tên gói so sánh sau chuẩn hóa NFC, khoảng trắng và chữ hoa/thường. Tên và trạng thái gói đã lưu là metadata cố định trong gói B. Giá là số nguyên dương VND, tối đa 999.999.999 theo prototype. Cấu hình giới hạn 20 gói để lưu trọn ma trận trong body JSON 16 KiB hiện có. Khi mất phản hồi, thử lại cùng payload, phiên bản và khóa ghi. Khi phiên bản cũ, tải lại ma trận để đối soát.
- **Canvas và HTML** — Canvas 2D vẽ các thành phần nhìn thấy trong bảng desktop, gồm tiêu đề, chữ, lưới, ô tick và focus. Bảng HTML dùng chung bố cục, thao tác và ngữ nghĩa trợ năng. Chuyển chế độ giữ lựa chọn và cuộn. Tương phản cao hoặc mất Canvas chuyển về HTML. Mobile chọn từng gói bằng các tab.
- **Dữ liệu** — `db:init` tạo `entitlement_package_matrix` và `entitlement_package_history`. Gói A tiếp tục lưu trong collection tên riêng. API gói sử dụng phiên Owner đầy đủ với capability `entitlements:packages:manage`, kiểm Origin/CSRF và quyền tại transaction.

| Method | Path | Contract |
|---|---|---|
| GET | `/api/v1/owner/entitlements/packages` | Danh sách gói, định danh tính năng đã chọn, phiên bản và ETag |
| PATCH | `/api/v1/owner/entitlements/packages` | Body `{ packages }`, header `If-Match` và `Idempotency-Key`. Lưu nguyên tử, trả phiên bản và biên nhận |

### Kiểm chứng gói B

- **Cơ sở dữ liệu và API** — `bun test --timeout 30000` với các đường dẫn tuyệt đối tới `tests/integration/accounts.test.ts`, `owner.test.ts`, `audit.test.ts`. 61 bài đạt, 0 lỗi, 985 assertion. Ca gói B kiểm quyền Owner, CSRF, dữ liệu sai, ghi nguyên tử và rollback khi audit lỗi, lịch sử, replay, hai phiên lưu cùng phiên bản và body đủ 20 gói.
- **Firefox** — `scripts/browser-entitlement-catalog.ts` đạt 52 phép kiểm trên bản thường và 52 trên bản Excel-like. Kiểm gói A qua tab Danh mục, thêm gói, sửa giá, lưu và tải lại ma trận, chuyển Canvas/HTML, nhập bằng bàn phím và bố cục 1440, 901, 900 và 390 px sáng/tối. [Bản thường](../../output/entitlement-b-standard/browser-results.json) · [Bản Excel-like](../../output/entitlement-b-excel-like/browser-results.json).
- **RETRO-WORKBOOK-002** — Firefox xác nhận tên nghiệp vụ, ô tick theo tên và luồng mobile. **RETRO-WORKBOOK-003** — Firefox đo vị trí tiêu đề ghim và so pixel trước/sau khi cuộn, kiểm giữ vị trí và ô tick khi đổi chế độ. Lỗi CSS override tiêu đề ghim phát hiện ở build đầu đã được sửa và kiểm lại trên cả hai bản.
- **Kiểm tra mã** — `bun run typecheck`, `bun run lint`, `bun run ui:check`, `git diff --check` và hai build đạt. Lint còn 10 cảnh báo CSS dùng chung đã có. Build còn cảnh báo annotation Zod và kích thước bundle.
- **Giới hạn** — Safari, trình đọc màn hình, thiết bị thật, benchmark so sánh hiệu năng, UAT và phát hành ở trạng thái `NOT_RUN`.

**Khiêm review** — [Mở Entitlement local](https://localhost:3499/owner/entitlements). Dùng **Thêm gói** và **Sửa giá**, tick một mục trong Canvas 2D rồi đổi sang HTML. Bấm **Lưu ma trận**, tải lại và kiểm ba thay đổi.

## Gói C · Gán gói và kiểm quyền

- Owner dùng **Hội Thánh → Chọn gói**. Danh sách hiện gói, số tính năng và lọc theo gói tại API trước phân trang. Gói ở trạng thái **Đang phát triển** bị chặn ở API và trong form. Chọn **Chưa gán gói** để thu hồi quyền tính năng của tài khoản Hội Thánh. Hội Thánh chưa từng có cấu hình dùng quyền vai trò hiện hành cho tới lần lưu đầu.
- API kết hợp quyền gói với quyền và phạm vi sẵn có của tài khoản. Tuyến nghiệp vụ dùng lại kiểm phiên, phạm vi Hội Thánh và phân quyền tại module. Kiểm tra gói chạy trước dữ liệu nghiệp vụ và khi thực thi qua giao dịch có kiểm quyền. Phiên Owner vẫn truy cập các điểm quản trị theo quyền Owner. Trang **Xem theo vai trò** là phép đối chiếu trên cấu hình hiện hành, phạm vi cụ thể theo đơn vị và liên kết hồ sơ được xác định khi tài khoản thật truy cập.
- Gán và bỏ gán lưu một phiên bản cho mỗi Hội Thánh. Giao dịch ghi phân bổ, lịch sử trước/sau, nhật ký theo Hội Thánh và biên nhận thao tác. Các lần ghi gán gói cùng Hội Thánh đi qua cùng hàng rào giao dịch. Ma trận và tên tính năng tiếp tục tham chiếu theo định danh. Các yêu cầu kế tiếp áp dụng cấu hình mới. Yêu cầu đã mở giao dịch dùng cấu hình nhìn thấy trong giao dịch.
- Bảng tính và Cổng tín hữu hiện tab được phép, dùng tên tính năng từ danh mục khi xem gói. Các thao tác kết hợp yêu cầu các tính năng liên quan. Ví dụ chuyển Thân hữu thành Tín hữu cần cả hai tính năng hồ sơ. Luồng Excel/CSV chung xử lý hai loại hồ sơ nên yêu cầu cả hai mục cùng quyền nhập/xuất tương ứng.

| Method | Path | Contract |
|---|---|---|
| GET / PATCH | `/api/v1/owner/churches/{churchId}/entitlement` | Đọc cấu hình và danh sách gói. Ghi `{ packageId }` với `If-Match` và `Idempotency-Key`. Dùng `null` để bỏ gán |
| GET | `/api/v1/owner/churches/{churchId}/entitlement/preview?role=...` | Đọc tên gói, các tính năng và kết quả theo vai trò, yêu cầu phiên Owner |
| GET | `/api/v1/owner/churches?package=...` | Lọc theo định danh gói, `legacy` hoặc `unassigned`. Cursor gắn điều kiện lọc |
| GET | `/api/v1/churches/{churchId}/context` | Bổ sung `entitlement` và trả tập quyền hiệu lực cho tài khoản đã xác thực |

### Kiểm chứng gói C

- Hồi quy `bun test --timeout 30000` trên thư mục tuyệt đối `tests/integration` đạt **483 bài**, 0 lỗi, 2 bài backup/restore đã được đánh dấu skip. [Log](../../output/entitlement-c-full-integration.log).
- Ca gán gói qua MongoDB/Redis trên mã cuối đạt **77 assertion**. Bao gồm quyền Owner, CSRF, gói đang phát triển, lưu lại cùng biên nhận, phiên bản cũ, lịch sử theo Hội Thánh, khác tenant, kiểm vai trò khi gói đã có, truy cập trực tiếp bằng ID và lịch sử hồ sơ, thay đổi ma trận và bỏ gán. [Log](../../output/entitlement-c-guard.log).
- Firefox đạt **65 phép kiểm** trên mỗi bản thường và Excel-like. Bao gồm gán gói và xem trước với hai vai trò, lọc theo gói, mobile tối, URL trực tiếp tới tab bị chặn và request API trực tiếp dùng phiên Thư ký. [Bản thường](../../output/entitlement-c-standard/browser-results.json) · [Bản Excel-like](../../output/entitlement-c-excel-like/browser-results.json).
- **RETRO-ENGINEERING-001** — Đối chiếu lớp kiểm quyền dùng chung với tuyến API theo module, cụm workbook, cổng tín hữu, tệp và biên nhận thao tác. Quyền phạm vi dữ liệu và vai trò tiếp tục được xác thực tại module. **RETRO-WORKBOOK-002** — Firefox kiểm tên tính năng đã đổi xuất hiện trong phần xem theo vai trò và trong bảng tính của Thư ký.
- Typecheck, lint, UI standard và hai build đạt. Lint còn 10 cảnh báo CSS đã có. Safari, trình đọc màn hình, thiết bị thật, UAT và phát hành chưa chạy.

**Nghiệm thu C** — Khiêm xác nhận nghiệm thu local cho luồng gán gói, xem theo vai trò và kiểm quyền trên UI/API. [Biên bản nghiệm thu](../engineering/skill-usage/records/CHURCH-ENTITLEMENT/human-review-c-1.json).
