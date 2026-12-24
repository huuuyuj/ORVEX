# Kế hoạch sửa lỗi & nâng cấp 60 tính năng cho ORVEX — 3D Game Engine & Editor

Kế hoạch này tổng hợp các lỗi thực tế đã kiểm toán trực tiếp trên mã nguồn hiện tại của **Shader Graph**, **Node Graph Canvas**, **Animation Timeline**, **Graph Editor** và **State Machine**, đồng thời đề xuất **60 tính năng nâng cấp mới** (không trùng lặp với bộ công cụ Wave 1 / Horizon 100 đã có) kèm lộ trình triển khai theo từng giai đoạn ưu tiên.

> [!IMPORTANT]
> **Xác nhận mặc định do bạn chưa chọn tùy chọn câu hỏi**
> - **Phạm vi đợt 1 sau khi duyệt**: Sửa triệt để toàn bộ lỗi nghiêm trọng ở Shader Graph, Animation, Graph Canvas trước → tích hợp bộ 60 tính năng vào lộ trình tương tác trong Studio Hub → triển khai thật nhóm tính năng ưu tiên cao nhất về đồ họa, trải nghiệm node graph và animation.
> - **Trọng tâm kỹ thuật**: Độ ổn định WebGL2/Three.js, độ chính xác compile GLSL/WGSL/TSL, thao tác Timeline/Graph mượt 60 FPS không rò rỉ bộ nhớ GPU hay ngập Undo stack.
> - Nếu bạn muốn ưu tiên khác (ví dụ làm trước nhóm Gameplay/AI/Multiplayer hoặc chỉ sửa lỗi), hãy phản hồi trước khi nhấn **Proceed**.

---

## 1. Tổng quan & Kiểm toán lỗi thực tế đã phát hiện

Dù toàn bộ biên dịch TypeScript (`tsc --noEmit`) và 191/191 unit test hiện tại đều pass, kiểm toán mã nguồn trực tiếp phát hiện **16 lỗi chức năng & toán học thực tế** gây sai preview, mất dữ liệu, giật lag WebGL hoặc thao tác lệch tọa độ:

### A. Lỗi Shader Graph & Trình biên dịch (GLSL / WGSL / TSL)
1. **Node `Clamp` bị liệt thanh trượt**: Trình kiểm tra node ghi vào thuộc tính `inMin`/`inMax`, trong khi trình biên dịch lại đọc `minVal`/`maxVal` nên kéo Min/Max không hề tác động vào shader.
2. **Node `Power` bị liệt thanh trượt Exponent**: Inspector ghi `power`, còn bộ biên dịch `evalScalar` đọc `value`, làm hỏng cả preset `PlasmaCore`.
3. **Node `Remap` thiếu điều khiển đầu ra**: Chỉ có `In Min` / `In Max`, không có thanh chỉnh `Out Min` / `Out Max`.
4. **Rò rỉ & hủy WebGL context khi kéo node**: Hiệu ứng dựng preview 3D phụ thuộc trực tiếp vào cả đối tượng `graph` → mỗi lần kéo node 1px là hủy và tạo lại toàn bộ `WebGLRenderer`, `PMREMGenerator` và `RoomEnvironment`, gây nhấp nháy, reset thời gian và nhanh chạm giới hạn WebGL context của trình duyệt.
5. **Cache key WebGL bị trùng (hiển thị shader cũ)**: `customProgramCacheKey` chỉ lấy độ dài chuỗi và 80 ký tự cuối → đổi màu hoặc giá trị float có cùng độ dài chuỗi không làm Three.js biên dịch lại material preview.
6. **Ngập Undo stack khi kéo node**: `onMoveNode` lưu một bản sao lịch sử đầy đủ trên từng pixel `pointermove`, làm tràn giới hạn 80 bước chỉ sau một lần kéo.
7. **Mất ngữ cảnh Sub-Graph & Undo bất ổn**: Đổi entity đang chọn khi đang mở Sub-Graph làm mất dữ liệu đồ thị cha; thao tác Undo/Redo cập nhật state lịch sử bên trong updater của `setGraph` (dễ nhân đôi khi chạy React StrictMode).
8. **Thiếu tính toàn vẹn kết nối & kiểm thử PostProcess**: Kéo dây không kiểm tra vòng lặp/tương thích kiểu cổng trước khi nối; `verifyCompiledShaderOnWebGl` luôn gọi hàm `orvexSurface` kể cả khi ở domain `PostProcess`; `SubGraph` mới chỉ gộp giá trị `pbrPreview` tĩnh thay vì nội suy biểu thức; `Texture2D` bỏ qua đường dẫn ảnh thật; `SurfaceOutput` chưa có cổng `normal` và `alphaClipThreshold` chưa được xuất ra.
9. **Sai lệch sinh mã WGSL & TSL**: Bộ chuyển đổi WGSL truyền sai chữ ký hàm `orvexTriplanar` và sót biến `vWorldPosW`; bộ sinh mã TSL trộn lẫn số thuần JS với node TSL và còn thiếu nhiều loại node (`Texture2D`, `NormalMap`, `NormalBlend`, `CustomFunction`, `SubGraph`).

### B. Lỗi Node Graph Canvas (ảnh hưởng cả Shader Graph, Visual Scripting & State Machine)
10. **Lệch dọc vị trí dây nối (bezier pins)**: Hàm tính tọa độ cổng chưa tính padding trên/dưới (`py-1.5`) và khoảng cách giữa các dòng (`space-y-0.5`), khiến đầu dây trôi lệch khỏi chấm tròn ở các node nhiều cổng (như `SurfaceOutput` có 8 đầu vào).
11. **Lệch tọa độ khi cuộn & phóng to/thu nhỏ**: `clientToWorld` và lớp nền chấm lưới không bù trừ nhất quán với `scrollLeft`/`scrollTop` và `transform: scale(zoom)`; thiếu kéo-thả trực tiếp từ cổng ra tới cổng vào, thiếu xóa từng dây riêng lẻ, zoom bằng con lăn chuột và khung vùng chọn.

### C. Lỗi Animation Timeline, Graph Editor, State Machine & Toán Bezier
12. **Lệch 72px khi kéo keyframe & thanh Loop In/Out**: Độ rộng dùng để quy đổi vị trí chuột lấy cả cột nhãn `72px` bên trái thay vì riêng vùng track, làm keyframe và tay nắm Loop nhảy lệch sang phải so với con trỏ.
13. **Nhãn thời gian thước kẻ (`0s`, `1s`, `2s`...) bị cắt mất**: Dùng định vị âm bên trong khung `overflow-hidden` nên toàn bộ số giây không hiển thị.
14. **Giới hạn cứng 5.0 giây & mất chọn keyframe trong Graph Editor**: `TIMELINE_DURATION` bị khóa cố định 5s khiến clip BVH dài hoặc `Scale Time` vượt 5s bị cắt cụt; `selected.index` theo vị trí mảng bị trỏ sai keyframe ngay khi thêm/sắp xếp keyframe mới; sự kiện lăn chuột ở Graph Editor chặn thao tác cuộn dọc của bảng dưới.
15. **Lỗi State Machine & công cụ Dope Sheet**: Nhấn vào một node trạng thái để xem thuộc tính lại tự ý đổi luôn `currentState`; xóa đầu vào lại xóa **toàn bộ** transition trỏ vào node đó thay vì chọn từng dây; `upsertKeyframeAtPlayhead` làm tròn cứng `toFixed(2)` thay vì snap theo FPS; nút xóa keyframe gần nhất quét cả cửa sổ `±0.08s` nên có thể xóa nhầm nhiều keyframe liền kề; `Auto` tangent vẫn gán nhầm `curveMode: 'Bezier'`.
16. **Lỗi toán học đường cong Bezier & Step**: Đoạn `[a, b]` đang kiểm tra `b.curveMode === 'Step'` thay vì chỉ `a` (tay nắm ra); bộ giải Newton-Raphson khẳng định đơn điệu nhưng thực tế tay nắm vẫn có thể vượt qua nhau (`p1x > p2x`) gây gấp ngược và rung đường cong.

---

## 2. Trải nghiệm người dùng & Ngôn ngữ thiết kế

- **Định hướng thẩm mỹ**: Giữ trọn bản sắc **UE5.5 Obsidian Graphite & Unity 6 Pro** mật độ cao, sắc nét, ít bão hòa (<3%) để không làm lệch màu preview 3D và node swatch.
- **Bảng màu & Token hiện hành**: Nền sâu `--orvex-bg-void` (`#111113`), panel `--orvex-panel` (`#1e1e22`), thanh tiêu đề `--orvex-header` (`#26262b`), viền mảnh `rgba(255,255,255,0.08)`, nhấn xanh `--orvex-accent` (`#0e76d8`), trạng thái Play `--orvex-play` (`#22a559`), cảnh báo `--orvex-warn` (`#e59f1a`), lỗi `--orvex-error` (`#dc4446`), cùng 3 màu trục công nghiệp X/Y/Z.
- **Typography**: `Plus Jakarta Sans` cho nhãn/UI biên tập và `JetBrains Mono` (`tabular-nums`) cho thông số FPS, SMPTE, line lỗi GLSL, tọa độ node và phần trăm zoom.
- **Luồng tương tác chính sau nâng cấp**:
  1. Mở **Shader Graph** → kéo thả/di chuyển node mượt không chớp preview 3D → kéo dây nối trực tiếp từ cổng ra vào cổng vào với tự kiểm tra kiểu dữ liệu & chống vòng lặp → chỉnh `Clamp`, `Power`, `Remap` thấy cập nhật real-time trên cả Sphere/Knot/Cube/Plane và mã GLSL/WGSL/TSL.
  2. Mở **Animation Timeline** → thấy rõ nhãn giây trên thước kẻ, kéo thả kim scrub / Loop In-Out / kim cương keyframe **khớp chính xác 1:1** với con trỏ → chuyển **Graph Editor** chỉnh tay nắm Bezier ổn định (không gấp ngược), bấm `Auto`/`Flat`/`Linear`/`Free`/`Step` đúng chuẩn → chuyển **State Machine** chọn node để sửa thuộc tính riêng, không vô tình kích hoạt chuyển trạng thái.
  3. Mở **Studio Hub** → tra cứu, lọc theo nhóm/trạng thái và theo dõi tiến độ toàn bộ **60 tính năng mới** theo đợt triển khai.
- **Phản hồi tương tác & bảo vệ lỗi**: Thanh trạng thái gọn ở góc dưới, viền đỏ trên node có lỗi GLSL kèm nhảy tới dòng lỗi, gom lịch sử Undo/Redo theo thao tác (chỉ commit khi thả chuột `pointerup`), và phục hồi an toàn nếu WebGL mất context.

---

## 3. Danh sách 60 tính năng nâng cấp đề xuất (mới & không trùng lặp)

### Nhóm 1: Shader Graph & Vật liệu nâng cao (10 tính năng)
1. **Texture Sampler thật với Atlas/Upload**: Cho phép `Texture2D` đọc ảnh thật từ Assets (Albedo, Normal, ORM, Mask) thay vì chỉ tạo procedural fallback.
2. **Cổng Normal Map & Tangent-Space Bump trên SurfaceOutput**: Nối trực tiếp `NormalMap` / `NormalBlend` vào bề mặt PBR mà không cần hack thủ công.
3. **Node Gradient Đa điểm dừng (Multi-Stop Color Ramp)**: Chỉnh 2–8 điểm màu, kéo vị trí stop và chọn nội suy Smooth/Linear/Constant.
4. **Node Split / Combine Vector & Swizzle**: Tách/gộp kênh `R/G/B/A` và `X/Y/Z/W` linh hoạt cho mọi đường dữ liệu scalar/vec2/vec3.
5. **Node Tri-Mask & Blend Modes (Multiply/Screen/Overlay/SoftLight)**: Chồng nhiều lớp màu/noise chuẩn như Photoshop/Substance.
6. **Node PBR Dielectric / Glass / Transmission & IOR**: Hỗ trợ khúc xạ, độ dày và tán sắc ánh sáng trực tiếp trong graph.
7. **Node World-Space Height & Slope Mask**: Trộn tuyết, rêu, cát, đá theo độ cao và góc nghiêng địa hình tự động.
8. **Chế độ Preview Ánh sáng đa môi trường (HDRI / Studio / Night / Rim)**: Chuyển nhanh bối cảnh kiểm tra kim loại, thủy tinh và phát sáng ngay trong cửa sổ Shader.
9. **Thư viện Sub-Graph dùng chung giữa nhiều Entity**: Chỉnh sửa một lần, cập nhật đồng loạt mọi vật liệu tham chiếu trong scene.
10. **Kiểm tra hiệu năng Shader (Instruction / Sample / Branch Budget)**: Đếm ước lượng lệnh ALU, lượt lấy mẫu texture và cảnh báo shader nặng trên mobile/WebGL.

### Nhóm 2: Animation, Rigging & Cinematics (10 tính năng)
11. **Độ dài Timeline linh hoạt theo từng Clip/Entity**: Tự mở rộng hoặc đặt tùy ý (2s, 5s, 10s, 30s, 60s) và tự fit theo file BVH nhập vào.
12. **Quản lý nhiều Animation Clip trên cùng một Entity**: Tạo, nhân bản, đổi tên, xóa và chuyển nhanh giữa `Idle`, `Walk`, `Attack`, `Cutscene`.
13. **Sao chép, Dán & Đảo ngược Keyframe (Copy/Paste/Mirror/Reverse)**: Hỗ trợ dán tại vị trí playhead hoặc đảo chiều toàn bộ chuỗi hành động.
14. **Đồ thị Dope Sheet mở rộng theo từng kênh (X/Y/Z độc lập)**: Kéo từng kênh `Pos.X`, `Pos.Y`, `Rot.Y` tách biệt ngay trong Dope Sheet.
15. **Keyframing cho Bone Rotation trực tiếp trong Graph Editor**: Hiển thị và tinh chỉnh F-Curve cho từng khớp xương thay vì chỉ Transform gốc.
16. **Copy/Paste & Mirror Tangent Preset (Ease In/Out/Bounce/Overshoot)**: Áp dụng nhanh thư viện đường cong chuyển động cho nhiều keyframe đã chọn.
17. **Rigs & Constraints Editor (Aim, Parent, Copy Transform, Limit Rotation)**: Gắn ràng buộc chuyển động giữa đạo cụ, vũ khí, đầu nhân vật và camera.
18. **Chỉnh sửa Transition State Machine trực quan trên dây nối**: Hiển thị nhãn điều kiện, thanh Blend Duration, Exit Time và chế độ Interrupt ngay trên từng dây chuyển trạng thái.
19. **Motion Trail / Arc Visualization trên Viewport 3D**: Vẽ đường cong quỹ đạo chuyển động trước/sau playhead kèm tick từng frame.
20. **Nướng Animation sang Keyframe hoặc Clip tối ưu (Bake & Keyframe Reduction)**: Đơn giản hóa keyframe thừa sau khi nhập mocap/BVH bằng thuật toán sai số Ramer-Douglas-Peucker.

### Nhóm 3: Node Graph Canvas & Trải nghiệm Editor UX (10 tính năng)
21. **Kéo-thả dây nối trực tiếp + Tự động hút vào cổng hợp lệ**: Hỗ trợ cả kéo-thả lẫn click-nối, làm mờ cổng không tương thích kiểu dữ liệu.
22. **Xóa, Chèn & Tách dây nối thông minh (Slice/Reroute/Double-click)**: Click chọn xóa 1 dây riêng, nhấn `Alt+kéo` để cắt dây, double-click tạo nút Reroute gọn gàng.
23. **Menu tìm kiếm Node nhanh (Right-click / Space / Tab)**: Gõ lọc mờ theo tên, nhóm hoặc kiểu cổng xuất ngay tại vị trí con trỏ.
24. **Chọn nhiều Node, Di chuyển theo nhóm & Hộp Comment/Group Frame**: Gom vùng logic có nhãn màu, dễ tổ chức đồ thị lớn.
25. **Snap-to-Grid & Tự động sắp xếp đồ thị (Auto-Layout DAG)**: Xếp tầng trái-sang-phải không chồng lấn chỉ với một nút bấm.
26. **Minimap điều hướng & Fit-to-View (`F`)**: Thu phóng toàn cảnh đồ thị lớn bằng con lăn chuột hướng tâm con trỏ (`wheel zoom`).
27. **So sánh song song Shader/Visual Graph (Diff Highlight)**: Đánh dấu node và tham số vừa thay đổi trước khi áp dụng lên scene.
28. **Đánh dấu Bookmarks Camera trong Viewport 3D**: Lưu và bay mượt giữa tối đa 9 góc nhìn làm việc bằng phím tắt.
29. **Bảng Quick Transform & Measure Tool trực tiếp trong Viewport**: Kéo thả kích thước snap mặt đất, hiển thị góc/khoảng cách đo trực tiếp trên đối tượng.
30. **Kéo-thả Material / Shader Preset thẳng lên Mesh trong Viewport**: Thay vật liệu trực quan kèm xem trước tạm thời khi rê chuột qua đối tượng.

### Nhóm 4: Đồ họa, Render Pipeline & Môi trường (10 tính năng)
31. **Tự động phát hiện Software WebGL & Thích ứng chất lượng**: Tự hạ DPR/tắt bóng mềm đắt tiền trên SwiftShader/GPU yếu mà không đổi bố cục scene.
32. **Hệ thống Decal 3D (Vết đạn, vũng nước, rêu bám, biển chỉ dẫn)**: Chiếu hoa văn lên mọi bề mặt tĩnh mà không cần cắt geometry.
33. **Hệ thống Hạt GPU / Ribbon Trail nâng cao**: Vệt kiếm, khói tên lửa, tia lửa nảy va chạm với mặt đất/vật cản.
34. **Đường chân trời & Chu kỳ Ngày/Đêm đồng bộ Fog + Skylight + Bóng đổ**: Kéo 1 thanh giờ trong ngày để đổi toàn bộ ánh sáng và bầu khí quyển.
35. **Ánh sáng Area Light / Soft Fill & Volumetric Shafts có kiểm soát**: Tăng chiều sâu cảnh nội thất và hầm tối.
36. **Screen-Space Ambient Occlusion & Contact Shadows tinh chỉnh theo Volume**: Tăng độ bám đất cho nhân vật và đạo cụ nhỏ.
37. **Hệ thống Cỏ/Cây InstancedMesh theo Brush & Wind Shader**: Vẽ thảm thực vật mật độ cao rung theo hướng gió chung của scene.
38. **Water Plane nâng cao (Caustics, Shoreline Foam & Planar Reflection)**: Nước sông/biển có bọt bờ và phản chiếu chân thực.
39. **Trình so sánh Frame trước/sau (A/B Viewport Split Wipe)**: Kéo rèm giữa viewport để đánh giá tác động của Post-Process/Shader mới.
40. **Trình gỡ lỗi Render Pass (Shadow Map / G-Buffer / Depth / Light Heat)**: Soi từng lớp hình ảnh trung gian để tối ưu bóng và overdraw.

### Nhóm 5: Vật lý, Gameplay, Âm thanh & AI (10 tính năng)
41. **Trình soạn thảo Va chạm Compound Collider trực quan**: Gắn nhiều hộp/cầu/viên nang cho 1 entity ngay trong Viewport thay vì 1 hình khối đơn.
42. **Joint Builder trực quan (Hinge, Slider, Spring, Ball-Socket)**: Tạo cửa bản lề, xích đu, cầu treo, cần gạt có giới hạn góc & motor.
43. **Trình giả lập Xe cộ / Raycast Wheel Tuning**: Chỉnh treo, ma sát lốp, mô-men xoắn, trọng tâm và thử lái ngay trong Play Mode.
44. **Destructible Prop Presets & Hiệu ứng mảnh vỡ có âm thanh**: Kính vỡ, thùng gỗ vỡ, tường nứt kích hoạt theo lực va chạm.
45. **Bộ công cụ Dialogue / Branching Conversation Editor**: Viết hội thoại rẽ nhánh có biến điều kiện, lựa chọn người chơi và gọi Signal game.
46. **Inventory & Crafting Grid Designer**: Tạo vật phẩm, công thức chế tạo và kết nối trực tiếp với Data Tables hiện có.
47. **Behavior Tree Visualizer chạy live trong Play Mode**: Tô sáng nhánh AI đang chạy, xem biến Blackboard và trạng thái tuần tra/truy đuổi.
48. **Hệ thống Trigger Volume & Zone Event Wiring không cần code**: Kéo vùng kích hoạt mở cửa, bật đèn, chuyển nhạc, phát cutscene.
49. **Audio Timeline & Bus Mixer trực quan (Master/SFX/Music/UI/Voice)**: Nghe thử reverb 3D, fade âm lượng và cân bằng tần số khi Play Mode.
50. **Bộ mẫu Game Genres hoàn chỉnh (Platformer 3D, Top-down Arena, Puzzle Room, FPS Sandbox)**: Khởi tạo scene có sẵn nhân vật, camera, va chạm và HUD mẫu.

### Nhóm 6: Pipeline, Kiểm thử, Cộng tác & Xuất bản (10 tính năng)
51. **Hồ sơ xuất bản Web/Desktop tối ưu (Asset Deduplication & Minify)**: Loại trùng texture/shader, nén bundle JS/WASM gọn nhẹ.
52. **Bộ kiểm tra tương thích Trình duyệt / GPU & Cảnh báo WebGL Loss**: Tự phục hồi mượt khi tab nền bị trình duyệt thu hồi context GPU.
53. **Hệ thống Test Runner tích hợp cho Gameplay & Visual Script**: Chạy kịch bản tự động kiểm tra trigger, va chạm, chuyển cảnh và báo lỗi cụ thể.
54. **Hot-Reload Tài nguyên & Shader không reset vị trí Play Mode**: Sửa file material/script/data table thấy thay đổi ngay khi đang chơi thử.
55. **Trình xem lịch sử Thay đổi Scene (Visual Snapshot Diff + Selective Revert)**: Khôi phục riêng 1 entity hoặc 1 thành phần từ bản sao lưu cũ.
56. **Trình quản lý Biến Toàn cục & Event Bus Inspector**: Theo dõi toàn bộ signal/sự kiện bắn ra theo thời gian thực khi test game.
57. **Tối ưu GPU Texture (Mipmap, Anisotropy & Auto Resize trần 512/1024/2048)**: Giảm mạnh VRAM cho bản xuất Web/Mobile.
58. **Đóng gói Scene/Prefab dạng Module có thể Import/Export giữa nhiều dự án**: Chia sẻ nhân vật, shader graph và prop gói gọn 1 file `.zip`.
59. **Công cụ Profiler so sánh ngân sách Frame (Script / Physics / Anim / Render)**: Ghi biểu đồ P95/P99 và gắn cờ entity gây tụt FPS lớn nhất.
60. **Trung tâm Kiểm toán Dự án & Tự sửa 1-click (Missing refs, zero-scale, orphaned shaders)**: Quét một lượt trước khi xuất bản và gợi ý nút sửa nhanh.

---

## 4. Quyết định kiến trúc & Đánh đổi

- **Tách vòng đời WebGL Preview của Shader Graph khỏi dữ liệu vị trí node**:
  - *Giải pháp*: Khởi tạo `WebGLRenderer`, `PMREMGenerator`, `RoomEnvironment`, đèn và vòng `requestAnimationFrame` **một lần duy nhất** khi mount; chỉ biên dịch lại material khi mã GLSL/tham số hoặc `previewShape` thực sự thay đổi (kèm hash FNV-1a đầy đủ cho `customProgramCacheKey` thay vì `.slice(-80)`).
  - *Vì sao*: Chấm dứt hoàn toàn hiện tượng mất WebGL context, giật lag và reset thời gian khi kéo node.
- **Chuẩn hóa một Hook lịch sử đồ thị dùng chung (StrictMode-safe)**:
  - *Giải pháp*: Dùng chung một cơ chế quản lý undo/redo với state rõ ràng (không gọi `setState` lồng trong updater `setState`) và tách chế độ `preview` (khi đang kéo `pointermove`) khỏi `commit` (khi thả chuột `pointerup`).
  - *Vì sao*: Sửa đồng thời bug ngập undo và bug StrictMode trên cả **Shader Graph**, **Visual Scripting** và **Animation State Machine**.
- **Đo tọa độ chính xác cho Node Graph Canvas & Timeline Tracks**:
  - *Giải pháp*: Tính lại chiều cao/vị trí cổng bằng hằng số bố cục đồng nhất giữa CSS và SVG (hoặc đo qua ref thực); trong Timeline gắn ref riêng vào vùng Track bên phải cột nhãn `72px` để tọa độ kéo kim cương và Loop In/Out khớp tuyệt đối; nâng nhãn giây trên thước kẻ vào bên trong khung hiển thị.
- **Sửa toán học Bezier trước khi mở rộng Curve Editor**:
  - *Giải pháp*: Cưỡng bức `p1x <= p2x` (theo chuẩn tỷ lệ 1 chiều khi hai tay nắm chéo nhau) và chỉ xét `a.curveMode === 'Step'` cho đoạn `[a, b]`.
  - *Vì sao*: Đảm bảo đường cong luôn đơn điệu theo thời gian, khớp 100% giữa đường vẽ SVG trong Graph Editor và chuyển động 3D trong Viewport.

---

## 5. Kiến trúc kỹ thuật & Bản đồ luồng dữ liệu

```text
┌────────────────────────────────────────────────────────────────────────────┐
│                            ORVEX Studio Editor                             │
├──────────────────────────┬─────────────────────────┬───────────────────────┤
│   Shared Graph Engine    │   Animation Workbench   │  Studio Hub Roadmap   │
│  ┌────────────────────┐  │  ┌───────────────────┐  │  ┌─────────────────┐  │
│  │ History Hook       │  │  │ Track Ruler &     │  │  │ 60-Feature      │  │
│  │ (preview / commit) │  │  │ Dynamic Duration  │  │  │ Upgrade Catalog │  │
│  └─────────┬──────────┘  │  └─────────┬─────────┘  │  │ (filter/search) │  │
│            ▼             │            ▼            │  └─────────────────┘  │
│  ┌────────────────────┐  │  ┌───────────────────┐  │                       │
│  │ NodeGraphCanvas    │  │  │ AnimationGraph    │  │                       │
│  │ - Exact pin math   │  │  │ - Stable key IDs  │  │                       │
│  │ - Drag-to-connect  │  │  │ - Fixed Bezier    │  │                       │
│  │ - Wheel zoom & pan │  │  │ - Safe wheel zoom │  │                       │
│  │ - Per-wire delete  │  │  └─────────┬─────────┘  │                       │
│  └─────────┬──────────┘  │            ▼            │                       │
│     ┌──────┴──────┐      │  ┌───────────────────┐  │                       │
│     ▼             ▼      │  │ State Machine     │  │                       │
│  ShaderGraph   Visual    │  │ - Inspect != Run  │  │                       │
│  Editor        Scripting │  │ - Single-edge del │  │                       │
└─────┬─────────────┴──────┴──┴─────────┬─────────┴──┴───────────────────────┘
      ▼                                 ▼
┌───────────────────────────┐  ┌────────────────────────────────────────────┐
│ Shader Compiler Core      │  │ Animation Core Engine                      │
│ - Clamp/Power/Remap fix   │  │ - Monotonic Bezier solver (p1x <= p2x)     │
│ - Surface + PostProcess   │  │ - Outgoing-only Step rule                  │
│   WebGL verifier          │  │ - FPS-snapped keyframe upsert              │
│ - WGSL & TSL parity       │  │ - Single-nearest key delete                │
│ - Full content hash key   │  └────────────────────────────────────────────┘
└─────────────┬─────────────┘
              ▼
┌────────────────────────────────────────────────────────────────────────────┐
│ Persistent WebGL2 Preview Renderer (1 context, room env IBL, hot material) │
└────────────────────────────────────────────────────────────────────────────┘
```

### Thứ tự triển khai khi bạn phê duyệt (4 bước gọn, an toàn)
1. **Bước 1 — Lõi toán học & biên dịch**: Sửa lỗi `Clamp`/`Power`/`Remap`, `SurfaceOutput` (cổng `normal` & `alphaClipThreshold`), hàm băm `customProgramCacheKey`, bộ kiểm chứng `PostProcess` GLSL, đồng bộ chữ ký WGSL/TSL, và sửa thuật toán Bezier đơn điệu + quy tắc `Step`.
2. **Bước 2 — Hạ tầng Graph & History dùng chung**: Nâng cấp `NodeGraphCanvas` (khớp tọa độ pin, kéo-thả dây nối, xóa từng dây, sửa zoom/pan/scroll) và áp dụng cơ chế Undo/Redo an toàn StrictMode có tách `preview`/`commit`.
3. **Bước 3 — Ổn định Shader Graph & Animation Tools**: Tách lifecycle WebGL2 preview đơn ngữ cảnh trong `ShaderGraphEditor`, bảo vệ ngữ cảnh Sub-Graph, sửa lệch 72px/nhãn thước kẻ/thời lượng động/lỗi `selected.index`/lỗi wheel/tách chọn node vs đổi trạng thái trong `AnimationTimeline` và `AnimationGraphEditor`.
4. **Bước 4 — Tích hợp 60 tính năng đề xuất & Kiểm chứng**: Bổ sung danh mục 60 tính năng nâng cấp mới (lọc theo nhóm & ưu tiên) vào Studio Hub để theo dõi dài hạn, triển khai đợt đầu các tiện ích cốt lõi (Multi-Stop Color Ramp, Split/Combine Vector, Node Search/Auto-Layout, Copy/Paste/Mirror Keyframes), sau đó chạy đầy đủ type-check, build và unit tests.
