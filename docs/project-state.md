# Hiện trạng Church CMS

## P8 Package 1 — Local update and shared CI

Khiêm accepted [Package 1](project-plan.md#p8-package-1--one-command-local-update-and-shared-ci), including its approved amendments, after local verification with synthetic data. [Human acceptance record](engineering/skill-usage/records/P8-PACKAGE-1/human-acceptance-1.json).

- Clean clone on macOS ARM/Docker at verification snapshot `3fbf75d`: `bun run local:update` installed dependencies, initialized the isolated dev database and served the selected SHA over verified HTTPS. A second update kept the dev server ready during CI, restarted its managed process, and preserved the environment file, volume and fixture data.
- Older synthetic database: the workflow fast-forwarded and applied all four supported legacy upgrades. It preserved the legacy family code and creation date, verified new fields, validators and indexes, and restored the pre-upgrade row and indexes from the backup into a separate database.
- Failure checks passed for a dirty checkout, concurrent run, non-local configuration, an interrupted-maintenance marker and diverged Git history. The migration command rejected unsupported stored data while preserving the affected row. The known CI failures in the earlier verification runs were resolved without weakening assertions, following `RETRO-ENGINEERING-002`.
- Standalone `bun run ci` and the update runs passed lint, typecheck, both builds, UI checks, the test suite (535 passed, two existing conditional skips), P1.4 qualification and benchmark. GitHub-hosted execution is `NOT_RUN`. The existing dev database and server were outside verification scope.

Khiêm approved the `--local` addition. On macOS ARM with isolated Docker data, a checkout at fixture base `c3a72d8` served a staged HTML change and a response header from an unstaged API edit importing an untracked TypeScript file. The update verified HTTPS, readiness, and database schema after restarting. HEAD, branch, refs, index, diffs and source bytes matched before and after. The standard command still rejects a dirty checkout and now points to `--local`. An intentional Vite failure left the previous PID and ready build running. Targeted lint, typecheck and the focused runtime checks passed. Full CI was not rerun for this addition.

Khiêm approved colored terminal messages and `[RUN]` command summaries. The shared workflow logger is used by the sync and working-tree modes plus the local CI command. macOS ARM pseudo-terminal tests passed for a successful HTTPS update, an intentional Vite failure that preserved the previous server, and a successful `NO_COLOR=1` update. The checks also confirmed `[RUN]` before build output, yellow warnings, redacted synthetic credentials, plain redirected output, and seven workflow logs without ANSI escapes. With `TERM=dumb`, workflow lines are plain and Bun can still color its own wrapper lines. Targeted lint, typecheck and `git diff --check` passed. Full CI was not rerun for this logging amendment.

Khiêm approved the final `RUN SUMMARY` table. On macOS ARM with isolated Docker data, the final `local:update --local` fixture at base `3fbf75d` reported eight passing steps in 17.8 seconds, with one combined table, total duration, verified HTTPS URL, revision and log path. An intentional Vite build error produced one failure summary and left the previous server running. The sync dirty-check and a standalone CI build failure printed their own summaries. Tests also checked colored status cells, `NO_COLOR=1`, plain redirected output and file logs, and activation exits with missing or partial reports. Targeted lint, typecheck and `git diff --check` passed. Full CI remains `NOT_RUN` for this reporting amendment.

Khiêm approved the stale update lock fix. macOS ARM pseudo-terminal verification used isolated Docker data. Both update commands rejected a concurrent run. After terminal closure during typecheck, sync mode reclaimed the stale lock and reached its normal dirty-worktree check. Working-tree mode reclaimed an owner directory in the legacy format and reached verified HTTPS readiness. Closing the terminal after real migration writes preserved the maintenance marker and pre-migration archive. Both retries blocked before Git or database work, and the archive restored the original fixture row into a separate database. The inherited-lock regression test passed on macOS and in a Linux container. Targeted lint, typecheck and `git diff --check` passed. Full CI was not rerun for this fix. The existing dev checkout and database were outside the runtime test scope.

Khiêm approved `local:status`, `local:logs`, and `local:stop`. On a temporary macOS ARM clone at base `ba5fc26` with isolated Docker data, two `local:update --local` runs reached HTTPS readiness. Status reported ready, revision mismatch, and stopped states and accepted an older server record. Logs printed 80 lines, followed a new line, and exited on terminal Ctrl+C while the same server stayed ready. The stop command was refused while an update held the guard, then drained the restarted Bun process and succeeded again after shutdown. MongoDB and Redis retained their container IDs and startup times. The commands preserved Git state, and the fixture containers and volume were removed. Typecheck, targeted lint, the inherited-lock regression test, and `git diff --check` passed. Full CI was not rerun for this addition. [README](../README.md#manage-the-local-dev-server) · [Skill record](engineering/skill-usage/records/P8-PACKAGE-1/local-server-commands-implementation-1.json).

## P8 Package 2 — Deployment rehearsal

Khiêm accepted Package 2 after verification on a local Ubuntu 26.04.1 ARM VM with synthetic data. GitHub-hosted execution is `NOT_RUN`. Package 3 remains closed. [Human acceptance record](engineering/skill-usage/records/P8-PACKAGE-2/human-acceptance-1.json) · [Scope](project-plan.md#p8-package-2--synthetic-linux-deployment-rehearsal) · [Runbook](engineering/P8-deployment-rehearsal.md) · [Skill record](engineering/skill-usage/records/P8-PACKAGE-2/implementation-1.json) · [Pre-production dependency audit](#e55-01--hoãn-dependency-audit-đến-trước-production).

- Both fixture commits, `290fe3e` and `69aca2e`, passed shared CI with 536 tests passed, two conditional skips, and no failures per commit. Both release archives passed SHA-256 and embedded Git SHA verification. An initial VM CI run exposed MongoDB's open-file limit. The Compose override fixed it for isolated CI and rehearsal services. Local evidence: `output/p8-package-2/artifacts/`.
- The two-revision suite passed fresh deployment, trusted HTTPS and exact revision through Nginx, missing and wrong configuration, checksum mismatch, concurrent deploy, legacy migration and repeat deploy. Both failure scenarios retained a backup and restored the previous revision and synthetic data. The retry attempted during pending migration recovery was blocked. Local evidence: `output/p8-package-2/two-revision-rehearsal.log`.
- A Package 1 regression exposed two inherited update lock descriptors in the detached Linux Bun server. The guard now limits incidental Linux descriptor inheritance and continues to pass explicitly to update workers. The lock test passed on macOS and Linux. Two sequential `local:update --local` runs from a disk-backed Linux checkout passed with zero guard descriptors in the ready server, and `local:stop` passed. The dev lock fix is outside the packaged runtime. Local evidence: `output/p8-package-2/linux-local-regression.log`.
- Follow-up verification ran `bun run local:update` with full CI from a clean Linux ARM64 clone after the lock fix. The command fast-forwarded from `227cf93` to `c8ea9c0` using a local synthetic Git upstream. All nine stages passed, including CI (536 tests passed, two skipped), schema verification and HTTPS readiness at the expected full SHA. The server held no guard descriptor, and `local:stop` succeeded. The fixture Docker project was cleaned up. Local evidence: `output/p8-package-2/local-update-full-regression.log`.

## Entitlement

**Gói A đã được Khiêm nghiệm thu local với dữ liệu tổng hợp.** Owner mở **Entitlement → Danh mục tính năng**, xem 37 mục, tìm, lọc rồi lưu tên qua API và MongoDB. 60 bài tích hợp Owner, Tài khoản và Nhật ký đạt. Firefox đạt 23 kiểm tra trên bản thường và 23 trên bản Excel-like. [Hợp đồng, ảnh và bằng chứng](tasks/CHURCH-ENTITLEMENT.md).

**Gói B đã được Khiêm nghiệm thu local.** Owner mở **Entitlement → Gói tính năng** để thêm gói, sửa giá và lưu ma trận Canvas 2D/HTML. 61 bài tích hợp và 52 kiểm tra Firefox trên mỗi bản thường và Excel-like đạt. [Kiểm chứng gói B](tasks/CHURCH-ENTITLEMENT.md#kiểm-chứng-gói-b).

**Gói C đã được Khiêm nghiệm thu local với dữ liệu tổng hợp.** Owner gán hoặc bỏ gói và xem theo vai trò. Bảng tính, Cổng tín hữu và API áp dụng quyền vai trò cùng cấu hình gói. Firefox đạt 65 phép kiểm trên mỗi bản thường và Excel-like. [Biên bản nghiệm thu](engineering/skill-usage/records/CHURCH-ENTITLEMENT/human-review-c-1.json) · [Hợp đồng và kiểm chứng gói C](tasks/CHURCH-ENTITLEMENT.md#gói-c--gán-gói-và-kiểm-quyền).

## Ảnh đại diện Thuộc viên và Thân hữu

**Tải ảnh qua `bun start`** đã kiểm chứng Firefox với PNG **5 MiB** ở Thuộc viên và JPEG **5 MiB** ở Thân hữu. Cả hai lưu thành công và mở lại đúng mức zoom trên `Bun 1.3.1`. Ảnh quá giới hạn bị từ chối. JSON và tuyến khác giữ mức **16 KiB** tại điểm khởi động. Chưa deploy. [Kiểm thử Firefox](../output/member-avatar-start/browser-results.json) · [PR #15](https://github.com/khiemnd777/church-cms/pull/15).

**Mở lại và chỉnh mức zoom đã lưu** đã được Khiêm nghiệm thu trên bản local **3490** cho cả Thuộc viên và Thân hữu. Hai hồ sơ tổng hợp được mở sẵn ở **150%**. Firefox đạt **34/34** kiểm tra. Mỗi sheet mở lại đúng **150%** sau tải lại, giữ mức cũ khi hủy, rồi lưu tiếp ở **100%** với khung ảnh khớp xem trước. Tích hợp đạt **31/31** và xác minh checksum hai bản ảnh cùng mức zoom sau phục hồi MongoDB. Safari và thiết bị thật `NOT_RUN`. Chưa deploy. [Nghiệm thu](engineering/skill-usage/records/MEMBER-AVATAR/reedit-human-review-1.json) · [Kết quả Firefox](../output/member-avatar-reedit/browser-results.json) · [Log tích hợp](../output/member-avatar-reedit/integration.log).

**Kiểm chứng trước đó cho zoom 50–200%, mặc định 100%.** Firefox đạt **23 kiểm tra** trên bản local **3488**. Ảnh lưu và xem trước trùng mép ảnh ở **Thuộc viên 200%** và **Thân hữu 50% với JPEG xoay EXIF**. Sai khác kênh màu lớn nhất ở 7 điểm mỗi ảnh là **0/255** và **3/255**. Tích hợp đạt **30/30**. [Bằng chứng zoom](../output/member-avatar-zoom/browser-results.json) · [Nhật ký skill](engineering/skill-usage/records/MEMBER-AVATAR/zoom-implementation-1.json).

**Kiểm chứng trước đó cho lưu và phục hồi ảnh.** **30/30** test tích hợp đạt. Firefox đạt **15 kiểm tra**, gồm đọc ảnh của cả hai sheet bằng phiên đăng nhập mới sau `mongodump` và `mongorestore`. Mẫu 500 hàng phát sinh **28 URL ảnh khác nhau**, giữ ô chọn và vị trí cuộn **23.887 px**. Typecheck, lint, build và `ui:check` đạt. Safari và thiết bị thật `NOT_RUN`. Chưa áp schema lên cơ sở dữ liệu dùng chung. [Kế hoạch](project-plan.md#ảnh-đại-diện-thuộc-viên-và-thân-hữu) · [Tích hợp](../output/member-avatar/integration.log) · [Firefox](../output/member-avatar/browser-results.json) · [Nhật ký skill](engineering/skill-usage/records/MEMBER-AVATAR/implementation-1.json).

## Điều tra hiệu năng DataGrid

**DataGrid gói 1 đã triển khai local, chờ Khiêm nghiệm thu.** Ở 500 hàng, trung vị từ lúc gõ đến sau hai frame đạt **24,7 ms desktop**, **24,0 ms mobile**, dưới mục tiêu **80 ms**. Phép đo đối chứng desktop cùng đợt là **211,65 ms**. Chrome và ca Firefox trọng tâm kiểm giữ bản nháp, focus, bàn phím, ghim và lưu một lần. Tích hợp API đạt **10/10**, chuẩn UI Firefox đạt **314 kiểm tra**. Tám bộ Firefox diện rộng dừng ở cùng điểm điều hướng cũ trên cả hai bản. [Kế hoạch](project-plan.md#datagrid--gói-1--hiển-thị-và-sửa-ô-ở-500-hàng) · [Kiểm chứng gói 1](tasks/CHURCH-WORKBOOK.md#datagrid--kiểm-chứng-gói-1-ở-500-hàng) · [Báo cáo điều tra](performance/CUSTOM_DATAGRID_PERFORMANCE_AUDIT.md).

**DataGrid gói 2 · DG-04 đã kiểm chứng local, chờ Khiêm nghiệm thu.** Sửa Điện thoại ở hàng 490 giữ **500/500 hàng**, vị trí cuộn và ô chọn trong 3/3 lượt Chrome. **Xem thêm** nối lên 525 hàng. Hai ca Firefox với API local và 7 tình huống đối soát có phản hồi tổng hợp đạt. **DG-03** đã đo ở 500 hàng. Chưa đủ bằng chứng để ưu tiên sửa phần đo chữ. [Kế hoạch](project-plan.md#datagrid--gói-2--giữ-hàng-đã-tải-khi-lưu-ô) · [Kết quả và giới hạn](tasks/CHURCH-WORKBOOK.md#datagrid--kiểm-chứng-gói-2--dg-04).

**DataGrid · Sort ưu tiên vùng đọc đã triển khai local, chờ Khiêm nghiệm thu.** Năm nguồn Workbook desktop hiện vùng mới sau **47–77 ms**, đủ **500 hàng sau 340–409 ms**. Thuộc viên ở viewport mobile hiện vùng mới sau **39–41 ms**, đủ **500 hàng sau 356–368 ms**. Ca local giữ vị trí cuộn và **Xem thêm** lên 525. Chuẩn sort dùng chung đã ghi vào chính sách kỹ thuật. Tích hợp tập trung **52/52**, hồi quy rộng **121/122** với lỗi số dư đầu kỳ Tài chính tái hiện trên mã gốc. [Kết quả và giới hạn](tasks/CHURCH-WORKBOOK.md#datagrid--sort-ưu-tiên-vùng-đọc) · [Chính sách](team-policy.md#sắp-xếp-và-phân-trang-trong-workbook).

**DataGrid · Canvas 2D đã triển khai local, chờ Khiêm nghiệm thu.** Edge ở **2.000 hàng** giảm p95 khoảng cách khung hình từ **16,7 ms xuống 8,8 ms**, tổng thời gian layout trên cùng quãng cuộn từ **132 ms xuống 6,9 ms**. Edge Owner đã mở sẵn **500 hàng Thuộc viên** ở gần cuối bảng. Các ca trọng tâm xác nhận giữ vị trí khi sort, nối đến 525, ghim, điều hướng bàn phím, lớp ngữ nghĩa và một lần lưu sau khi đổi giao diện. [Kết quả và giới hạn](tasks/CHURCH-WORKBOOK.md#datagrid--canvas-2d-dùng-chung).

## Retro repo-local

Đã triển khai và chờ Khiêm nghiệm thu. [Quy tắc Retro](../AGENTS.md#bài-học-triển-khai--retro) yêu cầu agent tra [mục lục](retro/README.md) đầu task, đưa note liên quan vào tiêu chí kiểm tra và báo kết quả ở bàn giao. Note đầu tiên là [RETRO-WORKBOOK-001](retro/workbook-inline-editor.md). Skill `retro` và bản mirror khớp nhau. Đã kiểm liên kết và rà ba tình huống từ mã nguồn hướng dẫn. Kiểm tra manifest còn hai hash lệch có sẵn ở `.gitignore` và `README.md`. Chưa xác minh discovery và hành vi tự nạp trong phiên Codex mới vì lần kiểm CLI bị giới hạn quyền chạy local.

[RETRO-WORKBOOK-002](retro/workbook-columns-church-language.md) áp dụng cho bản phác và phần triển khai mở rộng Bảng tính. G4 và G5 dùng tên người dùng nhận biết để hiển thị, giữ mã nội bộ trong dữ liệu và rà nhãn theo cách gọi của Hội Thánh.

Khiêm đã duyệt lưu [RETRO-ENGINEERING-001](retro/fix-scope-and-reuse.md) và đưa quy tắc rà toàn codebase, nhận diện luồng tương tự và chọn nơi sở hữu bản sửa vào [chính sách kỹ thuật](team-policy.md#rà-phạm-vi-và-chọn-chỗ-dùng-chung-trước-khi-sửa). Quy tắc áp dụng từ bước lập kế hoạch cho mọi bản sửa tiếp theo.

<a id="ui-feedback-01"></a>

## UI-FEEDBACK-01 — Popup kết quả thao tác

**Đã chỉnh vị trí desktop theo phản hồi của Khiêm.** Popup vẫn căn phải và nằm cách mép dưới thanh đầu **10 px**. Khi popup đang hiện, nút **Thêm dòng** vẫn bấm được. Kiểm local với dữ liệu tổng hợp đạt 2.558 kiểm tra Firefox trong bốn bộ chuẩn UI, Thuộc viên/Bảng tính, Lịch giảng và Đề xuất chi. Đã kiểm mốc 900/901 px, màn mobile, cuộn, hộp thoại và luồng thông báo liên tiếp. Theo `RETRO-WORKBOOK-001`, thanh đầu và các hàng đo được lệch **0 px**. Typecheck, lint, build, build trang mẫu, `ui:check` và `git diff --check` đạt. Chờ nghiệm thu. Chưa deploy. [Ảnh desktop](../output/ui-feedback-01/desktop-below-header/members/popup-workbook-desktop-light.png) · [Bằng chứng Firefox](../output/ui-feedback-01/desktop-below-header/members/browser-results.json) · [Hồ sơ chỉnh vị trí](engineering/skill-usage/records/UI-FEEDBACK-01/implementation-3.json).

**Khiêm đã duyệt prototype r1 và cho triển khai local theo kế hoạch UI-FEEDBACK-01.** Bản mẫu HTML đạt bốn ca desktop/mobile × sáng/tối. Phép đo theo `RETRO-WORKBOOK-001` cho độ lệch 0 px và khoảng cách từ thanh thao tác đến bảng 18 px trên prototype. Nhãn cột và dòng dùng thuật ngữ Hội Thánh theo `RETRO-WORKBOOK-002`.

**Bằng chứng vòng tích hợp đầu với dữ liệu tổng hợp.** Popup dùng chung hiện một kết quả ở góc trên bên phải. Thành công tự đóng sau 5 giây, lỗi đợi đóng. Lỗi tại trường hoặc ô, lỗi tải và trạng thái đối soát tiếp tục hiển thị tại ngữ cảnh xử lý.

- Typecheck, lint, build ứng dụng, build trang mẫu, `ui:check` và `git diff --check` đạt. Hồi quy 42 tệp có 521 test đạt, 1 test P7.2 TTL/backup được bỏ qua theo điều kiện, 0 lỗi. Đợt cuối dùng CA kiểm thử tạm vì chứng chỉ local cũ đã hết hạn. [Log hồi quy](../output/ui-feedback-01/test-final.log).
- Firefox đạt 3.949 kiểm tra trong 7 bộ chuẩn UI, Thuộc viên/Bảng tính, Tài khoản/Cổng tín hữu, Chương trình ban, Lịch giảng, Đề xuất chi và Thu/dâng hiến. Đã kiểm việc chuyển giữa hộp thoại, chỉ một popup khi có nhiều kết quả, cuộn, tự đóng, và bố cục sáng/tối. Theo `RETRO-WORKBOOK-001`, thanh đầu và các hàng đo được lệch 0 px khi popup hiện hoặc đóng. Ca Gia đình trong Bảng tính đạt với nhãn đã duyệt theo `RETRO-WORKBOOK-002`. [Số đo và ảnh](../output/ui-feedback-01/members/browser-results.json).
- Bộ Firefox P2.3 Gia đình cũ dừng khi tìm tiêu đề `Gia đình GD-…`, vì màn hiện dùng tên gia đình. Ảnh desktop cho thấy popup có thể che tạm nút **Thêm dòng** ở góc phải khi nổi trên thanh đầu. Thiết bị thật và Safari `NOT_RUN`. Đã dọn container và volume dữ liệu tổng hợp do task tạo. Chưa deploy. [Bằng chứng bộ P2.3](../output/ui-feedback-01/families/browser-failure.json).

[Kế hoạch](project-plan.md#ui-feedback-01) · [Hồ sơ prototype](engineering/skill-usage/records/UI-FEEDBACK-01/prototype-1.json) · [Triển khai local](engineering/skill-usage/records/UI-FEEDBACK-01/implementation-2.json).

## Chuyển Church CMS sang phiên bản Excel-like

**Gói 1 · Điểm vào Excel-like đã được Khiêm nghiệm thu local.** Owner có đúng một Hội Thánh đang hoạt động vào thẳng Excel-like. Owner có nhiều Hội Thánh đang hoạt động đến màn chọn. Khi chưa có Hội Thánh đang hoạt động, Owner đến màn quản trị. Các tài khoản nghiệp vụ mở mục theo quyền và Tín hữu tới khu vực cá nhân. Mã có trong `main` qua PR #11. [Biên bản nghiệm thu](engineering/skill-usage/records/CHURCH-EXCEL-LIKE-ENTRY/human-review-1.json).

**Quyết định hiện hành:** Gói 2 gồm các phân khu còn lại và được hoãn. Tài khoản Hội Thánh chỉ sử dụng Excel-like. Giao diện quản trị cũ dành cho Owner của nhà cung cấp để quản lý tổng thể các Hội Thánh. Khiêm đã duyệt áp dụng ranh giới này cho nút quay về, thao tác mở màn cũ và URL trực tiếp. [Định tuyến tài khoản Hội Thánh](../web/church-workspace-route.ts).

**Giới hạn giao diện theo phiên đã được Khiêm nghiệm thu local.** Cả build thường và build review đều mở Excel-like cho tài khoản Hội Thánh. URL cũ có mục tương ứng được chuyển sau xác thực. URL tới mục còn hoãn mở điểm vào theo quyền và hiển thị thông báo. Phiên Owner vẫn mở được màn quản trị cũ và các nút quay về của Owner. Gói 2 giữ hoãn. [Biên bản nghiệm thu](engineering/skill-usage/records/CHURCH-EXCEL-LIKE-ACCESS/human-review-1.json).

Bản review chạy trên HTTPS local lúc bàn giao. Firefox đạt 112 kiểm tra bản review và 70 kiểm tra bản thường. Hồi quy tập trung đạt 75 bài, 0 lỗi. Typecheck, lint, hai bản build và `ui:check` đạt. Đã rà nhãn và ảnh sáng/tối desktop/mobile theo `RETRO-WORKBOOK-002`. Safari và thiết bị thật `NOT_RUN`. [Firefox review](../output/excel-like-owner-only-review/browser-results.json) · [Firefox build thường](../output/excel-like-owner-only-standard/browser-results.json) · [Hồi quy](../output/excel-like-entry/owner-only-integration.log) · [Hồ sơ skill](engineering/skill-usage/records/CHURCH-EXCEL-LIKE-ACCESS/implementation-1.json).

- Firefox đạt 75 kiểm tra, gồm hai luồng Owner, xác thực lại, tải lại khi danh sách lỗi, từ chối sai Hội Thánh, năm vai trò Hội Thánh và bố cục sáng/tối ở 1440, 901, 900 và 390 px. `RETRO-WORKBOOK-002` đã đối chiếu tên hiển thị trong danh sách chọn trên desktop/mobile. [Kết quả Firefox](../output/excel-like-entry/browser-results.json) · [Số đo](../output/excel-like-entry/composition-geometry.json) · [Ảnh màn chọn](../output/excel-like-entry/owner-choose-church-1440-light.png).
- Bốn tệp hồi quy Owner, Accounts, Tenancy và Excel-like đạt 75 bài, 0 lỗi. Typecheck, lint, `ui:check`, build thường và build review đạt. Lint còn 10 cảnh báo CSS dùng chung đã có. Safari và thiết bị thật `NOT_RUN`. [Hồi quy](../output/excel-like-entry/integration-exact.log) · [Hồ sơ skill](engineering/skill-usage/records/CHURCH-EXCEL-LIKE-ENTRY/implementation-1.json).
- Chạy `bun run build --mode excel-like-review` để nạp lại chế độ review lên server local. Kiểm Firefox với `bash scripts/browser-check.sh browser-excel-like-entry.ts`. Đặt `CHURCH_ENTRY_BUILD=standard` để kiểm thêm build thường. Các gói sau theo [kế hoạch chuyển phiên bản](project-plan.md#chuyển-church-cms-sang-phiên-bản-excel-like).

## Bảng tính Church CMS

**12 sheet đã nghiệm thu local** qua G1-r3 đến G7. Khiêm ghi nhận **7 phân hệ để làm sau**. [Các gói Done](project-plan.md#roadmap-bảng-tính-church-cms) · [Backlog mở rộng Bảng tính](project-plan.md#backlog-mở-rộng-bảng-tính).

**G7 · Tài chính** đã được Khiêm nghiệm thu local. Phiếu thu 100 dòng lưu đúng 1.000.099 ₫. Firefox đo 0 lần React commit khi gõ ở 1440 px và 390 px. 40 kiểm tra G7, 1.315 kiểm tra hồi quy trình duyệt tài chính và 523 bài kiểm thử Bun đạt. Một bài P7.2 bỏ qua theo điều kiện. CSV/XLSX ngoài gói. [Bằng chứng G7](tasks/CHURCH-WORKBOOK.md#g7--tài-chính) · [Hồ sơ bàn giao](engineering/skill-usage/records/CHURCH-WORKBOOK/implementation-17.json) · [Nghiệm thu](engineering/skill-usage/records/CHURCH-WORKBOOK/human-review-10.json).

**G6 · Cầu thay** đã được Khiêm nghiệm thu local với dữ liệu tổng hợp. Giữ quyền xem lời riêng của Mục sư cùng Hội Thánh. CSV/XLSX ngoài phạm vi. Hồi quy đạt 522 bài, 0 lỗi và một bài P7.2 bỏ qua theo điều kiện. Playwright đạt 823 kiểm tra Cầu thay và 1.824 kiểm tra hồi quy Bảng tính, Lịch và Chương trình. [Phạm vi và bằng chứng G6](tasks/CHURCH-WORKBOOK.md#g6--cầu-thay) · [Nghiệm thu](engineering/skill-usage/records/CHURCH-WORKBOOK/human-review-9.json).

**G5 · Lịch giảng và sinh hoạt, Chương trình ban** đã được Khiêm nghiệm thu local với dữ liệu tổng hợp. Hồi quy đạt 521 bài, 0 lỗi và một bài P7.2 bỏ qua theo điều kiện. [Phạm vi và bằng chứng G5](tasks/CHURCH-WORKBOOK.md#g5--lịch-giảng-và-sinh-hoạt-chương-trình-ban) · [Nghiệm thu](engineering/skill-usage/records/CHURCH-WORKBOOK/human-review-7.json).

**Thêm dòng ở thanh đầu** đã được nghiệm thu cùng G5. Playwright đạt 825 kiểm tra Bảng tính, 587 kiểm tra Lịch và 396 kiểm tra Chương trình. Đã kiểm vị trí nút khi cuộn trên desktop và mobile, quyền thêm và lưu tiết mục sau khi thêm. [Bằng chứng](tasks/CHURCH-WORKBOOK.md#thanh-đầu-dùng-chung-và-nút-thêm-dòng) · [Nghiệm thu](engineering/skill-usage/records/CHURCH-WORKBOOK/human-review-8.json).

**G4 · Gia đình** đã được Khiêm nghiệm thu với bằng chứng local và dữ liệu tổng hợp. Hồi quy đạt 519 bài, một bài P7.2 bỏ qua theo điều kiện và không có lỗi. Firefox đạt 821 kiểm tra. [Phạm vi và bằng chứng G4](tasks/CHURCH-WORKBOOK.md#g4--gia-đình) · [Nghiệm thu](engineering/skill-usage/records/CHURCH-WORKBOOK/human-review-6.json).

**Đã chốt cả ba gói G1-r3, G2 và G3 trong phạm vi local với dữ liệu tổng hợp.** Phát hành được quyết định riêng.

**G1-r3** đã được Khiêm nghiệm thu ở phạm vi local với dữ liệu tổng hợp. G1-r3 đạt 506 bài hồi quy và 710 kiểm tra Firefox. Một bài P7.2 được bỏ qua theo điều kiện. Bước nâng hồ sơ cũ đã diễn tập trên DB tổng hợp. [Phạm vi và bằng chứng G1-r3](tasks/CHURCH-WORKBOOK.md#g1-r3--hai-sheet-hồ-sơ-và-nhập-liệu-linh-hoạt) · [Nghiệm thu](engineering/skill-usage/records/CHURCH-WORKBOOK/human-review-2.json).

**G2** đã được Khiêm nghiệm thu trong phạm vi local với dữ liệu tổng hợp. Bốn sheet đã triển khai gồm Chăm sóc, Lễ nghi, Hôn phối và Tang lễ. Hồi quy đạt 511 bài, 1 bài bỏ qua theo điều kiện. Firefox đạt 730 kiểm tra Bảng tính, 448 kiểm tra Thăm viếng và 888 kiểm tra Lễ nghi. Đã diễn tập bước nâng trên database tổng hợp. [Phạm vi và bằng chứng G2](tasks/CHURCH-WORKBOOK.md#g2--chăm-sóc-lễ-nghi-hôn-phối-và-tang-lễ) · [Nghiệm thu](engineering/skill-usage/records/CHURCH-WORKBOOK/human-review-3.json).

**G3 · Users** đã được Khiêm nghiệm thu trong phạm vi local với dữ liệu tổng hợp. Hồi quy đạt 514 bài, 1 bài bỏ qua theo điều kiện, 0 lỗi. Firefox đạt 756 kiểm tra Bảng tính và 499 kiểm tra màn Tài khoản. [Phạm vi và bằng chứng G3](tasks/CHURCH-WORKBOOK.md#g3--users) · [Nghiệm thu](engineering/skill-usage/records/CHURCH-WORKBOOK/human-review-4.json).

**Chữ dài trong ô** đã được Khiêm nghiệm thu cho cả bảy sheet trong phạm vi local với dữ liệu tổng hợp. Khi xem, ô trên một dòng và cắt đúng ranh giới trước `...`. Khi sửa, khung nhập tự xuống dòng và dùng toàn văn. Kiểm thử local đạt 11 bài và 766 kiểm tra Firefox. [Bằng chứng](tasks/CHURCH-WORKBOOK.md#chữ-dài-trong-ô) · [Nghiệm thu](engineering/skill-usage/records/CHURCH-WORKBOOK/human-review-5.json).

**Sửa riêng ô trên desktop** đã triển khai và chờ Khiêm nghiệm thu. Bấm một lần chỉ chọn ô. Nhấp đúp hoặc `Enter` mở khung sửa cho ô văn bản. Hàng giữ nguyên chiều cao. Kiểm thử local đạt 11 bài và 777 kiểm tra Firefox. [Phạm vi và bằng chứng](tasks/CHURCH-WORKBOOK.md#sửa-riêng-ô-trên-desktop).

**Cột thao tác ghim và sửa ô có kiểu** đã triển khai và chờ Khiêm nghiệm thu. Cột đầu để trống tiêu đề và luôn ghim bên trái. DateTime và danh sách tìm chọn dùng khung sửa riêng ô và tự lưu khi rời khung. Kiểm thử local với dữ liệu tổng hợp đạt 11 bài và 803 kiểm tra Firefox. [Phạm vi và bằng chứng](tasks/CHURCH-WORKBOOK.md#ghim-cột-thao-tác-và-sửa-riêng-datetime-danh-sách-tìm-chọn) · [Chuẩn UI](ui-system.md#bảng-tính-church-cms--nhãn-và-bố-cục).

**G1-r2** và lần bổ sung icon Nhập/Xuất là bằng chứng lịch sử của gói 1. [Bản sửa giao diện](tasks/CHURCH-WORKBOOK.md#g1-r2--thiết-kế-lại-giao-diện) · [Icon Nhập/Xuất](tasks/CHURCH-WORKBOOK.md#bổ-sung-icon-nhậpxuất).

## URL Hội Thánh và Glossary — 2026-11-20

Đã triển khai local URL `/{churchCode}/login`, `/{churchCode}/portal` và các trang Hội Thánh cùng cấu trúc. Đăng nhập Owner dùng `/owner/login`. URL Hội Thánh cũ hợp lệ chuyển hướng HTTP 308 và giữ query string. Tạo tài khoản và đặt lại mật khẩu trả URL mới. [Glossary](glossary.md) ghi đối tượng sử dụng và các điểm vào.

Kiểm chứng local với dữ liệu tổng hợp: 69 test tích hợp đạt, 1 test TTL/backup-restore ngoài phạm vi được bỏ qua theo điều kiện của suite, Firefox 499 kiểm tra đạt và đã dọn database trình duyệt. Typecheck, lint, build và chuẩn UI đạt. Khiêm nghiệm thu bản local và cho phép commit, mở PR với chuyển hướng 308. UAT và production chưa thực hiện. [Bằng chứng tích hợp](../output/church-url/integration.log) · [Bằng chứng Firefox](../output/church-url/browser/browser-results.json) · [Nghiệm thu](engineering/skill-usage/records/CHURCH-URL/human-acceptance-1.json).

## P7 đã chốt local/synthetic

Khiêm xác nhận chốt P7 với P7.1–P7.3 đã nghiệm thu local/synthetic và P7.4–P7.5 giữ hoãn. Phạm vi PR vào `main` gồm mã P7.1–P7.3 và hồ sơ quyết định. Mã thử nghiệm OCR P7.4 lưu local. Khi rà soát roadmap P7/P8, nhắc lại hai mục hoãn. P8 chưa mở. [Biên bản chốt P7](tasks/CHURCH-P7.md#chốt-p7).

## P7.5 — hoãn nhắc thăm viếng và chúc sinh nhật

Khiêm quyết định hoãn P7.5 vì cần chuẩn bị chi phí và hạ tầng dịch vụ gửi ngoài. P7.5-plan-r1 dừng ở đề xuất, 75-01–75-03 chưa triển khai. [Note nhắc lại khi rà soát P7/P8](tasks/CHURCH-P7.md#p75--nhắc-ngoài-và-lời-chúc-sinh-nhật).

## P7.4 — hoãn OCR sổ Báp-têm theo quyết định của Khiêm

Khiêm quyết định hoãn OCR sổ Báp-têm vì chưa cần cho nhu cầu hiện tại. 74-01 còn mở và hoãn. P7.4-plan-r3 dừng ở đề xuất. Tập nghiệm thu độc lập 28 trang chưa mở. 74-02 và 74-03 giữ nghiệm thu local/synthetic theo r1. P7.5 chưa mở. [Quyết định và bằng chứng P7.4](tasks/CHURCH-P7.4.md#quyết-định-hoãn-p74).

## P7.4-r2 — kết quả trước khi hoãn

P7.3 đã nghiệm thu đủ 73-01–03. Khiêm đã nghiệm thu riêng 74-02 và 74-03 của P7.4-r1 local/synthetic. [P7.4-plan-r2](tasks/CHURCH-P7.4.md#p74-plan-r2--kế-hoạch-bổ-sung-74-01-đã-duyệt) đã chạy một vòng huấn luyện local và đo phát triển. 74-01 còn mở vì model r2 đạt 0/96 họ tên, 34/87 nơi và 0/87 người cử hành. Tập nghiệm thu độc lập 28 trang vẫn chưa mở. [Báo cáo r2](../output/p7.4-r2/dev-vi.json) · [Biên bản nghiệm thu riêng r1](engineering/skill-usage/records/CHURCH-P7/P7.4-partial-acceptance-1.json). P7.5 chưa mở.

Thiết bị thật, Safari, chữ viết tay thật, full suite, UAT, main runtime, pilot, remote CI và production NOT_RUN. Các mục dưới là lịch sử.

## P7.3-r1 — kết quả tại bàn giao

Khiêm nghiệm thu P7.2-r1 đủ 72-01–03 và mở P7.3 theo [P7-plan-r2/C73](tasks/CHURCH-P7.md). [P7.3](tasks/CHURCH-P7.3.md) hoàn tất source và đạt 73-01–03 local/synthetic. 71 tests/1265 assertions và Firefox 1328 checks/124 ảnh/310 lượt đo. Hạn mức và hàng chờ đã chạy qua W12/W10. Phiếu chi từ đề xuất đã duyệt theo hạn mức đã hiển thị trong W09. [Bằng chứng](../output/p7.3/verification.json) · [Nghiệm thu P7.2](engineering/skill-usage/records/CHURCH-P7/P7.2-human-acceptance-1.json). P7.3 PENDING_REVIEW, chưa phát hành. Dừng trước P7.4.

Thiết bị thật, Safari, toàn bộ test suite, UAT, main runtime, pilot, remote CI và production NOT_RUN. E51-01 đã bỏ qua, E55-01 còn mở trước production, UI-POSTP8-01 sau P8. Các mục dưới là lịch sử.

## P7.2-r1 — kết quả tại bàn giao

Khiêm nghiệm thu P7.1-r1 đủ 71-01–03 và mở P7.2 theo [P7-plan-r2/C72](tasks/CHURCH-P7.md). [P7.2](tasks/CHURCH-P7.2.md) hoàn tất source và đạt 72-01–03 local/synthetic. 41 tests/581 assertions, Firefox 646 checks/60 ảnh/150 lượt đo bố cục. Kiểm rollback, cạnh tranh, TTL và restore ảnh khớp SHA-256. [Bằng chứng](../output/p7.2/verification.json) · [Nghiệm thu P7.1](engineering/skill-usage/records/CHURCH-P7/P7.1-human-acceptance-1.json). P7.2 PENDING_REVIEW, chưa phát hành. Dừng trước P7.3.

Thiết bị thật, Safari, toàn bộ test suite, UAT, main runtime, pilot, remote CI và production NOT_RUN. E51-01 đã bỏ qua, E55-01 còn mở trước production, UI-POSTP8-01 sau P8. Các mục dưới là lịch sử.

## P7.1-r1 — kết quả tại bàn giao

Khiêm đã duyệt [P7-plan-r2 cho cả năm chặng](tasks/CHURCH-P7.md). [P7.1](tasks/CHURCH-P7.1.md) hoàn tất source và kiểm chứng local/synthetic theo 71-01–03. Scheduling: 20 tests/297 assertions. Firefox: 568 checks, 34 ảnh và 8 lượt đo bố cục màn đọc. [Bằng chứng](../output/p7.1/verification.json). PENDING_REVIEW, chưa phát hành. Dừng trước P7.2.

Thiết bị thật, Safari, toàn bộ test suite, UAT, main runtime, pilot, remote CI và production NOT_RUN. E51-01 đã bỏ qua, E55-01 còn mở trước production, UI-POSTP8-01 sau P8. Các mục dưới là lịch sử.

## P6 đã đóng local/synthetic

Khiêm nghiệm thu P6.6-r1 đủ 5 mục và xác nhận đóng P6. Cả sáu gói P6.1–P6.6 đã nghiệm thu ở phạm vi local/synthetic. Chưa phát hành. E51-01 đã được bỏ qua, E55-01 còn mở và hoãn đến trước production, UI-POSTP8-01 hoãn sau P8. Giới hạn kiểm chứng ghi trong biên bản. Phần bên dưới là lịch sử. [Đóng P6](tasks/CHURCH-P6.6.md#nghiệm-thu-p66-và-đóng-p6) · [Biên bản](engineering/skill-usage/records/CHURCH-P6/P6-closure-1.json).

## P6.6-r1 — bàn giao local/synthetic, chờ nghiệm thu trước đóng P6

P6.1–P6.5 đã nghiệm thu. P6.6 có 499 tests/7.356 assertions, Firefox 1.591 checks, luồng xuyên P6 115 checks, 7 cặp DOCX/PDF, 13 chỉ tiêu khớp, 192 lượt đọc và restore 66 collection/4 file khớp trước biến đổi. Đã dọn database thử. [Checklist](tasks/CHURCH-P6.6.md) · [Kiểm chứng](../output/p6.6/verification.json).

P6.6 PENDING_REVIEW, P6 chờ Khiêm nghiệm thu và cho đóng. Chưa phát hành. Giữ E51-01/E55-01/UI-POSTP8-01 và giới hạn NOT_RUN. Phần dưới là lịch sử.

## P6.5-r1 — bàn giao local/synthetic, chờ nghiệm thu

Cổng tín hữu gửi riêng Mục sư và theo dõi yêu cầu do chính account/liên kết gửi. Đối soát cùng khóa sau mất phản hồi hoặc hết hạn receipt giữ một yêu cầu. 95 tests/1.544 assertions, Firefox 497 checks/80 ảnh/846 khoảng cách đạt. PENDING_REVIEW, chưa phát hành. [Checklist](tasks/CHURCH-P6.5.md) · [Kiểm chứng](../output/p6.5/verification.json).

P6.4-r1 đã nghiệm thu 5/5. Dừng trước P6.6 Kiểm chứng tổng hợp. Giữ E51-01/E55-01/UI-POSTP8-01 và giới hạn NOT_RUN. Phần bên dưới là lịch sử. [Biên bản P6.4](engineering/skill-usage/records/CHURCH-P6/P6.4-human-acceptance-1.json).

## P6.4-r1 — bàn giao local/synthetic, chờ nghiệm thu

Cổng tín hữu đọc dâng hiến riêng qua liên kết P6.3. Tổng ròng theo tháng tính đúng đến từng đồng trên dòng đã ghi sổ. 64 tests/1.078 assertions và Firefox 405 checks/64 ảnh/492 khoảng cách đạt. Chỉ mục theo thuộc viên và kỳ đã được đo trên 6.000 phiếu synthetic. PENDING_REVIEW, chưa phát hành. [Checklist](tasks/CHURCH-P6.4.md) · [Kiểm chứng](../output/p6.4/verification.json).

P6.3-r1 đã được Khiêm nghiệm thu 5/5. Dừng trước P6.5 Gửi cầu thay cá nhân. P6.6 Kiểm chứng tổng hợp chưa mở. Giữ E51-01/E55-01/UI-POSTP8-01 và các mục NOT_RUN. Các kết quả bên dưới là lịch sử. [Nghiệm thu P6.3](engineering/skill-usage/records/CHURCH-P6/P6.3-human-acceptance-1.json).

## E55-01 — hoãn dependency audit đến trước production

Theo chỉ dẫn mới của Khiêm trong chat: bỏ check audit khi tạo PR, xử lý trước production. Đã bỏ `bun audit` khỏi workflow CI tự động; các checks khác giữ nguyên. E55-01 vẫn OPEN, được USER_DEFERRED_UNTIL_BEFORE_PRODUCTION; advisory high picomatch chưa được sửa. Chỉ dẫn mới thay trạng thái NOT_WAIVED ở các snapshot lịch sử bên dưới đối với gate PR; không chứng minh dependency an toàn hoặc cho phép production. Trước production cần chạy lại audit và xử lý finding hoặc có quyết định chấp nhận rủi ro rõ ràng.

## P6.3-r1 — bàn giao local/synthetic, chờ nghiệm thu

Liên kết owner, trạng thái hồ sơ và lễ nghi cá nhân đã nối nguồn và kiểm chứng local/synthetic. 76 tests/1.244 assertions, Firefox 334 checks/52 ảnh/160 khoảng cách. Ca in-flight relink chặn dữ liệu phiên cũ; vai trò riêng hiển thị trên mobile. [Checklist](tasks/CHURCH-P6.3.md) · [Bằng chứng](../output/p6.3/verification.json). PENDING_REVIEW, chưa released. Policy26, validator và index chỉ dùng synthetic. Không mở P6.4; giữ E51-01/E55-01/UI-POSTP8-01 và NOT_RUN trước đó.

## P6.2-r1 đã nghiệm thu 5/5; mở P6.3 local/synthetic — 2026-11-19

Khiêm nghiệm thu P6.2-r1 đủ năm mục local/synthetic và ủy quyền triển khai P6.3 theo kế hoạch đã duyệt. [Biên bản nghiệm thu](engineering/skill-usage/records/CHURCH-P6/P6.2-human-acceptance-1.json). Chỉ triển khai liên kết tài khoản và cổng hồ sơ/lễ nghi. Bàn giao rồi dừng trước P6.4. Chưa phát hành. E51-01, E55-01, UI-POSTP8-01 và các mục NOT_RUN giữ nguyên.

## P6.2-r1 — bàn giao local/synthetic, chờ nghiệm thu

W18 mở từ W11/W01. Mỗi Hội Thánh tải và kích hoạt mẫu riêng. 13 chỉ tiêu, preview/chốt, Excel/PDF có watermark, thay thế giữ file cũ. 57 tests/847 assertions hồi quy; lượt Reporting cuối 5/84 có chồng lấp. Firefox 1.094 checks/64 ảnh/430 khoảng cách; 4 trang PDF và parity Excel/PDF đạt. [Checklist](tasks/CHURCH-P6.2.md) · [Bằng chứng](../output/p6.2/verification.json). PENDING_REVIEW, chưa released. Policy25 và schema/index chỉ ở synthetic. Excel cài đặt, giấy/camera thật, Safari, UAT, main, pilot, remote CI, production, multi-replica và review độc lập NOT_RUN. E51-01/E55-01/UI-POSTP8-01 theo trạng thái đã ghi nhận. Dừng trước P6.3.

## P6.1-r1 đã nghiệm thu; mở kế hoạch chung P6.2–P6.5 — 2026-11-19

Khiêm nghiệm thu P6.1-r1 local/synthetic. [Biên bản](engineering/skill-usage/records/CHURCH-P6/P6.1-human-acceptance-1.json) liên kết bản bàn giao gốc; các mục NOT_RUN và giới hạn nội bộ giữ nguyên, chưa released. P6.2–P6.5 mở chung một kế hoạch để duyệt trước coding. Chưa mở triển khai hoặc P6.6. E51-01 USER_WAIVED, E55-01 OPEN/hoãn trước production, UI-POSTP8-01 hoãn sau P8. Mục chờ nghiệm thu bên dưới là lịch sử.

## P6.1-r1 — bàn giao local/synthetic, chờ nghiệm thu

P61-01–04 source complete. Bảy mẫu nội bộ có watermark, W11/W17 xem trước/chốt/Word/PDF/in; W18 chưa mở. 51 tests/857 assertions, Firefox 924 checks/55 ảnh/60 khoảng cách, 9 trang PDF và 7 DOCX kiểm nội dung. DOCX render độc lập/native Word, giấy/camera thật, Safari, UAT, main runtime, pilot, remote CI, production, multi-replica và independent review NOT_RUN. [Checklist](tasks/CHURCH-P6.1.md) · [Bằng chứng](../output/p6.1/verification.json). Khiêm đã duyệt P6.1-plan-r1, ASCII và bộ mẫu nội bộ; P6.1-r1 PENDING_REVIEW, chưa released. Dừng trước P6.2. E51-01 đã waive, E55-01 theo ghi nhận hiện hành ở trên, UI-POSTP8-01 hoãn sau P8.

## Đóng P5; mở planning P6 ở conversation khác — 2026-11-18

Khiêm nghiệm thu **P5.6-r1 đủ năm mục** và cho đóng **P5 local/synthetic**. P5.1-r2/P5.2-r1/P5.3-r1/P5.4-r1/P5.5-r2/P5.6-r1 đều HUMAN_ACCEPTED; **P1–P5 CLOSED local/synthetic, chưa released**. [Biên bản closure](tasks/CHURCH-P5.md#đóng-p5) và [P5.6 acceptance](engineering/skill-usage/records/CHURCH-P5/P5.6-human-acceptance-1.json) là quyết định mới, không rewrite technical snapshots.

**P6 PLANNING_ONLY trong chat khác:** được phép khảo sát read-only và trình kế hoạch chi tiết/danh mục gói, quyết định nghiệp vụ/quyền, ASCII để duyệt trước coding. Chưa duyệt P6 contracts/schema/API/UI/implementation; chưa tạo task hoặc technical contract P6. Chat **“Church CMS — Kế hoạch chi tiết P6 trước coding”** (`01a1ece7-3f75-7563-a173-79055f26d812`) đã tạo và bắt đầu khảo sát read-only. [Thông tin chat bàn giao](../output/p5-closure/thread-handoff.json).

Giữ **E51-01 USER_WAIVED/original không recovered**, **E55-01 OPEN_NOT_WAIVED/audit high FAIL**, **UI-POSTP8-01 USER_DEFERRED_AFTER_P8**. Closure không waive E55 hoặc sửa canh nút. Source/dependencies/dist và prior artifacts/journals không đổi; không chạy lại tests/build/runtime. Các số đo/483tests/93Finance/4061browserchecks/19plans/32journeys/restore61collections là evidence tại handoff P56, không kết quả chạy mới.

Không publication/commit/push/deploy/mainDBread/init/restart3443/realdata/dependency upgrade/worktree/delegation. Policy24/schema/index chưa áp main; prior UNKNOWN và physical/Safari/native Word/UAT/mainruntime/pilot/remoteCI/production/multi-replica/independent review NOT_RUN giữ nguyên. Trạng thái hiện hành duy nhất ở phần này; phía dưới là chronology.

## P5.6-r1 — bàn giao, chờ nghiệm thu

[Task/checklist](tasks/CHURCH-P5.6.md) · [contract/runbook](engineering/P5.6-reporting.md) · [verification](../output/p5.6/verification.json). P56-01–05 source complete, hành vi local/synthetic verified, **P5.6-r1 PENDING_REVIEW/chưa released**. P5.1–P5.5 HUMAN_ACCEPTED local/synthetic; **P5 chưa đóng/P6 chưa mở**.

483fulltests/6926assertions; finalFinance93/1393;7browser suites/4061checks/344ảnh;19plans/32journeys/0terminalerrors. Restore61collections exact before transforms,21checks/70sessions revoked, freshACL/oldpreview/cutline/Operations/durable uniqueness đạt. Source/targetUUID/privateTLS/dump cleanup;5290prior artifacts/journals exact. Fullsuite trước finalmobile/testfixture repair, affected finalchecksPASS; failed attempt logs/409setup observation retained. Static/build/UI/diff/shellPASS với10CSSwarnings có sẵn. Không overall release/dependencyPASS: E55-01 vẫn OPEN_NOT_WAIVED/audit FAIL, lock không đổi; E51-01 USER_WAIVED và UI-POSTP8-01 AFTER_P8 giữ nguyên.

Policy24/schema/index không áp main, không mainDBread/init/restart3443/realdata/publication/dependencies/worktree/delegation. Physical/Safari/UAT/mainruntime/pilot/remoteCI/production/multi-replica/independent review NOT_RUN; prior UNKNOWN giữ nguyên. Chờ Khiêm nghiệm thu năm mục; không tự đóng P5/mở P6. Phần dưới là chronology, không trạng thái hiện hành.

## Nghiệm thu P5.5-r2; mở planning P5.6 — 2026-11-18

Khiêm: **“nghiệm thu. mở P5.6”**. P5.5-r2 P55-01–05/UI55-01–04 HUMAN_ACCEPTED local/synthetic, đủ năm mục checklist; [task/acceptance](tasks/CHURCH-P5.5.md). Giữ E51-01 USER_WAIVED, E55-01 OPEN_NOT_WAIVED/audit FAIL, UI-POSTP8-01 AFTER_P8. Technical snapshots/manifest/journals r1/r2 không rewrite; source/dependencies/dist không đổi và không chạy lại tests/runtime.

P5.6 Tổng hợp và kiểm chứng tài chính chỉ **PLANNING_ONLY trong chat**: trình C56/quyền/công thức/restore/ASCII trước coding. Chưa duyệt contracts/schema/API/UI/implementation hoặc tạo task/contract/planning journal P5.6. P5 chưa đóng/P6 chưa mở; không publication/realdata/main operations/worktree/delegation. Physical/Safari/UAT/mainruntime/production/independent review và prior UNKNOWN giữ nguyên. Trạng thái hiện hành duy nhất ở project-state; phần dưới giữ chronology.

## P5.5-r2 — UI đã sửa, chờ nghiệm thu

[Task/checklist](tasks/CHURCH-P5.5.md) · [verification](../output/p5.5/r2/verification.json). UI55-01–04 source complete/PASS local-synthetic: shared rule/Stack/ContentSection/Card spacing, Modal/Drawer body;46TSX/118sites audited,28baseline guard failures→0;22featurefiles migrated. 27browser suites/15582checks/6795measured gaps6/12/18; P55950checks/96ảnh, sharedUI314checks và negativegap0, unitguard6PASS/16assertions. Static/build/UI/cleanup/hashPASS;10existingCSSwarnings.

P5.5-r1 CHANGES_REQUESTED là history; UI-P55-SECTION-01 sửa kỹ thuật và P5.5-r2 PENDING_REVIEW, chưa HUMAN_ACCEPTED/released. **E55-01 audit vẫn FAIL/OPEN_NOT_WAIVED**; E51-01 USER_WAIVED và UI-POSTP8-01 AFTER_P8 giữ nguyên. API/integration/request calls/dependencies/control alignment không đổi; reuse r1 backend qualification, không đo lại. 3309prior protected bytes giữ nguyên, reference build alias được archive r2 rồi phục hồi bản cũ sau tests. Physical/Safari/UAT/mainruntime/production/independent review NOT_RUN. Không main/realdata/publication/worktree/delegation; **P5.6 NOT_OPENED, dừng tại đây**. Trạng thái hiện hành chỉ project-state; phần dưới giữ chronology.

## P5.5 UI r2 — implementation được duyệt

UI55-01–04 local/synthetic IN_PROGRESS theo P5.5-ui-r2-plan-r1/ASCII; [task](tasks/CHURCH-P5.5.md). P5.5-r1 CHANGES_REQUESTED chưa nghiệm thu; sửa composition/rule/gap checks rồi bàn giao P5.5-r2, dừng P5.6. E51-01 waived/E55-01 open/UI alignment AFTER_P8 giữ nguyên. Phần dưới giữ chronology.

## Human review P5.5-r1 — CHANGES_REQUESTED — 2026-11-18

Khiêm chưa nghiệm thu vì các section dính nhau; yêu cầu nếu lỗi general phải có rule UI/UX khắc phục hiện tại và phòng tái diễn. **P5.5 CHANGES_REQUESTED, chưa HUMAN_ACCEPTED; P5.6 NOT_OPENED.** UI-P55-SECTION-01 OPEN: PeriodPanel thiếu spacing composition; Card không tự tạo vertical gap, shared paragraph/heading margin0. Gate cũ không đo section gaps; browser PASS lịch sử không chứng minh visual acceptance. [Human review](engineering/skill-usage/records/CHURCH-P5/P5.5-human-review-1.json) ghi feedback; technical receipts/journals/manifest r1 giữ nguyên như snapshot lịch sử. E55-01 audit vẫn OPEN_NOT_WAIVED; E51-01 USER_WAIVED, UI-POSTP8-01 AFTER_P8 giữ nguyên. Rule/layout chung và phạm vi migration sẽ trình P5.5-ui-r2-plan-r1/ASCII trong chat trước coding; chưa sửa application/shared UI/rules hoặc chạy runtime mới.

## P5.5-r1 — bàn giao, còn gate dependency — 2026-11-18

[Task/checklist](tasks/CHURCH-P5.5.md), [contracts](engineering/P5.5-periods.md), [verification](../output/p5.5/verification.json). P55-01–03 source complete/behavior local verified; P55-04 kiểm chứng hành vi PASS nhưng **dependency audit FAIL1high E55-01 OPEN_NOT_WAIVED**; P55-05 hồ sơ đã lưu. Chờ Khiêm nghiệm thu5mục; chưa overallPASS/released. P5.1-r2/P5.2-r1/P5.3-r1/P5.4-r1 HUMAN_ACCEPTED; P5.6 NOT_OPENED, dừng tại đây.

466tests/6801assertions; finalFinance82tests/1284assertions;1945browserchecks gồm550P55/68ảnh;13queryplans/32HTTPSjourneys/33KS/32reversals. Full suite trước final PC↔ledger guard; affected final Finance/browser/qualification xác minh guard, reuse unaffected.2805priorartifacts exacthash/15sharedUI unchanged. Static/build/UI/cleanup PASS,10existingCSSwarnings. Lock không đổi; advisory picomatch4.0.7 còn mở, không nâng dependencies hoặc waive.

Khóa allfund/allprior có common DB control fence, preview5min/immutableKS; voidPC đối ứng nguyên kỳ, mộtPC/proposal kể cả sauvoid; W09/W10 totals không ghi reversal thành income. Main schema/index/Policy23 chưa áp; thay key payment-ledger unique index cần maintenance/backup/activation riêng. E51-01USER_WAIVED và UI-POSTP8-01AFTER_P8 giữ nguyên. Physical/Safari/UAT/mainruntime/pilot/remoteCI/production/multi-replica/independent review NOT_RUN; no productionSLA/restoreclaim. Không publication/main/realdata/worktree/delegation. Trạng thái hiện hành duy nhất ở project-state; phần dưới giữ chronology.

## P5.5 — implementation được duyệt — 2026-11-18

Khiêm duyệt P5.5-plan-r1/C55-01–03/ASCII và trọn P55-01–05 local/synthetic; [task/authority](tasks/CHURCH-P5.5.md). Code/wiring trước tests; một handoff rồi dừng P5.6. P5.4-r1 HUMAN_ACCEPTED5/5, E51-01 USER_WAIVED và UI-POSTP8-01 AFTER_P8 giữ nguyên. Không publication/main/realdata/worktree/delegation. Các ghi nhận planning-only bên dưới là lịch sử.

## Nghiệm thu P5.4-r1; mở planning P5.5 — 2026-11-18

Khiêm: **“Nghiệm thu P5.4-r1 theo năm mục checklist. Mở kế hoạch chi tiết P5.5 để duyệt trước coding. Giữ E51-01 đã bỏ qua và vấn đề canh nút xử lý sau P8.”** P54-01–05 **HUMAN_ACCEPTED đủ5/5 local/synthetic**. [Task/checklist](tasks/CHURCH-P5.4.md) và [Human acceptance](engineering/skill-usage/records/CHURCH-P5/P5.4-human-acceptance-1.json) ghi quyết định sau implementation/1. Verification/manifest/implementation/self-review gốc giữ nguyên trạng thái tại handoff; không rewrite technical snapshot thành nghiệm thu, không chạy lại tests/runtime. Source/dependencies/dist không đổi; chưa released/publication/deploy/realdata/mainDBread/init/restart3443.

P5.5 — Khóa sổ và điều chỉnh chỉ **PLANNING_ONLY trong chat**, trình P5.5-plan-r1/C55/quyền/khóa kỳ/sửa sai/ASCII để duyệt trước coding. Chưa duyệt contracts, schema/API/UI hoặc implementation; chưa tạo task/engineering contract/planning journal P5.5. P5.6 chưa mở.

Giữ **E51-01 USER_WAIVED**, original chưa recovered, không troubleshoot tiếp. Giữ **UI-POSTP8-01 USER_DEFERRED_AFTER_P8**, không sửa canh nút trong P5.5–P8. UNKNOWN/NOT_RUN và giới hạn local/synthetic giữ nguyên. Trạng thái hiện hành duy nhất ở project-state; các ghi nhận phía dưới là lịch sử.

## P5.4-r1 — source hoàn tất, bàn giao local/synthetic — 2026-11-17

[Task/checklist](tasks/CHURCH-P5.4.md), [contracts](engineering/P5.4-payments.md), [verification](../output/p5.4/verification.json). P54-01–05 source complete/PASS local-synthetic, **chờ nghiệm thu năm mục, dừng trước P5.5**.448tests/6547assertions, Finance64tests/1030assertions;1395browserchecks (P54:387+P52:379+P53:488+P51:141),12plans/32HTTPSjourneys/22retryresponses/0terminalerrors. Static/build/UI/audit/cleanup/hashPASS;10existingCSSwarnings.2279priorartifacts/journals exacthash,15sharedUI unchanged.

Finance sở hữu payment PC và mixed ledger source riêng; approved→paid atomic/onePC, exact current book guard dùng chung post/void/pay, không opening nhập tay, không actual bank payment. netIncome giữ nghĩa thu ròng; W09 thêm netExpense/opening/closing. Main schema/index/Policy22 chưa áp; index replacement cần maintenance riêng. P5.3-r1 HUMAN_ACCEPTED5/5; E51-01 USER_WAIVED và UI-POSTP8-01 AFTER_P8 giữ nguyên. Chưa humanaccepted/released/publication/realdata; UNKNOWN/NOT_RUN và giới hạn local workload giữ nguyên. Trạng thái hiện hành duy nhất ở project-state; phần dưới là lịch sử.

## P5.4 — implementation được duyệt — 2026-11-17

Khiêm duyệt P5.4-plan-r1/C54-01–03/ASCII và trọn P54-01–05 local/synthetic; [task/authority](tasks/CHURCH-P5.4.md). Code/wiring toàn gói trước tests, một handoff rồi dừng P5.5. Không publication/mainDBread/init/restart3443/realdata. P5.3-r1 HUMAN_ACCEPTED5/5; E51-01 USER_WAIVED, UI-POSTP8-01 AFTER_P8 giữ nguyên. Các ghi nhận planning-only trước đó là lịch sử.

Cập nhật ngày 2026-11-18: **P1/P2/P3/P4 CLOSED local/synthetic; P5-plan-r1 được duyệt; P5.1-r2/P5.2-r1/P5.3-r1/P5.4-r1 HUMAN_ACCEPTED đủ5/5 mỗi gói local/synthetic; P5.5 SOURCE_COMPLETE/BEHAVIOR_VERIFIED_WITH_OPEN_DEPENDENCY_GATE; P5.6 NOT_OPENED; chưa released.** Giữ E51-01 USER_WAIVED và UI-POSTP8-01 AFTER_P8. Trạng thái hiện hành duy nhất; các mục phía dưới giữ chronology.

## Nghiệm thu P5.3-r1; mở planning P5.4 — 2026-11-17

Khiêm: **“Nghiệm thu P5.3-r1 theo năm mục checklist. Mở kế hoạch chi tiết P5.4 để duyệt trước coding. Giữ E51-01 đã bỏ qua và vấn đề canh nút xử lý sau P8.”** P53-01–05 **HUMAN_ACCEPTED đủ5/5 local/synthetic**. [Task/checklist](tasks/CHURCH-P5.3.md) và [Human acceptance](engineering/skill-usage/records/CHURCH-P5/P5.3-human-acceptance-1.json) ghi nhận quyết định sau implementation/1; technical verification/manifest/implementation/self-review gốc giữ nguyên trạng thái tại handoff, không rewrite thành nghiệm thu hoặc chạy lại runtime. Source/dependencies/dist không đổi; chưa released, không publication/deploy/real data/main DB read/init/restart3443.

P5.4 — Phiếu chi và sổ thu chi chỉ **PLANNING_ONLY trong chat**, trình P5.4-plan-r1/C54/quyền/số dư/kỳ/ASCII để duyệt trước coding. Chưa duyệt contracts, schema/API/UI hoặc implementation; chưa tạo task/engineering contract/planning journal P5.4. P5.5/P5.6 chưa mở.

Giữ **E51-01 USER_WAIVED**, original chưa recovered và không troubleshoot tiếp. Giữ **UI-POSTP8-01 USER_DEFERRED_AFTER_P8**, không sửa canh nút trong P5.4–P8. Prior UNKNOWN/NOT_RUN và giới hạn local/synthetic giữ nguyên. Trạng thái hiện hành duy nhất tại project-state; các ghi nhận phía dưới là lịch sử.

## P5.3-r1 — chờ nghiệm thu — 2026-11-17

P53-01–05 source complete/PASS local-synthetic; **chờ Khiêm nghiệm thu5mục và dừng P5.4**. [Task/checklist](tasks/CHURCH-P5.3.md), [receipt](../output/p5.3/verification.json). 431tests/6317assertions/0FAIL; Finance47tests/800assertions; 488browser+379P52reg+141P51reg=1008checks.10plans/32HTTPSjourneys/11retryresponses/0terminalerrors; no-ledger/no-period writes from proposal approval. Static/build/UI/audit/diff/shellPASS,10existingCSSwarnings; synthetic DB/TLS/browser cleanupPASS. Prior1713artifacts/journals exacthash; sharedUI15files unchanged.

Main schema/index/Policy21 chưa áp; chưa humanaccepted/released/publication/commit/push/deploy/realdata/mainDBread/init/restart3443. P5.2-r1 HUMAN_ACCEPTED5/5; E51-01USER_WAIVED/originalnotrecovered; UI-POSTP8-01 alignment AFTER_P8 chưa sửa. Physical/Safari/UAT/mainruntime/pilot/remoteCI/production/multi-replica/independentreviewNOT_RUN; P3.4race/P4.2fastfillUNKNOWN giữ nguyên. No productionSLA/restoreclaim. P5.4–P5.6 NOT_OPENED. Các mục dưới giữ chronology.

## P5.3 — implementation được duyệt — 2026-11-17

Khiêm duyệt P5.3-plan-r1/C53-01–03/ASCII và trọn P53-01–05 local/synthetic; [task/authority](tasks/CHURCH-P5.3.md). Code/wiring toàn gói trước tests; một handoff rồi dừng P5.4. Không publication/realdata/mainDBread/init/restart3443. Giữ P5.2HUMAN_ACCEPTED/E51-01USER_WAIVED/UI-POSTP8-01_AFTER_P8; không sửa alignment hay troubleshoot E51-01. Các ghi nhận planning-only phía dưới là chronology.


## Nghiệm thu P5.2-r1; mở planning P5.3 — 2026-11-17

Theo Khiêm, P52-01–05 **HUMAN_ACCEPTED đủ5/5 local/synthetic**; [acceptance và note UI](tasks/CHURCH-P5.2.md#ui-postp8-01). **UI-POSTP8-01**: nút canh giữa với Field làm nút/ô nhập nhìn lệch; ghi lại để xử lý **sau P8**, không sửa trong lượt này. Đây là deferred UI followup, không mở lại acceptance P5.2. Giữ E51-01 USER_WAIVED, không recovered/troubleshoot tiếp.

P5.3 Đề xuất và phê duyệt chi chỉ **PLANNING_ONLY trong chat** để chốt C53/quyền/workflow/ASCII trước coding; chưa application/schema/tests/implementation P5.3 hoặc UI alignment fix. Không publication/realdata/mainDBread/init/restart3443; giữ technical receipts/journals/source/dist và UNKNOWN/NOT_RUN. Trạng thái hiện hành duy nhất tại project-state.


## P5.2-r1 — chờ nghiệm thu — 2026-11-17

P52-01–05 hoàn tất source và PASS local/synthetic; **chờ Khiêm nghiệm thu năm mục; dừng trước P5.3**. [Task/checklist](tasks/CHURCH-P5.2.md), [receipt](../output/p5.2/verification.json). 413tests/6062assertions/0FAIL; affected Finance29tests/545assertions; 379browser+141P51regression=520;12plans/32HTTPSjourneys/10retryresponses/0terminalerrors. Static/build/UI/audit/diff/shellPASS,10existingCSSwarnings. Synthetic databases/TLS/containers cleaned. Prior1386artifacts/journals exacthash;20legacy-output rewrites restored from pre-run bytes,8writers isolated. E51-01 USER_WAIVED, original not recovered, no further troubleshooting.

Policy20/source chưa áp main schemas/indexes/runtime. Chưa humanaccepted/released; không publication/commit/push/deploy/realdata/mainDBread/init/restart3443. Physical/nativeWord/Safari/UAT/mainruntime/pilot/remoteCI/production/multi-replica/independentreviewNOT_RUN; P3.4race/P4.2fastfillUNKNOWN giữ nguyên. Không productionSLA/restoreclaim. P5.1-r2 HUMAN_ACCEPTED và exception nguyên trạng; P5.3–P5.6 NOT_OPENED. Các mục dưới giữ chronology.

## P5.2 — implementation được duyệt — 2026-11-17

Khiêm duyệt P5.2-plan-r1/C52-01–03/ASCII và trọn P52-01–05 local/synthetic; [task/authority/checklist](tasks/CHURCH-P5.2.md). Code/wiring toàn gói trước tests, một handoff rồi dừng P5.3. Snapshot bytes/hash prior evidence trước regression; giữ P5.1HUMAN_ACCEPTED/E51-01USER_WAIVED, không troubleshoot lại. No publication/realdata/mainDBread/init/restart3443/worktree/delegation; UNKNOWN/NOT_RUN giữ nguyên. Các mục dưới là chronology.

## Nghiệm thu P5.1-r2, mở planning P5.2 — 2026-11-16

Khiêm: **“Nghiệm thu P5.1-r2 theo năm mục trong checklist, giữ ngoại lệ E51-01 đã bỏ qua. Mở kế hoạch chi tiết P5.2 để duyệt trước coding.”** [Task/checklist](tasks/CHURCH-P5.1.md), [acceptance evaluation](engineering/skill-usage/records/CHURCH-P5/P5.1-human-acceptance-1.json). P51-01–05 **HUMAN_ACCEPTED đủ5/5 local/synthetic**. E51-01 tiếp tục USER_WAIVED, original artifact chưa recovered và technical preservation không PASS; không mở lại troubleshoot.

P5.2 Thu và dâng hiến chỉ khảo sát và kế hoạch chi tiết trong chat để duyệt trước coding; C52/quyền/tiền/kỳ/mã/phiếu/ASCII chưa duyệt, không lưu draft thành quyết định hoặc source/schema/tests/runtime mới. P5.3–P5.6 chưa mở. Giữ98priorP51artifact/journal/notice nguyênhash và copybytes trước ghi nhận; source/distmanifest khớp, không chạy lại runtime/tests hoặc sửa technical receipts pending snapshots. Source evidence398tests/5884assertions/649browserchecks/12plans/9configs là lịch sử được reuse, không đo mới. No publication/realdata/mainDBread/init/restart3443/worktree/delegation; UNKNOWN/NOT_RUN và giới hạn local workload/recovery giữ nguyên. Các mục sau là chronology.

## P5.1-r2 — Khiêm cho phép bỏ qua E51-01, dừng troubleshoot — 2026-11-16

Khiêm: **“không có backup, nếu không tìm thấy thì bỏ qua issue này, không cần troubleshoot.”** Không tìm thấy bản sao original history-plans đúng hash trong các nguồn cục bộ đã kiểm tra; dừng tìm/troubleshoot. **E51-01 USER_WAIVED; P51-05 hoàn tất với ngoại lệ**, không ghi recovered hoặc preservationPASS. P51-01–04 source complete/local verified giữ nguyên; **P5.1-r2 chờ Khiêm nghiệm thu năm mục**, dừng trước P5.2.

[Task/checklist r2](tasks/CHURCH-P5.1.md), [receipt r2](../output/p5.1/verification-r2.json), [search/disposition](../output/p5.1/recovery/search-and-waiver-1.json), [human waiver](engineering/skill-usage/records/CHURCH-P5/P5.1-E51-01-human-waiver-1.json). File gốc vẫn unavailable; giữ notice, incident/receipt/FAIL r1 và hash kỳ vọng, không dùng regression mới giả artifact cũ.565/566protectedfiles không đổi; một mất mát được miễn trừ theo chỉ dẫn. Không đổi source/dependencies/dist hoặc chạy lại runtime/tests; reused398tests/5884assertions/649browserchecks/12plans/9configs, hashes và link/journal/diff được kiểm tra lại. No full-package acceptance/P5.2/publication/deploy/real data/main read/init/restart3443; UNKNOWN/NOT_RUN giữ nguyên. Các mục sau là chronology.

## P5.1-r1 — bàn giao có thiếu sót evidence — 2026-11-16

P51-01–04 source complete/local-synthetic verified; **P51-05 chưa đạt, overall INCOMPLETE**, human acceptance pending, dừng trước P5.2. [Task/năm mục](tasks/CHURCH-P5.1.md), [contracts](engineering/P5.1-finance.md), [verification](../output/p5.1/verification.json), [self-review FAIL](engineering/skill-usage/records/CHURCH-P5/P5.1-self-review-1.json).398tests/5884assertions/0FAIL,649browserchecks(141Finance+508Organization),313qualificationchecks/12plans/9configs/255samples; type/lint/build/UI/audit/diffPASS.10existingCSSwarnings/bundle627.83kB advisory.0P51DBs/verificationcontainers/listeners3492–3493; privatequalificationdirremoved. Shared Mongo/Redis started for testing remain running; no main data access/init/restart3443.

**E51-01:** legacy full-suite test overwrote original accepted output/p4.6/history-plans.json; before-run hash matches acceptance, bytes not recovered.565/566protected files unchanged. New result isolated under P5.1; old path has explicit integrity notice; test output now opt-in scoped. [Incident/expected hash](../output/p5.1/evidence-integrity-incident.json). Không sửa old acceptance receipts/journals hoặc thay bằng chứng cũ bằng kết quả mới. Cần bản sao gốc khớp hash để hoàn tất P51-05. Source/runtime PASS không đóng gate này. Self-review, chưa independent review/human acceptance/release.

Main Finance schemas/index/Policy19 chưa áp; no publication/realdata/mainmaintenance/worktree/delegation. P3.4race/P4.2fastfillUNKNOWN và physical/nativeWord/Safari/UAT/mainruntime/pilot/remoteCI/production/multi-replica NOT_RUN giữ nguyên. Workload local không SLA/capacity/RPO/RTO/PITR, aggregate P5restore chưa mở. Các mục sau là chronology.

## P5.1 — sự cố bảo toàn evidence, 2026-11-16

Full suite P5.1 đã chạy test cũ `tests/integration/p4-workflows.test.ts`, ghi đè `output/p4.6/history-plans.json`. Delivery owner chỉ lưu hash, chưa copy bytes nên **bản gốc P4.6-r1 chưa khôi phục**. [Incident/expected hash](../output/p5.1/evidence-integrity-incident.json), [kết quả regression mới](../output/p5.1/regression/p4-history-plans.json). Đường dẫn cũ có notice ORIGINAL_NOT_AVAILABLE để không dùng nhầm kết quả mới thành bằng chứng cũ. Các artifacts/journals còn lại trong baseline không đổi. Sửa legacy test chỉ xuất evidence khi caller đặt CHURCH_EVIDENCE_DIR, không sửa receipt/journal acceptance P4.6 cũ. P51-05 chưa đủ điều kiện bảo toàn evidence; cần bản sao gốc khớp hash để khôi phục, không bịa/reconstruct số đo.

## P5.1 — implementation được duyệt — 2026-11-16

Khiêm duyệt P5.1-plan-r1/C51-01–03/ASCII và trọn P51-01–05 local/synthetic; [task/authority/checklist](tasks/CHURCH-P5.1.md). Hoàn chỉnh production code/wiring trước tests, một handoff rồi dừng trước P5.2. Không publication/real data/main DB read/init/restart3443/worktree/delegation. Giữ prior snapshots/UNKNOWN/NOT_RUN; các mục planning-only bên dưới là chronology.

## P5-plan-r1 — duyệt danh mục, mở planning P5.1 — 2026-11-16

Khiêm: **“Duyệt P5-plan-r1. Mở kế hoạch chi tiết P5.1 để chốt quyền, cấu hình quỹ và ASCII trước coding.”** [Danh mục sáu gói/thứ tự/điểm dừng](tasks/CHURCH-P5.md), [journal](engineering/skill-usage/records/CHURCH-P5/P5-plan-planning-1.json), [approval](engineering/skill-usage/records/CHURCH-P5/P5-plan-human-approval-1.json). Chỉ ghi nhận danh mục đã duyệt và mở khảo sát/kế hoạch P5.1 trong chat; chưa duyệt contracts/quy tắc/ASCII hoặc coding P5.1. P5.2–P5.6 chưa mở. Dự thảo chi tiết không lưu như quyết định đã chốt.

Chỉ tài liệu approval/state/journal; không code/schema/tests/runtime P5 mới, publication/commit/push/merge/deploy/real data/main DB read/init/restart3443/worktree/delegation. Giữ P4 CLOSED, prior snapshots/journals, P3.4 race/P4.2 fast-fill UNKNOWN và physical/native Word/Safari/UAT/main runtime/pilot/remoteCI/production/multi-replica NOT_RUN; không suy local workload/restore thành production SLA/capacity/RPO/RTO/PITR. Mục PR #5 bên dưới là lần quan sát lịch sử, không được kiểm tra lại trong planning này.



## PR #5 — GitGuardian false positives, 2026-11-15

Theo phê duyệt hiện hành, incidents `40098315` và `40098316` đã được đánh dấu **Ignored — Not a secret (false positive)** trên GitGuardian. Hai giá trị khớp SHA-256 của log local trong `preserved_sha256`; giữ nguyên hồ sơ P4.6. GitGuardian Security Checks tại `f61322e` đã completed/neutral; PR #5 Open, chưa merged, mergeable=true; hai checks CI còn in_progress tại lần kiểm tra. Bình luận bot cũ vẫn ghi Triggered. [Journal](engineering/skill-usage/records/CHURCH-GITGUARDIAN-001/implementation-1.json). Không đổi ứng dụng, commit/push, rewrite history, merge hoặc deploy trong task này.

## P4 — đã đóng theo chỉ dẫn Khiêm 2026-11-15

Khiêm: **“nghiệm thu năm mục P4.6-r1, đóng P4.”** P4.6-r1 đã HUMAN_ACCEPTED đủ năm mục; **P4 CLOSED local/synthetic, P5 NOT_OPENED**. [Task/checklist P4.6](tasks/CHURCH-P4.6.md), [biên bản đóng P4](tasks/CHURCH-P4.md#đóng-p4), [acceptance evaluation](engineering/skill-usage/records/CHURCH-P4/P4.6-human-acceptance-1.json), [closure evaluation](engineering/skill-usage/records/CHURCH-P4/P4-closure-1.json) liên kết đủ sáu gói P4.1–P4.6.

Không chạy lại tests/runtime; giữ snapshot bàn giao 384 tests/5.517 assertions,2.745 browser checks,9configs/480journeys/23plans,restore50collections/readback0. Technical receipts/source manifests/implementation/self-review journals và bằng chứng cũ giữ nguyên hash; acceptance/closure bổ sung lịch sử, không rewrite trạng thái pending trong snapshot gốc.

Giữ P3.4 race/P4.2 fast-fill exact cause UNKNOWN; keyboard PASS không chứng minh fast-fill/paste đã sửa. Giữ giới hạn P4preview digest/receipt/recovery cut line/quiesce0inflight và postrestore handler in-process. Physical/native Word/Safari/UAT/main runtime/pilot/remoteCI/production/multi-replica/independent review NOT_RUN; main schemas/index/Policy18 chưa áp. Local workload/restore không production SLA/capacity/RPO/RTO/PITR. Chưa commit/push/deploy/real data/main DB read/init/restart3443. Không mở P5 hoặc gửi thông báo chat khác. Các mục sau là chronology.


## P4.6-r1 — bàn giao, chờ nghiệm thu

P46-01–05/C46-01–03/ASCII hoàn tất và PASS local/synthetic. **Chờ Khiêm nghiệm thu năm mục; dừng trước đóng P4/mở P5.** [Task/checklist](tasks/CHURCH-P4.6.md), [runbook](engineering/P4.6-qualification.md), [verification](../output/p4.6/verification.json). 384tests/5517assertions/0FAIL;144browser tổng hợp+2601regressionchecks=2745;9configs/480distinct terminaljourneys/6877requests/769retryresponses;18list-count+5historyplans=23;restore50collections exact trước transformations;cleanup/readback0. Snapshot50collections khớp trước revoke12sessions/purge1preview/rotatekey;oldcookies401/cursor400/QRproof409/certificatepreview412.81creates/78links,162program/159visit/159prayer. Static/build/UI/audit/diff/shellPASS;10existingCSSwarnings/bundle615.15kB advisory.78prior artifacts/journals và API/web/dependencies/dist56hashes giữ nguyên; source add6runners/tests + package/wrapper/P42harness.5skills journal sum100%; self-review không independentreview/humanacceptance/release.

Giữ P3.4priorraceUNKNOWN và P42postreauthfastfill exactcauseUNKNOWN; keyboardPASS không claim fastfill/pastefixed. Quiesce observed0inflight, chưa held-requeststress. P4previewdigest không tự invalidated khi rotatekey; bỏpendingcũ/freshauthorizedreceipt trướcpreview/confirm. Source/workloadHTTPS; postrestoreHTTPhandler in-process/realMongoRedis. Physical/nativeWord/Safari/UAT/mainruntime/pilot/remoteCI/production/multi-replica/independentreviewNOT_RUN, không SLA/capacity/RPO/RTO/PITR. Main schemas/index/Policy18 chưa áp; không publication/deploy/realdata/mainread/init/restart3443/worktree/delegation. Các mục sau là chronology.


## P4.6 — đang triển khai theo approval

Khiêm duyệt P4.6-plan-r1/C46-01–03/ASCII và trọn P46-01–05 local/synthetic. [Task/checklist](tasks/CHURCH-P4.6.md). Hoàn thiện code/wiring trước tests, một handoff; dừng trước đóng P4/mở P5. Không publication/deploy/real data/main DB read/init/restart3443/worktree/delegation; giữ prior evidence/P3.4UNKNOWN/physical/NOT_RUN. Các mục sau là chronology.


## Nghiệm thu P4.5-r1, mở planning P4.6

Khiêm: **“nghiệm thu năm mục P4.5-r1 và cho phép mở kế hoạch chi tiết P4.6 để duyệt trước coding.”** [Task/checklist](tasks/CHURCH-P4.5.md), [evaluation](engineering/skill-usage/records/CHURCH-P4/P4.5-human-acceptance-1.json). P45-01–05 HUMAN_ACCEPTED đủ5/5 local/synthetic. Giữ nguyên snapshot380tests/5437assertions,702browser+2996regressionchecks;9configs/480journeys/3210requests/270retries;12plans/cleanup0. Không chạy lại tests/runtime;9technical artifacts/journals P4.5 nguyênSHA256 và source313/dist56 khớp manifest bàn giao. Acceptance bổ sung lịch sử, không rewrite technical snapshots.

P4.6 Tổng hợp/kiểm chứng chỉ khảo sát/kế hoạch chi tiết trong chat; C46/workflow/recovery/workload/ASCII và coding chưa duyệt. P4 chưa đóng/P5 chưa mở. Không publication/deploy/realdata/main DB read/init/restart3443/worktree/delegation. Main schemas/index/Policy18 chưa áp; P3.4 prior race UNKNOWN và physical/native Word/Safari/UAT/main runtime/pilot/remoteCI/production/multi-replica/independent review NOT_RUN giữ nguyên. Aggregate restore P4.6 chưa chạy; workload không SLA/capacity/RPO/RTO. Các mục sau là chronology.


## P4.5-r1 — bàn giao, chờ nghiệm thu

P45-01–05/C45-01–03/ASCII hoàn tất nguồn/wiring trước tests và PASS local/synthetic; **chờ Khiêm nghiệm thu đủ5mục, dừng trước P4.6**. [Task/checklist](tasks/CHURCH-P4.5.md), [contracts/runbook](engineering/P4.5-care.md), [verification](../output/p4.5/verification.json).380tests/5437assertions/0FAIL;702W08Firefoxchecks+2996regressionchecks;9configs/480journeys/3210requests/270retries, p95~57–2136ms/max4629ms;12plans/cleanup0. Workload255creates/63links/162dismissals. Static/build/UI/audit/diffPASS,10existingCSSwarnings/bundle615.15kB advisory. Cleanup0,9P44technical artifacts/journals giữ nguyên SHA256. Journal implementation/self-review đã lưu; self-review không independent review hoặc human acceptance.

P4.1 Lịch giảng/sinh hoạt, P4.2 Chương trình ban, P4.3 Hồ sơ thăm viếng, P4.4 Cầu thay/quyền riêng tư đã HUMAN_ACCEPTED. P4.5 Cảnh báo/chăm sóc tự động chờ nghiệm thu; P4.6 Tổng hợp/kiểm chứng NOT_OPENED. Không commit/push/deploy/realdata/main DB read/init/restart3443/worktree/delegation. Main schema/index/Policy18 chưa áp; refresh theo yêu cầu, cachedasOf/partial, không global snapshot/job nền/Prayer inputs/autoselectassignee/external send/auto visited. P3.4 prior race causeUNKNOWN và physical/native Word/Safari/UAT/main runtime/pilot/remoteCI/production/multi-replica/independent reviewNOT_RUN giữ nguyên; aggregate restore P4.6 chưa mở, không SLA/capacity/RPO/RTO. Các mục sau là chronology.

## Nghiệm thu P4.4-r1, mở planning P4.5

Khiêm: **“nghiệm thu P4.4-r1 và cho phép mở kế hoạch chi tiết P4.5 để duyệt trước coding.”** [Task/checklist](tasks/CHURCH-P4.4.md), [evaluation](engineering/skill-usage/records/CHURCH-P4/P4.4-human-acceptance-1.json). P44-01–05 HUMAN_ACCEPTED đủ5/5 local/synthetic. Giữ nguyên snapshot354tests/5133assertions,707browser+2289regressionchecks;9configs/480journeys/2646requests/82retries, p95~39–796ms/max2832ms;12plans/cleanup0. Không chạy lại tests/runtime;9technical artifacts/journals P4.4 nguyênSHA256. P3.4 prior race cause UNKNOWN giữ nguyên, không xóa bằng acceptance.

Chỉ mở khảo sát/kế hoạch chi tiết P4.5 trong chat để duyệt trước coding; chưa chốt C45/nguồn/quyền/trạng thái/contracts/ASCII, không application code/schema/tests/runtime mới hoặc lưu thiết kế chưa duyệt thành quyết định. P4.6 NOT_OPENED. Không commit/push/deploy/real data/main DB read/init/restart3443/worktree/delegation. Giữ main schemas/index/audit audience chưa áp; physical/native Word/Safari/UAT/main runtime/pilot/remoteCI/production/multi-replica/independent review NOT_RUN và aggregate restore P4.6 chưa mở, workload không SLA. Các mục dưới là chronology.

## P4.4-r1 — bàn giao, chờ nghiệm thu

P44-01–05/C44-01–03/ASCII hoàn tất nguồn/wiring trước tests và PASS local/synthetic. **Chờ Khiêm nghiệm thu năm mục; dừng trước P4.5.** [Task/checklist/evidence](tasks/CHURCH-P4.4.md), [contracts/runbook](engineering/P4.4-prayers.md), [verification](../output/p4.4/verification.json).354tests/5133assertions/0FAIL;707W08Firefoxchecks+2289regressionchecks (P43=398/W13=1407/W01=484);9configs/480journeys/2646requests/82retries, p95~39–796ms/max2832ms;12query plans. Cleanup0owned DB/private dirs/listeners/verification containers,9P43technical artifacts/journals nguyênSHA256. Static/build/UI/audit/diff PASS;10existingCSSwarnings/bundle594.90kB advisory. Journal implementation/self-review đã lưu, planning accounting correction liên kết không đổi C44/scope.

P4.1 Lịch giảng/sinh hoạt, P4.2 Chương trình ban, P4.3 Hồ sơ thăm viếng đã HUMAN_ACCEPTED; P4.4 Cầu thay/quyền riêng tư chờ nghiệm thu; P4.5 Cảnh báo/chăm sóc tự động và P4.6 Tổng hợp/kiểm chứng NOT_OPENED. Không commit/push/deploy/real data/main DB read/init/restart3443/worktree/delegation. Main schema/index/audit audience chưa áp; không release. Self-review, chưa independent review/UAT. P3.4 prior race UNKNOWN giữ nguyên (current suite có ca đó PASS); physical/native Word/Safari/main runtime/pilot/remoteCI/production/multi-replica NOT_RUN. Aggregate restore P4.6 chưa mở; không SLA/capacity/RPO/RTO. Private theo application role hiện hành, không cách ly mật mã khỏi Owner account/infrastructure administration. Pending/query chỉ RAM, không revocation push guarantee. Các mục dưới là chronology.

## Nghiệm thu P4.3-r1, mở planning P4.4

Khiêm: **“nghiệm thu năm mục P4.3-r1 và cho phép mở kế hoạch chi tiết P4.4 để duyệt trước coding.”** [Task/checklist](tasks/CHURCH-P4.3.md), [evaluation](engineering/skill-usage/records/CHURCH-P4/P4.3-human-acceptance-1.json). P43-01–05 đủ năm mục HUMAN_ACCEPTED local/synthetic. Giữ snapshot bàn giao:328tests/4728assertions,398W08checks+2217regressionchecks;9configs/480journeys/4953requests/851retries, p95~272–12127ms; cleanup0. Không chạy lại tests/runtime ở lượt nghiệm thu;9technical artifacts/journals P4.3 giữ nguyên SHA256. P3.4 prior race UNKNOWN,10diagnostic loops không tái hiện và final suitePASS vẫn là các bằng chứng tách biệt, không xóa UNKNOWN bằng acceptance.

P4.4 chỉ khảo sát nguồn và trình kế hoạch chi tiết/C44/ASCII trong chat, chưa chốt thiết kế hoặc coding. Không tạo application code/schema hoặc lưu dự thảo chi tiết thành quyết định đã duyệt; P4.5–P4.6 chưa mở. Không publication/deploy/real data/main DB read/init/restart3443. Giữ physical/native Word/main runtime/Safari/UAT/pilot/remoteCI/production/multi-replica NOT_RUN và aggregate restore P4.6 chưa mở; workload không SLA. Các mục sau là chronology.

## P4.3-r1 — bàn giao, chờ nghiệm thu

P43-01–05/C43-01–03/ASCII hoàn tất nguồn/wiring trước test phase và kiểm chứng local/synthetic; chờ Khiêm nghiệm thu năm mục P4.3-r1. P4.4–P4.6 NOT_OPENED. Không publication/deploy/real data/main DB read/init/restart3443. [Task/checklist](tasks/CHURCH-P4.3.md). 328tests/4728assertions;24P43tests trong suite;398W08Firefoxchecks +2217regressionchecks;9configs/480journeys/4953requests/851retries, p95~272–12127ms (max13517ms). [Verification](../output/p4.3/verification.json), [contracts/runbook](engineering/P4.3-visitation.md), [journal](engineering/skill-usage/records/CHURCH-P4/P4.3-implementation-1.json). Static/build/UI/audit/diff PASS,10existingCSSwarnings/bundle577.23kB advisory. Cleanup readback0ownedP43databases/private dirs/listeners; P42technical artifacts/journals giữ nguyên9/9hash. Self-review, chưa independent review/UAT/human acceptance/release. Workload5stages gồm list+summary và bounded retry/backoff; không SLA/capacity production. Pending intent memory-only, aggregate restore P4.6 chưa mở, physical/native Word/main runtime/Safari/UAT/pilot/remoteCI/production/multi-replica NOT_RUN. Một lượt trước327PASS/1P3.4raceFAIL;10diagnostic loops không tái hiện, assertions/P3.4 application source giữ nguyên, chỉ thêm safe error-message. Nguyên nhân lượt trước UNKNOWN, giữ finding/evidence; final suite báo riêng. Các mục bên dưới là chronology trước bàn giao hiện hành.

## Nghiệm thu P4.2-r1, mở planning P4.3

Khiêm: **“Nghiệm thu P4.2-r1 theo năm mục; đồng ý, cho phép mở kế hoạch chi tiết P4.3 để duyệt trước coding.”** [Task/checklist](tasks/CHURCH-P4.2.md), [evaluation](engineering/skill-usage/records/CHURCH-P4/P4.2-human-acceptance-1.json). P42-01–05 đủ năm mục HUMAN_ACCEPTED. Snapshot kỹ thuật giữ nguyên:304tests/4299assertions; focused21/241; browser326+regression1873;9configs/480journeys/3057requests/379retries, p95~54–3125ms; A4 7rows/1page và50rows/3pages; cleanup0. Đây là bằng chứng tại thời điểm bàn giao, không chạy lại runtime/tests ở lượt nghiệm thu.

P4.3 chỉ khảo sát nguồn và trình kế hoạch chi tiết/C43/ASCII trong chat, chưa duyệt thiết kế/coding. Không tạo application code/schema hoặc lưu draft chi tiết như quyết định đã chốt; P4.4–P4.6 chưa mở. Không publication/deploy/real data/main DB init/restart3443. Giữ P4.2 technical receipts/source manifest/implementation/self-review journals và physical/native Word/main runtime/Safari/UAT/pilot/remoteCI/production/multi-replica NOT_RUN; workload không là SLA, aggregate restore thuộc P4.6 chưa mở.

## P4.2-r1 — đã bàn giao, chờ nghiệm thu

Khiêm: **“Duyệt P4.2-plan-r1, C42-01–03 và ASCII. Triển khai trọn P42-01–05 local/synthetic rồi bàn giao, dừng trước P4.3. Chưa commit/push/deploy hoặc dùng dữ liệu thật.”** [Task/checklist](tasks/CHURCH-P4.2.md). Trọn P42-01–05 nguồn và wiring hoàn tất trước test phase.304tests/4299assertions; focused21/241; browser326 + regression1873; workload9configs/480journeys/3057requests/379retries, p95~54–3125ms; A4 7rows/1page và50rows/3pages; cleanup0. [Verification](../output/p4.2/verification.json), [contracts/runbook](engineering/P4.2-programs.md), [journal](engineering/skill-usage/records/CHURCH-P4/P4.2-implementation-1.json). Chờ Khiêm nghiệm thu năm mục P4.2-r1, chưa release. Đã dừng trước P4.3; P4.3–P4.6 chưa mở, không publication/deploy/real data/main DB init/restart3443. Giữ P4.1 acceptance/technical snapshots và mọi physical/NOT_RUN; các mục planning bên dưới giữ chronology.

## P4.1-r1 — đã nghiệm thu; chỉ mở planning P4.2

Khiêm: **“Nghiệm thu P4.1-r1 theo năm mục trong checklist. Mở kế hoạch chi tiết P4.2 để duyệt trước coding.”** [Task/checklist](tasks/CHURCH-P4.1.md), [evaluation](engineering/skill-usage/records/CHURCH-P4/P4.1-human-acceptance-1.json). P41-01–05/C41-01–03/ASCII source complete/local-synthetic verified và HUMAN_ACCEPTED đủ năm mục. P4.2 — Chương trình sinh hoạt ban chỉ investigation/kế hoạch chi tiết trong chat, chưa duyệt coding. P4.3–P4.6 chưa mở.

Giữ snapshot bàn giao **283tests/4059assertions;466P41+1909regressionFirefoxchecks;9configs/480measuredjourneys/2898requests/326retries**, p95local35.13–1149.89ms; không SLA/full200-assignment saturation. Static/build/UI/audit/diff PASS,10sourceCSSwarnings/bundle539.21kB warning. Self-review, không reviewer độc lập; readback0P41DB/private dirs/verification containers/listener3475 là snapshot bàn giao. [Receipt](../output/p4.1/verification.json), [manifest](../output/p4.1/source-manifest.json), [implementation journal](engineering/skill-usage/records/CHURCH-P4/P4.1-implementation-1.json) và self-review giữ nguyên; không chạy lại tests/runtime ở bước nghiệm thu này. Chưa commit/push/deploy/real data/main DB init/restart3443. Giữ P3 physical/native Word/main runtime/Safari/UAT/pilot/remoteCI/production/multi-replica NOT_RUN; P4 aggregate restore thuộc P4.6 chưa mở.

## P4 — danh mục đã duyệt, chỉ mở planning P4.1

Khiêm: **“Duyệt P4-plan-r1. Mở kế hoạch chi tiết P4.1 để duyệt trước coding.”** Đã ghi danh mục sáu gói/thứ tự/điểm dừng tại [CHURCH-P4](tasks/CHURCH-P4.md), [journal danh mục](engineering/skill-usage/records/CHURCH-P4/P4-plan-planning-1.json) và [approval evaluation](engineering/skill-usage/records/CHURCH-P4/P4-plan-human-approval-1.json). P4.1 — Lịch giảng và sinh hoạt chỉ investigation/kế hoạch chi tiết trong chat; chưa duyệt implementation. P4.2–P4.6 chưa mở. Không lưu draft P4.1 như thiết kế đã chốt, không code/tests/runtime mới, không commit/push/deploy/real data/main DB init/restart3443. Giữ P3 CLOSED local/synthetic, technical snapshots và toàn bộ NOT_RUN/physical note; các dòng P4 NOT_OPENED bên dưới là chronology trước approval hiện hành.

## P3 — đã đóng theo chỉ dẫn Khiêm 2026-11-13

**P3 CLOSED local/synthetic; P4 NOT_OPENED.** [Biên bản đóng P3](tasks/CHURCH-P3.md#đóng-p3), [closure evaluation](engineering/skill-usage/records/CHURCH-P3/P3-closure-1.json) dẫn đủ sáu acceptance P3.1–P3.6. Chỉ cập nhật hồ sơ và thông báo chat P4 theo chỉ dẫn, không duyệt P4-plan-r1/mở P4 hoặc implementation mới. Không chạy lại tests/runtime, không thay technical snapshots hoặc journals trước đó. Chưa commit/push/deploy/real data/main DB init/restart3443. P3-PHYSICAL-01 Camera/giấy thật và mọi NOT_RUN dưới đây giữ nguyên.

## P3.6-r1 — đã nghiệm thu đủ năm mục

P36-01–05/C36-01–03/ASCII hoàn tất; Khiêm đã nghiệm thu đủ năm mục local/synthetic. [Evaluation nghiệm thu](engineering/skill-usage/records/CHURCH-P3/P3.6-human-acceptance-1.json). [Task/checklist](tasks/CHURCH-P3.6.md), [contracts/runbook](engineering/P3.6-reporting.md), [receipt](../output/p3.6/verification.json), [journal](engineering/skill-usage/records/CHURCH-P3/P3.6-implementation-1.json). Reference explicit/partial unique/reason+confirmation;12CN calendar/coverage/missing≠0; public ports/snapshot/fresh auth; W01/W02/W14/W04/W05 hai realm/filter/cursor/export source binding; QR/lớp/lễ/chứng nhận public workflow.

**PASS263tests/3762assertions;329P36+5973regressionFirefoxchecks;9workloadconfigs/480measuredjourneys/1920HTTPSrequests;restore34collections fingerprints khớp.** Readback0syntheticDB/privateP3.6dirs/verificationcontainers/listener3472. Typecheck/lint(UI CSS nguồn10warnings)/UIguard/product+reference builds/audit/diff PASS; bundle516.80kB warning>500kB. Self-review, không reviewer độc lập. p95 local tải2000/10: W01~8.30s/W04~8.83s; không production SLA/capacity. [Số đo/giới hạn](tasks/CHURCH-P3.6.md#bằng-chứng-thực-chạy).

Đã ghi acceptance theo chỉ dẫn Khiêm; không chạy lại tests/runtime. Các số liệu/readback ở trên giữ snapshot bàn giao. P3 đã đóng theo chỉ dẫn mới; tiếp tục dừng, P4 chưa mở. Chưa commit/push/deploy/real data/main DB init/restart3443. **P3-PHYSICAL-01 Camera điện thoại/bản giấy thật vẫn NOT_RUN**, native Word/main runtime/Safari/UAT/pilot/remoteCI/production/multi-replica NOT_RUN. [Note cần nhắc](tasks/CHURCH-P3.md#p3-physical-verification-note): chỉ đóng khi có bằng chứng thực tế và Khiêm xác nhận; nhắc tại nghiệm thu P3.6 và trước UAT/pilot/release. Giữ historical receipts/acceptance P3.1–P3.5 và technical receipt/source manifest/implementation journal P3.6; trạng thái pending của bản bàn giao gốc được evaluation nghiệm thu bổ sung, không rewrite lịch sử.

## P3.5-r1 — đã nghiệm thu local/synthetic

**P35-01–05/C35-01–03/ASCII SOURCE_COMPLETE / LOCAL_SYNTHETIC_VERIFIED / HUMAN_ACCEPTED đủ năm mục; chưa released.** [Task/checklist](tasks/CHURCH-P3.5.md), [contracts](engineering/P3.5-certificates.md), [evaluation](engineering/skill-usage/records/CHURCH-P3/P3.5-human-acceptance-1.json). Snapshot bàn giao giữ nguyên:253tests/3638assertions,417Firefoxchecks+3666browserregression,10tài liệu/12trang render+visualPASS,6workloadconfigs/90journeys/3same-key409retries. Static/build/UI/audit/diff PASS;10warnings CSS nguồn và bundle509,05kB warning; self-review. [Receipt](../output/p3.5/verification.json), [journal usage](engineering/skill-usage/records/CHURCH-P3/P3.5-implementation-1.json), [verification completion](engineering/skill-usage/records/CHURCH-P3/P3.5-implementation-verification-1.json) không đổi và không tính lại usage.

Không chạy lại tests/runtime trong bước nghiệm thu. Readback0DB/private CA/renderer jobs/browser containers là snapshot bàn giao; không main DB init/restart3443/commit/push/deploy/real data. Camera/giấy/native Word và stress15s/5MiB exact saturation NOT_RUN giữ nguyên. Tại thời điểm nghiệm thu P3.5, P3.6 chỉ mở planning; authority và kết quả mới ở đầu trang thay trạng thái lịch sử đó.

## P3.4-r1 — đã nghiệm thu local/synthetic

- P34-01–05/C34-01–03/ASCII **SOURCE_COMPLETE / LOCAL_SYNTHETIC_VERIFIED; HUMAN_ACCEPTANCE=ACCEPTED theo đủ năm mục checklist; chưa released**. [Task/checklist](tasks/CHURCH-P3.4.md), [contracts](engineering/P3.4-rites.md), [receipt](../output/p3.4/verification.json), [journal](engineering/skill-usage/records/CHURCH-P3/P3.4-implementation-1.json).
- Năm tab W06/W14, canonical Members.baptism + public Rites history handler, same transaction/import compatibility, snapshots, preview/CAS/fences/replay, explicit relations và no auto family/deceased/communion counts. Giữ Lớp dự bị và classes:interview riêng; policy11 rites:read/manage cho owner/pastor/secretary.
- PASS238tests/3366assertions,3665Firefoxchecks (768P34+736classes+541members+417import+785attendance+418QR),20source parity/120layout samples, gap18px.9configs/540measured+90warmup/2731attempts gồm31contention409, p95=42.39–651.75ms cho5bước list/detail/preview/commit/history. Local communion workload, không SLA/full mixed capacity. Static/build/UI/audit PASS,10warningsCSSnguồn. Self-review, không reviewer độc lập. Readback0syntheticDB/privateP34dirs/verificationcontainers; main runtime chưa kiểm chứng source/schema mới.
- P3.5 chỉ mở planning; P3.6 chưa mở. Các số đo trên giữ snapshot bàn giao, không chạy lại trong lần ghi nhận nghiệm thu. Không commit/push/deploy/real data/main DB init/restart3443. Safari/remoteCI/production/multi-replica/UAT NOT_RUN. **Camera điện thoại/giấy thật vẫn NOT_RUN** theo [note](tasks/CHURCH-P3.md#p3-physical-verification-note); chỉ đóng khi có bằng chứng thực tế và Khiêm xác nhận. Những trạng thái planning cũ trong lịch sử phía dưới ghi thời điểm trước approval P3.4.

## P3.3-r1 — đã nghiệm thu local/synthetic

- Khiêm duyệt P3.3-plan-r1/C33-01–03, trọn P33-01–05 local/synthetic. **SOURCE_COMPLETE / LOCAL_SYNTHETIC_VERIFIED; HUMAN_ACCEPTANCE=ACCEPTED theo checklist; P3.4 chỉ mở planning, chưa released.** [Task/checklist](tasks/CHURCH-P3.3.md), [contracts](engineering/P3.3-prep-classes.md), [receipt](../output/p3.3/verification.json), [journal head](engineering/skill-usage/records/CHURCH-P3/P3.3-implementation-correction-1.json).
- PASS221tests/3166assertions,2773Firefoxchecks (736P33+785attendance+419QR+541members+173accounts+119navigation). W06source parity/light-dark/responsive/keyboard/route continuity;18px toolbar-table gap60mẫu.9configs/540completed measured +90warmup,1237attempts gồm157contention409 bounded exact-intent retry, p95=25.59–284.51ms mark+progress read local. Roster2000/cap2001/200lesson metadata validated; workload3bài không full200lessoncapacity. Self-review, không review độc lập. Static/build/UI/audit PASS,10warningsCSSnguồn; readback0syntheticDB/CAp33dirs/container.
- Không commit/push/deploy/real data/main DB init/restart3443; runtime chính/Safari/remoteCI/production/multi-replica/UAT NOT_RUN. P3.4 chỉ planning; P3.5/P3.6 chưa mở. Giữ P3.1/P3.2 human acceptance và toàn bộ technical snapshots P3.3. Không chạy lại runtime/tests trong bước ghi nhận nghiệm thu. Journal correction giữ original event, không tính thêm usage.
- **P3-PHYSICAL-01 vẫn NOT_RUN:** camera điện thoại và giấy thật; [note](tasks/CHURCH-P3.md#p3-physical-verification-note). Chỉ đóng sau bằng chứng thực tế và Khiêm xác nhận, nhắc lại P3.5/P3.6 và trước UAT/pilot/release.

## P3.2-r1 — gói đã nghiệm thu và bằng chứng bàn giao

- Khiêm: “duyệt P3.2-plan-r1”. Triển khai trọn P32-01–05 local/synthetic; code/wiring trước tests, bàn giao rồi dừng trước P3.3. [Task/authority](tasks/CHURCH-P3.2.md). Không commit/push/deploy/dữ liệu thật/init main DB/restart dịch vụ hiện hành. P3.3 nay chỉ mở planning; P3.4–P3.6 chưa mở.
- **P32-01–05 hoàn tất local/synthetic, HUMAN ACCEPTED theo chỉ dẫn mới; P3.3 chỉ mở planning, chưa released.** [Contracts](engineering/P3.2-cards-qr.md), [receipt](../output/p3.2/verification.json), [journal](engineering/skill-usage/records/CHURCH-P3/P3.2-implementation-1.json). 208tests/2924assertions;1917Firefoxchecks (418QR+785attendance+173accounts+541members);9configs/540measured completed/1190HTTPattempts gồm110contention409, p95=20.49–236.33ms local resolution+commit. Static/build/UI/audit PASS,10warningsCSSnguồn. Self-review; main runtime/Safari/remoteCI/production/multi-replica NOT_RUN;0syntheticP32DB/CA dirs/container. Không init main DB/restart3443, commit/push/deploy/dữ liệu thật. Các ghi chép planning/implementing trong lịch sử giữ chronology; P3.1 receipts/usage không đổi.
- **Cần nhắc Khiêm — P3-PHYSICAL-01:** camera điện thoại thật và bản in giấy thật vẫn **NOT_RUN**. Agent nhắc khi tiếp tục/bàn giao/nghiệm thu P3.2, rà lại P3.5/P3.6 và trước UAT/pilot/phát hành; nghiệm thu local/synthetic không tự đóng các mục này. [Ghi chú và điều kiện hoàn tất](tasks/CHURCH-P3.md#p3-physical-verification-note).


## P3.1 — gói đã nghiệm thu và bằng chứng bàn giao

- Khiêm duyệt P3.1-plan-r1 cùng ba lựa chọn và trọn P31-01–05 local/synthetic, bàn giao rồi dừng trước P3.2. Chưa commit/push/deploy/dữ liệu thật. [Authority/task](tasks/CHURCH-P3.1.md), [contracts](engineering/P3.1-attendance.md).
- **P31-01–05/P3.1-r1 SOURCE_COMPLETE / LOCAL_SYNTHETIC_VERIFIED; HUMAN_ACCEPTANCE=ACCEPTED theo chỉ dẫn ngày2026-11-13; chưa released.** PASS195tests/2756assertions,1359Firefoxchecks;9configs/540completed measured intents (765attempts gồm225contention409, exact-intent retry), p95=11.81–244.87ms synthetic. Roster explain indexed; schema/cap2000/reset2000/revoke/real-commit loss verified. [Task/checklist](tasks/CHURCH-P3.1.md), [receipt](../output/p3.1/verification.json), [journal](engineering/skill-usage/records/CHURCH-P3/P3.1-implementation-1.json). Readback0P31DB/private directories/browser containers. Lint10warningsCSSnguồn, các static/builds/UI/audit PASS. Self-review; NOT_RUN Safari/physical/remoteCI/production/multi-replica/main runtime. Không init main DB/restart3443; chưa commit/push/deploy/dữ liệu thật. **P3.1 đã nghiệm thu; P3.2 được mở planning tại thời điểm nghiệm thu này, approval/bàn giao P3.2 về sau ghi phía trên; P3.3–P3.6 chưa mở.** Số đo là snapshot bàn giao trước nghiệm thu, không chạy lại trong lần ghi nhận này.

## P3 — lịch sử duyệt danh mục và mở kế hoạch P3.1

- Khiêm: “Duyệt P3-plan-r1. Mở kế hoạch chi tiết P3.1 để duyệt trước coding.” Danh mục sáu gói và thứ tự bàn giao đã được duyệt; P3.1 Buổi nhóm và điểm danh tay đang lập kế hoạch chi tiết trong chat, chưa được duyệt implementation. P3.2–P3.6 chưa mở.
- Chỉ ghi nhận danh mục/authority trong tài liệu; dự thảo contracts/quy tắc/mockup P3.1 chưa duyệt không lưu thành thiết kế đã chốt. Chưa có code, tests hoặc bằng chứng runtime P3; không Git publication/deploy/dữ liệu thật, init main DB hoặc restart dịch vụ.
- [Roadmap và điểm dừng](tasks/CHURCH-P3.md); [journal phê duyệt](engineering/skill-usage/records/CHURCH-P3/P3-plan-human-approval-1.json). Bằng chứng và giới hạn P2 giữ nguyên, không chạy lại tests để ghi nhận chỉ dẫn.

## CI-REFERENCE-r1 — 2026-11-11

- Khiêm duyệt kế hoạch sửa local trong chat: “Duyệt.” Gói một lần ngoài roadmap; P1 vẫn CLOSED, P2 NOT_OPENED; không commit/push/deploy.
- Lỗi xác minh từ run `42943023514` tại revision `9ebb3df8a1788746b2b150f720c9a8c5dbf16dbf`: `ui:check` đọc `../documents` không tồn tại trên runner. Đã đưa snapshot HTML đúng SHA256 vào `tools/ui-reference`, sửa source check và read-only browser mount cùng dùng snapshot.
- Đã PASS: checkout mô phỏng không có sibling documents, chặn HTML bị sửa, lint (10 warnings CSS có sẵn), typecheck, hai builds, ui:check, shell syntax, 76 integration tests/997 assertions, 658 Firefox checks (171+88+119+280), audit và benchmark. Qualification/restore/cleanup PASS (33 cấu hình/3.300 HTTP samples; 100 churches/10.000 accounts/100.005 audit events). `git diff --check` PASS. Remote Linux CI NOT_RUN với bản sửa, chưa human accepted/released. [Receipt local](../output/ci-reference/verification.json), [journal](engineering/skill-usage/records/CI-REFERENCE/implementation-1.json).

## CI-REFERENCE publication — quyền hiện hành

- Khiêm yêu cầu “commit and push.” trong chat ngày 2026-11-11, cấp quyền publication bản sửa CI-REFERENCE-r1 qua task branch và PR vào `main`. Không merge/deploy/P2. Các giới hạn không-publication ở biên bản implementation phía trên ghi phạm vi trước yêu cầu này.
- Đã push commit `3f80508` trên `codex/fix-ci-reference`, remote SHA khớp local; [PR #1](https://github.com/khiemnd777/church-cms/pull/1) vào `main`, chưa merge/deploy. Các giới hạn “remote NOT_RUN” phía trên là bằng chứng tại bàn giao local trước publication.
- Hai run đầu của `3f80508` đều vượt lint/typecheck/builds/ui:check/integration/audit trên Linux. Push run `42949303549` vượt browser; PR run `42949331660` fail assertion `full-login-O01-empty`: heading xuất hiện trước khi async list trả về. Sửa test chờ empty state visible trước assertion, không đổi app hoặc assertion. Suite liên quan rerun local PASS119checks; lint/typecheck/diff check PASS.
- Kết quả cuối của bản sửa bổ sung được kiểm tra tại [Actions của PR #1](https://github.com/khiemnd777/church-cms/pull/1/checks); không dùng PASS local hoặc một run làm bằng chứng mọi run thành công. [Journal publication](engineering/skill-usage/records/CI-REFERENCE/publication-1.json).

## Git publication — 2026-11-11

- Khiêm đã duyệt kế hoạch khởi tạo Git, commit và push repository `khiemnd777/church-cms`. Remote trống đã được kiểm tra; nhánh ban đầu `main`. Publication không mở P2 hoặc cấp quyền deploy.
- Kiểm tra trước publication: lint PASS (10 warnings CSS có sẵn), typecheck/product build/reference build/ui:check PASS; integration 76 PASS/997 assertions với MongoDB/Redis local. Browser/remote CI chưa chạy lại trong task này.
- `.env`, `.local/`, dependencies, build và `output/` không đưa lên Git; liên kết bằng chứng `output/` trong tài liệu chỉ dùng ở workspace local. Đã push commit nguồn `d372743832232eb62797629bc040170c01d68d0b` lên `origin/main`; remote hash khớp local khi readback. Đây là Git publication, chưa deploy; remote CI chưa xác minh.

## Trạng thái hiện hành

- **P2 CLOSED; P2.1-r2/P2.2-r1/P2.3-r1/P2.4-r3/P2.5-r1/P2.6-r1 HUMAN ACCEPTED.** P26-01–05 source complete/local-synthetic verified:183tests/2560assertions,4838Firefoxchecks;24configs/720measuredHTTP0errors,21cross-P2workflowchecks,restore19collections/fingerprints/sessions/artifact/registry PASS. [Task/checklist](tasks/CHURCH-P2.6.md), [receipt](../output/p2.6/verification.json), [journal](engineering/skill-usage/records/CHURCH-P2/P2.6-implementation-1.json). Readback0DB/privateP26directories/browsercontainers còn lại. Self-review; Safari/physical/remoteCI/production/multi-replica/real-data NOT_RUN. Không init main DB/restart3443; environment test đã dọn, instance hiện hành chưa kiểm source mới. **P2 CLOSED/P3 NOT_OPENED; không commit/push/deploy/dữ liệu thật; chưa released.** [Human acceptance/closure](engineering/skill-usage/records/CHURCH-P2/P2.6-human-acceptance-1.json). Các số đo phía trên là bằng chứng bàn giao trước acceptance, không chạy lại ở bước đóng P2.

- **P2-plan-r1 APPROVED; P2.1-plan-r1 IMPLEMENTATION AUTHORIZED** ngày 2026-11-11 trong chat. P21-01–05 đã bàn giao r1 nhưng Khiêm chưa nghiệm thu vì UI spacing; P21-03/04 đã sửa và bàn giao r2, nay đã được nghiệm thu; P2.2 đã được duyệt triển khai theo chỉ dẫn mới. P2.1 đã push tại `668e8db`, [PR #2](https://github.com/khiemnd777/church-cms/pull/2) draft; chưa merge/deploy/dữ liệu thật. Hồ sơ: [CHURCH-P2](tasks/CHURCH-P2.md), [P2.1](tasks/CHURCH-P2.1.md). Các giới hạn publication/NOT_OPENED phía dưới là lịch sử tại thời điểm ghi.

- **CI P2.1:** run `43044929795` fail khi build browser image do không phân giải được Ubuntu repositories; lint/typecheck/builds/ui:check/integration/audit PASS, browser assertions chưa chạy, qualification/benchmark bị skip. Theo chỉ dẫn Khiêm “Bỏ browser tests, giữ các checks khác”, đã bỏ bước browser khỏi workflow local; lệnh browser local còn nguyên, các bước CI khác giữ nguyên. Tại bàn giao local, thay đổi workflow chưa commit/push và CI với cấu hình mới NOT_RUN. Browser regression không còn được CI tự chạy, P2.1-r2 đã được nghiệm thu bằng chỉ dẫn mới; thông tin CI không thay acceptance.

- **P1 CLOSED — P1.1/P1.2/P1.3/P1.4 HUMAN ACCEPTED** theo Khiêm: “Nghiệm thu P1.4 và Đóng P1. Chưa mở P2.” [Biên bản đóng P1](tasks/CHURCH-P1.md#đóng-p1), [acceptance P1.4](engineering/skill-usage/records/CHURCH-P1/P1.4-human-acceptance-1.json).
- **P2.1-r2 HUMAN ACCEPTED — r1 CHANGES_REQUESTED giữ làm lịch sử**; P2.2-r1 đã nghiệm thu; P2.3-r1 đã nghiệm thu; P2.4-r3 đã nghiệm thu, P2.5-r1 đã nghiệm thu local/synthetic; P2.6-r1 đã nghiệm thu; P2 CLOSED/P3 NOT_OPENED. Kết quả local không thay release/production qualification.

- **P0-FOUNDATION-r2 và P1.1-r1 HUMAN ACCEPTED**. P1-plan-r1/hai mockup đã được duyệt; không suy rằng các gói sau tự được mở.
- **P1.2 Quản lý Hội Thánh, gồm UI-STD-r1/UI-STD-nav-r2: HUMAN ACCEPTED** theo lời Khiêm “Nghiệm thu P1.2. Tiếp theo, kế hoạch P1.3”. [Acceptance P1.2](engineering/skill-usage/records/CHURCH-P1/P1.2-human-acceptance-2.json), [acceptance UI](engineering/skill-usage/records/CHURCH-P1/UI-STD-r1-human-acceptance-2.json).
- Các lần CHANGES_REQUESTED vì UI và mất text trước đây giữ nguyên làm lịch sử; không xóa receipt hoặc ghi lại usage.
- **P1.3-r1: HUMAN ACCEPTED** theo Khiêm “Hiểu rồi, nghiệm thu P1.3. Tiếp theo, kế hoạch P1.4”. Phạm vi [CHURCH-P1.3](tasks/CHURCH-P1.3.md). **P1.4-r1 HUMAN ACCEPTED — P1 đã đóng**. Không Git publication/deploy, production hoặc dữ liệu thật.

## P2.1 — lịch sử phản hồi nghiệm thu

- Khiêm **CHANGES_REQUESTED** ngày2026-11-11: components nằm sát nhau, margin/padding unexpected. [Ảnh phản hồi](../output/p2.1-spacing/reported.jpg), [human review](engineering/skill-usage/records/CHURCH-P2/P2.1-human-review-1.json). Đã sửa layout/Field spacing và thêm kiểm tra khoảng cách thực ở r2; nay đã được nghiệm thu ở review2. Review1 giữ làm lịch sử, không ghi đè bằng chứng. PASS kỹ thuật r1 phía dưới không chứng minh spacing đạt.

## P2.1-r2 — bằng chứng gói đã nghiệm thu

- Field tự có gap5px ngoài form và input/select không nhận flex-basis từ ancestor toolbar; W12 tách nhóm18px, heading/content12px, toolbar/table18px, tên ban/tuổi10px bằng spacing tokens/nguồn hiện có. Không đổi API/schema/quyền/nghiệp vụ.
- **PASS1168Firefox checks**:508P2.1 (80mẫu đo geometry)+282UI chung+171accounts+88churches+119owner. Measured label/control5px, group18px, heading12px, toolbar/table18px, age label/value10px, control một dòng36–44px. Đã xem ảnh desktop light/mobile dark; nay HUMAN ACCEPTED theo acceptance2 phía trên.
- PASS lint(10warnings CSS nguồn), typecheck, product/reference builds, ui:check/diff/bundle parity. Readback0DB synthetic browser P2.1 còn lại. Integration92tests/1227assertions r1 được tái sử dụng vì backend không đổi, không chạy lại trong sửa UI này.
- [Receipt r2](../output/p2.1-spacing/verification.json), [ảnh desktop](../output/p2.1-spacing/final/organization/w12-complete-1440-light.png), [mobile dark](../output/p2.1-spacing/final/organization/w12-complete-390-dark.png), [journal2](engineering/skill-usage/records/CHURCH-P2/P2.1-implementation-2.json). Self-review; NOT_RUN thiết bị thật/Safari/remote CI/production; không commit/push/deploy/main migration/restart server hiện hành. P2.2 chưa mở.

## P2.1-r1 — bằng chứng trước phản hồi

- P21-01–05 source complete/local behavior verified, **chưa human accepted/released**. Module Organization/settings/units,18API method/path mới hai realm, policyVersion2/actor-scoped ledger v2 giữ v1/F22; W12/O02/menu/config deep links. Scope local/synthetic và dừng trước P2.2.
- **PASS92integration tests/1227assertions** (16P2.1), Mongo replica set/Redis thật; **PASS766Firefox checks** (108P2.1+171accounts+88churches+119owner+280UI), gồm pending → idle → reauth → đối soát tường minh, real-commit fault và revoke/suspend barrier.
- **PASS** lint(10warnings CSS nguồn), typecheck/product+reference builds/ui:check/shell/audit `{}`/diff check/bundle parity. Explain300units bổ sung synthetic indexed, không SLA. Readback0DB synthetic P2.1 còn lại. Không ghi main DB/index/volume; chưa restart/kiểm chứng instance server hiện hành. Nâng cấp ledger index chỉ test trên DB UUID riêng.
- [Task/biên bản](tasks/CHURCH-P2.1.md), [contracts/runbook](engineering/P2.1-organization.md), [receipt](../output/p2.1/verification.json), [journal](engineering/skill-usage/records/CHURCH-P2/P2.1-implementation-1.json). NOT_RUN thiết bị thật/Safari/remote CI/production/real-data migration. Self-review, không reviewer độc lập. Các mục P1 bên dưới giữ evidence lịch sử tại lúc bàn giao P1, không thay quyền P2.1 mới.

## P1.4-r1 — kết quả hiện hành

- P14-01–06 hoàn tất. F23 owner-safe, đủ28endpoint; [ma trận26AC](engineering/P1.4-acceptance-matrix.md), [contracts/runbook](engineering/P1.4-qualification.md), [biên bản/checklist](tasks/CHURCH-P1.4.md). **P2 NOT_OPENED**, P1.4 đã human accepted; chưa released.
- **PASS76integration tests/997assertions**, Mongo replica set/Redis thật ở DB synthetic riêng. F23/DTO/cursor/global–church/auth/faults và real barrier revoke/permission; sửa account VERSION_CONFLICT412/RECENT_AUTH_REQUIRED403 theo r2, giữ error.code/quy tắc. **PASS658Firefox checks** (171account/user+88P1.2+119owner+280UI), cả F05lost response và owner2tabs2church với dual cookies. UI/source style giữ nguyên.
- **PASS100church/10.000account/100.000audit fixtures (+5operational events)**, hash riêng;3300HTTP samples/33cấu hình1/5/10,0errors, p95=4.31–27.57ms, RSSpeak532MiB của client/server/seed cùng process. Explain F10/F15/F23 indexed, hash1/2/4 PASS. Không production SLA/capacity.
- **PASS restore8collections**: data/index key order/validator fingerprints khớp; revoke2restored sessions, old owner/user401, fresh login/F23/ready PASS. Dump550ms/restore1548ms chỉ subprocess, không RTO. Cleanup/readback0leftover DB/private directory; main/volumes/shared services không bị sửa bởi bộ đo. Ledger collection trống ở workload; integration riêng kiểm ledger atomicity/replay.
- **PASS** lint(10warnings source CSS)/typecheck/product+reference build/ui:check/shell/YAML source check/audit `{}`/HTTPS readback bundle parity. [Receipt](../output/p1.4/verification.json), [đo](../output/p1.4/qualification.json), [restore](../output/p1.4/restore.json), [journal](engineering/skill-usage/records/CHURCH-P1/P1.4-implementation-1.json).
- **NOT_RUN:** remote CI/Linux runner/physical devices/Safari/OS clipboard/production failover/real-data restore/RPO-RTO. CI source cấu hình, workspace chưa Git repo; không publication/deploy. Self review, không reviewer độc lập. Liên kết account–thuộc viên/P2/self business chưa triển khai; không suy từ26AC PASS theo scope P1.

## P1.3-r1 — kết quả hiện hành

- P13-01–05 hoàn tất:14routes mới, tổng27active; O03/F15–19/F21, user A01/A04/F02–07, F09/F24, menu/O02/account counts. Contracts/limits ở [P1.3 accounts](engineering/P1.3-accounts.md), biên bản/checklist tại [CHURCH-P1.3](tasks/CHURCH-P1.3.md).
- **PASS63integration tests/789assertions** (25tests P1.3), Mongo replica set/Redis thật và dữ liệu synthetic riêng tự dọn. **PASS652browser checks**:165P1.3 +88P1.2 +119owner +280UI. Hai theme, viewport1440/901/900/560/390, visible labels/scroll/dialog focus/Tab/Escape, real auth/CAS/retry/F22.
- **PASS** formatter/lint(10warnings từ CSS nguồn)/typecheck/UI source guard/product+reference build/shell syntax/db:init local. HTTPS readiness/static readback và product/gallery bundle hashes khớp suite tương ứng. Explain601 synthetic accounts, không SLA production.
- Owner admin accounts khi church suspended; user login/context/F24 bị chặn. Role Trưởng ban cần catalogue P2 chưa có nên API422/UI không cho chọn; không target giả hoặc scope nới rộng. Business modules vẫn chưa khả dụng.
- [Receipt](../output/p1.3/verification.json), [ảnh O03](../output/p1.3/o03-1440-light.png), [user mobile](../output/p1.3/user-context-390-dark.png), [journal](engineering/skill-usage/records/CHURCH-P1/P1.3-implementation-1.json). **HUMAN ACCEPTED, chưa released**; [acceptance](engineering/skill-usage/records/CHURCH-P1/P1.3-human-acceptance-1.json). Self review kỹ thuật. NOT_RUN thiết bị thật/Safari/remote CI/production/UAT/failover/backup-restore tổng thể. P1.4 đã nghiệm thu và P1 đã đóng; P2 chưa được mở; không seed accounts/churches vào DB main.

## Đã có

- P1.1: owner realm/auth/CSRF/rate-limit/audit; A01/A04/hỗ trợ/reauth; Bun HTTPS cùng origin, React/TS/Vite/Tailwind, Mongo replica set/Redis. P1.1 đã được Khiêm nghiệm thu, không ghi lại usage.
- P1.2: F10–F14/F22, O01/O02; Tenancy/Operations/Audit qua OwnerGrant/fence. Tạo/tìm/lọc/keyset/sửa/status với CAS/idempotency/atomic audit, giữ phone0/contact PATCH omit-null; account counts scoped và P2 null/—.
- UI-STD-r1: `web/ui` chứa stylesheet/icon nguồn và semantic adapters/components; main/church-management dùng kit; `web/style.css` chỉ import, feature CSS chỉ bố trí nội dung. Header phân cấp, O02 thông tin/stat compact, unavailable phụ, status riêng; light/dark theo OS, responsive900/560.
- [ui-system](ui-system.md) + AGENTS pointer + `bun run ui:check` yêu cầu task sau kế thừa bộ chung; trang mẫu local xuất riêng khỏi product build, không menu/routes sản phẩm. P1.3 là gói kế thừa đầu tiên; bằng chứng trong output/p1.3.
- P1.3 đã hoàn tất code/wiring và kiểm chứng O03/user auth/context. O02/menu/counts nối thực tế. Business modules/cấu hình W12/P2 chưa khả dụng. Contracts: [P1.3 accounts](engineering/P1.3-accounts.md).

## Bản sửa nhãn menu — UI-STD-nav-r2

- N01/N02/N03 hoàn tất: tên menu hiển thị trên desktop/mobile; “Tài khoản” lúc bàn giao P1.2 disabled, có dòng “Chưa khả dụng”; P1.3 nối mục này theo church đang chọn. Cập nhật rule thay ẩn nhãn wordless; bỏ tooltip menu trùng chữ để không che mục kế tiếp.
- **PASS** 280checks UI chung +119checks owner =399checks lần sửa này; trong đó10cấu hình light/dark ×1440/901/900/560/390 xác nhận visible DOM text, không cắt/overflow, colors kế thừa, active/disabled và Escape/focus. Navigation gọi O01 API thật.
- **PASS** formatter/lint(10warnings nguồn)/typecheck/product+reference build/source guard.19 API files không đổi hash. API/CAS/F22 không chạy lại cho sửa navigation; bằng chứng cũ bên dưới chỉ được tái sử dụng cho phần không ảnh hưởng.
- HTTP ready/login và gallery preview200; served HTML khớp bundle đã test. [Receipt](../output/ui-std-nav-r2/verification.json), [ảnh sáng](../output/ui-std-nav-r2/nav-crop-1440-light.png), [ảnh tối/mobile](../output/ui-std-nav-r2/nav-crop-390-dark.png), [handoff2 journal](engineering/skill-usage/records/CHURCH-P1/UI-STD-r1-implementation-2.json). Đã human accepted cùng P1.2; chưa released. Thiết bị thật/Safari/production chưa kiểm chứng.

## Bằng chứng r1 trước bản sửa nhãn

- **PASS:** lint (10warnings giữ từ CSS nguyên bản), typecheck, product/reference build, shell syntax và source/feature guard. SHA HTML `4bdc4e…dc8b6`; prelude/tokens/base/patterns giữ nguyên sau chuẩn hóa format.
- **PASS:** UI chung278 + P1.2 88 + owner62 = **428 browser checks** Firefox. Ma trận1440/1024/901/900/768/561/560/390 ở light/dark, theme đổi trực tiếp/override, common patterns theo nguồn, keyboard/tooltip/nav/modal/drawer, các màn owner và O01/O02.
- **PASS:** `bun test --timeout 30000 tests`: **38tests/347assertions**, Mongo replica set/Redis thật trên database thử riêng, tự dọn. CAS/transactions/authorization/idempotency/F22 được hồi quy. Fault tại driver/transport sau real commit, không production failover test.
- **PASS:** 19/19 API files giữ nguyên hash baseline. Không schema/backend/library mới trong UI-STD-r1.
- **PASS:** HTTPS local ready/login200; gallery product404; local preview200; served HTML khớp hash bundle đã test. Dữ liệu trong ảnh là synthetic; không seed vào database main cho lần bàn giao này.
- Receipt tổng hợp: [verification](../output/ui-std-verification.json), [UI](../output/ui-std-visual-results.json), [P1.2](../output/ui-std-p12-browser-results.json), [owner](../output/ui-std-owner-browser-results.json), [integration](../output/ui-std-integration.log), [inventory](../output/ui-std-inventory.json). Ảnh/checklist và journal tại [biên bản](tasks/UI-STD-r1.md).
- Đối chiếu CSS/common patterns không là pixel-match literal O01/O02 (HTML nguồn không có các màn đó). Adaptation owner/wordless/mobile ghi rõ trong ui-system. Tự review, không reviewer độc lập.
- **NOT_RUN:** thiết bị thật/Safari, UAT luồng đầy đủ, remote CI (workspace chưa là Git repo, chưa publish), production/backup-restore tổng thể và qualification P1.4. Không gọi source complete là human accepted/released.

## Xem cục bộ và bước tiếp theo

- [Trang mẫu bộ UI](http://127.0.0.1:4173/ui-reference.html) · [Owner](https://localhost:3443/owner/login). Chỉ loopback cục bộ, không public deployment. Runbook: [P1.1](engineering/P1.1-local-runbook.md); chuẩn UI/cách khởi động lại preview: [ui-system](ui-system.md) và biên bản.
- P1 đã đóng, P2.1-r2 đã nghiệm thu. P2.2-r1 đã HUMAN ACCEPTED theo Khiêm; P2.3-r1 đã nghiệm thu local/synthetic; P2.4-r3 icon switcher đã HUMAN ACCEPTED; P2.5-r1 CSV UTF-8 và Excel .xlsx đã nghiệm thu local/synthetic; P2.6-r1 đã HUMAN ACCEPTED, P2 CLOSED/P3 NOT_OPENED. Không publication/deploy/dữ liệu thật. Không init main DB/restart3443; ảnh/receipts P2.6-r1 tại output/p2.6 từ môi trường test riêng đã dọn.

## Agent conventions

[Agent Kit installation](agent-kit-installation.md); upstream history không là quyền/kết quả Church CMS. [Implementation journal UI-STD-r1](engineering/skill-usage/records/CHURCH-P1/UI-STD-r1-implementation-1.json) và [correction sau rà cuối](engineering/skill-usage/records/CHURCH-P1/UI-STD-r1-implementation-1-correction-1.json) chỉ ghi gói này; không ghi lại lịch sử P1.1/P1.2 cũ thành usage mới.

## Quyền implementation P2.5 — 2026-11-12

Khiêm duyệt P2.5-plan-r1 và trọn P25-01–05 local/synthetic. [Task](tasks/CHURCH-P2.5.md); bàn giao nghiệm thu rồi dừng trước P2.6. Không commit/push/deploy/dữ liệu thật.

## Quyền implementation P2.6 — 2026-11-12

Khiêm: “Duyệt P2.6-plan-r1 để triển khai trọn P26-01–05 local/synthetic, bàn giao nghiệm thu rồi dừng trước P3. Chưa đóng P2, commit/push, deploy hoặc dùng dữ liệu thật.” [Task](tasks/CHURCH-P2.6.md). Hoàn tất P26-01–05 local/synthetic, bàn giao nghiệm thu; chưa đóng P2/P3 chưa mở.


## Nghiệm thu P2.6-r1 và đóng P2 — 2026-11-12

Khiêm: “Nghiệm thu P2.6-r1. Đóng P2. Chưa mở P3.” [Closure P2](tasks/CHURCH-P2.md#đóng-p2), [acceptance](engineering/skill-usage/records/CHURCH-P2/P2.6-human-acceptance-1.json). **P2 CLOSED; P3 NOT_OPENED.** Chỉ cập nhật hồ sơ, không chạy lại tests/sửa ứng dụng hoặc điều khiển dịch vụ. Không tự mở planning/implementation P3, Git publication/deploy/dữ liệu thật; các quyền implementation trước đó là lịch sử đã hoàn tất.
