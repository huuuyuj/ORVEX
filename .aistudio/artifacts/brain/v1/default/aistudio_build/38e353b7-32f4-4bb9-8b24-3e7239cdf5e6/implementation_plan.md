# Kế hoạch Nâng cấp Hệ thống ORVEX — 50 Tính năng Mới & Nâng cấp Toàn diện C++20

Kế hoạch này định hướng thế hệ nâng cấp tiếp theo cho **ORVEX 3D Game Engine & Editor**, giải quyết khoảng cách hiện tại giữa runtime Web/TypeScript (đã đi trước nhiều phân hệ gameplay, rendering, world UX và tooling) với lõi **C++20 Native Engine** (hiện mới ở schema v2, OpenGL cố định và thiếu các phân hệ Gameplay/AI/DSP hoàn chỉnh), đồng thời bổ sung **50 tính năng mới** đưa toàn bộ kiến trúc lên chuẩn studio đa nền tảng (Desktop Native, Dedicated Server và WebGPU/WASM).

---

## User Review & Critical Decisions

> [!IMPORTANT]
> Trong bước phỏng vấn trước khi lập kế hoạch, bạn đã yêu cầu đi thẳng vào bản kế hoạch tổng thể. Các quyết định cốt lõi dưới đây sử dụng phương án khuyến nghị mặc định và sẵn sàng để bạn duyệt hoặc điều chỉnh trước khi bắt đầu sửa mã nguồn:

- **Phạm vi đồng bộ (Khuyến nghị)**: Nâng cấp đồng thời **toàn bộ kiến trúc C++20 Native** (Core, Scene Schema v4, Renderer, Physics, Gameplay, Audio, Network, Editor, Server, Tests) và **Web Studio** (đồng bộ schema, bộ điều phối parity và bảng điều khiển theo dõi 50 tính năng mới).
- **Trọng tâm kỹ thuật**: Cân bằng 5 trụ cột với ưu tiên cao cho **RHI Render Graph & Global Illumination**, **Archetype ECS & Lock-Free Job Fibers**, **Gameplay/AI/Bytecode VM C++20**, **Jolt Constraints & Motion Matching**, và **Rollback Netcode / WASM Bridge**.
- **Chiến lược triển khai C++20**: Cập nhật đầy đủ header, implementation, cấu hình build CMake và bộ unit test C++20 tự động, đi kèm cơ chế kiểm chứng trực tiếp trên Web Studio (vì container hiện tại chạy Node/Web runtime làm môi trường kiểm thử chính).

---

## 1. Overview & Core Concept

### Hiện trạng & Lý do cần nâng cấp

Qua rà soát kiến trúc hiện tại của hệ thống, **ORVEX** đã sở hữu nền tảng Web/TypeScript rất phong phú (80+ tính năng nền, Studio Upgrade Pack, NextGen 30 và NextWave 50). Tuy nhiên, hệ sinh thái **C++20 Native** vẫn còn 5 nút thắt lớn cần nâng cấp dứt điểm:
1. **Lệch Schema ECS & Serialization**: Schema dùng chung hiện mới dừng ở phiên bản 2 với 8 component cơ bản, trong khi Web Runtime đã dùng phiên bản 4 với hơn 40 component (Health, Inventory, Interactable, AI Brain, Visual Script, Hitbox, Reverb Zone, Reflection Probe, Post-Process Volume, Spline, Rope...).
2. **Core đa luồng & cấp phát bộ nhớ sơ khai**: Hệ thống Job hiện dùng hàng đợi mutex toàn cục thay vì work-stealing lock-free; thiếu Arena Allocator theo frame và Profiler trace chuẩn flamegraph.
3. **Renderer gắn cứng OpenGL 4.5 Forward**: Chưa có lớp trừu tượng RHI đa backend (OpenGL/Vulkan/WebGPU), chưa có Render Graph quản lý tài nguyên tạm, chưa có Clustered Forward+, Indirect Multi-Draw hay DDGI.
4. **Thiếu phân hệ Gameplay, Visual Script VM & Audio DSP trong C++20**: Các tính năng chiến đấu, kho đồ, tương tác, khả năng (GAS), nhận thức AI, thực thi node graph trực tiếp và hòa âm DSP/Reverb mới chỉ tồn tại ở tầng TypeScript.
5. **Editor & Pipeline chưa đồng nhất**: Bộ panel ImGui còn tối giản (thiếu Node Graph Editor, Flamegraph Profiler, Terrain/NavMesh brush, LiveSync Lock indicator) và chưa có cầu nối WASM/Emscripten chia sẻ bộ nhớ trực tiếp với Web Runtime.

### Đối tượng sử dụng & Giá trị cốt lõi

- **Engine & Graphics Programmer**: Sở hữu kiến trúc C++20 sạch, module hóa chuẩn studio, dễ mở rộng backend GPU, thuật toán vật lý và netcode.
- **Game Designer & Technical Artist**: Làm việc trên cùng một file cảnh `.orvexscene` v4 thống nhất giữa Web Editor và Desktop ImGui Editor mà không mất dữ liệu component.

---

### Danh sách 50 Tính năng Nâng cấp & Bổ sung Mới

#### Trụ cột 1 — Kiến trúc Lõi, Bộ nhớ & Archetype ECS (01–10)
1. **Work-Stealing Lock-Free Job Fiber System**: Thay thế hàng đợi mutex bằng deque work-stealing theo từng luồng kèm đồ thị phụ thuộc tác vụ (`JobHandle` DAG) và coroutine/fiber yield.
2. **Frame, Linear & Pool Arena Allocators**: Bộ cấp phát bộ nhớ tuyến tính theo frame (`LinearArena`), pool cố định kích thước (`PoolAllocator`) và scratch buffer cho physics/render/AI nhằm triệt tiêu phân mảnh heap.
3. **True Archetype Chunk ECS Storage (64-bit Masks)**: Nâng cấp registry C++20 từ bản sao map sang các chunk 16KB căn chỉnh cache theo mặt nạ archetype 64-bit, hỗ trợ command buffer thay đổi cấu trúc an toàn.
4. **Canonical ECS Schema v4 & Reflection Codegen**: Mở rộng schema trung tâm lên toàn bộ 40+ component và đồng bộ v4, tự động sinh struct C++20, bảng reflection và trình đọc/ghi JSON/Binary nhất quán.
5. **Typed C++20 Engine EventBus & Replay Ring**: Triển khai hệ thống kênh sự kiện định kiểu đa luồng (`collision`, `ai`, `audio`, `network`, `component`) kèm bộ đệm tua lại 200 sự kiện gần nhất.
6. **Dynamic Plugin ABI & Subsystem Lifecycle Manager**: Giao diện plugin C++20 (`IOrvexPlugin`) tự giải quyết đồ thị phụ thuộc, khởi tạo và giải phóng theo thứ tự xác định.
7. **Deterministic Fixed-Point Q16.16 Math Kernel**: Thư viện số học dấu phẩy tĩnh 16.16 bit và bảng tra lượng giác xác định, đảm bảo mô phỏng khớp từng bit giữa C++20, WebAssembly và TypeScript.
8. **Chrome `trace_event` Profiler & Flamegraph Exporter**: Đánh dấu vùng đo CPU/GPU bằng lock-free ring buffer, xuất JSON tương thích Perfetto/Chrome Tracing và hiển thị biểu đồ ngọn lửa trên Editor.
9. **Atomic Save-Slot Manager với FNV-1a & CRC32**: Nâng cấp hệ thống lưu game C++20 hỗ trợ ghi nguyên tử (atomic swap), nén nhẹ, kiểm tra toàn vẹn checksum và lưu bất đồng bộ.
10. **Structured Crash Handler & Minidump Symbolicator**: Bắt tín hiệu lỗi/SEH đa nền tảng, thu thập callstack, snapshot trạng thái ECS và giải mã địa chỉ hàm qua bảng symbol.

#### Trụ cột 2 — Rendering Thế hệ mới, RHI & GPU Pipeline (11–20)
11. **Multi-Backend RHI Abstraction Layer**: Tách rời lời gọi OpenGL trực tiếp qua lớp giao diện thiết bị đồ họa thống nhất (`IRenderDevice`) hướng tới OpenGL 4.5, Vulkan 1.3 và WebGPU/WebGL2.
12. **Frame Render Graph (DAG) & Transient Aliasing**: Khai báo các pass render dạng đồ thị có hướng (`Shadow -> Forward+ -> Volumetric -> PostFX -> UI`), tự động chèn barrier và tái sử dụng bộ nhớ render target.
13. **Bindless Descriptor & Material Table**: Đánh chỉ mục mảng texture và buffer vật liệu PBR toàn cục, loại bỏ chi phí chuyển đổi descriptor/binding giữa các draw call.
14. **Clustered Forward+ Light Culling Compute Pass**: Phân chia frustum camera thành lưới froxel 3D (16x9x24) để lọc tối đa 1.024 nguồn sáng điểm/chiếu/vùng bằng compute shader.
15. **GPU-Driven Indirect Multi-Draw & Meshlet Culling**: Thực hiện frustum và Hi-Z occlusion culling trên GPU, xuất lệnh vẽ gián tiếp gộp lô (`MultiDrawIndirect`).
16. **Virtual Shadow Maps (VSM) & Cached Static Pages**: Chia bản đồ bóng đổ thành các trang (page table), lưu cache cho vật thể tĩnh và chỉ vẽ lại vùng có vật thể động hoặc camera di chuyển.
17. **Dynamic Diffuse Global Illumination (DDGI) Probe Volume**: Lưới probe bức xạ gián tiếp kết hợp bản đồ độ sâu chống rò sáng (Chebyshev visibility) và làm mượt theo thời gian.
18. **GTAO (Ground-Truth Ambient Occlusion) & Bent Normals**: Tính che khuất môi trường theo phương ngang chuẩn vật lý kết hợp bộ lọc khử nhiễu không-thời gian song phương.
19. **LTC Area Lights & Volumetric Fog Froxels**: Ánh sáng vùng chữ nhật/ống bằng Linearly Transformed Cosines kết hợp sương mù thể tích 3D tích hợp tán xạ ánh sáng theo thời gian thực.
20. **ACES Filmic, FSR2/TSR Upscaler & Shader Hot-Reload**: Theo dõi file shader GLSL/WGSL biên dịch nóng không gián đoạn kèm bộ nâng độ phân giải theo vector chuyển động.

#### Trụ cột 3 — Vật lý, Hoạt họa & Thế giới Thủ tục (21–30)
21. **32-Layer Collision Matrix & Filtered Spatial Queries**: Ma trận tương tác 32 lớp vật lý cho JoltPhysics, áp dụng đồng bộ trên va chạm rigidbody, trigger, raycast, sphere-cast và box-cast.
22. **Jolt Physics Constraints, Active Ragdoll & Breakable Joints**: Đầy đủ khớp Hinge, Slider, Cone-Twist, Six-DOF và ragdoll giới hạn góc xương tự đứt khi vượt ngưỡng lực tác động.
23. **Voronoi Mesh Fracture & Pre-Computed Destruction**: Cắt khối đa giác lồi theo thuật toán Voronoi thành các mảnh vỡ vật lý dùng lại từ pool và tự ngủ khi đứng yên.
24. **XPBD Cloth & Rope Solver trong C++20**: Bộ giải Extended Position Based Dynamics đa vòng lặp hỗ trợ kéo căng, uốn cong, lực cản gió và rách vải khi vượt lực căng.
25. **Motion Matching & Pose Trajectory Database**: Tìm kiếm tư thế khớp quỹ đạo vận tốc và hướng nhìn từ kho clip hoạt họa, kết hợp nội suy quán tính (inertialization) mượt mà.
26. **Full-Body Two-Bone & FABRIK IK Solver**: Khóa bàn chân bám dốc địa hình, đặt tay lên bề mặt tương tác và xoay đầu theo mục tiêu ngay trong Animation System C++20.
27. **Blendshape / Morph Target & Facial Rig Evaluator**: Trộn lưới biến dạng biểu cảm khuôn mặt và cơ bắp hiệu chỉnh theo góc xoay khớp xương.
28. **Streaming World Partition & HLOD Cell Manager**: Chia bản đồ thành các ô lưới không gian có vùng đệm trễ (hysteresis), hỗ trợ cờ `alwaysLoaded` và lưới gộp HLOD cho tầm nhìn xa.
29. **Spline Mesh Extrusion & Runtime Terrain Deformation**: Tạo đường/sông/hàng rào dọc theo đường cong Catmull-Rom và biến dạng hố bom/dấu chân trực tiếp lên heightfield vật lý.
30. **GPU Instanced Foliage & Wind Field Simulation**: Vẽ hàng chục nghìn cỏ/cây qua instancing, cắt tỉa frustum và lay động theo trường gió + lực đẩy từ nhân vật.

#### Trụ cột 4 — Gameplay, AI, Âm thanh DSP & Native Editor (31–40)
31. **C++20 Gameplay Core (Health, Armor, Hitbox & Respawn)**: Đưa toàn bộ logic sát thương, giảm trừ giáp, khiên hấp thụ, vùng hitbox/hurtbox và cơ chế hồi sinh vào thư viện lõi C++20.
32. **Inventory, Weighted Loot & Crafting DAG trong C++20**: Hệ thống túi đồ giới hạn sức chứa, bảng rơi vật phẩm theo trọng số và công thức chế tạo nhiều tầng.
33. **Interactables, Quest Tracker & Branching Dialogue**: Bộ giải điểm tương tác gần nhất, bộ đếm hồi chiêu/một lần, cây hội thoại rẽ nhánh và theo dõi nhiệm vụ.
34. **GAS-Lite Ability, Cooldown & Gameplay Tag Stack**: Hệ thống kỹ năng gắn thẻ điều kiện, tiêu hao năng lượng, thời gian thi triển và bộ cộng dồn chỉ số (Attribute Modifier).
35. **AI Perception (FOV, Raycast LOS, Hearing) & Squad Tactics**: Nhận thức thị giác có kiểm tra vật cản, lan truyền tiếng động, chấm điểm vị trí ẩn nấp và điều phối đánh bọc sườn.
36. **Zero-Codegen Visual Script Bytecode VM trong C++20**: Máy ảo thực thi trực tiếp file node graph `.orvexvs` ngay trong C++20 mà không cần biên dịch trung gian, hỗ trợ breakpoint từng node.
37. **Native .NET 8/10 Hostfxr Hot-Reload & P/Invoke Marshaler**: Hoàn thiện cầu nối hàm native-managed truyền struct ECS, kết quả raycast và nạp lại assembly C# bảo toàn trạng thái field.
38. **Spatial Audio DSP Graph, Acoustic Portals & IR Reverb**: Bộ trộn đa bus (`Master`, `BGM`, `SFX`, `Voice`, `Ambient`), lọc thông thấp qua vật cản raycast và giả lập vang phòng theo vùng reverb.
39. **ImGui Node Graph Editors & Live Flamegraph UI**: Trình biên tập node kéo thả cho Shader Graph và Visual Script cùng biểu đồ profiling tích hợp ngay trong cửa sổ Dear ImGui.
40. **Native World Partition Minimap, Sculpt Brush & NavMesh Tool**: Công cụ vẽ/xói mòn địa hình bằng chuột trên viewport, hiển thị bản đồ lưới phân vùng và lớp phủ NavMesh thời gian thực.

#### Trụ cột 5 — Mạng Multiplayer, Cloud Sync & Pipeline Sản xuất (41–50)
41. **Reliable-UDP / QUIC Transport & Channel Sequencing**: Tầng truyền tải hai kênh (không đảm bảo thứ tự cho snapshot tần suất cao và đảm bảo tin cậy cho RPC/sự kiện) cho `OrvexServer`.
42. **Rollback & Client-Side Prediction Reconciliation**: Bộ đệm lịch sử input theo tick, sửa sai vị trí từ máy chủ có nội suy mượt và kiểm tra lệch trạng thái bằng checksum.
43. **Spatial Interest Grid & Bandwidth-Budgeted Prioritizer**: Phân chia lưới không gian kết hợp bộ tích lũy độ ưu tiên, giới hạn băng thông gửi đi mỗi tick theo khoảng cách tới người chơi.
44. **LiveSync Entity Conflict Locking & Revision Guards**: Đồng bộ đầy đủ `LiveSyncBridge` C++20 với giao thức `/ws/sync` (khóa entity 90 giây, kiểm tra revision đơn điệu, tự đồng bộ lại khi xung đột).
45. **Headless Dedicated Server Match Orchestrator & Telemetry**: Mở rộng `OrvexServer` hỗ trợ xuất bản đồ nhiệt (heatmap) tử vong/tụt FPS và kết nối hàng đợi ghép trận theo Elo/Ping.
46. **Binary `.orvexpak` Asset Bundle Packer & Async Streaming**: Đóng gói tài nguyên nén LZ4/Zstd kèm bảng chỉ mục SHA-256, giữ nguyên cấu hình `.meta` và nạp luồng nền không khựng hình.
47. **Differential Binary Patcher (`.orvexpatch`)**: So sánh khối dữ liệu băm giữa các phiên bản build để sinh gói cập nhật vi sai dung lượng tối thiểu.
48. **Automated C++20 Visual & Physics Regression Harness**: Bộ test tự động CTest render offscreen so sánh sai số điểm ảnh RMSE với ảnh chuẩn và chạy stress-test vật lý xác định.
49. **Emscripten WebGPU/WASM Bridge & Shared Memory Sync**: Biên dịch `OrvexCore` + `OrvexRuntime` sang WebAssembly với cơ chế truyền con trỏ TypedArray không sao chép (zero-copy) giữa C++ và Canvas Web.
50. **Cross-Target Parity & C++ Upgrade Studio Workbench**: Trung tâm điều khiển ngay trong Web Studio để kiểm tra độ khớp schema C++/TS, duyệt mã nguồn C++ đã nâng cấp theo từng trụ cột, chạy giả lập benchmark và đóng gói đa nền tảng.

---

## 2. User Experience & Visual Design

Để người dùng theo dõi và tương tác trực tiếp với quá trình nâng cấp cả trên **Web Studio** lẫn **Native ImGui Editor**, trải nghiệm được thiết kế theo kỷ luật công cụ kỹ thuật chuyên nghiệp:

### Luồng tương tác chính (Zero-State đến Hoàn tất)
1. **Khởi động & Tổng quan Độ khớp (Parity Overview)**: Người dùng mở tab **C++20 / Studio Parity** trong Web Editor; bảng điều khiển hiển thị tức thì tỷ lệ đồng bộ giữa 50 module C++20 và Web Runtime (số component trong schema v4, trạng thái RHI, Gameplay VM, Netcode).
2. **Duyệt & Kiểm tra 50 Nâng cấp theo Trụ cột**: Chọn từng trụ cột (Core/ECS, Render Graph/RHI, Physics/Anim, Gameplay/Audio, Netcode/Pipeline) để xem kiến trúc C++20 mới, mã nguồn thực tế trong C++ Explorer và chạy bài kiểm tra mô phỏng/benchmark tương ứng.
3. **Thử nghiệm Công cụ Mới trên Viewport 3D**: Khi thử nghiệm các tính năng trực quan (ví dụ: hiển thị lưới Cluster/DDGI Probe, World Partition Minimap, Spatial Telemetry Heatmap hoặc Physics Constraints), các lớp phủ nằm gọn dưới dạng HUD nổi nhẹ bên trên Viewport toàn màn hình mà không che khuất vùng quan sát mô hình 3D.
4. **Native ImGui Editor**: Khi mở bản build desktop, các panel ImGui giữ đúng bố cục dockable quen thuộc, bổ sung thêm tab Node Graph, Flamegraph Profiler và thanh báo khóa cộng tác LiveSync.

### Ngôn ngữ Thị giác & Thiết kế (Web Studio UI)
- **Hướng thẩm mỹ**: Utilitarian Engineering Workbench — tối giản, mật độ thông tin cao nhưng thoáng nhờ khoảng trắng hợp lý và đường kẻ phân tách mảnh (`1px hairline`), tránh hoàn toàn thẻ lồng thẻ hoặc badge trang trí thừa.
- **Bảng màu & Tương phản (60-30-10)**:
  - *60% Nền trung tính tối*: Obsidian/Slate sâu (`#09090b` / `#0f1115`) giảm mỏi mắt khi làm việc lâu với viewport 3D.
  - *30% Bề mặt cấu trúc*: Panel xám than (`#18181b`) với viền mảnh (`rgba(255,255,255,0.08)`).
  - *10% Điểm nhấn hành động*: Xanh dương kỹ thuật (`#3b82f6`) dành riêng cho nút hành động chính, tab đang chọn và tiêu điểm focus (`focus-visible`). Trạng thái thành công/cảnh báo luôn đi kèm nhãn chữ rõ ràng, không chỉ dùng màu sắc.
- **Hệ chữ & Căn chỉnh số liệu**:
  - Tiêu đề & văn bản giao diện: `Plus Jakarta Sans` hoặc `Manrope` (chỉ dùng trọng số Regular 400 và SemiBold 600, đặt `text-wrap: balance` cho tiêu đề).
  - Bảng thông số, bộ đếm bộ nhớ, thời gian frame (ms) và mã nguồn C++20: `JetBrains Mono` với `tabular-nums` để cột số thẳng hàng tuyệt đối.
- **Kỷ luật Thanh điều hướng & Thao tác**:
  - Top bar giữ tối đa 3 vùng gọn trên một hàng (`whitespace-nowrap shrink-0`), không nhồi chữ phụ hay chip trạng thái giả lập.
  - Phản hồi vi mô (chuyển tab, lọc file, sao chép mã nguồn) hoàn tất trong vòng `<= 200ms` chỉ dùng `transform`/`opacity`.

---

## 3. Key Product Decisions & Trade-Offs

- **Quyết định 1 — Single Source of Truth Schema v4 Sinh Mã Tự Động**
  - *Giải pháp chọn*: Mở rộng file định nghĩa schema trung tâm thành phiên bản 4 cho cả 40+ component và các enum mới, từ đó script codegen sinh đồng bộ file định nghĩa TypeScript và header C++20 + macro/hàm serialize.
  - *Lý do*: Loại bỏ hoàn toàn lỗi lệch tên trường JSON hay giá trị mặc định giữa Web Editor và Native C++ Engine khi hai bên mở chung một file `.orvexscene`.
  - *Phương án đã cân nhắc*: Viết tay từng struct C++ và trình parse JSON riêng; tuy nhanh ban đầu nhưng cực kỳ dễ gãy khi thêm component mới.

- **Quyết định 2 — Render Graph & RHI Trừu Tượng Trên Nền OpenGL 4.5 Hiện Hữu**
  - *Giải pháp chọn*: Xây dựng lớp `IRenderDevice` và `RenderGraph` ngay trên backend OpenGL 4.5 hiện tại trước, đồng thời định nghĩa sẵn giao diện chuẩn bị cho Vulkan/WebGPU thay vì viết lại toàn bộ renderer sang Vulkan ngay lập tức.
  - *Lý do*: Giữ nguyên khả năng biên dịch đa nền tảng (kể cả Emscripten WebGL2/WebGPU) và không làm gãy luồng render bóng đổ, IBL, TAA đang chạy ổn định.
  - *Phương án đã cân nhắc*: Thay thế hoàn toàn bằng Vulkan thuần; chi phí mã boilerplate quá lớn và không chạy được trực tiếp trên WebGL2 fallback.

- **Quyết định 3 — Máy Ảo Bytecode cho Visual Script & C++20 Gameplay Module Độc Lập**
  - *Giải pháp chọn*: Tách toàn bộ logic Gameplay (Health, Inventory, Interactables, GAS, AI Perception, Visual Script VM) vào thư viện thuần `OrvexCore` không phụ thuộc OpenGL/GLFW.
  - *Lý do*: Cho phép `OrvexServer` (headless dedicated server), `OrvexTests` (unit test) và bản biên dịch `WASM` dùng chung 100% logic gameplay mà không cần khởi tạo cửa sổ đồ họa.
  - *Phương án đã cân nhắc*: Đặt logic gameplay trong `EditorLayer` hoặc `RuntimeLayer`; sẽ gây trùng lặp code giữa Client và Server.

- **Quyết định 4 — Kiểm Chứng Liên Tục Trên Hai Môi Trường (Native Tests + Web Parity Suite)**
  - *Giải pháp chọn*: Mọi tính năng mới trong C++20 đều có test case tương ứng trong bộ test C++20 (CTest) và bài test đối chiếu hợp đồng dữ liệu/schema trên Vitest/TSX (`npm test`), kèm bảng đối chiếu trực quan trong Web Studio.
  - *Lý do*: Container phát triển hiện tại chạy Node.js/TypeScript; việc có bài test đối chiếu hợp đồng + kiểm tra cú pháp/schema giúp đảm bảo chất lượng ngay cả trước khi biên dịch trên máy có GCC/Clang/CMake đầy đủ.

---

## 4. Technical Architecture & Data Strategy *(Technical Reference)*

### Kiến trúc Tổng thể Hệ thống Sau Nâng cấp

```
┌──────────────────────────────────────────────────────────────────────────────┐
│                     CANONICAL SCHEMA v4 (Single Source of Truth)             │
│           Định nghĩa 40+ Components · Enums · Defaults · Reflection          │
└───────────────────┬──────────────────────────────────────┬───────────────────┘
                    │ Codegen Pipeline                     │ Codegen Pipeline
                    ▼                                      ▼
┌────────────────────────────────────────┐ ┌───────────────────────────────────┐
│      WEB STUDIO & RUNTIME (TS/Web)     │ │    NATIVE C++20 ENGINE (OrvexCore)│
│  ┌──────────────────────────────────┐  │ │  ┌─────────────────────────────┐  │
│  │ Docked Editor & Parity Workbench │  │ │  │ Core: Lock-Free Job Fibers, │  │
│  │ Viewport3D (WebGL2/WebGPU/Rapier)│  │ │  │ Linear/Pool Arenas, Q16.16, │  │
│  │ C++20 Explorer & Telemetry UI    │  │ │  │ EventBus, Trace Profiler    │  │
│  └───────────────┬──────────────────┘  │ │  ├─────────────────────────────┤  │
└──────────────────┼─────────────────────┘ │  │ ECS: 64-bit Archetype Chunks│  │
                   │                       │  │ Scene Serializer v1-v4      │  │
                   │  WebSocket /ws/sync   │  ├─────────────────────────────┤  │
                   │  & WASM TypedArray    │  │ Physics & Anim: Jolt + 32L  │  │
                   │  Zero-Copy Bridge     │  │ Matrix, XPBD, Motion Match  │  │
                   └───────────────────────┼─►├─────────────────────────────┤  │
                                           │  │ Gameplay & AI: Health, GAS, │  │
                                           │  │ Inventory, VisualScript VM, │  │
                                           │  │ Perception & Squad Tactics  │  │
                                           │  ├─────────────────────────────┤  │
                                           │  │ Audio DSP & Netcode: IR,    │  │
                                           │  │ R-UDP, Rollback, Interest   │  │
                                           │  └──────────────┬──────────────┘  │
                                           └─────────────────┼─────────────────┘
                                                             │
                       ┌─────────────────────────────────────┼─────────────────┐
                       ▼                                     ▼                 ▼
          ┌─────────────────────────┐          ┌──────────────────┐ ┌──────────────────┐
          │   ORVEX RENDERER (RHI)  │          │   OrvexEditor    │ │   OrvexServer    │
          │ Render Graph DAG + VSM  │          │ Dear ImGui Nodes │ │ Headless Tick    │
          │ Clustered Forward+ DDGI │          │ Flamegraph &     │ │ Matchmaker, Heat │
          │ GL4.5 / Vulkan / WebGPU │          │ Terrain/Nav Tool │ │ Rollback & Sync  │
          └─────────────────────────┘          └──────────────────┘ └──────────────────┘
```

### Chiến lược Dữ liệu & Mô hình Trạng thái

1. **Archetype Chunk & SoA State (C++20)**:
   - Mỗi thực thể (`UUID`) được ánh xạ tới một `Archetype` xác định bởi mặt nạ bit 64-bit (hỗ trợ tối đa 64 loại component).
   - Trong mỗi Archetype, dữ liệu Transform, Velocity, Health, AI State được lưu thành các mảng liên tiếp theo khối 16KB giúp hệ thống Job System chia lô `ParallelFor` xử lý không xung đột bộ nhớ đệm.
   - Mọi thao tác thêm/xóa entity hoặc component trong lúc hệ thống đang duyệt vòng lặp được đẩy vào `DeferredCommandBuffer` và áp dụng đồng loạt cuối pha FixedUpdate.

2. **Quản lý Tài nguyên & Đóng gói Tài sản**:
   - Tài nguyên runtime đi qua `ResourceManager` có đếm tham chiếu, giới hạn ngân sách VRAM/RAM và cơ chế đẩy LRU.
   - Pipeline đóng gói gom tài sản kèm file `.meta` vào container `.orvexpak` đánh chỉ mục bằng hàm băm SHA-256, hỗ trợ xuất gói cập nhật vi sai `.orvexpatch`.

3. **Đồng bộ Cảnh v1–v4 & Tương tác Cộng tác**:
   - Trình đọc `.orvexscene` hỗ trợ nâng cấp tự động tài liệu cũ v1/v2/v3 lên chuẩn v4 mà không làm hỏng dữ liệu cũ.
   - Khi chạy cộng tác đa người dùng qua `/ws/sync`, cả Web Editor và C++ `LiveSyncBridge` đều kiểm tra lock sở hữu entity (TTL 90 giây) và số revision tăng đơn điệu trước khi ghi đè thuộc tính.

### Ánh xạ Tương tác & Luồng Xử lý (Interactive Component Mapping)

- **Chuyển đổi & Kiểm tra Parity trên Web Studio**:
  - Người dùng chọn mục nâng cấp trong danh sách 50 tính năng hoặc lọc theo 5 trụ cột -> cập nhật bộ lọc tức thì, hiển thị mô tả kỹ thuật, trạng thái ánh xạ C++/TS và nút mở file C++20 tương ứng.
  - Người dùng nhấn chạy kiểm chứng Schema/Physics/AI/Netcode -> kích hoạt bộ kiểm tra trực tiếp trả về số liệu thực thi (`tabular-nums`: thời gian ms, số byte gói tin delta, số chunk archetype) và hiển thị lỗi chi tiết nếu có sai lệch cấu hình.
- **Thực thi Vòng lặp Chơi (Play Mode Loop) trong C++20 & Web**:
  - `TimeSystem` (bước cố định 1/60s) -> `InputActionManager` -> `JobSystem` chạy song song `PhysicsWorld` (32-layer Jolt + XPBD) -> `AnimationSystem` (Motion Matching + IK) -> `Gameplay & AI` (Perception, GAS, Visual Script VM) -> `AudioSystem` (Occlusion raycast + IR Reverb) -> `ReplicationManager` (Interest Grid + Delta Bitpacker) -> `RenderGraph` (Shadow/VSM -> Clustered Forward+ -> DDGI -> GTAO -> PostFX).
- **Khôi phục Lỗi & An toàn Trạng thái**:
  - Nếu kịch bản C# hoặc Visual Script VM gặp lỗi runtime hoặc breakpoint -> tạm dừng riêng node/script đó, đẩy thông báo vào `ConsolePanel` và giữ nguyên trạng thái scene an toàn.
  - Nếu mất kết nối WebSocket LiveSync hoặc xảy ra xung đột lock -> hiện thông báo rõ ràng kèm nút khôi phục toàn bộ snapshot mới nhất từ server.

### Lộ trình Triển khai Theo Giai đoạn (Khi duyệt Thực thi)

1. **Giai đoạn 1 — Schema v4, Core Memory & Archetype ECS (C++20 + Codegen)**:
   - Nâng cấp schema lên v4 với 40+ component; chạy codegen cập nhật struct và trình serialize C++20/TS.
   - Triển khai Lock-Free Job Fibers, Linear/Pool Arenas, Fixed-Point Q16.16, EventBus, Plugin Lifecycle, Atomic SaveSystem và Trace Profiler trong `OrvexCore`.
2. **Giai đoạn 2 — Gameplay, AI, Visual Script VM & Audio DSP (C++20)**:
   - Bổ sung module `Gameplay` trong C++20 (Health/Combat, Inventory/Crafting, Interactables/Quests, GAS-Lite, Visual Script Bytecode VM, AI Perception/Squad Tactics).
   - Nâng cấp `AudioSystem` với DSP multi-bus, occlusion raycast và reverb zones; hoàn thiện `.NET Hostfxr` state-preserving hot-reload.
3. **Giai đoạn 3 — RHI Render Graph, Clustered Forward+, VSM & Physics/Anim Nâng cao**:
   - Tái cấu trúc `Renderer3D` qua lớp `IRenderDevice` và `RenderGraph` DAG; bổ sung Clustered Light Culling, Indirect Multi-Draw, VSM page cache, DDGI, GTAO, LTC Area Lights và shader hot-reload.
   - Nâng cấp `PhysicsWorld` & `AnimationSystem` với 32-layer collision matrix, Jolt constraints/ragdoll, Voronoi fracture, XPBD cloth/rope, Motion Matching và Two-Bone/FABRIK IK.
4. **Giai đoạn 4 — Netcode, ImGui Workbench, WASM Bridge & Kiểm thử Toàn diện**:
   - Nâng cấp `ReplicationManager` & `OrvexServer` (R-UDP/QUIC abstraction, Rollback reconciliation, Spatial Interest Grid, LiveSync lock parity, `.orvexpak`/`.orvexpatch`).
   - Mở rộng `OrvexEditor` (ImGui Node Graph, Flamegraph, Terrain/NavMesh tools), cấu hình target Emscripten WASM trong CMake, bổ sung unit test vào `OrvexCoreTests` và cập nhật Web Studio Workbench + C++ Explorer hiển thị đầy đủ 50 tính năng nâng cấp.
