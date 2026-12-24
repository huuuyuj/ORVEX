# ORVEX — Kế Hoạch Nâng Cấp 50 Tính Năng Mới & Sửa Lỗi Toàn Diện

Kế hoạch này tổng hợp **24 lỗi thực tế** đã kiểm toán trực tiếp trên hệ thống ORVEX hiện tại và đề xuất **50 tính năng nâng cấp hoàn toàn mới** (không trùng lặp với các bộ tính năng đã có), đồng thời hợp nhất giao diện các bảng công cụ rời rạc thành một không gian làm việc gọn gàng, tốc độ cao và gắn trực tiếp vào Viewport 3D.

---

## Đánh Giá & Quyết Định Quan Trọng

> [!IMPORTANT]
> Vì bạn yêu cầu lập kế hoạch ngay, bản thiết kế dưới đây áp dụng **bộ lựa chọn đề xuất tối ưu** ở bước làm rõ. Nếu bạn muốn đổi thứ tự ưu tiên hoặc điều chỉnh phạm vi, hãy phản hồi trước khi duyệt triển khai.

- **Hướng ưu tiên đã chốt (Mặc định đề xuất)**: Cân bằng toàn diện cả 5 trụ cột (Đồ họa, Editor UX, Vật lý/Hoạt ảnh, Gameplay/AI/Âm thanh, Pipeline/Xuất bản) và ưu tiên tích hợp trực tiếp vào Viewport/Inspector/Play Mode thay vì tạo thêm bảng mô phỏng rời.
- **Mức độ sửa lỗi & dọn cấu trúc (Mặc định đề xuất)**: Sửa toàn bộ 24 lỗi thực tế đã phát hiện, bổ sung các thao tác xóa/sao lưu an toàn còn thiếu, và hợp nhất 4 bảng Workbench rời rạc (cùng 3 nút `Pro`, `30+`, `50+` trùng lặp trên thanh công cụ) thành một **Unified Studio Hub** duy nhất có tải lười.
- **Phạm vi triển khai theo đợt (Mặc định đề xuất)**: Chốt đủ cả 50 tính năng trong lộ trình 3 đợt. Sau khi bạn duyệt **Proceed**, **Đợt 1** sẽ xử lý trọn bộ **24 lỗi nghiêm trọng/ưu tiên** + **hợp nhất Unified Studio Hub** + **nhóm tính năng lõi tác động cao nhất** (16 tính năng Đợt 1), đảm bảo toàn bộ ứng dụng chạy ổn định, biên dịch sạch và không suy giảm hiệu năng; **Đợt 2** và **Đợt 3** tiếp tục mở rộng trọn vẹn 34 tính năng còn lại.
- **Phạm vi nền tảng**: Web Editor (WebGPU / WebGL2 / CPU fallback) và Standalone Player là mục tiêu thực thi chính; phần mã nguồn C++20/.NET 10 tiếp tục giữ vai trò tham chiếu và đồng bộ schema (vì môi trường chạy web hiện không cài sẵn trình biên dịch CMake/.NET).

---

## 1. Tổng Quan & Ý Tưởng Cốt Lõi

### Hiện trạng & Vấn đề cần giải quyết
- **Điểm mạnh hiện có**: ORVEX đã sở hữu nền tảng đồ sộ (167/167 bài kiểm thử đơn vị đang vượt qua, kiểm tra kiểu TypeScript sạch), hỗ trợ kiến trúc dual-mode (Editor + Standalone Player), PBR/HDR/CSM/SSAO/SSGI/TAA, Rapier3D, C# runtime, Visual Scripting, Shader Graph, Terrain/Sculpt, AI (Behavior Tree/Utility/HSM/GOAP/NavMesh), LiveSync WebSocket và Dedicated Netcode 20Hz.
- **Điểm nghẽn thực tế**:
  1. **Phân mảnh giao diện & tải nặng**: Có tới 4 bảng Workbench riêng biệt và 3 nút biểu tượng giống nhau trên thanh công cụ; nhiều bảng nặng bị nạp ngay lúc khởi động.
  2. **Thiếu lớp bảo vệ khi gặp lỗi & đồng bộ**: Editor chính chưa có Error Boundary bao bọc; một số tuyến API xử lý JSON/URL chưa bắt lỗi an toàn; WebSocket LiveSync chưa tách phòng theo từng dự án/scene và chưa đồng bộ lại khi kết nối lại.
  3. **Rò rỉ tài nguyên & khe hở quản lý vòng đời GPU**: Ngữ cảnh WebGL2 thăm dò chưa được giải phóng sau khi kiểm tra; một số pass hậu kỳ và pipeline WebGPU bất đồng bộ chưa dọn sạch khi unmount; một console nổi vẫn dùng làm mờ nền đè lên canvas WebGL.
  4. **Thiếu CRUD hoàn chỉnh & tính năng sản xuất game thực tế**: Chưa có thao tác xóa Scene/Asset/Prefab/Snapshot có kiểm tra tham chiếu, chưa có trình chỉnh sửa bảng dữ liệu (Data Table), Multi-Select Inspector, Timeline Sequencer đa rãnh, hay Virtual Camera blending.

### Đối tượng sử dụng & Giá trị mang lại
- **Nhà phát triển game độc lập & nhóm nhỏ**: Dựng màn nhanh hơn, giảm lỗi mất dữ liệu, cộng tác đa người dùng không đè dữ liệu chéo giữa các dự án, và dễ tìm mọi công cụ trong một nơi duy nhất.
- **Giá trị cốt lõi**: Chuyển ORVEX từ trạng thái *“rất nhiều mô-đun rời rạc”* sang *“studio sản xuất game mạch lạc, tin cậy, mượt mà và sẵn sàng làm dự án thật”*.

### Bảng Kiểm Toán 24 Lỗi Thực Tế Cần Sửa

#### Mức ưu tiên cao (P0 — Sập ứng dụng, sai lệch dữ liệu, an toàn hệ thống)
1. **Thiếu Error Boundary ở Editor chính**: Standalone Player đã có màn hình cứu hộ khi lỗi render, nhưng Editor chính chưa có — một lỗi nhỏ trong bảng phụ có thể làm trắng toàn bộ màn hình và mất dữ liệu chưa lưu. *Hướng sửa*: Bọc toàn bộ Editor và từng khung dock/viewport bằng Error Boundary độc lập kèm nút khôi phục & lưu khẩn cấp.
2. **Đường dẫn tĩnh giải mã URL chưa bắt lỗi**: Yêu cầu tới kho asset có ký tự `%` sai định dạng có thể ném lỗi chưa được xử lý. *Hướng sửa*: Bọc khối giải mã trong xử lý an toàn và trả mã lỗi `400` rõ ràng.
3. **Lỗ hổng tên tệp/thư mục chứa `..` ở một số điểm tạo/tải**: Tên dự án, tên gói bundle hoặc tên bản build khi lọc ký tự vẫn cho phép chuỗi `..`, có nguy cơ ghi đè hoặc thoát khỏi thư mục con mong muốn. *Hướng sửa*: Chuẩn hóa qua `path.basename`, cấm `.` và `..`, luôn kiểm tra ranh giới thư mục đích với dấu phân cách cuối.
4. **LiveSync phát sóng toàn cục, lẫn lộn giữa các dự án/scene**: Kênh đồng bộ gửi bản vá scene, trạng thái khóa entity và danh sách người dùng cho mọi client đang kết nối, đồng thời chỉ đánh khóa bằng tên scene (không kèm tên dự án) nên hai dự án cùng có `MainScene` sẽ ghi đè nhau. *Hướng sửa*: Đóng gói phòng đồng bộ theo cặp `(projectRoot, sceneName)` và tách khóa entity, revision, snapshot theo từng phòng.
5. **Khóa entity chưa chặn bản vá toàn scene & có thể giả danh mã phiên**: Server cho phép client tự ghi đè `clientId` trong tin nhắn gửi lên (có thể mở khóa entity của người khác), và chỉ kiểm tra khóa trên `scene:entityPatch` mà bỏ sót `scene:delta` / `scene:full`. *Hướng sửa*: Gắn `clientId` cố định do server cấp cho mỗi kết nối WebSocket (không cho client tự đổi), và kiểm tra khóa trước khi chấp nhận mọi cập nhật đụng tới entity đang bị khóa.
6. **Chưa kiểm tra trùng `peerId` trên kênh Multiplayer Netcode**: Hai kết nối dùng cùng `peerId` trong một phòng có thể đè phiên của nhau hoặc làm sai lệch danh sách người chơi khi một bên thoát. *Hướng sửa*: Tự tạo hậu tố duy nhất hoặc từ chối kết nối trùng đang hoạt động, và quản lý socket theo định danh phiên duy nhất.
7. **Trạng thái `activeProjectRoot` dùng biến toàn cục trên server**: Khi một tab mở dự án khác, toàn bộ bộ theo dõi tệp (`fs.watch`) của các tab khác bị đóng/đổi theo; ngoài ra watcher chưa lắng nghe sự kiện `error` (có thể làm dừng server khi hết giới hạn theo dõi hệ điều hành). *Hướng sửa*: Quản lý watcher theo tập dự án đang hoạt động (reference-counted) và gắn bộ bắt lỗi an toàn cho mọi watcher.
8. **Kiểm tra chẩn đoán C# ghi đè nhầm tệp script vào thư mục gốc**: Tuyến kiểm tra chẩn đoán `.NET` tự ghi nội dung script bằng tên tệp rút gọn (bỏ thư mục con), khiến script dạng `AI/Bot.cs` bị nhân bản/ghi đè ra `Scripts/Bot.cs`. *Hướng sửa*: Giữ nguyên đường dẫn tương đối đã chuẩn hóa và tách riêng thao tác lưu với thao tác kiểm tra cú pháp.
9. **Truy cập tệp tham chiếu C++ có thể đọc nhầm thư mục ẩn sao lưu**: Tuyến duyệt danh sách bỏ qua thư mục bắt đầu bằng dấu `.`, nhưng tuyến đọc nội dung đơn lẻ chưa chặn truy cập vào thư mục kho lưu trữ ẩn `.cloud_vault`. *Hướng sửa*: Từ chối mọi phân đoạn đường dẫn bắt đầu bằng dấu `.` khi đọc mã nguồn tham chiếu.
10. **Chuyển đổi Blender `.blend` truyền đường dẫn vào chuỗi lệnh Python**: Dù tên tệp đã được lọc ký tự, việc nội suy đường dẫn vào biểu thức Python và thiếu cờ chặn tự chạy script nhúng trong `.blend` tiềm ẩn rủi ro khi người dùng tải tệp ngoài. *Hướng sửa*: Truyền đường dẫn qua biến môi trường và thêm cờ `--disable-autoexec`.

#### Mức trung bình (P1 — Rò rỉ GPU/bộ nhớ, lỗi logic, trải nghiệm kém)
11. **Rò rỉ ngữ cảnh WebGL2 khi thăm dò GPU phần mềm**: Canvas tạm kiểm tra software WebGL không gọi `WEBGL_lose_context.loseContext()`, làm mất dần hạn mức WebGL context của trình duyệt mỗi lần khởi tạo lại Viewport. *Hướng sửa*: Giải phóng ngữ cảnh tạm ngay sau khi đọc tên GPU.
12. **Không dừng vòng lặp khi mất WebGL context**: Khi `webglcontextlost` xảy ra, Viewport hiển thị thông báo nhưng chưa hủy lịch render, vòng lặp bay camera và âm thanh đang phát. *Hướng sửa*: Dừng mọi bộ hẹn giờ/vòng lặp/âm thanh ngay khi mất context và chỉ khởi động lại khi `webglcontextrestored`.
13. **Giải phóng chưa đủ các pass hậu kỳ & gọi `dispose` PMREM hai lần**: Khi hủy Render Pipeline, các pass con (SSAO, Bloom, ColorGrading, SMAA, FXAA, Output, RenderPass) chưa được gọi `dispose()` tường minh; đồng thời PMREM bị gọi giải phóng hai lần trong chu trình dọn dẹp Viewport. *Hướng sửa*: Dọn toàn bộ pass con và bỏ lời gọi trùng lặp.
14. **Tranh chấp bất đồng bộ khi dựng pipeline WebGPU & thiếu xử lý `device.lost`**: Nếu người dùng đóng Viewport trong lúc module WebGPU đang nạp bất đồng bộ, pipeline tạo ra sẽ bị rò rỉ; đồng thời chưa lắng nghe `device.lost` để khôi phục mượt. *Hướng sửa*: Kiểm tra cờ `disposed` sau mỗi bước `await` và gắn cơ chế fallback/khôi phục khi mất thiết bị.
15. **Lỗi lưới 4 khung nhìn (`QuadSplit`) bị hở 1 pixel & kẹt `scissorTest`**: Khi chiều rộng/cao canvas là số lẻ, phép chia làm tròn để lại viền 1px chưa vẽ; nếu quá trình render ném lỗi, `setScissorTest(true)` không được tắt lại. *Hướng sửa*: Bọc bằng `try/finally` và tính phần bù cho hàng/cột còn lại.
16. **Promise kiểm tra C# trong Worker có thể treo vĩnh viễn**: Sandbox kiểm tra cú pháp không đặt thời gian chờ (timeout) và chưa bắt sự kiện `onerror` của Worker. *Hướng sửa*: Thêm timeout rõ ràng và xử lý lỗi Worker để luôn trả kết quả.
17. **Đổi tên/di chuyển asset chưa cập nhật vật liệu & dễ ghi đè ngầm**: Thao tác rename/move chưa chặn trường hợp đích đã tồn tại (ghi đè âm thầm), chưa tạm tắt watcher (gây sự kiện trùng), chưa cập nhật đường dẫn texture bên trong `.orvexmat`, và chưa thông báo qua LiveSync. *Hướng sửa*: Kiểm tra xung đột đích (`409`), chặn watcher tạm thời, quét cả `.orvexmat` và phát sự kiện đồng bộ.
18. **Quét phụ thuộc bỏ sót script nằm trong thư mục con**: Biểu đồ phụ thuộc chỉ đọc 1 cấp trong `Assets/Scripts` thay vì duyệt đệ quy, khiến script trong thư mục con bị sót. *Hướng sửa*: Dùng bộ thu thập tệp đệ quy sẵn có.
19. **Đọc JSON chưa bắt lỗi ở một số tuyến lưu trữ/replay/vault**: Nếu tệp snapshot, save game hoặc replay bị hỏng định dạng, server trả lỗi `500` thô thay vì thông báo JSON không hợp lệ. *Hướng sửa*: Bọc `JSON.parse` an toàn và trả mã lỗi `422`/`500` có thông điệp rõ ràng.
20. **LiveSync client mất thay đổi khi rớt mạng & không đồng bộ lại khi nối lại**: Bản vá chờ gửi bị bỏ qua khi WebSocket chưa mở, kết nối lại dùng chu kỳ cố định 3.5 giây, chưa tự gọi `requestFullSync()` sau khi nối lại, và không reset `revision` khi chuyển sang scene khác. *Hướng sửa*: Giữ hàng đợi thay đổi chờ gửi, dùng exponential backoff có jitter, tự đồng bộ lại sau reconnect và đặt lại revision theo scene.

#### Mức hoàn thiện (P2 — Nhất quán, hiệu năng, giao diện & AI)
21. **Làm mờ nền (`backdrop-blur`) đè lên WebGL canvas ở Runtime Dev Console**: Gây chậm khung hình trên software WebGL và không đồng nhất với HUD overlay. *Hướng sửa*: Chuyển sang bề mặt tối bán trong suốt đặc không blur.
22. **Hiển thị số liệu telemetry giả mặc định (`60 FPS / 16.6ms`) khi chưa có dữ liệu thật**: Hai bảng Workbench truyền giá trị cứng khi Viewport chưa gửi telemetry. *Hướng sửa*: Hiển thị trạng thái đang đo (`—`) cho tới khi nhận mẫu thật.
23. **Tiêu đề/mô tả HTML lệch với metadata & sai lệch kích thước KTX2 khi upload**: Thẻ `<title>` và mô tả trang chưa khớp hoàn toàn với metadata dự án; khi tạo sidecar KTX2 dự phòng lúc upload, kích thước bị gán cứng `256×256` thay vì đọc từ ảnh gốc; lưu scene chưa dùng ghi nguyên tử (temp + rename). *Hướng sửa*: Đồng bộ metadata, đọc kích thước thật, và áp dụng ghi nguyên tử + tạm tắt watcher.
24. **Nâng cấp tích hợp AI Gemini lên chuẩn Interactions API & phản hồi lỗi minh bạch**: Các tuyến AI hiện tạo mới client `GoogleGenAI` mỗi request, thiếu trường `params`/`payload` trong schema phản hồi JSON của một số chế độ, và âm thầm trả dữ liệu giả lập khi cuộc gọi AI gặp lỗi. *Hướng sửa*: Dùng chung một client Gemini trên server, chuyển sang `ai.interactions.create` với mô hình `gemini-4-hydrogen` và `response_format` JSON schema đầy đủ, đồng thời trả thông báo lỗi rõ ràng về giao diện khi chưa cấu hình khóa hoặc gặp sự cố (thay vì che giấu bằng kết quả giả). Ngoài ra, cập nhật tài liệu kiến trúc cho khớp tên sự kiện khóa (`entity:lock` / `entity:unlock`) và dọn file schema sinh tự động đang không được import.

---

## 2. Trải Nghiệm Người Dùng & Thiết Kế Giao Diện

### Các luồng người dùng chính
1. **Khởi chạy & Mở dự án**: Mở Project Hub → chọn dự án gần đây, xem/khôi phục bản sao lưu 1 chạm, hoặc tạo dự án mới theo template (`3DCore` / `3DHDR`) → vào Editor tức thì nhờ tải lười các bảng nâng cao.
2. **Dựng màn & Chỉnh sửa**: Viewport 3D chiếm trọn tâm nhìn, không bị che bởi thẻ nổi; chọn 1 hoặc nhiều entity → chỉnh đồng loạt trong Inspector (có trạng thái trộn `—`) → dùng công cụ căn lề, rải mảng, pivot, hoặc kéo prefab từ Quick Palette bám trực tiếp pháp tuyến bề mặt → bật Solo Mode khi cần tập trung.
3. **Mở công cụ nâng cao qua Unified Studio Hub**: Nhấn `Ctrl+Shift+U` hoặc 1 nút **Studio Hub** duy nhất trên thanh công cụ (thay cho 3 nút `Pro` / `30+` / `50+`) → gõ tìm nhanh công cụ (ví dụ: *“LUT”*, *“VFX”*, *“Data Table”*, *“Voronoi”*) hoặc chọn theo 5 nhóm quy trình → ghim công cụ hay dùng lên thanh truy cập nhanh.
4. **Đạo diễn & Kiểm thử Play Mode**: Chỉnh Virtual Camera blending, cắt cảnh Timeline Sequencer, đặt bảng dữ liệu cân bằng → nhấn **Play** → kiểm tra hiệu năng bằng flamegraph/profiler thật, bước từng khung vật lý (`+1 Tick`), hoặc xem số liệu va chạm và lỗi script mà không lo sập toàn bộ Editor.
5. **Quản lý Asset & Xuất bản**: Đổi tên asset tự cập nhật cả `.orvexmat`/prefab/scene → xóa asset có hộp thoại kiểm tra tham chiếu → mở Export để xem biểu đồ dung lượng theo nhóm, chọn hồ sơ build (Debug/Release/Mobile-Lite) và đóng gói.

### Nhận diện hình ảnh & Chủ đề (Studio Dark)
- **Định hướng thẩm mỹ**: Studio 3D chuyên nghiệp, chính xác, độ tương phản dịu mắt (tập trung tối đa vào màu sắc và ánh sáng của cảnh 3D bên trong Viewport), loại bỏ cảm giác rối mắt do chồng nhiều thẻ bo tròn hay biểu tượng lấp lánh trang trí.
- **Bảng màu 60-30-10 & Token Tailwind**:
  - **60% Nền trung tính chủ đạo**: `--background: #09090b` (obsidian trung tính lạnh, độ bão hòa < 5%).
  - **30% Bề mặt cấu trúc**: `--card: #141418`, `--secondary: #1e1e24`, `--muted: #27272a`, `--border: rgba(255, 255, 255, 0.08)` (chênh lệch độ sáng nền–bảng ≤ 12%, phân tách bằng viền mảnh `1px` thay vì đổ bóng chồng chéo).
  - **10% Màu nhấn có chủ đích**: `--primary: #3b82f6` (hành động chính, tab đang mở, focus ring), `--accent: #06b6d4` (chọn lựa & tương tác 3D), kèm màu ngữ nghĩa luôn đi kèm nhãn chữ/biểu tượng: xanh lá `#16a34a` (ổn định), hổ phách `#d97706` (cảnh báo), đỏ thẫm `#dc2626` (lỗi).
- **Chế độ Sáng/Tối**: Giữ Dark Mode làm mặc định của studio 3D; mọi cặp màu chữ/nền đều tuân thủ tương phản WCAG AA (≥ 4.5:1) và không dùng hack đảo màu `!important`.
- **Kiểu chữ & Phân cấp (Quy tắc 2+1)**:
  - *Giao diện & Tiêu đề*: **Plus Jakarta Sans** (trọng lượng 400 & 600/700, `text-wrap: balance` cho tiêu đề, giữ nguyên font hiện hành có hỗ trợ tiếng Việt tốt).
  - *Số liệu, Tọa độ, Mã C#*: **JetBrains Mono** kèm `font-variant-numeric: tabular-nums` bắt buộc trên mọi ô tọa độ, FPS, dung lượng, khung hình và bảng dữ liệu để số không bị nhảy ngang khi thay đổi.
  - *Tỉ lệ chữ*: Tiêu đề panel `13px–14px`, nhãn điều khiển `11.5px–12px`, metadata phụ `11px` — giữ nhãn một dòng (`whitespace-nowrap shrink-0`) kèm `truncate` khi thu hẹp.
- **Kỷ luật bố cục & Chống rối UI**:
  - **Gom gọn thanh công cụ**: Thay 3 nút `Pro`, `30+`, `50+` (cùng icon `Sparkles`) bằng **1 nút `Studio Hub`** gọn gàng.
  - **Không dùng pill bọc metadata tĩnh**: Số lượng entity, loại asset, dung lượng, trạng thái hiển thị bằng chữ gọn phân cách bằng `·` hoặc `/`; chỉ giữ kiểu tab/segmented button cho điều khiển lọc có thể bấm.
  - **Không làm mờ nền (`backdrop-blur`) trên WebGL**: Dùng nền tối đặc/bán trong suốt (`rgba(20, 20, 24, 0.94)`) để đảm bảo tốc độ mượt trên mọi máy.
  - **Không chấm tròn nhấp nháy trang trí** và **không viền trái dày `border-l-4`**; chỉ dùng chấm tĩnh/biểu tượng có nhãn chữ cho trạng thái kết nối WebSocket thật.
  - **Viewport không bị che chắn**: Khung dock dưới có thể thu gọn nhanh (hoặc bật Zen Mode ẩn toàn bộ thanh bên), chiều cao thanh dính trên mobile luôn ≤ 15% màn hình.

### Phản hồi tương tác & Chuyển động
- Mọi thao tác hover, chuyển tab, mở drawer/modal phản hồi trong **120–180ms** với đường cong `cubic-bezier(0.16, 1, 0.3, 1)`, chỉ tạo hoạt ảnh trên `transform` và `opacity` (tôn trọng tuyệt đối `prefers-reduced-motion`).
- Mọi khung tải dữ liệu (Asset, Backup, AI, Export) đều có đủ 4 trạng thái: **Có dữ liệu**, **Trống** (kèm hướng dẫn + nút hành động chính), **Đang tải** (skeleton khớp chiều cao), và **Lỗi** (kèm nút thử lại).

---

## 3. Danh Sách 50 Tính Năng Nâng Cấp Mới (Chưa Trùng Lặp)

Toàn bộ 50 tính năng dưới đây đều được rà soát **chưa tồn tại** trong các gói nâng cấp trước đó của ORVEX, chia đều 5 nhóm và gắn mốc triển khai (**Đ1** = Đợt 1, **Đ2** = Đợt 2, **Đ3** = Đợt 3).

### Nhóm A — Đồ họa, Ánh sáng & Vật liệu Thực chiến (1–10)
| # | Tính năng | Giá trị & Cách hoạt động | Đợt |
| :-: | :--- | :--- | :-: |
| 01 | **Nạp 3D LUT (`.cube`) & Biểu đồ màu (Scopes)** | Nạp file LUT chuẩn điện ảnh (16³/32³) và xem Histogram / Waveform / Vectorscope trực tiếp khi chỉnh hậu kỳ. | Đ2 |
| 02 | **Đèn diện tích vật lý (Rect / Disk / Tube Area Lights)** | Ánh sáng mềm dạng hộp đèn tạo phản xạ kéo dài tự nhiên trên kim loại và kính (tự tắt trên software WebGL). | Đ2 |
| 03 | **Light Cookies / Gobos & Hồ sơ đèn IES** | Chiếu hoa văn bóng râm (lá cây, khung cửa, đèn sân khấu) và nạp dữ liệu phân bố cường độ sáng `.ies` cho Spot/Point Light. | Đ3 |
| 04 | **Máy ảnh vật lý (ISO / f-stop / Shutter) & Lens Dirt** | Tính phơi sáng chuẩn EV100 theo thông số máy ảnh thật, kèm mặt nạ bụi ống kính bám theo vùng bloom sáng. | Đ2 |
| 05 | **Gương phẳng & Cổng không gian (Portal Rendering)** | Render góc nhìn thực sang khu vực khác qua bề mặt phẳng với mặt phẳng cắt nghiêng (oblique near-plane clipping). | Đ3 |
| 06 | **Hoạt ảnh Flipbook / Sprite-Sheet Sub-UV** | Chạy chuỗi khung hình (lửa, khói, sét, màn hình LED) có hòa trộn mượt giữa 2 frame kề nhau trên vật liệu và hạt. | Đ2 |
| 07 | **Kiểm toán & Loại bỏ Shader Variant thừa** | Phân tích tổ hợp từ khóa shader đang dùng và cắt bỏ biến thể không dùng trước khi export để giảm giật biên dịch lần đầu. | Đ3 |
| 08 | **Chế độ tô bóng MatCap & Zebra Curvature** | Xem nhanh hình khối bằng ảnh MatCap tùy chọn và vạch ngựa vằn Zebra Stripe để kiểm tra độ mượt bề mặt phản chiếu. | Đ1 |
| 09 | **GPU Ribbon / Trail Renderer** | Dải vệt chuyển động mượt (vệt kiếm, đuôi tên lửa, vệt cánh) với đường cong thu nhỏ độ rộng, giãn UV và mờ dần alpha. | Đ2 |
| 10 | **Viền vật thể theo độ sâu & Bộ shader Toon/Hatching** | Viền anime/stylized (Inverted-Hull / Sobel depth-normal) kết hợp tô màu phân bậc ramp và nét gạch bóng chéo. | Đ2 |

### Nhóm B — Editor UX, Dựng Màn & Năng Suất Nhóm (11–20)
| # | Tính năng | Giá trị & Cách hoạt động | Đợt |
| :-: | :--- | :--- | :-: |
| 11 | **Unified Studio Hub (Hợp nhất 4 Workbench)** | Gom toàn bộ công cụ nâng cao vào 1 không gian phân nhóm theo quy trình, có tìm kiếm tức thì, ghim yêu thích và tải lười. | Đ1 |
| 12 | **Chỉnh sửa hàng loạt Multi-Select Inspector** | Chọn nhiều entity cùng lúc, chỉnh đồng loạt thuộc tính chung với ký hiệu trộn `—` khi giá trị khác nhau và undo gộp 1 bước. | Đ1 |
| 13 | **Selection Sets, 32 Layer & Chế độ Solo/Khóa** | Lưu nhóm chọn nhanh (`Ctrl+1..9`), bật/tắt/khóa chọn theo 32 layer và ẩn tạm mọi thứ khác (Solo) để tập trung sửa 1 cụm. | Đ1 |
| 14 | **Công cụ Căn lề, Giãn đều & Nhân bản Mảng/Vòng tròn** | Căn trái/giữa/phải/đáy, chia đều khoảng cách, nhân bản theo lưới, vòng tròn hoặc bám dọc đường cong có biến thiên ngẫu nhiên. | Đ1 |
| 15 | **Chuyển tâm Pivot linh hoạt & 3D Cursor** | Đổi tâm xoay/scale giữa Pivot gốc, Center, Bottom-Center (chạm đáy), 3D Cursor hoặc Active Element mà không sửa lưới gốc. | Đ1 |
| 16 | **Ghim ghi chú 3D & Luồng trao đổi (Annotation Pins)** | Gắn ghim góp ý/lỗi ngay trên tọa độ 3D kèm ảnh chụp góc nhìn, trạng thái Mở/Đã xử lý, đồng bộ trực tiếp qua LiveSync. | Đ2 |
| 17 | **Khay Prefab Yêu thích (Drag-to-Snap)** | Thanh khay nổi gọn lưu prefab/vật liệu hay dùng, kéo thả thẳng vào viewport tự xoay bám pháp tuyến và bám đáy. | Đ1 |
| 18 | **Bố cục Workspace & Lưu kích thước khung kéo giãn** | Chuyển nhanh preset bố cục (Mặc định, Dựng màn, Hoạt ảnh, Code, Zen Mode) và tự lưu kích thước từng panel theo dự án. | Đ2 |
| 19 | **Thanh tìm kiếm truy vấn nâng cao trong Hierarchy** | Lọc theo cú pháp (`c:RigidBody`, `t:Enemy`, `missing:texture`, `tris>5000`) thay vì chỉ khớp tên văn bản. | Đ1 |
| 20 | **Tùy chỉnh phím tắt Editor & Bảng tra cứu theo ngữ cảnh** | Đổi phím tắt cho chính thao tác Editor (kèm phát hiện xung đột) và mở nhanh bảng phím tắt chia theo Viewport/Timeline/Graph. | Đ2 |

### Nhóm C — Vật lý, Hoạt ảnh, Camera & Thế giới 3D (21–30)
| # | Tính năng | Giá trị & Cách hoạt động | Đợt |
| :-: | :--- | :--- | :-: |
| 21 | **Quản lý Virtual Camera & Chuyển cảnh mượt (Blending)** | Đặt nhiều camera ảo (FreeLook, Dolly, Lock-On, Fixed) theo độ ưu tiên và pha chuyển mượt theo đường cong ease khi gameplay đổi trạng thái. | Đ2 |
| 22 | **Chống che khuất Camera & Vùng giới hạn (Confiner)** | Tự kéo camera góc nhìn thứ ba lại gần khi bị tường che và giữ camera luôn nằm trong khối ranh giới 3D định sẵn. | Đ2 |
| 23 | **Timeline Sequencer (Đạo diễn cắt cảnh đa rãnh)** | Đồng bộ nhiều rãnh: chuyển camera, chạy hoạt ảnh, phát thoại/SFX, bật tắt entity, bắn tín hiệu sự kiện và fade màn hình. | Đ3 |
| 24 | **Animation Event Markers & Root Motion** | Gắn mốc sự kiện ngay trên khung hình (tiếng bước chân, bật hitbox, spawn hạt) và trích xuất Root Motion đẩy collider khớp chân. | Đ2 |
| 25 | **Bake Vertex-Animation Texture (VAT)** | Xuất chuyển động lặp (cờ, cỏ, đám đông, phá hủy) thành texture nhẹ để GPU phát lại cho hàng nghìn InstancedMesh. | Đ3 |
| 26 | **Phá hủy Voronoi Fracture & Hồ mảnh vỡ** | Chia lưới 3D thành mảnh vỡ Voronoi theo ngưỡng lực tác động và tái sử dụng mảnh vỡ qua object pool để giữ ổn định FPS. | Đ3 |
| 27 | **Điểm nổi đa thân (Pontoon) & Sóng rẽ nước tương tác** | Gắn nhiều điểm nổi cho tàu thuyền/vật thể phức tạp và tạo gợn sóng lan tỏa quanh vật thể đang di chuyển trên mặt nước. | Đ3 |
| 28 | **Đường cong Spline tốc độ đều (Arc-Length Follower)** | Bảng phân bố độ dài cung giúp tàu, bệ di chuyển, NPC tuần tra và drone bay mượt không bị nhanh/chậm theo mật độ điểm điều khiển. | Đ2 |
| 29 | **Gỡ lỗi va chạm vật lý & Bước từng khung (`+1 Tick`)** | Chạy chậm (`0.1x–2x`), bấm bước từng tick vật lý cố định và xem nhật ký va chạm (cặp vật thể, lực xung kích, điểm chạm). | Đ1 |
| 30 | **Trình sinh Tòa nhà & Mặt tiền mô-đun theo quy tắc** | Tạo nhanh nhà cao tầng, tường thành, dãy phố từ diện tích lô đất + số tầng + luật ghép tầng trệt/thân/mái kín kẽ. | Đ3 |

### Nhóm D — Gameplay, AI, Giao diện Game & Âm thanh (31–40)
| # | Tính năng | Giá trị & Cách hoạt động | Đợt |
| :-: | :--- | :--- | :-: |
| 31 | **Trình soạn thảo Data Table (Nhập/Xuất CSV & JSON)** | Bảng dữ liệu cân bằng game (vũ khí, quái, vật phẩm, cấp độ) có kiểm tra kiểu để designer chỉnh trực tiếp mà không sửa code. | Đ1 |
| 32 | **Hệ thống Thành tựu & Thống kê người chơi** | Theo dõi chỉ số tích lũy, tự động mở khóa thành tựu theo điều kiện, hiển thị popup thông báo và lưu kèm file save. | Đ3 |
| 33 | **Widget Minimap, Thanh la bàn & Fog of War** | Bản đồ nhỏ xoay theo hướng nhìn, biểu tượng mục tiêu/NPC, la bàn phía trên và lớp sương mù tự mở khi di chuyển. | Đ2 |
| 34 | **Thanh máu 3D, Số sát thương nảy & Mũi tên ngoài màn hình** | Hiển thị thanh máu, số damage (thường/chí mạng/hồi máu) bằng object pool và mũi tên viền màn hình chỉ mục tiêu khuất tầm nhìn. | Đ2 |
| 35 | **Hỗ trợ tay cầm Gamepad & Nút cảm ứng ảo Mobile** | Đọc tay cầm (deadzone, đường cong nhạy, rung haptic) và tự hiện joystick + nút hành động ảo khi chơi trên điện thoại/tablet. | Đ2 |
| 36 | **Bộ mẫu UI Title / Pause / Options / Save Thumbnail** | Màn hình menu chính, tạm dừng, chọn ô lưu kèm ảnh chụp nhỏ và bảng cài đặt đồ họa/âm thanh nối sẵn vào engine. | Đ2 |
| 37 | **Trình quản lý Object Pooling (Zero-GC Spawner)** | Tái sử dụng đạn, quái, hiệu ứng nổ và vật phẩm rơi với warm-up trước, giới hạn tối đa và thu hồi vật thể cũ nhất. | Đ1 |
| 38 | **Bộ điều phối độ khó & Sinh đợt quái (Wave Director)** | Tự sinh đợt thử thách theo ngân sách điểm, nhịp nghỉ và vị trí an toàn ngoài tầm nhìn camera. | Đ3 |
| 39 | **Audio Zone Snapshots & Sidechain Ducking** | Chuyển mượt cấu hình mixer khi đi vào vùng 3D (dưới nước, hang động) và tự hạ nhỏ nhạc nền khi có thoại/tiếng nổ. | Đ3 |
| 40 | **Audio Cue Randomizer (Biến thể không lặp)** | Gom nhiều tệp âm thanh vào 1 Cue với xáo trộn không lặp liền kề, biến thiên nhẹ cao độ/âm lượng, cooldown và giới hạn kênh. | Đ2 |

### Nhóm E — Pipeline, Asset, Kiến trúc, C# & Xuất bản (41–50)
| # | Tính năng | Giá trị & Cách hoạt động | Đợt |
| :-: | :--- | :--- | :-: |
| 41 | **CRUD xóa Asset/Scene/Prefab/Snapshot có bảo vệ tham chiếu** | Bổ sung xóa an toàn trên server kèm hộp thoại cảnh báo những scene/prefab/material nào đang dùng để tránh đứt liên kết. | Đ1 |
| 42 | **Trình gộp kênh Texture (ORM) & Đóng gói Atlas** | Gộp 3 ảnh AO/Roughness/Metallic vào 1 texture duy nhất và đóng gói sprite-sheet kèm JSON tọa độ UV ngay trong trình duyệt. | Đ2 |
| 43 | **Nâng cấp Debugger C# (Watch, Call Stack, Conditional Breakpoint)** | Theo dõi biểu thức trực tiếp, xem ngăn xếp gọi hàm, đặt điểm dừng có điều kiện và nhảy nhanh tới dòng lỗi. | Đ2 |
| 44 | **Thư viện mẫu C# thực chiến & Sinh khung mã (Scaffolding)** | Sinh nhanh script mẫu sẵn dùng (FPS/TPS, Patrol AI, Moving Platform, Pickup, Door, Camera Shake), Interface và Enum. | Đ1 |
| 45 | **Nạp đa scene song song (Additive) & Chuyển cảnh mượt** | Nạp/gỡ đồng thời nhiều scene phụ (UI, Lighting, Level Chunk) trong Play Mode kèm hiệu ứng Fade/Wipe và màn hình tải. | Đ3 |
| 46 | **Phân tích dung lượng Build & Gợi ý nén Asset** | Biểu đồ tỷ trọng dung lượng (Model, Texture, Audio, Script, Runtime) ngay trong Export và cảnh báo asset quá khổ cho web/mobile. | Đ1 |
| 47 | **Quản lý Hồ sơ Build (Debug / Staging / Release / Mobile-Lite)** | Lưu cấu hình xuất bản riêng (cờ tối ưu, kích thước texture tối đa, danh sách scene) và kiểm tra sức khỏe dự án trước khi đóng gói. | Đ3 |
| 48 | **Trình duyệt Backup, So sánh & Khôi phục 1 chạm** | Xem danh sách bản sao lưu trong Project Hub (thời gian, dung lượng, số scene), so sánh nhanh và khôi phục ngay. | Đ1 |
| 49 | **Nâng cấp AI Copilot (Streaming, Đa lượt & Ảnh tham khảo)** | Chuyển sang chuẩn `ai.interactions.create` (`gemini-4-hydrogen`), phát phản hồi streaming, giữ ngữ cảnh nhiều lượt an toàn trên server và hỗ trợ gửi ảnh chụp viewport để AI góp ý ánh sáng/bố cục. | Đ2 |
| 50 | **Tách mô-đun gọn, Tải lười Panel & Bộ kiểm thử E2E tự động** | Chia nhỏ các tệp quá lớn theo miền chức năng, tải lười các trình soạn thảo nặng bằng `React.lazy` để tăng tốc khởi động, kèm bộ kiểm thử smoke tự động cho luồng chính. | Đ1 |

---

## 4. Quyết Định Sản Phẩm & Đánh Đổi Chính

- **Quyết định 1 — Hợp nhất 4 Workbench thay vì thêm Workbench thứ 5**
  - *Cách chọn*: Gộp toàn bộ vào **Unified Studio Hub** phân theo 5 lĩnh vực, hỗ trợ tìm kiếm tức thì và ghim công cụ, vẫn giữ tương thích mọi đường dẫn mở tab cũ qua ánh xạ chuyển hướng.
  - *Lý do*: Giảm 75% độ rối trên thanh công cụ và đáy dock, người dùng mới tìm được công cụ trong 1–2 giây thay vì phải nhớ tính năng nằm ở gói *Pro*, *30+* hay *50+*.
  - *Phương án đã loại*: Thêm nút `50+ v2` (sẽ làm phình thanh công cụ và tiếp tục lặp giao diện).

- **Quyết định 2 — Sửa trọn bộ 24 lỗi trước khi bổ sung tính năng lớn (Chiến lược 3 đợt)**
  - *Cách chọn*: Đợt 1 giải quyết dứt điểm 24 lỗi + Unified Studio Hub + 16 tính năng nền tảng có tính ứng dụng ngay (như Multi-Select Inspector, Selection Sets/Solo, CRUD xóa có kiểm tra tham chiếu, Data Table, Object Pooling, Backup Restore, Tải lười). Đợt 2 & 3 mở rộng các hệ thống chuyên sâu (LUT/Scopes, Virtual Camera, Timeline Sequencer, Portal, Voronoi).
  - *Lý do*: Nền móng ổn định giúp mọi tính năng sau không chồng lỗi lên nhau, dễ kiểm chứng và giảm rủi ro hồi quy.
  - *Phương án đã loại*: Cố nhồi cả 50 tính năng cùng lúc trong một lượt chỉnh sửa (dễ phát sinh lỗi dây chuyền và làm tính năng bị nông/chưa gắn thật vào runtime).

- **Quyết định 3 — Duy trì lưu trữ tệp dự án cục bộ qua Express Server thay vì chuyển sang CSDL đám mây**
  - *Cách chọn*: Giữ định dạng thư mục dự án `.orvexproj` / `.orvexscene` / `.orvexprefab` / `.cs` trên máy chủ, nhưng bổ sung ghi nguyên tử, khóa kiểm tra tham chiếu và quản lý watcher theo dự án.
  - *Lý do*: Khớp trực tiếp với quy trình xuất build, quản lý mã nguồn C++20/.NET và mở lại dự án ngoại tuyến; không buộc người dùng phải đăng nhập hay di chuyển dữ liệu cũ.

- **Quyết định 4 — Giữ `gemini-4-hydrogen` cho AI Copilot**
  - *Cách chọn*: Chuẩn hóa toàn bộ tuyến AI lên một client dùng chung trên server gọi `ai.interactions.create` với `gemini-4-hydrogen`, trả JSON có cấu trúc và phản hồi lỗi minh bạch khi thiếu cấu hình.
  - *Lý do*: Tốc độ nhanh, hỗ trợ streaming và đầu vào đa phương thức (ảnh chụp viewport), tương thích ngay mà không yêu cầu người dùng thiết lập khóa trả phí bắt buộc.

---

## 5. Kiến Trúc Kỹ Thuật & Chiến Lược Dữ Liệu *(Tham chiếu kỹ thuật)*

### Sơ đồ Kiến trúc & Thành phần

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│                          TRÌNH DUYỆT (React 19 SPA)                          │
│                                                                              │
│  ┌────────────────────────────────────────────────────────────────────────┐  │
│  │  Root Error Boundary & Editor Shell (State Store + Command/Undo Stack) │  │
│  │                                                                        │  │
│  │  ┌─────────────────────── Top Toolbar (1 nút Hub) ──────────────────┐  │  │
│  │  └──────────────────────────────────────────────────────────────────┘  │  │
│  │  ┌─────────────┐  ┌──────────────────────────────┐  ┌───────────────┐  │  │
│  │  │ Hierarchy   │  │  Viewport 3D (ErrorBoundary) │  │ Inspector     │  │  │
│  │  │ + Query Bar │  │  • WebGPU / WebGL2 / CPU     │  │ • Multi-Select│  │  │
│  │  │ + Layers    │  │  • Gizmo / Pivot / Solo      │  │ • Mixed Value │  │  │
│  │  │ + Solo/Lock │  │  • MatCap / Zebra / VCam     │  │ • Component   │  │  │
│  │  └─────────────┘  │  • Prefab Drag-to-Snap       │  └───────────────┘  │  │
│  │                   └──────────────┬───────────────┘                     │  │
│  │  ┌───────────────────────────────┴──────────────────────────────────┐  │  │
│  │  │ Bottom Dock (Lazy-Loaded via React.lazy + Suspense)              │  │  │
│  │  │ Assets | Console | C# IDE | Timeline | Shader | Unified Hub (5)  │  │  │
│  │  └──────────────────────────────────────────────────────────────────┘  │  │
│  └──────────────────────────────────┬─────────────────────────────────────┘  │
└─────────────────────────────────────┼────────────────────────────────────────┘
                   REST / SSE         │        WebSocket (Phòng riêng biệt)
              ┌───────────────────────┴───────────────────────┐
              ▼                                               ▼
┌─────────────────────────────────────┐ ┌──────────────────────────────────────┐
│    Express API Server (Port 3000)   │ │    Real-Time WebSocket Gateways      │
│  • Project Hub & Backup Manager     │ │  • LiveSync (/ws/sync)               │
│  • Scene / Prefab / Asset CRUD      │ │    - Room key: (project, scene)      │
│    (Atomic write + Ref guard)       │ │    - Server-assigned clientId        │
│  • Asset Pipeline (Rename/ORM/LOD)  │ │    - Full lock guard (delta+patch)   │
│  • Export & Build Size Analyzer     │ │  • Netcode (/ws/netcode, 20Hz)       │
│  • Shared Gemini Client             │ │    - Unique peerId & session guard   │
│    (ai.interactions.create)         │ │    - Authoritative room snapshots    │
│  • Ref-Counted File Watchers        │ └──────────────────────────────────────┘
└──────────────────┬──────────────────┘
                   ▼
┌──────────────────────────────────────────────────────────────────────────────┐
│           Kho Dự Án & Sao Lưu (.orvexproj, Scenes, Assets, Backups)          │
└──────────────────────────────────────────────────────────────────────────────┘
```

### Mô hình Dữ liệu & Trạng thái chính
- **Room Sync State**: Mỗi phòng đồng bộ trên server được định danh bởi `(projectRoot, sceneName)` chứa `peers`, `entityLocks`, `revision` và `latestSnapshot` riêng biệt.
- **Editor Selection & Organization State**: Mở rộng trạng thái chọn trong Editor gồm `selectedIds[]`, `selectionSets` (1–9), `layers` (32 lớp với cờ hiển thị/khóa/raycast), `isolatedIds` (chế độ Solo), `pivotMode` (`pivot | center | bottom | cursor | active`), và `pinnedHubTools[]`.
- **Data Table & Object Pool Assets**: Lưu dưới dạng tệp JSON có cấu trúc bên trong dự án (định nghĩa cột, kiểu dữ liệu, dòng giá trị cho Data Table; khóa prefab, kích thước khởi tạo trước và giới hạn cho Object Pool).
- **Build Profile & Backup Entry**: Hồ sơ xuất bản lưu trong cấu hình dự án; bản sao lưu liệt kê theo thư mục Backup với siêu dữ liệu thời gian, dung lượng và số scene để khôi phục nguyên tử.
- **Virtual Camera / Sequencer / Annotation (Đợt 2–3)**: Lưu trực tiếp dưới dạng thành phần tùy chọn trong tài liệu scene v4 (tương thích ngược hoàn toàn với các tệp scene cũ).

### Ánh xạ Tương tác & Luồng Trạng thái
- **Multi-Select Inspector**: Khi `selectedIds.length > 1`, bộ tổng hợp so sánh giá trị từng trường — nếu giống nhau hiển thị giá trị thật, nếu khác nhau hiển thị `—`; khi người dùng nhập mới, phát 1 lệnh duy nhất vào Undo Stack áp dụng cho toàn bộ entity đã chọn và gửi bản vá tới LiveSync.
- **Unified Studio Hub**: Nhận từ khóa tìm kiếm, nhóm đang chọn và danh sách công cụ ghim; lọc phía client tức thì (<16ms); khi chọn một công cụ, nạp lười mô-đun tương ứng trong khung `Suspense` kèm `ErrorBoundary` cục bộ.
- **Xóa Asset/Scene/Prefab an toàn**: Client gọi kiểm tra tham chiếu trước → nếu có phụ thuộc, mở hộp thoại liệt kê chi tiết các đối tượng đang dùng → người dùng xác nhận mới thực thi xóa trên server, tạm tắt watcher, xóa sidecar (`.meta`, `.lod*`, `.ktx2`) và phát sự kiện cập nhật danh sách.
- **Vòng đời LiveSync Client**: Khi mất kết nối, giữ lại bản vá mới nhất chưa gửi trong bộ đệm; tự nối lại theo backoff lũy thừa (`1s → 2s → 4s → ... → tối đa 20s` kèm jitter); ngay khi mở lại kết nối, gửi định danh phòng, đặt lại revision và yêu cầu đồng bộ đầy đủ (`sync:requestFull`).
- **Tích hợp AI Copilot & Lỗi**: Client gửi yêu cầu (kèm ngữ cảnh hoặc ảnh chụp viewport ở Đợt 2) tới tuyến API trên server → server gọi `ai.interactions.create` (`gemini-4-hydrogen`, `store: false` cho lượt đơn) → truyền kết quả streaming/JSON về UI; nếu thiếu khóa hoặc gặp lỗi từ dịch vụ, trả mã lỗi rõ ràng để UI hiển thị thông báo hướng dẫn kiểm tra khóa API trong **Settings > Secrets** (không che giấu bằng dữ liệu giả).

### Các lớp Bảo vệ & An toàn tích hợp sẵn
- Mọi khóa API và bí mật (`GEMINI_API_KEY`) chỉ nằm trên server, không xuất hiện ở trình duyệt hay giao diện nhập khóa.
- Mọi thao tác đọc/ghi/xóa/tải tệp và chuyển đổi tài nguyên đều chuẩn hóa tên tệp (cấm `.` / `..` và thư mục ẩn khi duyệt mã nguồn), khóa chặt trong thư mục dự án đích và ghi nguyên tử để tránh hỏng tệp khi mất điện/ngắt kết nối.
- Mọi kết nối WebSocket dùng mã phiên do server cấp cố định, tách phòng độc lập theo dự án/scene, kiểm tra quyền sở hữu khóa entity trên mọi loại gói cập nhật, và chặn trùng phiên multiplayer.

### Lộ trình Triển khai & Kiểm chứng
- **Đợt 1 (Sửa lỗi + Nền tảng + 16 tính năng Đ1)**:
  - Vá toàn bộ 24 lỗi thực tế (P0/P1/P2).
  - Xây dựng **Unified Studio Hub** (#11), tách/tải lười các panel nặng (#50), thêm Error Boundary, xóa dấu vết số liệu giả và `backdrop-blur` đè WebGL.
  - Triển khai các tính năng Đ1 còn lại: #08, #12, #13, #14, #15, #17, #19, #29, #31, #37, #41, #44, #46, #48.
  - *Kiểm chứng*: Chạy `tsc --noEmit`, toàn bộ unit test (cộng thêm test mới cho khóa phòng LiveSync, CRUD xóa an toàn, chuẩn hóa đường dẫn, Data Table, Object Pool, Multi-Select), build sản xuất và kiểm tra thực tế trên trình duyệt.
- **Đợt 2 (Đồ họa, Camera, Gameplay & AI nâng cao — 21 tính năng Đ2)**: Triển khai các mục gắn nhãn Đ2 (#01, #02, #04, #06, #09, #10, #16, #18, #20, #21, #22, #24, #28, #33, #34, #35, #36, #40, #42, #43, #49).
- **Đợt 3 (Chuyên sâu sản xuất — 13 tính năng Đ3)**: Triển khai các mục gắn nhãn Đ3 (#03, #05, #07, #23, #25, #26, #27, #30, #32, #38, #39, #45, #47).
