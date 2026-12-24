# ORVEX 50-Feature AAA Studio Upgrade Roadmap

Bản kế hoạch nâng cấp toàn diện 50 tính năng mới (không trùng lặp với 100 tính năng nền tảng hiện có) nhằm đưa **ORVEX 3D Game Engine & Editor** lên chuẩn công cụ sản xuất game chuyên nghiệp (AAA Studio Workflow), tập trung thực chiến trực tiếp trong Web Editor và Runtime.

---

## User Review & Critical Decisions

> [!IMPORTANT]
> Toàn bộ định hướng dưới đây đã được chốt theo phản hồi ưu tiên của bạn để đảm bảo triển khai đồng bộ và không dàn trải.

- **Phạm vi hệ thống**: Cân bằng toàn diện cả 5 trụ cột (mỗi nhóm đúng 10 tính năng mới = 50 tính năng).
- **Môi trường thực thi**: Triển khai thực chiến chạy trực tiếp trên Web Editor & Play Mode Runtime (tận dụng WebGL2/WebGPU, Rapier3D WASM, WebAudio, Web Workers và WebSocket server hiện có).
- **Vai trò AI & Tự động hóa**: Giữ AI Copilot ở vai trò phụ trợ nhẹ; dồn trọng tâm vào công cụ thủ công chuẩn AAA (Spline, Bezier Curve Editor, Frame Debugger, Bone Mask, Mixer Console, HLOD, Benchmark Suite).
- **Quyết định cần xác nhận trước khi code**: Đề xuất triển khai cuốn chiếu theo **5 Wave** (mỗi Wave 10 tính năng) để sau mỗi đợt đều có thể biên dịch sạch và kiểm thử trực tiếp trong Editor; bạn cũng có thể yêu cầu thực hiện riêng từng Wave hoặc nhóm ưu tiên.

---

## 1. Overview & Core Concept

- **Mục tiêu sản phẩm**: Khép kín các khoảng trống quy trình sản xuất trong ORVEX — nơi Level Designer, Technical Artist, Gameplay Programmer và QA có thể dựng màn chơi, tinh chỉnh vật lý/ánh sáng, debug từng node và đóng gói sản phẩm ngay trong trình duyệt.
- **Đối tượng sử dụng**: Nhà phát triển game indie/studio vừa, Technical Artist cần kiểm soát shader/render pass sâu, và đội ngũ làm game 3D hành động hoặc multiplayer thời gian thực.
- **Giá trị cốt lõi**: Giảm tối đa thao tác thủ công lặp lại (Spline, Vertex Snap, Multi-Edit, Prefab Diff), nâng chuẩn thị giác & vật lý (SSR, Froxel Fog, Active Ragdoll, Character Step/Slope) và cho phép đo đạc hiệu năng tới từng millisecond (Frame Debugger, GPU Budgeter, Stress Benchmark).

---

## 2. Danh Mục 50 Tính Năng Nâng Cấp Chuẩn AAA

### Nhóm 1: Đồ Họa & Rendering Next-Gen (01–10)
1. **Planar Mirror & Local Reflection Probes**: Đầu dò phản chiếu cục bộ (Cubemap) theo vùng và mặt gương phẳng thời gian thực cho sàn ướt, kính, mặt hồ.
2. **Height-Blended PBR & Micro-Detail Layering**: Trộn nhiều lớp vật liệu theo bản đồ độ cao (đất/đá/rêu/tuyết nứt kẽ) kèm micro-normal theo khoảng cách camera.
3. **Volumetric Fog Froxel & Local Density Volumes**: Hộp/cầu sương mù thể tích cục bộ có tương tác tán xạ ánh sáng Point/Spot Light thật.
4. **Screen-Space Reflections (SSR) & Temporal Denoising**: Phản chiếu không gian màn hình nhạy theo độ nhám bề mặt trên kim loại và vật liệu bóng.
5. **Volumetric Cloud Layers & Ground Cloud Shadows**: Mây đa lớp di chuyển theo gió, đổ bóng mây động (cloud shadow cookie) xuống địa hình.
6. **GPU Particle Ribbon Trails & Mesh Surface Emitters**: Hệ thống hạt nâng cao hỗ trợ dải vệt chuyển động (ribbon), va chạm mặt sàn và phát hạt từ bề mặt mesh.
7. **2D Light Cookie & IES Light Profile Projector**: Chiếu họa tiết ánh sáng (cửa sổ, tán lá, đèn pin chiến thuật, dữ liệu đo sáng IES) cho Spot/Point Light.
8. **3D LUT Color Grading (.CUBE) & EV Exposure Histogram**: Biểu đồ phơi sáng thời gian thực trong Viewport và áp dụng bảng màu LUT điện ảnh theo từng Volume.
9. **Render Pipeline Frame Debugger (Pass-by-Pass Viewer)**: Kiểm tra từng render target trung gian (Albedo, Normal, Depth, Shadow Atlas, Bloom Mip, SSR) ngay trong Editor.
10. **Stencil Outline & Occluded X-Ray Render Feature**: Lớp vẽ Stencil tạo viền chọn đối tượng sắc nét và hiệu ứng X-Ray nhìn xuyên tường cho nhân vật/mục tiêu.

### Nhóm 2: Editor UX, Level Design & Quy Trình Studio (11–20)
11. **Spline Bezier Tool (Road, Fence, River & Pipe)**: Vẽ đường cong 3D trực tiếp trong Viewport để rải đường nhựa, hàng rào, ống dẫn hoặc lòng sông tự bám địa hình.
12. **Greybox Blockout (Face Extrude, Inset & Boolean Cut)**: Kéo đẩy trực tiếp từng mặt phẳng/cạnh của khối hộp và cắt rỗng (Subtract) để dựng layout màn chơi nhanh.
13. **Multi-Object Selection, Pivot Mode & Vertex Snapping (`V`)**: Quét khung chọn nhiều vật thể, chuyển đổi tâm xoay (Center/Pivot) và bắt dính chính xác đỉnh-tới-đỉnh.
14. **Camera Bookmark Slots (`Ctrl+1..9`) & Quad Orthographic Split**: Lưu 9 góc máy nhanh và chia 4 khung nhìn (Perspective + Top/Front/Side) khi căn chỉnh kiến trúc.
15. **Asset Scatter Painter & Physics Drop-to-Ground (`End`)**: Cọ quét rải đạo cụ ngẫu nhiên kích thước/góc xoay, kết hợp phím `End` thả vật thể khớp sát bề mặt bên dưới.
16. **Scene Ruler, Protractor & Character Clearance Gauge**: Thước đo mét, đo góc và mô hình chuẩn kích thước nhân vật để kiểm tra độ rộng cửa, bậc thang, hành lang.
17. **Inspector Lock, Multi-Edit & Component Presets**: Khóa bảng Inspector khi kéo thả tham chiếu, chỉnh sửa đồng loạt nhiều entity và lưu/nạp cấu hình Component mẫu.
18. **Nested Prefabs & Visual Override Diff Viewer**: Prefab lồng nhiều cấp kèm bảng đối chiếu trực quan những thuộc tính đã chỉnh khác với bản gốc.
19. **Hierarchy Color Folders, Layer Matrix & Quick Isolate (`Shift+H`)**: Thư mục phân nhóm có màu, khóa click theo Layer (tránh chọn nhầm nền) và cô lập nhanh đối tượng đang làm việc.
20. **Visual Undo/Redo History Stack Browser**: Danh sách lịch sử chỉnh sửa cho phép nhảy ngược trực tiếp về bất kỳ mốc thao tác nào.

### Nhóm 3: Physics, Animation & Rigging Thực Chiến (21–30)
21. **Active Ragdoll & Physics Hit-Reaction Blending**: Bộ xương vật lý chuyển mượt từ animation sang ngã đổ ragdoll hoặc giật phản xạ khi trúng lực va chạm.
22. **F-Curve Animation Keyframe Bezier Editor**: Chỉnh tay tiếp tuyến cong (Auto, Clamped, Free Handles) cho từng trục chuyển động trong Timeline.
23. **2D Directional Blend Tree Visualizer**: Đồ thị 2D điều phối mượt Idle / Walk / Run / Strafe trái-phải theo vector vận tốc với trọng số tam giác trực quan.
24. **Procedural Look-At Aim Offset & Head/Spine Tracking**: Xử lý xoay đầu và thân trên nhân vật mượt theo mục tiêu hoặc hướng ngắm trong giới hạn góc sinh học.
25. **Avatar Bone Masking (Upper/Lower Body Split Layers)**: Tách lớp chuyển động (chân chạy trong khi tay đang nạp đạn, vung kiếm hoặc cầm đuốc).
26. **Verlet Rope, Cable & Chain Component**: Dây cáp, xích treo giữa hai điểm neo có độ võng vật lý, rung theo gió và tương tác va chạm.
27. **Structural Stress Graph for Pre-Fractured Meshes**: Tính toán lực đỡ liên kết giữa các mảnh vỡ — phá chân cột sẽ kéo sập phần trần phía trên theo trọng lực.
28. **Pro Character Controller (Step-Offset, Slope Limit & Moving Platform)**: Leo bậc thang mượt, trượt trên dốc đứng và bám dính ổn định trên thang máy/tàu di chuyển.
29. **16x16 Collision Layer Matrix & Physics Material Combine**: Ma trận bật/tắt va chạm giữa các nhóm đối tượng và quy tắc kết hợp ma sát/độ nảy (Min/Average/Max).
30. **Multi-Track Cutscene Sequencer**: Trình dựng cắt cảnh đồng bộ đường ray Camera, FOV, âm thanh, phụ đề, fade màn hình và trigger gameplay trên cùng một trục thời gian.

### Nhóm 4: Gameplay, AI, Audio & Scripting Studio (31–40)
31. **Live Visual Node Debugger (Breakpoints & Value Watch)**: Theo dõi luồng chạy phát sáng theo thời gian thực trên Visual Script, Behavior Tree và Animator kèm giá trị biến.
32. **Hot-Reload C# Script with Runtime State Preservation**: Cập nhật code C# ngay trong lúc đang Play Mode mà không làm mất vị trí hay chỉ số gameplay hiện tại.
33. **AI Crowd Avoidance (RVO) & Patrol Waypoint Spline**: Đám đông NPC tự tránh va chạm nhau mượt mà và công cụ vẽ tuyến tuần tra có thời gian dừng/quan sát tại từng điểm.
34. **AI Sensory Perception (Sight LOS, Hearing & Memory Decay)**: Nhận thức AI chuẩn stealth/hành động: tầm nhìn bị che bởi vật cản, nghe tiếng bước chân/nổ và suy giảm mức báo động theo thời gian.
35. **Inventory Grid, Equipment Slots & Weighted Loot Table Editor**: Trình thiết kế kho đồ theo ô/trọng lượng, khe trang bị nhân vật và bảng tỉ lệ rơi vật phẩm.
36. **Modular Quest Objective Graph & Minimap/Compass Markers**: Hệ thống nhiệm vụ đa nhánh tự động đồng bộ điểm đánh dấu mục tiêu lên Minimap và la bàn HUD.
37. **Studio Audio Mixer Console (Buses, VU Meters, Ducking & Snapshots)**: Bàn trộn âm thanh Master/SFX/Music/Voice có đo dB trực tiếp, tự nén nhạc nền khi có hội thoại và chuyển snapshot theo vùng.
38. **Input Action Map & Gamepad/Touch Virtual Stick Builder**: Gán tổ hợp phím, tinh chỉnh Deadzone/Sensitivity tay cầm và sinh bộ nút/joystick ảo cho màn hình cảm ứng.
39. **Thumbnail Save-Game Slots & Deterministic Replay File Export**: Lưu tiến trình chơi kèm ảnh chụp khung hình lúc lưu và xuất tập tin replay để tái hiện chính xác lỗi gameplay.
40. **No-Code Scriptable Event Channels & Scene Signal Linker**: Kênh sự kiện trung gian cho phép nối dây trực tiếp trên Scene (Công tắc → Cửa + Đèn + Âm thanh) không cần viết code.

### Nhóm 5: Hiệu Năng, Streaming, Multiplayer & Publishing (41–50)
41. **HLOD (Hierarchical LOD) & Static Mesh Batch Combiner**: Gộp nhóm mesh tĩnh cùng vật liệu để giảm Draw Call và sinh mô hình HLOD gộp cho khu vực xa.
42. **Texture Atlas Packer & Mipmap Streaming Budgeter**: Đóng gói các texture nhỏ thành Atlas và tự động cân bằng độ phân giải mipmap theo ngân sách VRAM.
43. **GPU Frame Budgeter & Dynamic Resolution Scaling (DRS)**: Tự điều chỉnh tỉ lệ render (70%–100%) để giữ vững 60/120 FPS kèm bảng phân bổ ms từng render pass.
44. **Off-Thread Web Worker Importer & Meshopt/Draco Compression**: Xử lý nạp và tối ưu geometry/texture trên Worker riêng để Editor không bị khựng khi import asset nặng.
45. **Multiplayer Lobby Browser & Server-Authoritative Rollback Netcode**: Phòng chờ trực tuyến qua WebSocket (tạo phòng, khóa phòng, ping thực) kết hợp Client Prediction và Server Rollback.
46. **Spatial Proximity Comms & Netcode Packet Sniffer**: Kênh giao tiếp theo cự ly 3D trong Play Mode kèm biểu đồ soi băng thông (RTT, Packet Loss, Bytes/s).
47. **Automated Flythrough Benchmark & Stress-Test Suite**: Kịch bản kiểm thử tự động bay qua điểm nặng và sinh hàng loạt vật thể để xuất báo cáo P99 Frame Time.
48. **Multi-Target Build Profiles (PWA Offline, Desktop Shell, Mobile Touch)**: Hồ sơ đóng gói tùy biến theo thiết bị (bật offline cache, nén gói tài nguyên, tự kích hoạt touch controls).
49. **Runtime Developer Command Console (`~`) & Telemetry Overlay**: Bảng dòng lệnh ngay trong bản game đã build (`timescale`, `noclip`, `spawn`, `stat unit`) phục vụ QA kiểm thử nhanh.
50. **Studio Extension Registry, Custom Keymaps & Workspace Profiles**: Quản lý bật/tắt module mở rộng, tùy biến bộ phím tắt (Unity/Unreal/Blender style) và lưu preset theo dự án.

---

## 3. User Experience & Visual Design

- **Bố cục giữ nguyên tính kỷ luật của Workspace 3D**:
  - Viewport 3D luôn là tâm điểm chiếm trọn vùng trung tâm; các công cụ mới (Spline, Greybox, Ruler, Frame Debugger, Quad Split) mở dưới dạng thanh công cụ nổi gọn nhẹ (`bg-black/45 backdrop-blur-sm border border-white/10`) không che khuất vùng làm việc chính.
  - Các trình biên tập chuyên sâu (F-Curve Editor, 2D Blend Tree, Audio Mixer, Quest/Inventory Editor, Netcode Sniffer) tích hợp vào hệ thống tab của **Bottom Dock** và **Core Systems**, tuân thủ mật độ hiển thị chuẩn công cụ kỹ thuật: số liệu dùng `tabular-nums`, nền tối trung tính (60%), bề mặt phân tách bằng viền mảnh 1px (30%), và màu nhấn tập trung ở trạng thái đang kích hoạt (10%).
- **Phản hồi tức thì & An toàn thao tác**:
  - Mọi tương tác kéo tiếp tuyến Bezier, vẽ Spline, đặt Bookmark Camera hay rà từng Pass trong Frame Debugger phản hồi mượt, có trạng thái rỗng/đang tải rõ ràng và gắn vào Undo History.

---

## 4. Key Product Decisions & Trade-Offs

- **Ưu tiên công cụ thủ công chuyên sâu thay vì AI tự động hóa toàn bộ**:
  - *Lựa chọn*: Tập trung tài nguyên vào Spline, Greybox, Bezier Curve, Bone Mask, Mixer, Frame Debugger và Profiler thay vì tạo thêm nhiều hộp thoại sinh nội dung bằng AI.
  - *Lý do*: Trong sản xuất game thực tế, khả năng tinh chỉnh chính xác từng tham số (deterministic control) quyết định chất lượng sản phẩm cuối; công cụ thủ công giúp kiểm soát 100% kết quả.
- **Triển khai cuốn chiếu theo 5 Wave thay vì sửa ồ ạt một lượt**:
  - *Lý do*: 50 tính năng chạm tới toàn bộ pipeline render, physics, UI dock và server netcode. Chia thành 5 Wave cân bằng (10 tính năng/Wave) giúp kiểm soát lỗi biên dịch, giữ ổn định hệ thống hiện hữu và kiểm thử thực tế ngay sau mỗi đợt.
- **Đưa tác vụ nặng ra Web Worker & tái sử dụng buffer**:
  - *Lý do*: Đảm bảo HLOD batching, Texture Atlas, Import model hay Stress Graph không làm đóng băng khung hình của Editor.

---

## 5. Technical Architecture & Data Strategy

```
┌───────────────────────────────────────────────────────────────────────────┐
│                         ORVEX STUDIO WORKSPACE UI                         │
│  ┌──────────────┐   ┌─────────────────────────────┐   ┌────────────────┐  │
│  │  Hierarchy   │   │    Viewport 3D & Overlays   │   │   Inspector    │  │
│  │ Folders/Layer│◄──┤ Spline · Greybox · QuadView │──►│ Lock/MultiEdit │  │
│  └──────┬───────┘   │ FrameDebugger · Stencil/SSR │   │ PrefabDiff/LUT │  │
│         │           └──────────────┬──────────────┘   └───────┬────────┘  │
│         └──────────────────────────┼──────────────────────────┘           │
│                                    ▼                                      │
│  ┌─────────────────────────────────────────────────────────────────────┐  │
│  │              Bottom Dock & Specialized Editors                      │  │
│  │  F-Curve · 2D BlendTree · Cutscene · AudioMixer · Quest/Inventory   │  │
│  │  Live Node Debugger · Collision Matrix · Netcode Sniffer · History  │  │
│  └─────────────────────────────────┬───────────────────────────────────┘  │
└────────────────────────────────────┼──────────────────────────────────────┘
                                     ▼
┌───────────────────────────────────────────────────────────────────────────┐
│                     CORE ENGINE & RUNTIME PIPELINE                        │
│  ┌──────────────────┐  ┌──────────────────────┐  ┌─────────────────────┐  │
│  │ RenderPipeline   │  │ Physics & Animation  │  │ Gameplay & Systems  │  │
│  │ Probes/SSR/Froxel│  │ Ragdoll · VerletRope │  │ RVO · Sensory · Bus │  │
│  │ LUT · HLOD · DRS │  │ Step/Slope · BoneMask│  │ HotReload · Console │  │
│  └────────┬─────────┘  └──────────┬───────────┘  └──────────┬──────────┘  │
└───────────┼───────────────────────┼─────────────────────────┼─────────────┘
            ▼                       ▼                         ▼
┌──────────────────────┐  ┌──────────────────────┐  ┌───────────────────────┐
│   Web Worker Pool    │  │   Scene & Prefab     │  │  Multiplayer Server   │
│ Asset/Meshopt/Atlas  │  │  Serializable Schema │  │ WS Lobby & Rollback   │
└──────────────────────┘  └──────────────────────┘  └───────────────────────┘
```

### Mô hình dữ liệu & Luồng trạng thái chính
- **Mở rộng Scene & Component Schema**: Thêm các cấu trúc dữ liệu tuần tự hóa được cho `SplineComponent`, `ReflectionProbe`, `FogVolume`, `RagdollRig`, `RopeVerlet`, `BoneMask`, `AudioMixerState`, `QuestGraph`, `CollisionMatrix` và `EventChannel` để mọi tính năng đều lưu/tải trọn vẹn cùng Scene và xuất ra standalone build.
- **Tương tác & Phản hồi đa chiều**:
  - *Viewport Tools* (Spline, Greybox, Vertex Snap, Ruler) thao tác trực tiếp trên Raycaster & Transform Gizmo, ghi nhận từng bước vào **History Stack** để tua ngược.
  - *Runtime Systems* (Active Ragdoll, Character Step/Slope, AI Sensory, Event Bus, DRS, Runtime Console) chỉ kích hoạt mô phỏng khi vào Play Mode hoặc Benchmark, trả sạch trạng thái gốc khi bấm Stop (riêng Hot-Reload C# giữ trạng thái theo tùy chọn).
  - *Multiplayer & Build*: Dùng máy chủ WebSocket hiện tại làm nguồn chân lý cho Lobby Browser, Rollback Netcode và Packet Sniffer; đồng thời mở rộng trình đóng gói build để nhúng đầy đủ cấu hình Mixer, Input Map và Runtime Console vào game xuất xưởng.

---

## Kế Hoạch Triển Khai Đề Xuất (5 Waves)

1. **Wave 1 — Nền Tảng Thị Giác & Editor Precision (10 tính năng)**: Frame Debugger, Stencil Outline/X-Ray, LUT & Histogram, Multi-Select/Pivot/Vertex Snap (`V`), Camera Bookmarks + Quad Split, Inspector Lock/Multi-Edit, Undo History Browser, Collision Matrix, Pro Character Controller, Runtime Dev Console (`~`).
2. **Wave 2 — Level Design & Graphics Nâng Cao (10 tính năng)**: Spline Road/River Tool, Greybox Blockout, Asset Painter + Drop (`End`), Ruler/Clearance Gauge, Reflection Probes/Planar Mirror, SSR, Froxel Fog Volumes, Height-Blended PBR, Volumetric Clouds, Light Cookies/IES.
3. **Wave 3 — Animation, Physics & Cutscene (10 tính năng)**: F-Curve Bezier Editor, 2D Blend Tree Visualizer, Bone Masking, Look-At Aim Offset, Active Ragdoll, Verlet Rope/Cable, Pre-Fracture Stress Graph, Ribbon Particle Trails, Multi-Track Cutscene Sequencer, Nested Prefab Diff Viewer.
4. **Wave 4 — Gameplay, AI, Audio & Scripting Pro (10 tính năng)**: Live Visual Node Debugger, C# Hot-Reload Preserve State, AI RVO Crowd + Patrol Spline, AI Sight/Hearing/Memory, Inventory & Loot Editor, Quest Graph + Minimap Markers, Audio Mixer Console, Input Action + Touch Stick Builder, Save Thumbnail + Replay Export, No-Code Event Channels.
5. **Wave 5 — Tối Ưu, Multiplayer & Đóng Gói Studio (10 tính năng)**: HLOD & Static Batcher, Texture Atlas & Mipmap Budgeter, GPU Frame Budgeter & DRS, Web Worker Importer, WS Lobby & Rollback Netcode, Spatial Comms & Packet Sniffer, Automated Flythrough Benchmark, Multi-Target Build Profiles, Hierarchy Layers/Color Folders, Extension Registry & Custom Keymaps.
