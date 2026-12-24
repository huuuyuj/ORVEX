# Kế hoạch Nâng cấp & Kiểm tra Toàn diện ORVEX (NovaEngine)

Kế hoạch này tổ chức quy trình rà soát, sửa lỗi thực tế, siết chặt an toàn backend, đồng bộ schema ECS giữa Web TypeScript và Native C++20, đồng thời **bổ sung đầy đủ bảng đề xuất đúng 100 tính năng nâng cấp MỚI** (không AI, đối chiếu chống trùng với `CoreSystems`, `NextGen30`, `NextWave50`, `Horizon100`, `StudioUpgrade`). Mọi thay đổi giữ nguyên tương thích ngược cho scene v1–v4 và tuyệt đối không chạm vào các tính năng/endpoint AI hay Copilot.

## Quyết định đã xác nhận & Lưu ý quan trọng

> [!IMPORTANT] Các lựa chọn đã được xác nhận trước khi thực thi.

- **Nơi trình bày 100 tính năng**: Đầy đủ bảng 1–100 được đặt ngay trong bản kế hoạch này để bạn duyệt trực tiếp, và sẽ được đối chiếu lại trong báo cáo cuối sau khi hoàn tất thực thi.
- **Trọng tâm chuyên môn**: Ưu tiên chiều sâu kỹ thuật cho **Animation & Rigging (14 mục)**, **Renderer & Shading / ShaderGraph (14 mục)**, **Native C++20 Parity (11 mục)**, cùng các công cụ 3D, Physics, World/Terrain/CSG, Core/ECS, Audio, Gameplay/Scripting, LiveSync và Asset Pipeline.
- **Khóa đồng thời `activeProjectRoot`**: Giữ một project root đang hoạt động và khóa tuần tự bằng async mutex khi tạo/mở/xóa dự án hoặc re-arm watcher, kèm phạm vi `projectRoot` trên sự kiện LiveSync.
- **Trung thực về môi trường C++20**: Môi trường hiện có `g++ 12.2.0` và `make`, nhưng chưa có `cmake` và các thư viện FetchContent ngoài (`glm`, `nlohmann/json`, `JoltPhysics`, `glfw`, `glad`, `imgui`). Kiểm chứng C++20 sẽ nêu rõ giới hạn tĩnh vs biên dịch/liên kết thực tế.

> [!WARNING] Vùng cấm tuyệt đối: Không chỉnh sửa, không thêm mới và không đề xuất tính năng liên quan đến AI, Gemini API, Copilot, hay các endpoint `/api/ai/*` và `/api/horizon/ai/*`.

---

## 1. Bảng Đề xuất 100 Tính năng Nâng cấp MỚI (Không AI, Không trùng lặp)

> [!NOTE] Tất cả 100 tính năng dưới đây đã được đối chiếu chéo với danh sách trong `engineSystems80`, `upgradeRoadmap60`, `studioWave1`, `nextGen30`, `nextWave50` và `horizon100` để đảm bảo mỗi mục là một năng lực kỹ thuật **chưa có** trong codebase.

| STT | Tên tính năng | Nhóm | Giá trị kỹ thuật | Độ ưu tiên | Phạm vi |
| ---: | --- | --- | --- | :---: | --- |
| 1 | Archetype Chunked ECS Storage | Core/ECS | Lưu component liên tiếp theo archetype chunk 16KB giúp tăng cache locality khi duyệt hàng nghìn entity | P0 | Web TS / C++20 |
| 2 | Command Buffer Ghi trễ (Deferred ECB) | Core/ECS | Xếp hàng spawn/destroy/add-remove component và commit cuối tick tránh invalidate iterator | P0 | Web TS / C++20 |
| 3 | Reactive Component Change-Version Filter | Core/ECS | Gắn version counter per-chunk để system chỉ xử lý entity vừa thay đổi transform/material | P1 | Web TS / C++20 |
| 4 | Sparse-Set Tag & Relationship Indexing | Core/ECS | Truy vấn O(1) theo cặp quan hệ (ChildOf, Targets, MountedOn) thay vì quét tuyến tính scene | P1 | Web TS / C++20 / Schema |
| 5 | Deterministic Entity Creation Order & Free-List | Core/ECS | Tái sử dụng slot ID với generation counter chống dangling reference sau DestroyEntity | P0 | Web TS / C++20 |
| 6 | Component Field Binary Patch Stream | Core/ECS | Serialize diff theo bitmask field phục vụ Undo dung lượng nhỏ và đồng bộ snapshot nhanh | P1 | Web TS / C++20 / Schema |
| 7 | Scene Singleton Resource Registry | Core/ECS | Đăng ký tài nguyên toàn cục có kiểu (TimeConfig, WeatherState, WindField) tách khỏi entity giả | P1 | Web TS / C++20 / Schema |
| 8 | Strict Schema Migration Chain Tester (v1→v5) | Core/ECS | Bộ kiểm tra bất biến tự động chuyển tiếp dữ liệu mẫu từng phiên bản scene cũ không rơi field | P0 | Web TS / C++20 / Schema |
| 9 | ShaderGraph Custom HLSL/GLSL Typed Struct Ports | Renderer & Shading | Cho phép node ShaderGraph truyền/nhận `struct` dữ liệu (PBRSurface, WaveSample) giữa các node | P1 | Web TS / Schema |
| 10 | ShaderGraph Matrix2x2/3x3 & TBN Basis Nodes | Renderer & Shading | Cung cấp node xây dựng/nhân ma trận xoay UV, Tangent-Bitangent-Normal và biến đổi không gian | P0 | Web TS |
| 11 | ShaderGraph Texture Array (`sampler2DArray`) Node | Renderer & Shading | Lấy mẫu mảng texture nhiều lớp trong một draw call, giảm bind slot cho terrain/props | P1 | Web TS / C++20 |
| 12 | ShaderGraph Loop / Unrolled FBM Iterator Node | Renderer & Shading | Khối lặp có giới hạn biên dịch ra `for` an toàn cho raymarch/cellular/multi-octave noise | P1 | Web TS |
| 13 | ShaderGraph Derivative (`dFdx`/`dFdy`/`fwidth`) Anti-Alias Node | Renderer & Shading | Lọc răng cưa biên procedural grid, checker và alpha-test theo mật độ pixel màn hình | P0 | Web TS |
| 14 | ShaderGraph Screen-Position & Depth-Fade Soft Particle Node | Renderer & Shading | Làm mềm vùng giao cắt khói/nước/forcefield với geometry dựa trên linear scene depth | P0 | Web TS / C++20 |
| 15 | ShaderGraph Vertex-Color & Custom Attribute (`uv2`/`uv3`) Node | Renderer & Shading | Đọc trực tiếp kênh màu đỉnh và bộ UV phụ cho blend rêu, AO đỉnh và shader hiệu ứng | P0 | Web TS / C++20 |
| 16 | ShaderGraph Live Preview Mesh Switcher (Sphere/Plane/Cloth/Torus) | Renderer & Shading | Kiểm tra biến dạng đỉnh, refraction và alpha-cutout trên đúng hình học mục tiêu ngay trong graph | P1 | Web TS |
| 17 | ShaderGraph Static Branch Keyword Compilation | Renderer & Shading | Tạo `#define` từ boolean parameter để cắt bỏ nhánh shader chết thay vì đánh giá `if` động | P1 | Web TS / C++20 |
| 18 | ShaderGraph Bidirectional GLSL ↔ WGSL Validator | Renderer & Shading | Kiểm tra lỗi kiểu và mismatch semantic đồng thời trên cả hai backend GLSL ES3 và WGSL | P0 | Web TS |
| 19 | Dual-Quaternion / Anisotropic GGX Clearcoat Lobe | Renderer & Shading | Bổ sung roughness bất đẳng hướng (tangent/bitangent) cho kim loại xước, lụa và đĩa quay | P1 | Web TS / C++20 |
| 20 | Order-Independent Transparency (WBOIT) Pass | Renderer & Shading | Trộn chính xác nhiều lớp kính/hạt/khói chồng lấn mà không cần sort từng tam giác trên CPU | P1 | Web TS / C++20 |
| 21 | Depth Pre-Pass & Hi-Z Pyramid Occlusion Buffer | Renderer & Shading | Xây mipmap độ sâu phân cấp để loại sớm cụm mesh bị che khuất hoàn toàn sau tường | P1 | Web TS / C++20 |
| 22 | Blue-Noise Dithered Alpha Fade & TAA Jitter Sequence | Renderer & Shading | Thay stipple Bayer thô bằng texture blue-noise 64×64 cho fade LOD mượt và ít nhấp nháy | P2 | Web TS / C++20 |
| 23 | Continuous Collision Sweep for Capsules & Convex Hulls | Physics & Collision | Quét va chạm liên tục cho hình bao capsule/convex giảm xuyên tường ở vận tốc cao hơn AABB | P0 | Web TS / C++20 |
| 24 | Persistent Contact Manifold Cache | Physics & Collision | Lưu tối đa 4 điểm tiếp xúc và xung lượng khung trước (warm-starting) giúp chồng hộp đứng vững | P0 | C++20 / Web TS |
| 25 | Sweep-and-Prune (SAP) Broadphase Profiler View | Physics & Collision | Theo dõi cặp AABB chồng lấn và trực quan hóa chi phí broadphase theo từng trục X/Y/Z | P2 | Web TS / C++20 |
| 26 | Anisotropic Surface Friction Tensor | Physics & Collision | Thiết lập ma sát dọc/ngang khác nhau cho ván trượt, băng trượt, bánh răng và băng tải | P1 | Web TS / C++20 / Schema |
| 27 | Conveyor & Kinematic Surface Velocity Field | Physics & Collision | Truyền vận tốc tiếp tuyến từ mặt collider động sang rigidbody/character đứng bên trên | P1 | Web TS / C++20 / Schema |
| 28 | Multi-Material Physics Layer Collision Matrix | Physics & Collision | Bảng bật/tắt va chạm 32×32 giữa các layer (Player, Debris, Projectile, Sensor, Trigger) | P0 | Web TS / C++20 / Schema |
| 29 | Ragdoll Self-Collision Exclusion Graph | Physics & Collision | Loại cặp xương liền kề tránh rung lắc bùng nổ năng lượng trong chuỗi khớp tay/chân/cột sống | P1 | Web TS / C++20 |
| 30 | Fixed-Substep Physics Determinism Checksum | Physics & Collision | Tính mã băm CRC64 trạng thái body sau mỗi tick để phát hiện sai lệch giữa hai máy/phiên | P2 | Web TS / C++20 |
| 31 | Quaternion Squad / Dual-Quaternion Skinning (DQS) | Animation & Rigging | Loại bỏ biến dạng "kẹo xoắn" (candy-wrapper) ở vai, cổ tay và hông khi xoay xương lớn | P0 | Web TS / C++20 |
| 32 | Space-Switching Constraint Solver (World/Hand/Spine) | Animation & Rigging | Chuyển đổi mượt không giật vị trí khi nhân vật cầm/đặt vũ khí hoặc bám vào vật chuyển động | P0 | Web TS / C++20 / Schema |
| 33 | Animation Curve Euler-to-Quaternion Continuity Filter | Animation & Rigging | Khử bước nhảy gimbal 180°/360° tự động khi import FBX/BVH hoặc nội suy keyframe góc lớn | P0 | Web TS / C++20 |
| 34 | Weighted Tangent Handle Bezier Solver (Non-Uniform X) | Animation & Rigging | Hỗ trợ cả độ dốc lẫn độ dài tay cầm ngang trong Graph Editor cho ease/overshoot chuẩn DCC | P0 | Web TS / C++20 / Schema |
| 35 | Animation Sync Groups & Phase-Locked Footstep Blending | Animation & Rigging | Khóa pha trái/phải khi blend Walk↔Run↔Strafe tránh trượt chân khi chuyển tốc độ | P0 | Web TS / C++20 |
| 36 | Inertialization Transition Blending | Animation & Rigging | Chuyển tiếp giữa hai tư thế bằng đa thức bậc 5 trên offset vận tốc, chỉ cần evaluate 1 clip sau cắt | P0 | Web TS / C++20 |
| 37 | Multi-Channel Morph Target Delta Compression (16-bit) | Animation & Rigging | Nén vị trí/pháp tuyến blendshape khuôn mặt theo sparse delta giảm mạnh RAM và thời gian upload | P1 | Web TS / C++20 |
| 38 | Skeletal Twist-Bone Decomposition Node | Animation & Rigging | Tự động tách góc xoắn quanh trục cẳng tay/đùi sang xương phụ để cơ bắp giữ thể tích tự nhiên | P1 | Web TS / C++20 |
| 39 | Distance-Matching Stop & Start Evaluator | Animation & Rigging | Khớp khoảng cách phanh còn lại trên quỹ đạo với frame phù hợp trong clip Stop giảm trượt chân | P1 | Web TS / C++20 |
| 40 | Pose Mirroring Plane & Bone-Axis Remap Editor | Animation & Rigging | Lật đối xứng tư thế Left↔Right theo bất kỳ mặt phẳng/trục xương gốc mà không đảo sai chiều | P1 | Web TS |
| 41 | Animation Layer Override vs Additive Weight Curves | Animation & Rigging | Điều khiển trọng số từng layer (aim, recoil, breathing) theo đường cong gắn trên timeline | P1 | Web TS / C++20 / Schema |
| 42 | Pole-Vector Auto-Stabilizer cho Two-Bone IK | Animation & Rigging | Tính vector cực mượt tránh lật đột ngột đầu gối/khuỷu tay khi target đi qua trục duỗi thẳng | P0 | Web TS / C++20 |
| 43 | Timeline Onion-Skinning Ghost Poses (Prev/Next Frames) | Animation & Rigging | Hiển thị bóng mờ khung hình trước/sau trong Viewport 3D để tinh chỉnh spacing và arc chuyển động | P1 | Web TS |
| 44 | Animation Clip Compression & Constant-Track Stripping | Animation & Rigging | Loại bỏ kênh xương bất động và hạ mẫu thông minh khi đóng gói asset animation | P2 | Web TS / C++20 |
| 45 | CSG Live Non-Destructive Boolean Tree (Union/Diff/Intersect) | World/Terrain/CSG | Lưu cây phép toán khối để chỉnh sửa kích thước cửa, hốc tường bất kỳ lúc nào không phá lưới gốc | P0 | Web TS / C++20 / Schema |
| 46 | Triplanar Steep-Cliff Seam-Free Terrain Blending | World/Terrain/CSG | Phóng chiếu texture theo 3 trục trên vách dựng đứng loại bỏ hiện tượng kéo giãn UV heightfield | P0 | Web TS / C++20 |
| 47 | World-Origin Rebasing (Floating Origin) | World/Terrain/CSG | Dịch gốc tọa độ theo camera khi đi xa >4km để khử rung giật float32 trong thế giới mở | P1 | Web TS / C++20 |
| 48 | Terrain Hole Mask Bitfield (Caves/Basements) | World/Terrain/CSG | Đục lỗ chính xác từng ô heightfield cho cửa hang và tầng hầm mà vẫn giữ đồng bộ collider | P1 | Web TS / C++20 / Schema |
| 49 | Clipmap Continuous Terrain LOD Ring | World/Terrain/CSG | Vẽ địa hình rộng lớn bằng các vòng lưới đồng tâm dịch theo camera không tạo nứt mép (T-junction) | P1 | Web TS / C++20 |
| 50 | Spline Cross-Section Lofting (Curb/Guardrail/Tunnel) | World/Terrain/CSG | Quét biên dạng 2D tùy chỉnh dọc spline có UV chạy theo chiều dài phục vụ cầu, lan can, ống dẫn | P1 | Web TS |
| 51 | Deterministic Poisson-Disk Scatter Volume | World/Terrain/CSG | Rải đá/cây theo khoảng cách tối thiểu đều nhau tránh chồng lấn mô hình trên sườn dốc | P1 | Web TS / C++20 |
| 52 | Baked Ambient-Occlusion & Cavity Heightfield Layer | World/Terrain/CSG | Tính sẵn AO thung lũng và góc lõm địa hình giúp tăng chiều sâu cảnh ngoài trời ít tốn GPU | P2 | Web TS |
| 53 | Audio Voice Virtualization & Priority Stealing | Audio | Giữ giới hạn kênh phát thật (VD 32 voices), tự động ảo hóa âm xa mà vẫn theo dõi vị trí phát | P0 | Web TS / C++20 |
| 54 | Multi-Point Ambisonics (FOA) Panning Decoder | Audio | Mã hóa/giải mã trường âm 3D bậc nhất xoay mượt theo orientation của đầu/camera listener | P2 | Web TS |
| 55 | Dynamic DSP Parameter Smoothing (Click-Free Ramp) | Audio | Chuyển mượt gain/cutoff/pitch theo ramp ngắn tránh tiếng "pop/click" khi thay đổi đột ngột | P0 | Web TS / C++20 |
| 56 | Audio Attenuation Curve Editor (Linear/Log/Custom) | Audio | Cho phép vẽ đường cong suy giảm âm lượng và bộ lọc thông thấp theo khoảng cách nguồn phát | P1 | Web TS / Schema |
| 57 | Loop-Point Sample-Accurate Intro+Sustain Markers | Audio | Chuyển liền mạch từ đoạn mở đầu sang vòng lặp nền mà không bị trễ frame của trình duyệt | P1 | Web TS / C++20 |
| 58 | Live Audio Spectrum & Peak Loudness (LUFS) Meter | Audio | Hiển thị RMS/Peak/LUFS theo từng bus Mixer hỗ trợ cân bằng âm lượng chuẩn xuất bản | P2 | Web TS |
| 59 | Deterministic Coroutine Scheduler (WaitForSeconds/FixedUpdate) | Gameplay & Scripting C# | Thực thi tác vụ nhiều frame có thể tạm dừng/hủy theo vòng đời entity trong C# VM | P0 | Web TS / C++20 |
| 60 | Script Execution Order Dependency Graph | Gameplay & Scripting C# | Khai báo `[DefaultExecutionOrder]` đảm bảo Input → Controller → Camera chạy đúng thứ tự | P0 | Web TS / C++20 / Schema |
| 61 | Strongly-Typed Event Channel Assets (ScriptableEvent) | Gameplay & Scripting C# | Kênh sự kiện dạng asset không cần hardcode chuỗi tên, chống lỗi gõ sai khi refactor | P1 | Web TS / C++20 / Schema |
| 62 | Generic Object Reference Picker with Component Filter | Gameplay & Scripting C# | Chỉ cho kéo/chọn entity có đúng component yêu cầu (VD `Camera`, `Collider`, `Animator`) | P1 | Web TS |
| 63 | Safe Fixed-Tick Timer Wheel & Cooldown Pool | Gameplay & Scripting C# | Quản lý hàng trăm timer/cooldown theo tick cố định không cấp phát closure mỗi frame | P1 | Web TS / C++20 |
| 64 | State Snapshot Serialization cho Script Instance | Gameplay & Scripting C# | Lưu/khôi phục giá trị field public/SerializeField khi hot-reload hoặc đổi scene additive | P0 | Web TS / C++20 |
| 65 | Scene-Wide Input Buffering Conflict Inspector | Gameplay & Scripting C# | Phát hiện hai action cùng map trùng phím hoặc đè nút hệ thống ngay khi chỉnh Input Map | P2 | Web TS |
| 66 | Script Memory & Allocation Budget Warning | Gameplay & Scripting C# | Cảnh báo các lệnh cấp phát lặp lại bên trong `OnUpdate`/`OnFixedUpdate` trong C# VM | P2 | Web TS / C++20 |
| 67 | WebSocket Message Framing, Rate-Limit & Payload Guard | Networking/LiveSync | Giới hạn tốc độ gói, kích thước frame và kiểm tra schema envelope chống flood/crash phòng | P0 | Web TS / C++20 |
| 68 | Entity Ownership Transfer Handshake (Sequence-Token) | Networking/LiveSync | Bàn giao quyền điều khiển object giữa các client có xác nhận token chống race condition | P1 | Web TS / C++20 |
| 69 | Quantized Smallest-Three Quaternion Rotation Packing | Networking/LiveSync | Nén quaternion 16 bytes xuống 6 bytes giữ sai số góc <0.05° tiết kiệm băng thông delta | P0 | Web TS / C++20 |
| 70 | Adaptive Send-Rate & Jitter Buffer Estimator | Networking/LiveSync | Tự động giãn tần số snapshot theo băng thông và ước lượng RTT jitter giảm giật nhân vật | P1 | Web TS / C++20 |
| 71 | Project-Scoped LiveSync Channel Isolation | Networking/LiveSync | Tách biệt hoàn toàn sự kiện asset/script/scene theo từng `projectRoot` tránh phát chéo dự án | P0 | Web TS |
| 72 | Reconnect State Catch-Up với Sequence Watermark | Networking/LiveSync | Khi mất mạng ngắn hạn, client chỉ nhận lại các delta thiếu thay vì tải lại toàn bộ scene | P1 | Web TS / C++20 |
| 73 | Network Packet Loss & Latency Chaos Simulator | Networking/LiveSync | Giả lập ping cao, jitter và rớt gói 1–20% ngay trong editor để kiểm chứng prediction | P2 | Web TS |
| 74 | Dockable Split Ratio Persistence & Panel Restore Guard | Editor UX & Profiling | Lưu chính xác tỷ lệ chia khung theo độ phân giải và tự kẹp ngưỡng tránh biến mất panel | P1 | Web TS |
| 75 | Non-Modal Progress & Cancellation Token Bar | Editor UX & Profiling | Hiển thị tiến trình bake/export/import có nút hủy an toàn không khóa giao diện editor | P1 | Web TS |
| 76 | Shader Compile Time & Pipeline Stall Tracker | Editor UX & Profiling | Ghi nhận thời điểm compilation stutter trên WebGL/WebGPU kèm tên node/material gây khựng | P1 | Web TS |
| 77 | Live Draw-Call Batching Diagnostics (Break Reasons) | Editor UX & Profiling | Báo chính xác lý do không gộp batch (khác shader, uniform, blend mode, double-sided) | P1 | Web TS |
| 78 | Multi-Property Copy/Paste Component Values | Editor UX & Profiling | Sao chép toàn bộ thông số một component hoặc chỉ các field đã chỉnh để dán hàng loạt | P1 | Web TS |
| 79 | Viewport Focus-Frame Bounds Fit (Animated Damping) | Editor UX & Profiling | Canh khung camera vừa khít bounding box của tập entity đa chọn với chuyển động giảm chấn mượt | P1 | Web TS |
| 80 | Unsaved Dirty-State Breadcrumb & Per-Asset Indicator | Editor UX & Profiling | Đánh dấu rõ scene/script/shadergraph/material nào chưa lưu kèm nút Save All một chạm | P1 | Web TS |
| 81 | Numeric Scrubber Sensitivity (Shift Fine / Ctrl Snap) | Editor UX & Profiling | Cho phép kéo thanh số với bước 0.01 (Shift) hoặc làm tròn bước (Ctrl) trên toàn Inspector | P1 | Web TS |
| 82 | Content-Addressed Asset Cache (SHA-256 Deduplication) | Asset Pipeline/Build/Export | Tránh đóng gói lặp nhiều bản copy texture/mesh giống hệt nhau trong bundle và export | P1 | Web TS / C++20 |
| 83 | Deterministic glTF/GLB Importer Round-Trip Validator | Asset Pipeline/Build/Export | Kiểm tra missing buffer, scale âm, tangent thiếu và non-manifold khi nhập model 3D | P0 | Web TS / C++20 |
| 84 | Texture Channel Swizzle & Normal-Map Flip-Y Converter | Asset Pipeline/Build/Export | Chuyển đổi chuẩn OpenGL ↔ DirectX normal map và hoán đổi kênh RGBA ngay lúc import | P1 | Web TS |
| 85 | Incremental Build Manifest (Skip Unchanged Assets) | Asset Pipeline/Build/Export | Lưu hash đầu vào để bỏ qua nén/copy asset không đổi, rút ngắn thời gian xuất bản lặp lại | P1 | Web TS |
| 86 | Strict Asset GUID Broken-Link Auto-Repair Report | Asset Pipeline/Build/Export | Truy vết tham chiếu gãy theo UUID khi di chuyển ngoài IDE và gợi ý relink chính xác | P0 | Web TS / C++20 |
| 87 | Atomic Build Staging & Rollback Cleanup | Asset Pipeline/Build/Export | Xuất bản vào thư mục tạm rồi đổi tên nguyên tử, không để lại thư mục build hỏng khi lỗi | P0 | Web TS |
| 88 | Mesh Vertex-Cache Post-Transform Optimizer (ACMR) | Asset Pipeline/Build/Export | Sắp lại thứ tự index tam giác theo Forsyth/Tipsify tăng hiệu suất vertex shader GPU | P2 | Web TS / C++20 |
| 89 | Shader Pre-Warm Manifest Generator | Asset Pipeline/Build/Export | Liệt kê tập hợp material/shader biến thể để biên dịch trước ở màn hình loading, tránh giật frame đầu | P1 | Web TS |
| 90 | Strict Finite-Number & Type-Safe JSON Deserializer | Native C++20 Parity | Chặn `NaN`/`Inf`, kiểm tra `is_number()`/`is_array()`/`is_string()` và biên enum trên toàn bộ C++ serializer | P0 | C++20 |
| 91 | Full Asset GUID & Physics Field Round-Trip Parity | Native C++20 Parity | Đồng bộ lưu/đọc `meshAssetGuid`, `materialAssetGuid`, `albedoTextureGuid`, `scriptAssetGuid`, `freezeRotation`, `angularVelocity` | P0 | C++20 / Schema |
| 92 | Canonical Default Value Alignment (Header ↔ Serializer) | Native C++20 Parity | Triệt tiêu mọi sai lệch default giữa `Components.h`, `SceneSerializer.cpp` và `generatedSchema.ts` | P0 | C++20 / Schema |
| 93 | Headless C++20 Core Unit-Test Harness (Zero-Ext-Dep Mode) | Native C++20 Parity | Tách test toán/UUID/Input/Time/ECS lõi biên dịch được ngay cả khi thiếu GLFW/GLAD/ImGui | P1 | C++20 |
| 94 | Safe RAII Wrapper cho OpenGL/Framebuffer/Texture Handles | Native C++20 Parity | Bảo đảm move-only và giải phóng an toàn mọi GPU handle trong C++20 Renderer, loại bỏ double-delete | P0 | C++20 |
| 95 | Shader Compile Error Line Mapper & Fallback Pink Material | Native C++20 Parity | Ghim dòng lỗi GLSL C++20 chính xác và gán material báo lỗi an toàn thay vì crash/mesh tàng hình | P1 | C++20 |
| 96 | Cross-Platform `std::filesystem` Path Confinement Guard | Native C++20 Parity | Ngăn path traversal và kiểm tra biên thư mục dự án trên mọi thao tác đọc/ghi của Editor/Server C++20 | P0 | C++20 |
| 97 | C++20 Animation System Parity (Euler Wrap, Foot IK, State Validation) | Native C++20 Parity | Kiểm tra state tồn tại, kẹp trọng số blend `[0..1]`, tránh chia 0 trong `TwoBoneIK`/`FullBodyIK` | P0 | C++20 |
| 98 | C++20 `AudioSystem` Resource Guard & Distance Attenuation Clamp | Native C++20 Parity | Chặn `minDistance <= 0`, `maxDistance < minDistance`, clamp pitch/volume và dọn stream sạch khi shutdown | P1 | C++20 |
| 99 | C++20 `PhysicsWorld` Non-Finite Velocity & Zero-Mass Guard | Native C++20 Parity | Chặn `mass <= 0`, `NaN` impulse, division-by-zero ở joint/cloth/buoyancy trong Jolt & fallback solver | P0 | C++20 |
| 100 | C++20 `CMakeLists.txt` Optional FetchContent & Warning Hygiene | Native C++20 Parity | Cấu hình build rõ ràng cho chế độ headless/no-GUI, bật cảnh báo `-Wall -Wextra -Wpedantic` không lỗi | P0 | C++20 |

---

## 2. Kế hoạch Thực thi Kỹ thuật (Sau khi bạn duyệt)

```text
┌─────────────────────────────────────────────────────────────────────────┐
│                    ORVEX Single Source of Truth                         │
│           Schema ECS JSON  ──(codegen script)──┐                        │
└────────────────────────────────────────────────┼────────────────────────┘
                                                 │
                 ┌───────────────────────────────┴───────────────────────────────┐
                 ▼                                                               ▼
┌─────────────────────────────────┐                             ┌─────────────────────────────────┐
│     Web Runtime & Editor        │                             │      Native Engine C++20        │
│  ┌───────────────────────────┐  │   LiveSync / WebSocket      │  ┌───────────────────────────┐  │
│  │ ShaderGraph / WebGL2/WGPU │◄─┼─────────────────────────────┼─►│ Renderer3D / Shaders / PBR│  │
│  │ Animation / IK / Timeline │  │   Scene JSON (v1–v4 -> v5)  │  │ AnimationSystem / IK / MM │  │
│  │ Physics (Rapier3D) & CSG  │  │   GUID Asset Refs           │  │ PhysicsWorld / Jolt Stubs │  │
│  │ ECS, Prefabs, C# Scripting│  │                             │  │ Scene / Serializer / ECS  │  │
│  └─────────────┬─────────────┘  │                             │  └───────────────────────────┘  │
└────────────────┼────────────────┘                             └─────────────────────────────────┘
                 │ HTTP REST + WS
                 ▼
┌─────────────────────────────────────────────────────────────────────────┐
│                 Express & WebSocket Backend                             │
│  • Unified safe-path confinement helper (reject traversal/hidden/null)  │
│  • Per-route tiered JSON body size limits                               │
│  • Async mutex guarding project switching & watcher re-arming           │
│  • Project-scoped LiveSync broadcasts & strict input validation         │
│  • AI routes (/api/ai/*, /api/horizon/ai/*) left strictly untouched     │
└─────────────────────────────────────────────────────────────────────────┘
```

- **Chiến lược bảo vệ backend**:
  - Hợp nhất toàn bộ kiểm tra đường dẫn về tiện ích an toàn dùng chung, chặn `..`, ký tự null, đường dẫn ẩn nhạy cảm và kiểm tra hậu tố phân cách thư mục.
  - Phân tầng giới hạn kích thước JSON theo nhóm route thay vì mở giới hạn lớn toàn cục, đồng thời giữ nguyên mọi route AI không đụng chạm.
  - Khóa tuần tự khi chuyển đổi `activeProjectRoot`, re-arm watcher và phát broadcast đúng phạm vi `projectRoot`.
- **Phạm vi sửa lỗi chính**:
  - **Web TS**: Rà soát và sửa lỗi logic, null/undefined, bounds, memory leak, ShaderGraph compiler/diagnostics, Animation curve/IK/blend, Physics, Renderer disposal, LiveSync/netcode và tương thích ngược `.orvexscene` v1–v4 -> v5.
  - **Schema & Codegen**: Cập nhật schema dùng chung nếu bổ sung trường đồng bộ mới và chạy `codegen:schema` giữ đồng bộ TS & C++20.
  - **Native C++20**: Kiểm tra `CMakeLists.txt`, sửa thiếu include, lỗi cú pháp/bounds, an toàn con trỏ/tài nguyên, validate JSON an toàn, đồng bộ struct/enum/default/serializer và bổ sung test trong `OrvexCoreTests`.
  - **Kiểm chứng trung thực**: Chạy `codegen:schema` (nếu đổi schema), `lint`, `test`, `build`; kiểm tra tĩnh C++20 + ghi rõ phần nào biên dịch được / chưa biên dịch được do thiếu CMake và thư viện ngoài.
