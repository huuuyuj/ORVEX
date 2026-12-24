# ORVEX Studio 50+ Next-Wave — Kế Hoạch Nâng Cấp 50 Tính Năng Mới

Bản kế hoạch này đề xuất **50 tính năng nâng cấp hoàn toàn mới** cho ORVEX 3D Game Engine & Editor (không trùng lặp với bộ `80 Core Systems`, `Studio 50`, và `NextGen 30` đã có), tập trung biến ORVEX từ một engine nhiều công cụ thử nghiệm thành một **nền tảng sản xuất game AAA hoàn chỉnh** có tích hợp sâu trực tiếp vào Viewport 3D, Inspector, WebGPU/WebGL2 Renderer, C# Runtime và hệ thống Build/Multiplayer.

## User Review & Critical Decisions

> [!IMPORTANT]
> Trong bước phỏng vấn trước đó, bạn đã chọn bỏ qua câu hỏi tùy chỉnh nên kế hoạch dưới đây áp dụng **cấu hình đề xuất chuẩn studio AAA**:
> 1. **Cân bằng 5 trụ cột (10 tính năng/trụ cột)** thay vì dồn hết vào một mảng đơn lẻ.
> 2. **Tích hợp trực tiếp vào hệ thống cốt lõi (Viewport 3D, Inspector, Toolbar, Play Mode)** kết hợp một bảng điều khiển **Next-Wave 50 Inspector/Hub** gọn nhẹ, tránh tạo thêm các tab rời rạc chỉ chạy giả lập.
> 3. **Lộ trình 5 đợt (Wave 1 → Wave 5)**, mỗi đợt 10 tính năng gắn chặt với kiểm thử tự động và kiểm chứng dựng hình thời gian thực.

- **Quyết định 1 — Hướng ưu tiên (Đề xuất: Cân bằng 5 trụ cột)**: Đảm bảo đồ họa, công cụ dựng màn chơi, vật lý, AI/âm thanh và pipeline xuất bản tiến hóa đồng bộ. *(Có thể điều chỉnh nếu bạn muốn dồn 100% vào Đồ họa WebGPU hoặc Gameplay trước).*
- **Quyết định 2 — Kiến trúc Render kép (WebGPU Compute + WebGL2 Fallback)**: Các hiệu ứng nặng (SSGI, SDF GI, GPU Indirect Draw, TSR) ưu tiên chạy trên WebGPU/TSL và tự động hạ cấp mượt mà trên WebGL2 hoặc Software WebGL (`SwiftShader`).
- **Quyết định 3 — Đồng bộ Schema C++20 & TypeScript**: Mọi component mới đều được sinh mã tự động qua bộ codegen schema để giữ tương thích hai chiều giữa trình biên tập web và runtime C++20/WASM.

---

## 1. Overview & Core Concept

- **Mục tiêu cốt lõi**: Lấp đầy những khoảng trống công nghệ còn thiếu giữa một Web/C++ engine hiện đại và các studio engine thương mại hàng đầu (Unreal/Unity/Godot): chiếu sáng toàn cục không cần phần cứng raytracing, điêu khắc & xói mòn địa hình không phá hủy, hệ thống AI chiến thuật theo đội, vật lý hàng không/biến dạng mặt đất, và quy trình đóng gói bản vá/kiểm thử hồi quy tự động.
- **Đối tượng sử dụng**: Game developer độc lập, technical artist, level designer và đội ngũ phát triển game đa người chơi muốn dựng, tối ưu, kiểm thử và xuất bản game 3D ngay trên trình duyệt hoặc native C++20/WASM.

### Danh mục 50 tính năng nâng cấp mới (chia theo 5 trụ cột)

#### Trụ cột 1: Đồ họa WebGPU, Chiếu sáng Toàn cục & Vật liệu Thế hệ mới (01–10)
1. **Virtual Texture Streaming (UDIM / Sparse Tile Atlas)**: Chỉ nạp các ô texture theo mật độ pixel trên màn hình giúp dùng texture 4K–8K mà không tràn VRAM.
2. **Signed Distance Field (SDF) Global Illumination**: Tạo trường khoảng cách cục bộ và toàn cục để tính ánh sáng nảy (bounce GI) và bóng đổ mềm theo vùng không cần RT cores.
3. **Screen-Space Global Illumination (SSGI) + Temporal Cache**: Tính phản xạ ánh sáng gián tiếp đa màu theo thời gian thực ngay trong Viewport 3D với bộ lọc khử nhiễu theo lịch sử khung hình.
4. **Hair & Fur Anisotropic Shader (Marschner / Kajiya-Kay)**: Shader chuyên dụng cho tóc và lông thú với hai vùng phản chiếu bất đẳng hướng và chuyển sắc từ chân đến ngọn.
5. **Thin-Film Iridescence & Car-Paint Micro-Flake PBR**: Mô phỏng giao thoa màng mỏng (bong bóng xà phòng, váng dầu, cánh bọ) và hạt kim tuyến sơn xe trên `MeshPhysicalMaterial`.
6. **Water Caustics Projection & Beer-Lambert Absorption**: Chiếu hoa văn khúc xạ nước động xuống đáy hồ/địa hình kèm suy giảm màu theo độ sâu thể tích nước.
7. **Temporal Super-Resolution (TSR) với Motion Vector Reprojection**: Dùng vector vận tốc từng đối tượng để tái chiếu khung hình lịch sử, triệt tiêu bóng ma khi vật thể chuyển động nhanh.
8. **GPU-Driven Indirect Draw & Compute Frustum/Occlusion Compaction**: Gom lệnh vẽ bằng WebGPU compute shader để render trên 50.000 thực thể lặp lại ở 60 FPS.
9. **Spectral Bloom, Chromatic Dispersion & Film Halation**: Giả lập quầng tán xạ đỏ-cam phim nhựa quanh vùng sáng gắt và tán sắc lăng kính ở rìa ống kính.
10. **In-Editor Mesh Map Baker (Curvature, Cavity, Bent Normal, Thickness)**: Tự động nướng các bản đồ mặt nạ hình học từ mesh gốc để phục vụ shader thông minh.

#### Trụ cột 2: Dựng Thế giới Không gian, Viewport UX & Authoring (11–20)
11. **Non-Destructive Terrain Layer Stack & Hydraulic/Thermal Erosion**: Chồng lớp địa hình không phá hủy kết hợp mô phỏng giọt nước xói mòn và trượt đất theo góc nghỉ.
12. **Procedural Road Network & Auto-Intersection Mesh Builder**: Mạng lưới đường đa nhánh tự động hàn ngã ba, ngã tư, vòng xoay, sinh UV làn đường và vạch sang đường.
13. **In-Viewport 3D Mesh Sculpting (Clay, Smooth, Flatten, Inflate)**: Điêu khắc trực tiếp đỉnh lưới 3D trong Viewport có hỗ trợ đối xứng trục X/Y/Z và làm mượt Laplacian.
14. **UV Distortion Heatmap & Automatic Lightmap UV2 Repacker**: Hiển thị lưới kiểm tra độ giãn UV trong Viewport và tự động trải phẳng UV2 không chồng lấn để bake lightmap.
15. **Smart Material Layering (Moss, Rust, Snow Auto-Masks)**: Vật liệu nhiều lớp tự động phủ rêu/tuyết theo pháp tuyến hướng lên và phủ gỉ sét theo độ cong cạnh.
16. **Modular Kitbash Socket Snapper & Room-Seal Validator**: Bắt dính nam châm theo điểm nối (socket) giữa các mảng tường/sàn/hành lang và kiểm tra kín phòng.
17. **Cinematic Camera Rail Dolly, Look-At Damping & Handheld Noise**: Hệ thống ray trượt camera điện ảnh, bám mục tiêu mượt theo hàm mũ và rung tay tự nhiên bằng Perlin noise.
18. **Viewport Material Eyedropper (`Alt+Click`) & Quick Swatch Palette**: Chấm mẫu vật liệu trực tiếp trên bề mặt 3D và thả nhanh từ bảng mẫu nổi tối giản.
19. **Orthographic Blueprint Reference Planes & Safe-Frame Guides**: Đặt ảnh bản vẽ kỹ thuật bán trong suốt theo các mặt chiếu cùng khung chia tỷ lệ 1/3, tỷ lệ vàng, 2.39:1.
20. **Scene Dependency Auditor & VRAM/Triangle Budget Heatmap**: Quét tài nguyên mồ côi, vòng lặp prefab và tô màu nhiệt các thực thể ngốn tam giác/VRAM ngay trong cây Hierarchy.

#### Trụ cột 3: Vật lý Nâng cao, Phá hủy & Hoạt hình Thủ tục (21–30)
21. **Aerodynamics / Hydrodynamics Lift, Drag & Airfoil Solver**: Tính lực nâng, lực cản và điểm thất tốc theo góc tấn cho máy bay, tàu lượn, drone và đạn đạo có cánh.
22. **Two-Way Coupled XPBD Rope <-> Rapier RigidBody & Winch/Pulley**: Dây thừng truyền phản lực thật lên vật nặng treo trên ròng rọc, cho phép kéo tời và đung đưa có trọng lượng.
23. **Dynamic Terrain Deformation & Tire/Footprint Displacement**: Lún bề mặt tuyết, bùn, đất mềm theo dấu chân nhân vật, vết bánh xe và hố nổ theo thời gian thực.
24. **Physics-to-Keyframe Simulation Baker**: Ghi lại kết quả mô phỏng đổ vỡ/domino hỗn loạn thành các đường cong keyframe gọn nhẹ để phát lại ổn định trong cutscene.
25. **Spring-Bone Secondary Motion (Hair, Tails, Chains, Cloth Bits)**: Xương lò xo góc có giới hạn hình nón và va chạm viên nang cho tóc, đuôi, ăng-ten, túi đeo.
26. **Procedural Locomotion Gait Synthesizer (Biped, Quadruped, Arachnid)**: Tổng hợp bước chân theo pha không cần clip sẵn, tự thích nghi sải chân theo độ dốc và bậc thang.
27. **Joint-Driven Corrective Blendshape & Facial Rig Driver**: Tự động kích hoạt morph cơ bắp (khuỷu tay, vai) hoặc biểu cảm mặt dựa trên góc xoay xương và đường cong phản hồi.
28. **Directional / Spherical Gravity Wells & Zero-G Orientation Blender**: Vùng trọng lực hành tinh, trọng lực đảo chiều hoặc không trọng lực với chuyển hướng trục đứng nhân vật mượt mà.
29. **Deterministic Fixed-Point Q16.16 Math Kernel**: Bộ toán học số chấm cố định đảm bảo kết quả vật lý và va chạm giống nhau từng bit giữa các máy và giữa TS/C++.
30. **Tearable XPBD Cloth & Stress-Threshold Mesh Ripping**: Vải và màng lưới tự động xé rách tại các cạnh vượt ngưỡng lực căng và tách đỉnh động học.

#### Trụ cột 4: Kiến trúc Gameplay, AI Chiến thuật & Âm thanh Không gian (31–40)
31. **Hierarchical State Machine (HSM) & Parallel Statechart Editor**: Biểu đồ trạng thái lồng nhau và song song với điều kiện chuyển tiếp, trạng thái lịch sử và debug trực tiếp.
32. **AI Squad Tactics Coordinator & Cover-Point Evaluator**: Đánh giá góc nấp, độ cao vật cản và phân công AI bọc sườn, áp chế hoặc giữ khoảng cách theo đội hình.
33. **Dynamic Runtime NavMesh Carving & Off-Mesh Traversal Links**: Khoét lỗ NavMesh tức thời khi có chướng ngại di động và tạo liên kết nhảy/leo/trèo qua khe hở.
34. **Gameplay Ability & Attribute Modifier Stack (GAS-Lite)**: Hệ thống kỹ năng có mana/stamina, hồi chiêu, thanh cast, thẻ trạng thái (`Tag`) và cộng dồn chỉ số (`+20% DMG`).
35. **Procedural Interior Decorator & Nav-Safe Clutter Pass**: Tự động bài trí bàn ghế, đèn tường, thùng hàng vào các phòng WFC/BSP mà vẫn chừa lối đi cho NavMesh.
36. **Economy, Crafting DAG & Dynamic Supply-Demand Merchant**: Cây công thức chế tạo nhiều tầng, độ bền vật phẩm, thuộc tính ngẫu nhiên và giá mua bán biến động theo cung cầu.
37. **Convolutional IR Reverb & Dynamic Acoustic Door/Window Portals**: Mô phỏng âm thanh lọt qua khe cửa đang mở/đóng và tích chập phản xạ âm theo hình học phòng.
38. **Procedural Granular Engine, Tire & Surface-Aware Footstep Synth**: Tổng hợp âm thanh động cơ theo vòng tua RPM, tiếng rít lốp và bước chân theo chất liệu đất/đá/gỗ bằng Web Audio.
39. **Accessibility Colorblind LUTs, Dynamic Subtitles & ARIA Cue Hooks**: Bộ lọc mù màu (Deuteranopia/Protanopia/Tritanopia), phụ đề phân biệt hướng âm thanh và phản hồi hỗ trợ tiếp cận.
40. **Runtime Photo Mode Studio (Free-Cam Pause, Bokeh f-Stop & Export)**: Chế độ tạm dừng trong Play Mode để căn góc máy, chỉnh khẩu độ DOF, áp bộ lọc màu và xuất ảnh PNG sắc nét.

#### Trụ cột 5: Multiplayer, C++20/WASM, Kiểm thử & Pipeline Xuất bản (41–50)
41. **Spatial Interest Management Grid & Bit-Packed Delta Compression**: Băm không gian 3D phía server và nén bit thay đổi để ưu tiên băng thông cho người chơi ở gần.
42. **Deterministic Match Replay Stream & Spectator Time-Scrubber**: Ghi toàn bộ luồng input trận đấu thành tệp siêu nhẹ cho phép tua đi/tua lại, xem killcam và bay camera tự do.
43. **Headless Dedicated Server CLI & Elo/Ping Matchmaker**: Chế độ chạy server không giao diện qua dòng lệnh kèm hàng đợi ghép trận theo độ trễ và điểm xếp hạng.
44. **Live C# / TypeScript Expression REPL & Runtime Field Watch**: Nhập biểu thức kiểm tra hoặc sửa nóng biến của thực thể đang chạy ngay giữa Play Mode không cần biên dịch lại.
45. **Automated Visual Regression Screenshot Diffing Suite**: Tự động chụp ảnh tại các Camera Bookmark và so sánh sai khác từng pixel để phát hiện lỗi render sau mỗi lần sửa code.
46. **Binary Delta Patch Generator & Streaming Chunk Manifest (`.orvexpatch`)**: Sinh gói cập nhật chênh lệch giữa hai phiên bản build để người chơi chỉ tải phần tài nguyên thay đổi.
47. **C++20 <-> TypeScript Schema Codegen & Binary Round-Trip Fuzzer**: Mở rộng bộ sinh schema để xuất macro phản chiếu C++20 và tự động fuzz-test tuần tự hóa nhị phân.
48. **Play-Mode Spatial Telemetry Heatmaps (Deaths, Stuck, FPS Drops)**: Ghi tọa độ sự kiện khi chơi thử để vẽ bản đồ nhiệt 3D trực tiếp lên màn chơi trong Editor.
49. **Localization String Extractor, Pluralization Engine & RTL Mirroring**: Tự động quét chuỗi hội thoại, nhiệm vụ, HUD ra bảng dịch `.csv`/`.json`, hỗ trợ số nhiều và đảo chiều RTL.
50. **Self-Contained WebGPU/WASM & Electron Packager + Crash Symbolicator**: Đóng gói trò chơi thành gói ZIP/PWA/Desktop độc lập kèm ảnh splash, icon và công cụ giải mã stack-trace lỗi.

---

## 2. User Experience & Visual Design

Thiết kế giao diện tuân thủ chặt chẽ ngôn ngữ của ORVEX kết hợp chuẩn công nghiệp cho không gian 3D và bảng công cụ kỹ thuật:

- **Quy tắc Bố cục & Không che khuất Viewport (Viewport-First Docked IDE)**:
  - Canvas 3D (`w-full h-full`) luôn là tâm điểm thị giác duy nhất ở chính giữa, không bao giờ bị các thẻ nổi ở cạnh trái/phải che khuất mô hình đang dựng.
  - Mọi công cụ mới (Mesh Sculpting, Material Eyedropper, Camera Safe-Frames, Photo Mode) hiển thị qua một **thanh điều khiển gọn sát mép dưới hoặc trên Viewport** có nút thu gọn (`Zen Mode`) và **tuyệt đối không dùng `backdrop-filter` đè lên WebGL canvas** để tránh tụt FPS trên Software WebGL.
- **Hướng Thẩm mỹ & Bảng màu 60-30-10**:
  - *60% Nền trung tính tối sâu*: `--orvex-bg` (`#09090b`) tạo độ tương phản tự nhiên giúp ánh sáng HDR, SSGI và bóng đổ 3D nổi bật.
  - *30% Bề mặt cấu trúc*: `--orvex-panel` (`#18181b`) và `--orvex-surface` (`#27272a`) với đường viền mảnh `1px solid rgba(255,255,255,0.08)`, không lồng thẻ trong thẻ, không dùng viền trái dày (`border-l-4`).
  - *10% Điểm nhấn hành động*: `--orvex-accent` (`#3b82f6` / `--orvex-cyan` `#06b6d4`) chỉ dùng cho tab đang chọn, nút kích hoạt chính, và trục gizmo đang tương tác.
- **Kiểu chữ & Kỷ luật Dữ liệu (Typography & Zero-Pill Discipline)**:
  - Bộ đôi font hiện tại `Plus Jakarta Sans` (nhãn điều khiển, tiêu đề) + `JetBrains Mono` với `tabular-nums` bắt buộc cho mọi thông số tọa độ, FPS, VRAM, thời gian khung hình và bảng ngân sách tam giác.
  - Loại bỏ hoàn toàn các nhãn dạng viên thuốc (`pill badges`) tĩnh, chấm tròn nhấp nháy trang trí (`animate-pulse`), hoặc tiền tố comment code (`// 01_...`); phân tách siêu dữ liệu bằng ký tự mảnh (`·` hoặc `/`).
  - Mọi nút điều khiển giữ một dòng (`whitespace-nowrap shrink-0`), phản hồi micro-interaction $\le 200\text{ms}$ dùng `transform`/`opacity`, tôn trọng `prefers-reduced-motion`.
- **Luồng trải nghiệm người dùng chính (Key User Flows)**:
  1. *Điêu khắc & Nướng bản đồ ngay trên Viewport*: Chọn Mesh/Terrain → Bật Sculpt/Erosion Brush trên thanh công cụ Viewport → Kéo chuột điêu khắc thời gian thực (có Undo/Redo tức thì) → Chuyển sang Material Baker để nướng Curvature/AO áp Smart Material Rêu/Gỉ sét.
  2. *Kiểm thử AI Đội hình & Gameplay*: Vẽ vùng NavMesh + đặt điểm nấp → Mở Statechart HSM & Squad Inspector → Nhấn Play → Quan sát AI tự khoét lỗ NavMesh khi vật cản di chuyển, phối hợp bọc sườn và phát âm thanh qua cổng cửa.
  3. *Photo Mode, Telemetry & Đóng gói*: Trong Play Mode nhấn phím tắt mở Photo Mode chỉnh khẩu độ DOF và xuất ảnh; thoát Play Mode bật Telemetry Heatmap xem điểm nghẽn FPS/tử vong; mở Export Modal để tạo gói `.orvexpatch` hoặc bản build tự chứa.

---

## 3. Key Product Decisions & Trade-Offs

- **Quyết định 1 — Tích hợp trực tiếp vào Viewport & Inspector thay vì chỉ nhét vào một Workbench phụ**
  - *Phương án chọn*: Các tính năng tương tác không gian (Sculpting, Road Network, Socket Snap, Eyedropper, Heatmap, Photo Mode) chạy trực tiếp trên Viewport3D; cấu hình thuộc tính nằm trong Inspector; hệ thống quản trị tập trung (HSM Editor, Render Pass Debugger, Squad Tactics, Crafting DAG, Localization, Patch Builder) tổ chức gọn trong các tab chuyên biệt tại BottomDock.
  - *Lý do*: Tránh tạo ra các widget rời rạc chỉ chạy công thức toán mà người dùng không nhìn thấy hiệu ứng trên cảnh 3D thật.
  - *Phương án bị loại*: Gom tất cả 50 form vào một modal đơn lẻ (gây quá tải nhận thức và tách rời ngữ cảnh 3D).

- **Quyết định 2 — Hàng đợi WebGPU Compute kèm đường lùi WebGL2/TSL ổn định**
  - *Phương án chọn*: Bọc mọi shader/compute mới (SSGI, SDF GI, GPU Indirect Culling, TSR) sau lớp trừu tượng `RenderGraph` + kiểm tra năng lực GPU (`isSoftwareGl`, `hasWebGPU`).
  - *Lý do*: Đảm bảo cảnh luôn dựng hình đúng trên mọi trình duyệt và môi trường headless CI không bị sập context.
  - *Phương án bị loại*: Bắt buộc WebGPU thuần 100% (sẽ làm đen màn hình trên Safari/trình duyệt không bật WebGPU hoặc VM không GPU).

- **Quyết định 3 — Triển khai theo 5 đợt (Waves) kết hợp kiểm thử tự động từng đợt**
  - *Phương án chọn*: Chia 50 tính năng thành 5 đợt nối tiếp (mỗi đợt 10 tính năng), mỗi đợt đều viết unit test toán học/logic và kiểm chứng compile/lint trước khi sang đợt kế tiếp.
  - *Lý do*: Giữ codebase sạch, tránh vỡ kiểu dữ liệu TypeScript hoặc suy giảm hiệu năng vòng lặp render chính.

---

## 4. Technical Architecture & Data Strategy

### Sơ đồ Kiến trúc Hệ thống Tích hợp 50 Tính năng Mới

```
┌──────────────────────────────────────────────────────────────────────────────┐
│                     ORVEX DOCKED EDITOR & PLAY RUNTIME                       │
│  ┌──────────────┐  ┌───────────────────────────────────┐  ┌───────────────┐  │
│  │  Hierarchy   │  │     Viewport3D & Photo/Sculpt     │  │   Inspector   │  │
│  │  + Budget    │◄─┤  (Eyedropper, Guides, Heatmaps,   ├─►│  (Smart Mat,  │  │
│  │    Audit     │  │   Sculpt Brush, Road Splines)     │  │   HSM, Spring)│  │
│  └──────┬───────┘  └─────────────────┬─────────────────┘  └───────┬───────┘  │
│         │                            │                            │          │
│  ┌──────▼────────────────────────────▼────────────────────────────▼───────┐  │
│  │             BottomDock (HSM Graph, Crafting DAG, Localization,         │  │
│  │               Live C# REPL, Patch Builder, Visual Diff QA)             │  │
│  └───────────────────────────────────┬────────────────────────────────────┘  │
└──────────────────────────────────────┼───────────────────────────────────────┘
                                       │ Actions / Undo History / State Store
┌──────────────────────────────────────▼───────────────────────────────────────┐
│                      ENGINE CORE & DETERMINISTIC KERNEL                      │
│  ┌────────────────────┐  ┌────────────────────┐  ┌────────────────────────┐  │
│  │  Fixed-Point Q16   │  │ Physics & Anim 2.0 │  │ Gameplay AI & Audio    │  │
│  │  + ECS Dirty Flags │  │ Aero, XPBD Winch,  │  │ HSM, Squad Cover,      │  │
│  │  + Schema Codegen  │  │ Gait IK, TerrDeform│  │ NavCarve, GAS, Granular│  │
│  └─────────┬──────────┘  └─────────┬──────────┘  └───────────┬────────────┘  │
└────────────┼───────────────────────┼─────────────────────────┼───────────────┘
             │                       │                         │
┌────────────▼───────────────────────▼─────────────────────────▼───────────────┐
│                HYBRID RENDER GRAPH & BACKEND PIPELINE                        │
│  ┌──────────────────────────────────┐  ┌──────────────────────────────────┐  │
│  │ WebGPU Compute / Three.js WebGL2 │  │ Express + WS Server & Toolchain  │  │
│  │ SVT, SDF GI, SSGI, TSR, Indirect │  │ Interest Grid, Replay Stream,    │  │
│  │ Draw, Hair/Iridescence, Caustics │  │ Headless CLI, .orvexpatch, i18n  │  │
│  └──────────────────────────────────┘  └──────────────────────────────────┘  │
└──────────────────────────────────────────────────────────────────────────────┘
```

### Mô hình Dữ liệu & Trạng thái (Data Model & State)

- **Scene & Component Extensions**: Bổ sung kiểu dữ liệu có cấu trúc vào mô hình thực thể hiện tại cho các thành phần mới (`SdfGiVolume`, `TerrainErosionStack`, `RoadNetworkGraph`, `SmartMaterialStack`, `SpringBoneChain`, `AeroBody`, `HsmStatechart`, `AbilitySystemComponent`, `AcousticPortal`, `TelemetryBeacon`) kèm giá trị mặc định an toàn khi đọc scene cũ.
- **Undo/Redo & Dirty-Flag Isolation**: Thao tác điêu khắc đỉnh lưới, vẽ mặt nạ địa hình, nối nhánh đường và gắn socket đều ghi lát cắt khôi phục (snapshot slice) vào `UndoHistory` hiện có và đánh dấu cờ bẩn cục bộ để không tái dựng toàn cảnh khi không cần thiết.
- **Server-Side Persistence & Patch Manifests**: Dữ liệu replay trận đấu, bản đồ nhiệt telemetry, gói `.orvexpatch`, bảng dịch thuật i18n và ảnh chuẩn kiểm thử hồi quy được lưu trong thư mục dự án trên máy chủ thông qua API Express an toàn đường dẫn.

### Ánh xạ Tương tác & Xử lý Trạng thái (Interactive Component & State Mapping)

- **Viewport3D & Công cụ tương tác trực tiếp**: Con trỏ 3D cập nhật raycast theo lớp riêng biệt (`raycaster.layers`) để chạy Sculpt Brush, Eyedropper, Socket Snap và Dynamic Terrain Deformation với phân bổ bộ nhớ tĩnh ngoài vòng lặp render (zero-GC).
- **RenderGraph & Adaptive Quality**: `RenderGraph` đọc trạng thái `isSoftwareGl` và cấu hình chất lượng để bật/tắt tuần tự các pass SSGI, SDF GI, TSR, Halation và Caustics mà không làm mất ánh sáng nền (`RoomEnvironment`) hay vỡ khung hình.
- **Play-Mode Runtime Loop**: Vòng lặp cố định bước tiến (`FixedUpdate`) chạy đồng bộ Fixed-Point Math, Aero/Hydrodynamics, Two-Way XPBD Rope, NavMesh Carving, HSM & Squad Tactics, Granular Web Audio, và ghi mẫu sự kiện vào Telemetry/Replay RingBuffer.
- **Authoring & Export Pipeline**: Các trình chỉnh sửa đồ thị (HSM, Crafting DAG), Live C# REPL, Localization Extractor và Patch Packager xử lý bất đồng bộ có trạng thái Đang tải / Trống / Lỗi rõ ràng, nút hành động đơn tuyến và phản hồi ngay lập tức.

### Lộ trình Triển khai 5 Đợt (Execution Roadmap)

1. **Đợt 1 (Tính năng 01–10) — Nền tảng Render WebGPU/WebGL2 & Vật liệu Cao cấp**: Xây dựng SVT tile cache, SDF GI & SSGI pass, TSR motion-vector buffer, Indirect Draw compaction, shader Hair/Iridescence/Caustics/Halation và Mesh Map Baker.
2. **Đợt 2 (Tính năng 11–20) — Công cụ Dựng Thế giới & ViewportUX**: Tích hợp Terrain Layer Stack + Hydraulic Erosion, Road Intersection Builder, In-Viewport 3D Sculpting, UV2 Repacker, Smart Material Layering, Socket Snapper, Camera Rail, Eyedropper, Blueprint Guides và Dependency/VRAM Auditor.
3. **Đợt 3 (Tính năng 21–30) — Vật lý Thực chiến & Hoạt hình Thủ tục**: Hoàn thiện Aero/Hydrodynamics solver, Two-Way XPBD Rope/Winch, Dynamic Terrain Deformation, Physics-to-Keyframe Baker, Spring-Bone chains, Procedural Gait IK, Corrective Blendshapes, Gravity Wells, Fixed-Point Q16.16 Kernel và Tearable Cloth.
4. **Đợt 4 (Tính năng 31–40) — Gameplay AI, Âm thanh & Trải nghiệm Chơi**: Xây dựng HSM Statechart Editor, Squad Cover Tactics, Dynamic NavMesh Carving & Off-Mesh Links, GAS-Lite Ability Stack, Interior Auto-Decorator, Crafting DAG/Economy, Convolutional IR Reverb & Acoustic Portals, Granular Synth, Colorblind LUTs & Photo Mode.
5. **Đợt 5 (Tính năng 41–50) — Netcode Quy mô lớn, C++20/WASM & Pipeline Sản xuất**: Triển khai Spatial Interest Grid + Bitpacker, Match Replay Scrubber, Headless Dedicated Server CLI, Live C# REPL, Visual Regression Diffing, `.orvexpatch` Delta Bundler, C++20 Macro/Fuzzer Codegen, Telemetry Heatmaps, Localization Engine và Self-Contained Packager.
