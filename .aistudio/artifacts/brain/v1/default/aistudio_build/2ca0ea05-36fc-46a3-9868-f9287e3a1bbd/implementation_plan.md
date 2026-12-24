# Kế Hoạch Kiến Trúc & Triển Khai 5 Hệ Thống Sản Xuất Cho ORVEX

Kế hoạch này nâng cấp đồng bộ toàn bộ **ORVEX 3D Game Engine & Editor** trên cả hai nền tảng **Web Editor (Express + WebGL2/WebGPU + Three.js + Rapier3D)** và **Engine C++20 (OpenGL 4.5 + JoltPhysics + ImGui)**, biến các mô-đun nền tảng hiện có thành chuỗi công cụ đạt chuẩn sản xuất thương mại. Trọng tâm chiều sâu kỹ thuật được dồn vào **Hệ thống 1 (Advanced Asset Pipeline)** và **Hệ thống 2 (Advanced Profiler & Debugger)**, đồng thời hoàn thiện trọn vẹn **Hệ thống 3, 4 và 5** liên thông khép kín.

> [!IMPORTANT]
> **Các Quyết Định Kiến Trúc Đã Thống Nhất Với Người Dùng**
> - **Phạm vi nền tảng**: Triển khai đồng bộ và tương thích định dạng dữ liệu giữa **Web Editor** và **C++20 Native Engine**.
> - **Độ ưu tiên thực thi**: Hoàn thành trọn vẹn cả 5 phân hệ, ưu tiên chiều sâu sản xuất cho **Advanced Asset Pipeline** và **Advanced Profiler & Debugger**.
> - **Cơ chế Asset Pipeline & Hot Reload**: Sử dụng **Express Server theo dõi hệ thống tệp trực tiếp kết hợp WebSocket** để đẩy thông báo thay đổi tức thì, đồng bộ cùng **IndexedDB** làm bộ nhớ đệm Addressable/Bundle ngoại tuyến phía trình duyệt.
> - **Mô hình Multiplayer Production**: Vận hành **Node.js WebSocket Authoritative Headless Server** tích hợp sẵn trong máy chủ chính, đi kèm **Dedicated Server Build** và đồng bộ giao thức với phía C++20.

---

## 1. Tổng Quan & Ý Tưởng Cốt Lõi

Hiện tại, ORVEX đã có nền tảng ban đầu cho quản lý tài sản, biểu đồ profiler cơ bản, bộ đánh giá animation toán học, cấu trúc render graph và lớp đồng bộ mạng. Tuy nhiên, để đáp ứng quy trình làm game thực tế, năm mảnh ghép cốt lõi cần vượt qua giới hạn mô phỏng để trở thành hạ tầng sản xuất thực sự:

1. **Advanced Asset Pipeline**: Tự động nhập và chuẩn hóa đa định dạng (FBX, GLTF/GLB, OBJ, PNG, HDR, WAV), lưu cấu hình nhập (`.meta`) trên đĩa, truy vết phụ thuộc giữa Scene – Prefab – Material – Texture – Mesh – Audio, cập nhật nóng ngay khi tệp gốc thay đổi mà không gián đoạn Viewport, tối ưu nén kết cấu/đa mức chi tiết (LOD), và đóng gói **Asset Bundles / Addressable Assets** nạp theo địa chỉ hoặc nhãn.
2. **Advanced Profiler & Debugger**: Chuyển từ ước lượng thời gian sang đo lường **CPU & GPU Timer Query**, theo dõi phân bổ bộ nhớ Heap/VRAM và rò rỉ tài nguyên GPU, đếm chính xác draw call/triangle/instancing, cung cấp **Frame Time Graph** có thể tạm dừng và soi từng khung hình đột biến, **Physics Debugger** vẽ trực tiếp collider, điểm va chạm, vector vận tốc/xung lực ngay trên không gian 3D, và **Performance Bottleneck Detector** tự động chẩn đoán nguyên nhân nghẽn cùng gợi ý xử lý nhanh.
3. **Advanced Animation System**: Liên kết chặt chẽ State Machine, Blend Tree 1D/2D, các bộ giải IK (Two-Bone, Full-Body, LookAt), **Motion Matching** tìm kiếm tư thế theo quỹ đạo tương lai, **Root Motion** dẫn động di chuyển nhân vật, và **Animation Retargeting** ánh xạ chéo giữa các bộ xương có tỷ lệ khác nhau — tất cả tác động trực tiếp lên hệ xương thực tế của mô hình 3D.
4. **Next-Gen Rendering**: Đưa các kỹ thuật hậu kỳ và chiếu sáng thế hệ mới (**SSR, TAA, SSGI, Volumetric Fog, Contact Shadows, GPU Occlusion Culling, Dynamic Resolution**) từ cờ cấu hình thành các pass dựng hình thực thi thực sự trên cả WebGL2/WebGPU (có cơ chế tự hạ tải an toàn khi chạy phần cứng yếu/software GL) và OpenGL 4.5 phía C++20.
5. **Multiplayer Production System**: Hoàn thiện vòng đời mạng sản xuất gồm **Dedicated Server Build** (xuất bản gói chạy độc lập không giao diện), **Client Prediction & Server Reconciliation**, **Lag Compensation** (tua ngược trạng thái lịch sử trên máy chủ để xác thực va chạm công bằng), **Network Replay** (ghi và phát lại toàn bộ phiên chơi kèm tua thanh thời gian), và **Multiplayer Session Browser** để tạo, tìm, tham gia hoặc theo dõi phòng chơi trực tiếp.

---

## 2. Trải Nghiệm Người Dùng & Thiết Kế Giao Diện

Giao diện mới tuân thủ tuyệt đối ngôn ngữ thiết kế studio tối giản của ORVEX: nền tối sắc độ phân tầng rõ rệt (slate/zinc), phân tách khu vực bằng đường viền mảnh 1px thay cho bóng đổ nặng nề, không gian Viewport 3D luôn thông thoáng (không đặt lớp làm mờ che mất mô hình 3D), sử dụng phông chữ số đơn cách (`tabular-nums`) cho mọi thông số thời gian thực, và dùng dấu phân cách phẳng (`·` hoặc `/`) cho siêu dữ liệu thay vì nhồi nhét nhãn viên thuốc.

### Các Luồng Thao Tác Trọng Tâm

- **Luồng Asset Pipeline & Hot Reload (Content Browser + Inspector)**
  - Kéo thả tệp `FBX`, `GLTF/GLB`, `OBJ`, `PNG`, `HDR`, `WAV` vào Content Browser hoặc chỉnh sửa trực tiếp tệp trên đĩa bằng phần mềm ngoài (Blender, Photoshop, Audacity).
  - Bảng Inspector của Asset hiển thị cài đặt nhập (hệ số tỷ lệ, sinh pháp tuyến, nén texture KTX2/Basis, sinh chuỗi Auto-LOD, gán Addressable Key & Label nhóm) và tab **Dependencies** cho thấy trực quan danh sách tài nguyên nó sử dụng cũng như các Scene/Prefab/Entity đang tham chiếu tới nó.
  - Khi tệp nguồn đổi trên đĩa, thanh trạng thái góc dưới chớp nhẹ thông báo đồng bộ, bộ đệm IndexedDB tự làm mới, tài nguyên GPU cũ được giải phóng sạch sẽ và vật thể trong Viewport 3D lập tức cập nhật hình khối/vật liệu/âm thanh mới mà không mất vị trí camera hay trạng thái đang chọn.
  - Trình **Bundle & Addressables Manager** cho phép gom nhóm tài sản theo nhãn (ví dụ: `Level_1`, `Characters`, `Audio_Core`), đóng gói thành các gói tải động và kiểm thử thời gian tải trước ngay trong Editor.

- **Luồng Profiler & Physics Debugger (Bottom Dock + Viewport Overlay)**
  - **KPI Strip & Frame Time Graph**: Dải số liệu cố định ở trên cùng hiển thị FPS, Frame ms, CPU ms, GPU ms, Draw Calls, Triangles, Heap/VRAM MB. Bên dưới là biểu đồ lịch sử 240 khung hình có vạch ngân sách 60 FPS (16.6ms) và 120 FPS (8.3ms), hỗ trợ tạm dừng (Pause/Capture) và nhấp vào bất kỳ cột gai hiệu năng nào để xem chi tiết từng pass ở đúng khung hình đó.
  - **Memory & Bottleneck Inspector**: Bảng phân rã bộ nhớ theo Geometry, Texture, Shader Program, Render Target và tốc độ tăng trưởng MB/s để phát hiện rò rỉ; đi kèm khung cảnh báo **Bottleneck Detector** chỉ rõ nút thắt hiện tại (ví dụ: *GPU Fill-rate*, *Draw Call Overhead*, *Physics Sub-stepping*, *Texture VRAM Churn*) cùng nút hành động sửa trực tiếp (bật Dynamic Resolution, gộp Instancing, sinh Auto-LOD).
  - **Physics Debugger**: Công tắc bật lớp phủ trực quan ngay trên Viewport 3D hiển thị khung dây collider theo trạng thái thức/ngủ, hộp bao AABB, điểm tiếp xúc kèm mũi tên pháp tuyến/xung lực, và vector vận tốc của từng thực thể vật lý, đồng thời hiển thị số lượng island, constraint và thời gian giải bước Rapier3D/Jolt.

- **Luồng Animation Graph, Blend Tree & Motion Matching (Animation Dock)**
  - Mở tab Animation khi chọn nhân vật có bộ xương: chuyển đổi liền mạch giữa **Dope Sheet**, **State Machine Graph** (kéo thả node trạng thái, nối dây chuyển tiếp, gắn điều kiện tham số), **Blend Tree 1D/2D** (khung tọa độ 2D có con trỏ kéo trực tiếp tham số Speed/Strafe làm thay đổi trọng số pha trộn xương theo thời gian thực), và **Motion Matching & Retargeting** (chọn tập clip nguồn, vẽ đường dự báo quỹ đạo, ánh xạ bảng xương nguồn–đích và xem thông số chi phí khớp tư thế).

- **Luồng Next-Gen Rendering Controls (Environment & Render Panel + Viewport Debug)**
  - Trong bảng điều khiển dựng hình, nhóm công tắc chất lượng cho phép bật/tắt độc lập và chỉnh cường độ **SSR**, **TAA**, **SSGI**, **Volumetric Fog**, **Contact Shadows**, **GPU Occlusion Culling**, và **Dynamic Resolution** (hiển thị tỷ lệ phân giải nội bộ hiện tại, ví dụ `0.85x · Target 60 FPS`).
  - Menu Debug của Viewport bổ sung chế độ xem mặt nạ từng pass (Depth, Normal, Occlusion, GI Bounce, SSR Mask) để họa sĩ ánh sáng kiểm tra hiệu ứng tức thì.

- **Luồng Multiplayer Session Browser & Network Replay (Netcode Dock + Export Modal)**
  - **Session Browser**: Danh sách các phòng đang hoạt động trên mạng (tên phòng, bản đồ/scene, số người chơi hiện tại/tối đa, tick rate, độ trễ ping, trạng thái phòng), nút **Host Dedicated Room**, **Join Player**, hoặc **Spectate**.
  - **Lag Compensation & Replay Bar**: Thanh ghi hình phiên mạng cho phép bấm **Record Replay**, lưu thành tệp `.orvexreplay`, nạp lại vào trình phát Replay để tua tiến/lùi từng tick, chỉnh tốc độ (`0.25x` – `2.0x`), và bật chế độ bóng ma (Rewind Ghost) quan sát sự khác biệt giữa dự đoán máy khách, đồng bộ máy chủ và vị trí tua ngược kiểm tra va chạm.
  - **Export Modal**: Bổ sung tùy chọn xuất **Dedicated Server Build** tạo gói máy chủ headless độc lập sẵn sàng triển khai.

---

## 3. Các Quyết Định Sản Phẩm & Đánh Đổi Kỹ Thuật

| Hạng mục | Phương án lựa chọn | Lý do & Đánh đổi |
| :--- | :--- | :--- |
| **Theo dõi & Hot Reload tài nguyên** | Kết hợp `fs.watch` phía Express + WebSocket broadcast + IndexedDB phía Client | Mang lại độ trễ gần như bằng không khi sửa file trên máy chủ cục bộ, đồng thời vẫn chạy mượt và nạp nhanh offline từ IndexedDB trong trình duyệt. Cần quản lý chuẩn việc `dispose()` tài nguyên GPU cũ để tránh tràn VRAM khi reload liên tục. |
| **Đo thời gian GPU trên Trình duyệt** | `EXT_disjoint_timer_query_webgl2` / WebGPU Timestamp Query kèm cơ chế fallback | Trả về thời gian GPU thực tế theo từng render pass trên phần cứng hỗ trợ. Trên môi trường software renderer hoặc trình duyệt khóa extension vì bảo mật, hệ thống tự fallback mượt sang đo lường CPU pass + nội suy tải GPU mà không gây lỗi ngữ cảnh WebGL. |
| **Kiến trúc Post-Processing Next-Gen** | Chuỗi shader đa pass có thể bật/tắt độc lập và giới hạn bởi hồ sơ phần cứng | Cho phép kết hợp TAA, SSR, SSGI, Volumetric Fog và Contact Shadows linh hoạt trên cả WebGL2 lẫn WebGPU. Đánh đổi là tiêu tốn băng thông bộ nhớ đệm G-Buffer (Depth/Normal/Velocity), nên Dynamic Resolution đóng vai trò van an toàn giữ ổn định khung hình. |
| **Truyền tải & Tái lập Multiplayer** | Binary Delta Snapshot qua WebSocket (`/ws/netcode`) + Rewind Buffer cố định trên Server | Độ tin cậy cao xuyên qua mọi môi trường sandbox/iFrame (nơi UDP thuần bị chặn), kích thước gói nhỏ nhờ nén bit và đồng bộ cấu trúc dữ liệu y hệt với C++20 `ReplicationManager`. |
| **Đồng bộ Web Editor & C++20** | Dùng chung định nghĩa JSON cho `.meta`, `.orvexbundle`, `.orvexreplay`, Animator & Netcode | Đảm bảo dự án tạo trên Web Editor có thể mở, dựng hình và chạy mạng nguyên vẹn trên `OrvexEditor`, `OrvexRuntime` và `OrvexServer` C++20 mà không cần chuyển đổi thủ công. |

---

## 4. Kiến Trúc Kỹ Thuật & Chiến Lược Dữ Liệu

### 4.1 Sơ Đồ Tổng Thể 5 Phân Hệ & Đồng Bộ Song Song (Web ↔ C++20)

```
┌───────────────────────────────────────────────────────────────────────────────┐
│                         ORVEX UNIFIED PROJECT DATA                            │
│    .orvexproj · .orvexscene · .meta · .orvexbundle · .orvexreplay · Anim      │
└──────────────┬────────────────────────────────────────────────┬───────────────┘
               │                                                │
               ▼                                                ▼
┌──────────────────────────────────────────┐   ┌────────────────────────────────┐
│       WEB EDITOR & EXPRESS RUNTIME       │   │     C++20 NATIVE ENGINE        │
│                                          │   │                                │
│ ┌──────────────┐      ┌────────────────┐ │   │ ┌────────────┐ ┌─────────────┐ │
│ │ Asset Hub &  │◄────►│ Express Server │ │   │ │AssetManager│ │LiveSync     │ │
│ │ IndexedDB    │  WS  │ fs.watch + Hub │ │   │ │+ Bundles   │ │Bridge       │ │
│ └──────┬───────┘      └───────┬────────┘ │   │ └─────┬──────┘ └──────┬──────┘ │
│        │                      │          │   │       │               │        │
│        ▼                      ▼          │   │       ▼               ▼        │
│ ┌──────────────┐      ┌────────────────┐ │   │ ┌────────────┐ ┌─────────────┐ │
│ │ Three.js +   │      │ Authoritative  │ │   │ │ Renderer3D │ │ Replication │ │
│ │ RenderGraph  │      │ Netcode Rooms  │ │   │ │ OpenGL 4.5 │ │ + OrvexSrv  │ │
│ └──────┬───────┘      └───────┬────────┘ │   │ └─────┬──────┘ └──────┬──────┘ │
│        │                      │          │   │       │               │        │
│        ▼                      ▼          │   │       ▼               ▼        │
│ ┌──────────────┐      ┌────────────────┐ │   │ ┌────────────┐ ┌─────────────┐ │
│ │ Profiler +   │      │ Animation +    │ │   │ │ Profiler + │ │ Animation   │ │
│ │ PhysicsDbg   │      │ MotionMatching │ │   │ │ Jolt Debug │ │ System      │ │
│ └──────────────┘      └────────────────┘ │   │ └────────────┘ └─────────────┘ │
└──────────────────────────────────────────┘   └────────────────────────────────┘
```

---

### 4.2 Phân Hệ 1: Advanced Asset Pipeline (Ưu Tiên Rất Cao)

Hệ thống tài nguyên hoạt động theo vòng đời 4 giai đoạn khép kín: **Import & Optimize -> Dependency & Meta Persist -> Bundle & Addressables -> Live Hot Reload**.

```
┌────────────────────┐     ┌───────────────────────┐     ┌──────────────────────┐
│  Source Files      │     │  Asset Optimizer &    │     │  Disk Persistence    │
│  FBX/GLTF/OBJ/PNG/ │────►│  Normalizer           │────►│  .meta (UUID, Hash,  │
│  HDR/WAV           │     │  KTX2 · LOD · Normals │     │  LODs, Dependencies) │
└────────────────────┘     └───────────┬───────────┘     └──────────┬───────────┘
                                       │                            │
                                       ▼                            ▼
┌────────────────────┐     ┌───────────────────────┐     ┌──────────────────────┐
│  Express FileWatch │     │  Dependency Graph     │     │  Bundle Packer       │
│  (Assets/ Scenes/) │────►│  Asset <-> Asset <->  │────►│  .orvexbundle +      │
│  Hash Diff Check   │     │  Entity / Material    │     │  Addressable Catalog │
└────────┬───────────┘     └───────────────────────┘     └──────────┬───────────┘
         │ WebSocket (/ws/sync: asset:changed/added/removed)        │
         ▼                                                          ▼
┌───────────────────────────────────────────────────────────────────────────────┐
│               CLIENT ASSET RUNTIME + INDEXEDDB ADDRESSABLE CACHE              │
│   Fetch/Stream Bundle ─► Store in IndexedDB ─► Dispose Old GPU ─► Hot Swap    │
└───────────────────────────────────────────────────────────────────────────────┘
```

- **Unified Importer Đa Định Dạng**:
  - **3D Models (`FBX`, `GLTF/GLB`, `OBJ`)**: Chuẩn hóa trục tọa độ, tự động phát hiện và tách mesh con, vật liệu PBR, xương (`Skeleton`), clip hoạt ảnh đi kèm và ghi nhận số đỉnh/tam giác vào `.meta`. Hỗ trợ `OBJ + MTL` phía cả Web và C++20 (`AssetManager::ParseObjGeometry` mở rộng thêm parsing tangent, UV, material group).
  - **Textures (`PNG`, `HDR`)**: Tự động phân loại không gian màu (`sRGB` cho Albedo/Emissive, `Linear` cho Normal/Roughness/Metallic/AO, `HDR Float` cho HDRI equirectangular), sinh mipmap và tùy chọn đóng gói **KTX2 / mip-pyramid**.
  - **Audio (`WAV`)**: Phân tích header WAV (sample rate, channels, bit depth, duration, peak waveform preview) để lập danh mục tức thì, không phải giải mã lại toàn bộ file khi duyệt thư viện.
- **Asset Dependency Tracking Hai Chiều**:
  - Xây dựng đồ thị phụ thuộc đầy đủ: `Scene -> Entity/Prefab -> Material -> Texture/Shader`, `Entity -> Model/Skeleton -> AnimationClip`, `Entity -> AudioClip/Script`.
  - Hỗ trợ **Find References** (ai đang dùng asset này), **Safe Rename / Move** (tự động cập nhật GUID/đường dẫn trong mọi Scene và Material), và cảnh báo **Missing / Circular Dependency**.
- **Hot Reload Tài Nguyên Thời Gian Thực**:
  - Máy chủ Express chạy trình theo dõi thư mục `Assets/` và `Scenes/` (có debounce + kiểm tra SHA-256 tránh bắn trùng sự kiện), đẩy thông điệp `asset:changed`, `asset:added`, `asset:removed` qua kênh `/ws/sync`.
  - Khi nhận sự kiện, client xóa mục cache cũ trong **IndexedDB**, tải lại luồng tài nguyên mới với cache-busting token, gọi `.dispose()` chính xác lên Texture/BufferGeometry/AudioBuffer cũ trong `SceneNodeManager`, và hoán đổi con trỏ tài nguyên trực tiếp trên các thực thể đang hiển thị.
  - Phía C++20, `LiveSyncBridge` và `AssetManager` nhận cùng thông điệp reload để nạp lại `Texture`, `Mesh`, `Shader` theo đúng cơ chế.
- **Texture Compression & Mesh Optimization**:
  - Chuẩn hóa bộ nén KTX2 container + Downscale mipmap profile (High/Medium/Low) lưu trực tiếp cạnh tệp hoặc trong Bundle.
  - Tối ưu lưới: hợp nhất đỉnh trùng (vertex welding), tối ưu hóa thứ tự tam giác (vertex cache locality), lượng tử hóa tọa độ/normal, và tự động tạo chuỗi **LOD0 / LOD1 / LOD2** theo tỷ lệ decimation có thể cấu hình ngay trên Inspector của tệp model.
- **Asset Bundles & Addressable Assets**:
  - Định danh tài nguyên bằng **Address** (ví dụ `characters/hero_rig`) và **Labels** (`core`, `level_01`, `sfx`).
  - Trình **Bundle Builder** gom các tài sản liên kết (bao gồm cả dependencies bắc cầu của chúng) thành các gói `.orvexbundle` nhị phân/nén kèm `AddressablesCatalog.json`.
  - Bộ nạp `AddressableLoader` phía Web (dùng **IndexedDB** làm persistent cache có kiểm tra phiên bản hash) và `AssetManager::LoadBundle` phía C++20 hỗ trợ `LoadAssetAsync(address)`, `PreloadByLabel(label)` và `ReleaseBundle(bundleId)`.

---

### 4.3 Phân Hệ 2: Advanced Profiler & Debugger (Ưu Tiên Rất Cao)

```
┌───────────────────────────┐   ┌────────────────────────────┐
│ CPU Scope & Script Timer  │   │ GPU Timer Queries (WebGL2  │
│ (Physics, Anim, Cull, JS) │   │ Disjoint / WebGPU / GL4.5) │
└──────────────┬────────────┘   └─────────────┬──────────────┘
               │                              │
               ▼                              ▼
┌────────────────────────────────────────────────────────────┐
│                UNIFIED TELEMETRY FRAME RING                │
│  240 Frames · DrawCalls · Tris · Heap/VRAM · Physics Stats │
└──────┬──────────────────────┬───────────────────────┬──────┘
       │                      │                       │
       ▼                      ▼                       ▼
┌────────────────┐   ┌──────────────────┐   ┌──────────────────────┐
│ Frame Time     │   │ Memory & Leak    │   │ Performance          │
│ Graph + Scrub  │   │ Tracker (Heap /  │   │ Bottleneck Detector  │
│ (60/120Hz Bar) │   │ Three / VRAM)    │   │ + 1-Click Auto-Fix   │
└────────────────┘   └──────────────────┘   └──────────────────────┘
                              ▲
┌─────────────────────────────┴──────────────────────────────┐
│                 3D PHYSICS DEBUGGER OVERLAY                │
│  Colliders · AABBs · Contact Normals · Velocity · Islands  │
└────────────────────────────────────────────────────────────┘
```

- **CPU & GPU Profiling Phân Cấp**:
  - Bộ đo CPU ghi nhận chính xác thời gian từng pha mỗi khung hình: `Scripts/VM`, `Physics Step`, `Animation & IK`, `Frustum/Hi-Z Culling`, `RenderGraph Prep`, `UI/Overlay`.
  - Bộ đo GPU sử dụng `EXT_disjoint_timer_query_webgl2` (trên WebGL2), `timestamp-query` (trên WebGPU), và `GL_TIME_ELAPSED` ring buffer không chặn pipeline (trên OpenGL 4.5 C++20) để tách riêng thời gian GPU của: `Shadow Pass`, `Geometry/Forward+ Pass`, `SSR/SSGI Pass`, `Volumetric Fog`, `TAA & Post-Process`. Tự động chuyển về chế độ an toàn khi chạy trên software GL.
- **Memory Allocation & VRAM Tracking**:
  - Theo dõi liên tục JS Heap (`usedJSHeapSize` / `totalJSHeapSize` khi trình duyệt hỗ trợ), bộ đếm đối tượng Three.js (`geometries`, `textures`, `programs`), ước lượng VRAM theo từng RenderTarget và Asset đã nạp, cùng đồng hồ theo dõi mức tăng trưởng ròng (`MB/min`) để phát hiện sớm rò rỉ tài nguyên sau hot reload hoặc play/stop.
  - Phía C++20: triển khai bộ đếm phân bổ bộ nhớ theo từng phân hệ (`Assets`, `Physics`, `Renderer`, `Scene`) và OpenGL texture/buffer VRAM tracking.
- **Draw Call, Triangle & Batch Counter**:
  - Hiển thị tổng số Draw Call, số Draw Call đã tiết kiệm nhờ Auto-Instancing, số Tam giác/Đỉnh đang vẽ thực tế, số lượng thực thể bị loại bởi Frustum Culling và GPU Occlusion Culling.
- **Interactive Frame Time Graph**:
  - Lưu trữ vùng đệm 240+ khung hình gần nhất với các đường ngưỡng chuẩn 16.67ms (60 FPS) và 8.33ms (120 FPS). Hỗ trợ tạm dừng, nhấp chọn khung hình bị giật lag để khóa và kiểm tra biểu đồ phân tách CPU/GPU của chính khung hình đó, cũng như xuất báo cáo JSON.
- **3D Physics Debugger**:
  - Đọc trực tiếp trạng thái từ Rapier3D (Web) và JoltPhysics (C++20) để vẽ trong không gian 3D: khung dây collider chính xác theo hình dạng (Box, Sphere, Capsule, Mesh), hộp bao AABB, điểm tiếp xúc kèm mũi tên pháp tuyến và độ lớn xung lực va chạm, vector vận tốc tuyến tính, trạng thái *Active* vs *Sleeping*, và trục liên kết khớp (Joints).
  - Cung cấp bảng chi tiết trong Profiler: số lượng RigidBody động/tĩnh/ngủ, số cặp va chạm (broadphase/narrowphase), và các thực thể có xung lực va chạm cao nhất.
- **Performance Bottleneck Detection**:
  - Bộ luật chẩn đoán tự động đối chiếu CPU time, GPU time, Draw Calls, VRAM và Physics step để kết luận nguyên nhân chính (ví dụ: *CPU Physics Bound*, *CPU Draw Call / State Switch Bound*, *GPU Pixel Fill-Rate / Post-Process Bound*, *Shadow Atlas Bound*, hoặc *Memory Churn*).
  - Mỗi cảnh báo đi kèm đề xuất tối ưu cụ thể và nút hành động trực tiếp (như bật Dynamic Resolution, giảm bậc bóng đổ, kích hoạt Auto-LOD hoặc Auto-Instancing).

---

### 4.4 Phân Hệ 3: Advanced Animation System

```
┌─────────────────────┐     ┌───────────────────────┐
│  Animator State     │     │  Motion Matching      │
│  Machine (Params +  │────►│  Database (Trajectory │
│  Crossfade)         │     │  + Pose Feature Cost) │
└──────────┬──────────┘     └───────────┬───────────┘
           │                            │
           └──────────────┬─────────────┘
                          ▼
             ┌─────────────────────────┐
             │   Blend Tree 1D / 2D    │
             │   + Animation Layers &  │
             │   Avatar Masks          │
             └────────────┬────────────┘
                          │
           ┌──────────────┼──────────────┐
           ▼              ▼              ▼
┌────────────────┐ ┌────────────┐ ┌───────────────────┐
│ Animation      │ │ Root       │ │ IK Solver Chain   │
│ Retargeting    │ │ Motion     │ │ (Two-Bone, FABRIK │
│ (Bone Map +    │ │ Delta ->   │ │ Full-Body, LookAt │
│ Scale Ratio)   │ │ KCC/Physics│ │ trên Skeleton)    │
└───────┬────────┘ └─────┬──────┘ └─────────┬─────────┘
        │                │                  │
        └────────────────┼──────────────────┘
                         ▼
         ┌───────────────────────────────┐
         │  SkinnedMesh / SkeletonRig    │
         │  Final Bone World Matrices    │
         └───────────────────────────────┘
```

- **Animation State Machine**: Trình chỉnh sửa đồ thị trực quan đồng bộ hai chiều với cấu trúc dữ liệu thực thi (`Float`, `Bool`, `Trigger`, `AnyState`, `CrossFade Duration`, `Exit Time`). Cho phép giả lập kích hoạt tham số ngay trong Editor để kiểm tra luồng chuyển trạng thái.
- **Blend Tree 1D & 2D**: Hỗ trợ cấu hình điểm mẫu (ví dụ trục 1D theo `Speed`, trục 2D theo `VelX` / `VelZ`), tính toán trọng số tam giác/Delaunay hoặc nghịch đảo khoảng cách, điều khiển trực tiếp trọng số pha trộn `THREE.AnimationAction` (Web) và bộ trộn xương `AnimationSystem` (C++20).
- **IK Solver Trên Khung Xương Thực**: Nối đầu ra của **Two-Bone IK** (chân/tay), **Full-Body IK** (điều chỉnh độ cao xương chậu khi đứng dốc) và **LookAt IK** (xoay cổ/đầu theo mục tiêu) để ghi đè trực tiếp lên ma trận/quaternion của `THREE.Bone` sau bước cập nhật `AnimationMixer`, và tương tự trên `SkeletonRig` của C++20.
- **Motion Matching**: Xây dựng bảng đặc trưng (Pose Features: vị trí/vận tốc hai bàn chân, hướng hông + Trajectory Features: vị trí & hướng dự báo 0.2s/0.4s/0.6s trong tương lai). Mỗi khung hình tìm kiếm đoạn clip có tổng chi phí khoảng cách thấp nhất và chuyển tiếp mượt bằng bộ lọc quán tính (Inertialization Blend).
- **Root Motion**: Tùy chọn trích xuất chuyển vị và góc quay quanh trục Y từ xương gốc (Root/Hips), triệt tiêu dịch chuyển cục bộ của xương để tránh trượt gấp đôi, rồi nạp delta đó vào bộ điều khiển nhân vật (CharacterController / Rapier / Jolt).
- **Animation Retargeting**: Bảng ánh xạ khớp chuẩn người (Hips, Spine, Chest, Head, Limbs) kèm hệ số bù chiều cao hông (`targetHipHeight / sourceHipHeight`) và bù xoay bind-pose, cho phép dùng chung một kho hoạt ảnh trên nhiều mô hình nhân vật khác tỷ lệ.

---

### 4.5 Phân Hệ 4: Next-Gen Rendering

```
┌─────────────────────────────────────────────────────────────────────────┐
│                    DYNAMIC RESOLUTION CONTROLLER                        │
│   EMA Frame Time vs Budget (16.6ms) ─► Scale Factor [0.50x .. 1.00x]    │
└────────────────────────────────────┬────────────────────────────────────┘
                                     ▼
┌─────────────┐   ┌──────────────┐   ┌───────────────┐   ┌────────────────┐
│ Frustum +   │──►│ Main GBuffer │──►│ Contact       │──►│ SSR & SSGI     │
│ GPU Hi-Z /  │   │ Depth/Normal │   │ Shadows       │   │ Screen-Space   │
│ Query Cull  │   │ + PBR Lit    │   │ Raymarch      │   │ Raymarch+Bounce│
└─────────────┘   └──────┬───────┘   └───────┬───────┘   └────────┬───────┘
                         │                   │                    │
                         └───────────────────┼────────────────────┘
                                             ▼
┌─────────────┐   ┌──────────────┐   ┌───────────────┐   ┌────────────────┐
│ Final Frame │◄──│ ToneMap +    │◄──│ Volumetric    │◄──│ TAA History    │
│ Output      │   │ Bloom + Color│   │ Fog Scattering│   │ Reprojection + │
│             │   │ Grading      │   │ (Mie + Depth) │   │ Halton Jitter  │
└─────────────┘   └──────────────┘   └───────────────┘   └────────────────┘
```

- **Screen Space Reflections (SSR)**: Pass raymarch theo độ sâu & pháp tuyến bề mặt từ G-Buffer/Depth Texture với bước nhảy thích ứng, suy giảm theo độ nhám (Roughness Cutoff) và mép màn hình, giữ giữ lại kết quả IBL nền ở nơi tia đi khuất.
- **Temporal Anti-Aliasing (TAA)**: Áp dụng dãy Halton sub-pixel jitter lên ma trận chiếu mỗi khung hình, lưu giữ RenderTarget khung hình trước (`History Buffer`) kết hợp ma trận `prevViewProjection` để tái chiếu (reprojection) điểm ảnh cũ, kẹp màu theo lân cận 3×3 (Variance/AABB Clamping) nhằm khử răng cưa mà không bị nhòe bóng ma.
- **Screen Space Global Illumination (SSGI)**: Tính toán ánh sáng gián tiếp nảy bậc một ở độ phân giải bán phần (Half-Res) bằng cách lấy mẫu bán cầu theo độ sâu/pháp tuyến màn hình kèm lọc song phương (Spatial + Temporal Denoise) để chạy mượt cả trên WebGL2 (và dùng trực tiếp nút SSGI TSL trên WebGPU).
- **Volumetric Fog**: Pass dò tia theo chiều sâu (Raymarched Height-Exponential Scattering) tích hợp tán xạ Mie hướng về mặt trời và hệ số che khuất bóng đổ theo khoảng cách.
- **Contact Shadows**: Dò tia tầm ngắn (Short-range Screen-Space Raymarch) hướng về nguồn sáng chính để tạo bóng tiếp xúc sắc nét ở khe hở chân đế, bậc thềm và chi tiết nhỏ mà shadow map toàn cục không đủ độ phân giải bắt tới.
- **GPU Occlusion Culling**: Kết hợp bộ đệm Hi-Z pyramid nâng cấp với **WebGL2 Hardware Occlusion Query** (`ANY_SAMPLES_PASSED` lấy kết quả trễ 1 khung hình không stall GPU) và **OpenGL 4.5 `GL_ANY_SAMPLES_PASSED` / Hi-Z Compute** phía C++20 để loại bỏ thực thể bị khuất hoàn toàn sau tường/địa hình trước khi gửi draw call.
- **Dynamic Resolution**: Vòng điều khiển phản hồi trơn (hysteresis + EMA) tự điều chỉnh tỷ lệ kích thước render target nội bộ giữa `0.50x` – `1.00x` để giữ ổn định mục tiêu FPS (60/90/120), đi kèm cổng an toàn `isSoftwareGl` để tránh làm quá tải bộ dựng phần mềm.

---

### 4.6 Phân Hệ 5: Multiplayer Production System

```
┌─────────────────────────────────────────────────────────────────────────┐
│             INTEGRATED HEADLESS AUTHORITATIVE SERVER (server.ts)        │
│                                                                         │
│  ┌──────────────────────┐   ┌────────────────────────────────────────┐  │
│  │ Session Registry &   │   │ Authoritative Room Loop (20-60 Hz)     │  │
│  │ Discovery API        │   │ · Input Validation & Movement Step     │  │
│  │ /api/netcode/rooms   │   │ · Lag Compensation History Buffer      │  │
│  └──────────────────────┘   │ · Rewind Ray/Hitbox Check on ServerRpc │  │
│                             │ · Binary Delta Snapshot Encoder        │  │
│  ┌──────────────────────┐   │ · Network Replay Stream Recorder       │  │
│  │ Dedicated Server     │   └──────────────────┬─────────────────────┘  │
│  │ Standalone Export    │                      │ Binary WS (/ws/netcode)│
│  └──────────────────────┘                      ▼                        │
└────────────────────────────────────────────────┼────────────────────────┘
                                                 │
             ┌───────────────────────────────────┴───────────────────┐
             ▼                                                       ▼
┌────────────────────────────────────┐   ┌────────────────────────────────┐
│   WEB CLIENT / RUNTIME PLAYER      │   │   C++20 CLIENT & OrvexServer   │
│ · Session Browser UI               │   │ · ReplicationManager           │
│ · Client Prediction History        │   │ · ClientPredictionHistory      │
│ · Server Reconciliation Replay     │   │ · LagCompensationHistory       │
│ · .orvexreplay Scrubber & Ghost    │   │ · Headless OrvexServer Target  │
└────────────────────────────────────┘   └────────────────────────────────┘
```

- **Dedicated Server Build**:
  - Phía Web/Node.js: Mở rộng quy trình Export để đóng gói bản dựng **Dedicated Server Headless** (gồm entrypoint Node.js độc lập, kịch bản phòng chơi, các tệp scene/manifest và cấu hình cổng WebSocket), có thể khởi chạy tách biệt không cần giao diện Editor.
  - Phía C++20: Bổ sung target **`OrvexServer`** trong CMake chỉ liên kết `OrvexCore` (không khởi tạo cửa sổ GLFW/OpenGL/ImGui), chạy vòng lặp vật lý Jolt + `ReplicationManager` + máy chủ mạng headless.
- **Client Prediction & Server Reconciliation**:
  - Máy khách đóng dấu số thứ tự (`seq`) cho mỗi lệnh di chuyển/hành động, dự đoán tức thì vị trí cục bộ và lưu vào hàng đợi chưa xác nhận.
  - Khi nhận snapshot từ máy chủ kèm `lastAckedInputSeq`, máy khách đặt lại trạng thái về vị trí thẩm quyền của máy chủ, loại bỏ các input cũ, và chạy lại (re-simulate) toàn bộ input chưa xác nhận để loại bỏ giật khựng nếu sai số vượt ngưỡng.
- **Lag Compensation (Tua Ngược Kiểm Tra Va Chạm)**:
  - Máy chủ duy trì vòng đệm lịch sử tư thế/AABB của mọi thực thể có mạng theo dấu thời gian máy chủ (lưu tối thiểu 1 giây gần nhất).
  - Khi người chơi gửi `ServerRpc` bắn/tấn công kèm dấu thời gian ước lượng trên client (`clientRenderTimeMs`), máy chủ nội suy lại vị trí chính xác của toàn bộ mục tiêu tại thời điểm người chơi nhìn thấy trên màn hình (giới hạn ngưỡng bù trễ tối đa an toàn chống gian lận), thực hiện kiểm tra va chạm tia/hình cầu/hitbox tại quá khứ đó rồi mới áp dụng sát thương ở hiện tại.
- **Network Replay**:
  - Bộ ghi **Network Replay Recorder** lưu toàn bộ chuỗi snapshot nhị phân, lệnh đầu vào, RPC và biến `SyncVar` thành tệp chuẩn `.orvexreplay` trên cả Node.js server lẫn client/C++20 `ReplayBuffer`.
  - Hỗ trợ nạp tệp replay vào bất kỳ phiên nào để phát lại độc lập: Play/Pause, thanh tua thời gian theo tick/giây, điều chỉnh tốc độ phát (`0.25x` – `2.0x`), đổi góc nhìn tự do hoặc theo dõi từng người chơi, và hiển thị bóng ma dự đoán vs thẩm quyền.
- **Multiplayer Session Browser**:
  - Cung cấp REST API + đồng bộ trực tiếp trạng thái các phòng (`/api/netcode/rooms`): tạo phòng với tên, scene khởi chạy, số người chơi tối đa, tick rate (`20/30/60 Hz`), trạng thái công khai/mật khẩu; lọc và làm mới danh sách phòng trực tiếp kèm đo ping RTT; tham gia với tư cách người chơi (**Join**) hoặc khán giả (**Spectate**).

---

### 4.7 Lộ Trình Thực Thi Đề Xuất

1. **Giai đoạn 1 — Advanced Asset Pipeline (Ưu tiên rất cao)**: Hoàn thiện `.meta` lưu đĩa, Dependency Graph sâu, `fs.watch` + `/ws/sync` Hot Reload + bộ nhớ đệm IndexedDB, Pipeline tối ưu KTX2/Mesh LOD, trình đóng gói `.orvexbundle` / Addressable Catalog, và đồng bộ `AssetManager` + `LiveSyncBridge` phía C++20.
2. **Giai đoạn 2 — Advanced Profiler & Debugger (Ưu tiên rất cao)**: Tích hợp GPU Timer Query, bộ theo dõi cấp phát Heap/VRAM & cảnh báo rò rỉ, biểu đồ Frame Time 240 khung hình có thanh soi từng khung, lớp phủ 3D Physics Debugger (Rapier3D & Jolt), bộ phát hiện Bottleneck kèm nút sửa nhanh, và panel Profiler đồng bộ phía C++20.
3. **Giai đoạn 3 — Advanced Animation System**: Kết nối IK Solver, Root Motion, Blend Tree 1D/2D và Retargeting trực tiếp lên xương `SkinnedMesh` / `SkeletonRig`, bổ sung bộ giải **Motion Matching** (tra cứu quỹ đạo + inertialization) và nâng cấp trình biên tập trực quan State Machine / Blend Tree 2D.
4. **Giai đoạn 4 — Next-Gen Rendering**: Triển khai hoàn chỉnh các pass **TAA**, **SSR**, **SSGI**, **Volumetric Fog**, **Contact Shadows**, **WebGL2 Hardware Occlusion + Hi-Z**, và **Dynamic Resolution** với cổng an toàn phần cứng trên Web lẫn `Renderer3D` OpenGL 4.5 phía C++20.
5. **Giai đoạn 5 — Multiplayer Production System**: Bổ sung **Lag Compensation** rewind hit-validation trên máy chủ authoritative và C++ `ReplicationManager`, hệ thống **Network Replay** (`.orvexreplay` ghi & tua phát), **Multiplayer Session Browser UI**, và **Dedicated Server Build** (Node.js headless bundle + target CMake `OrvexServer`).
6. **Giai đoạn 6 — Kiểm Định Đồng Bộ Toàn Hệ Thống**: Chạy kiểm tra biên dịch, lint TypeScript/Vite, xác minh các luồng trực tiếp trên trình duyệt (Hot Reload asset, Profiler & Physics Debugger 3D, Animation IK/Blend Tree, Next-Gen Passes, Multiplayer Room + Replay), và kiểm tra cấu trúc mã nguồn C++20 (`ORVEX/`).
