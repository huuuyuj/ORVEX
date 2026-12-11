# ORVEX 3D Engine & Editor — Kế hoạch nâng cấp hệ thống P0 & P1

Kế hoạch này hoàn thiện và kết nối đồng bộ 5 trụ cột cốt lõi trên nền tảng Web Editor, Play Runtime (Three.js WebGL2 + Rapier3D) và cầu nối C# Scripting API của ORVEX: ưu tiên P0 cho **UI System 2D / HUD** và **Animation System**, tiếp theo là P1 cho **Shader Graph 2.0**, **Asset Pipeline 2.0** và **Performance & Debugging**.

## User Review & Critical Decisions

> [!IMPORTANT]
> Vì người dùng yêu cầu lập kế hoạch chi tiết ngay theo cấu hình tối ưu mặc định của hệ thống, các quyết định kiến trúc dưới đây được chốt theo phương án khuyến nghị để sẵn sàng triển khai ngay khi duyệt kế hoạch:

- **Nền tảng triển khai (Confirmed Default)**: Tập trung hoàn thiện toàn bộ trên **Web Editor, Play Mode Runtime, Standalone Player và C# Script API** (tận dụng các module nền đang có sẵn và lấp đầy toàn bộ các mắt xích còn thiếu ở UI Editor, IK/Blend/Layer runtime, Shader Graph compilation, Asset compression/hot-reload và Frame/Physics Debugger).
- **Phạm vi thực hiện (Confirmed Default)**: Triển khai trọn vẹn **cả 5 hệ thống (2 nhóm P0 + 3 nhóm P1)** theo cấu trúc module hóa rõ ràng, ưu tiên P0 làm xương sống tương tác trước khi nối P1.
- **Trải nghiệm biên tập trong Viewport (Confirmed Default)**: Sử dụng **Overlay trực tiếp trong Viewport kết hợp Docked Inspector / Timeline / Bottom Dock**, giữ trung tâm 3D Viewport thoáng, không che khuất scene.
- **Chiến lược Asset Pipeline 2.0 (Confirmed Default)**: Nạp thực tế **FBX, GLTF/GLB, Texture, HDRI (`.hdr`/`.exr`)** bằng Three.js loaders + PMREM IBL, kết hợp **KTX2 container packaging & WebGL2 transcoder**, GUID Database và Hot Reload đồng bộ từ server sang Viewport.

---

## 1. Overview & Core Concept

- **Mục tiêu hệ thống**: Biến ORVEX từ một editor có nhiều mảnh rời rạc thành một **3D Game Engine Workbench** hoàn chỉnh, nơi nhà làm game có thể thiết kế HUD/World UI trực tiếp trên viewport, dựng nhân vật 3D với State Machine + IK + Retargeting, biên dịch shader PBR nâng cao theo thời gian thực, quản lý tài nguyên FBX/GLB/HDRI bằng GUID + Hot Reload, và tối ưu frame rate bằng bộ Profiler & Frame/Physics Debugger chuẩn xác.
- **Đối tượng sử dụng**: Game Developer, Technical Artist, Level/UI Designer làm game 3D trên trình duyệt hoặc xuất bản standalone runtime.
- **Giá trị cốt lõi**: Toàn bộ dữ liệu authoring (UI layout, UI tween clips, Animator graph, IK chains, Shader Graph, Asset `.meta`/GUID, Profiler traces) đều **live-synced** hai chiều giữa Editor, Inspector, C# Runtime và Standalone Player.

---

## 2. User Experience & Visual Design

### Key User Flows

1. **Luồng P0 — Biên tập UI 2D / HUD trực tiếp trong Viewport**:
   - Người dùng bật chế độ **UI Edit Mode** ngay trên Viewport Toolbar (hoặc chọn một `UICanvas` / `UIElement` trong Hierarchy).
   - Viewport hiển thị khung Safe-Area, thanh công cụ nhanh (`+ Panel`, `+ Text`, `+ Image`, `+ Button`, `+ Slider`, `+ Layout Group`, `+ World Canvas`), đường gióng tâm/cạnh thông minh (snap guides) và chốt neo **Anchor 9 hướng + Stretch** kèm dây neo đứt nét tới mép cha.
   - Kéo để dịch chuyển `offset` (tự đảo dấu theo hướng neo Right/Bottom), kéo **8 tay nắm góc/cạnh** để thay đổi `size`, chỉnh trực tiếp thuộc tính Layout Group (`Row/Column/Grid`, padding, gap, alignment) và **UI Animation Clips** (easing + trigger `OnMount`/`OnHover`/`OnClick`/`Manual`) trong Inspector, rồi bấm **Play** để C# scripts điều khiển HUD qua `UI.*` API.
   - Với **World Space Canvas**, Viewport dựng khung 3D Canvas wireframe kèm tùy chọn `FaceCamera` / `YAxisOnly` / `Fixed3D` và tương tác được trong Play Mode.

2. **Luồng P0 — Dựng & Chạy Animation Nhân Vật 3D**:
   - Import model nhân vật `.glb` / `.fbx`, hệ thống tự trích xuất xương (`SkeletonBoneDef`), BlendShapes và Animation Clips.
   - Trong dock **Animation & Rigging**, người dùng chuyển mượt giữa 4 tab: **Dopesheet & Curve Editor** (keyframe + Bezier/Smooth/Step + Camera/Audio/Particle Sequencer + **Animation Events**), **State Machine** (node trạng thái, parameters `float/int/bool/trigger`, transition exit time & crossfade), **Blend Tree 1D/2D** (thanh trượt 1D & bảng tọa độ 2D kéo trực tiếp), và **Rigging / IK / Layers** (ánh xạ xương **Retargeting**, **Two-Bone IK**, **FABRIK multi-bone chain**, **Root Motion**, và **Layered Animation** với Avatar Mask Override/Additive).

3. **Luồng P1 — Shader Graph 2.0 & Chẩn đoán GLSL**:
   - Mở tab **Shader Graph**, mỗi node hiển thị **Node Preview** 2D trực tiếp trên thân node cùng vật thể xem trước 3D xoay thực (Sphere/Cube/Plane) bên cạnh.
   - Hỗ trợ đầy đủ các node chuyên sâu: **Sub Graph** (đóng gói & chỉnh sửa đồ thị con lồng nhau), **Triplanar Mapping**, **Parallax Occlusion Mapping (POM)**, **Subsurface Scattering (SSS)**, **Vertex Displacement** (tiêm qua `onBeforeCompile` giữ nguyên bóng đổ & IBL PBR), và **Custom Shader Code** (viết GLSL tùy biến kèm input/output ports).
   - Bộ biên dịch kiểm tra cả cấu trúc đồ thị lẫn **WebGL2 `gl.compileShader` thật**, trả về danh sách lỗi có số dòng và liên kết bấm-để-nhảy-tới-node lỗi.

4. **Luồng P1 — Asset Pipeline 2.0 & Hot Reload**:
   - Kéo thả hoặc tải lên `.fbx`, `.gltf`, `.glb`, `.png/.jpg/.tga`, `.hdr/.exr`.
   - Hệ thống tự đăng ký **GUID** vào `AssetDatabase`, phân tích chuỗi phụ thuộc (**Asset Dependency Graph**), tự động nhận diện bộ map PBR (`_albedo`, `_normal`, `_roughness`, `_metallic`, `_ao`, `_emissive`) để sinh **Automatic Material**, cấu hình nén **Texture Compression (KTX2/BasisU/UASTC)**, đóng gói **Asset Bundles**, và **Hot Reload** tức thì khi file thay đổi trên server mà không reset scene.

5. **Luồng P1 — Performance & Debugging Suite**:
   - Mở tab **Profiler & Debug**: theo dõi biểu đồ thời gian thực 240 frame cho **CPU Profiler**, **GPU Profiler** (`EXT_disjoint_timer_query_webgl2`), **Memory Profiler** (VRAM + JS Heap + phát hiện rò rỉ MB/phút), **Draw Call Monitor** & **Rendering Statistics** (p50/p95/1% low, instancing savings, occlusion culled).
   - Kích hoạt **Frame Debugger** để soi từng render pass (Shadow CSM, Depth, Normals, Albedo, Roughness, Overdraw Heatmap, Wireframe) và **Physics Debugger** (collider wireframes, contact normals, vận tốc, hitbox/hurtbox).
   - **Crash Recovery**: Tự động lưu snapshot phục hồi định kỳ & khi bẩn state; phát hiện thoát đột ngột để hiện banner khôi phục 1-click khi mở lại, đồng thời xử lý `webglcontextlost`/`restored`.

### Visual Identity & Theme

- **Aesthetic Direction**: Dark Technical Workbench — chính xác, sắc nét, mật độ thông tin cao nhưng phân tách bằng đường kẻ mảnh `1px` thay vì các hộp lồng nhau rườm rà.
- **Color Palette & Tokens**:
  - `60%` Nền canvas tối sâu (`--orvex-bg: #09090b`) giữ độ tương phản cao cho Viewport 3D và Shader Preview.
  - `30%` Bề mặt cấu trúc (`--orvex-panel: #18181b`, `--orvex-surface: #27272a`) với viền mảnh `--orvex-border: rgba(255,255,255,0.08)`.
  - `10%` Điểm nhấn hành động (`--orvex-accent: #3b82f6`, `--orvex-cyan: #06b6d4`) chỉ dùng cho nút chính, tab đang chọn, đường chọn gizmo UI và playhead.
  - Màu trạng thái ngữ nghĩa (Nominal `#16a34a`, Warning `#d97706`, Error `#dc2626`) luôn đi kèm nhãn chữ hoặc biểu tượng rõ ràng.
- **Typography & Tabular Discipline**:
  - Giữ cặp font hiện có của dự án: `Plus Jakarta Sans` cho tiêu đề/điều hướng/nội dung và `JetBrains Mono` kèm `tabular-nums` bắt buộc cho toàn bộ số đo Profiler, tọa độ Rect, keyframes, FPS, VRAM và diagnostics.
  - Tuân thủ nghiêm ngặt quy tắc **zero-pill** cho metadata (hiển thị dạng văn bản phân tách bằng `·`), không dùng badge trang trí hay chấm nhấp nháy giả lập trạng thái.
- **Interactive Feedback & Motion**:
  - Phản hồi micro-interaction $\le 150\text{ms}$ dùng compositor properties (`transform`, `opacity`), tắt hiệu ứng mượt khi bật `prefers-reduced-motion`.
  - Không đặt `backdrop-filter` trên các lớp phủ trực tiếp đè lên WebGL canvas để tránh nghẽn Software WebGL; dùng nền đặc hoặc `rgba(...)` sạch.

---

## 3. Key Product Decisions & Trade-Offs

- **Decision 1: UI Editor trực tiếp trên Viewport kết hợp DOM Safe-Area & 3D World Space Plane**
  - *Chosen Approach*: Kết xuất `ScreenSpaceOverlay` bằng DOM lớp trên chính xác theo tỷ lệ `ScaleWithScreenSize` kèm tay nắm kéo/resize 8 hướng & đường gióng neo 9 hướng; đồng thời bổ sung chế độ chiếu/định hướng 3D cho `WorldSpace` Canvas (`Fixed3D`, `FaceCamera`, `YAxisOnly`) và khung chọn 3D trong Viewport.
  - *Why*: Giữ chữ, input, slider và RichText sắc nét ở mọi DPI mà vẫn cho phép tương tác chỉnh sửa tức thì như Figma/Unity RectTool ngay trên scene 3D.
  - *Alternatives Considered*: Render toàn bộ UI thành texture 2D lên mesh WebGL — làm mờ chữ, khó debug accessibility và tốn draw call cập nhật canvas mỗi frame.

- **Decision 2: Pipeline Animation kết hợp Keyframe + Three.js `AnimationMixer` + Procedural IK/Layer Runtime**
  - *Chosen Approach*: Đưa việc giải **Blend Tree 1D/2D**, **Layered Animation + Avatar Mask**, **Animation Retargeting**, **Two-Bone IK**, và **FABRIK multi-bone solver** chạy đồng bộ trên từng frame của Play Mode và Editor Scrubbing trên xương thật của `SkinnedMesh` (cũng như fallback cho thực thể procedural).
  - *Why*: Khắc phục tình trạng các thuật toán IK/Blend/Layer mới chỉ dừng ở hàm rời mà chưa điều khiển trực tiếp bộ xương trong scene.
  - *Alternatives Considered*: Chỉ hỗ trợ clip đơn của GLTF mặc định — không đủ cho game hành động 3D có nhân vật leo dốc, nhắm bắn, hay phối lớp thân trên/thân dưới.

- **Decision 3: Shader Graph 2.0 biên dịch PBR `onBeforeCompile` + Kiểm tra WebGL2 thật**
  - *Chosen Approach*: Sinh đồng thời GLSL fragment/vertex hooks (tiêm vào `MeshPhysicalMaterial.onBeforeCompile` để giữ trọn lighting/shadows/IBL, bao gồm Vertex Displacement, POM, Triplanar, SSS và Custom Code) và chạy bước kiểm thử biên dịch WebGL2 offscreen (khi có context) để báo lỗi chính xác tới từng node.
  - *Why*: Node vật liệu vẫn nhận ánh sáng, CSM shadows và HDRI environment của engine thay vì rơi về shader unlit phẳng.

- **Decision 4: Asset Pipeline 2.0 với GUID Database + KTX2 Packaging + Server Hot Reload**
  - *Chosen Approach*: Lấy `uuid` làm khóa chính bất biến trong scene/prefab, liên kết `AssetDatabase` với bộ nạp FBX/GLTF/GLB/HDRI/EXR/TGA, sinh Material tự động theo quy ước tên texture PBR, đóng gói `.ktx2` cùng `KTX2Loader` và đẩy tín hiệu invalidation theo file path qua WebSocket/LiveSync.
  - *Why*: Đổi tên hay di chuyển file trong Project không bao giờ làm gãy tham chiếu scene, và chỉnh sửa texture/script bên ngoài cập nhật nóng ngay trong Viewport.

---

## 4. Technical Architecture & Data Strategy *(Technical Reference)*

### System Architecture Diagram

```
┌──────────────────────────────────────────────────────────────────────────────┐
│                         ORVEX Docked Workbench (UI)                          │
│  ┌──────────────┐  ┌──────────────────────────────────┐  ┌────────────────┐  │
│  │  Hierarchy   │  │      3D Viewport + HUD Layer     │  │   Inspector    │  │
│  │ (UI/3D Tree) │  │  • WebGL2 / Three.js Canvas      │  │ • 9-Anchor Pad │  │
│  └──────┬───────┘  │  • UI RectTool (8-Handle/Snap)   │  │ • Layout Props │  │
│         │          │  • WorldSpace Canvas 3D Frame    │  │ • UI Anim Clips│  │
│         │          │  • Frame & Physics Debug Overlays│  │ • IK/Layer/Mat │  │
│         │          └───────────────┬──────────────────┘  └───────┬────────┘  │
│         └──────────────────────────┼─────────────────────────────┘           │
│  ┌─────────────────────────────────┴──────────────────────────────────────┐  │
│  │                      Bottom Dock Editors & Telemetry                    │  │
│  │  [Assets/Bundles] [Timeline/StateMachine/IK] [ShaderGraph 2.0] [Profiler]│  │
│  └─────────────────────────────────┬──────────────────────────────────────┘  │
└────────────────────────────────────┼─────────────────────────────────────────┘
                                     ▼
┌──────────────────────────────────────────────────────────────────────────────┐
│                       Unified Engine Runtime & Bridges                       │
│  ┌──────────────────┐  ┌─────────────────────┐  ┌─────────────────────────┐  │
│  │ UI Layout & Anim │  │  Animation & Rig    │  │   Shader Graph 2.0      │  │
│  │ • 9-Anchor/Flex/ │  │  • State Machine    │  │   • Node Swatches & 3D  │  │
│  │   Grid Solver    │  │  • BlendTree 1D/2D  │  │   • SubGraph Expansion  │  │
│  │ • UI Tween Engine│  │  • Retarget + Mask  │  │   • Triplanar/POM/SSS   │  │
│  │ • World Matrix   │  │  • TwoBone & FABRIK │  │   • Vertex Displace/Code│  │
│  │   Projection     │  │  • RootMotion/Events│  │   • GLSL Diagnostics    │  │
│  └────────┬─────────┘  └──────────┬──────────┘  └────────────┬────────────┘  │
│           │                       │                          │               │
│           └───────────────────────┼──────────────────────────┘               │
│                                   ▼                                          │
│  ┌────────────────────────────────────────────────────────────────────────┐  │
│  │         C# Script Runtime (UI.* & Animator.* Bidirectional API)        │  │
│  └────────────────────────────────┬───────────────────────────────────────┘  │
│                                   ▼                                          │
│  ┌─────────────────────────────────┐  ┌───────────────────────────────────┐  │
│  │      Asset Pipeline 2.0         │  │    Performance & Crash Recovery   │  │
│  │ • FBX / GLTF / GLB / HDRI / EXR │  │ • CPU / GPU Timer / Memory Leak   │  │
│  │ • Auto PBR Material Generator   │  │ • DrawCall & Pass Frame Debugger  │  │
│  │ • GUID DB & Dependency Graph    │  │ • Rapier3D Physics Debugger       │  │
│  │ • KTX2 Compression & Bundles    │  │ • Autosave Snapshot & WebGL Guard │  │
│  │ • Server Watcher & Hot Reload   │  │                                   │  │
│  └─────────────────────────────────┘  └───────────────────────────────────┘  │
└──────────────────────────────────────────────────────────────────────────────┘
```

### Data Model & State

1. **UI System 2D / HUD**:
   - Mở rộng `UIElementComponent` với `UIAnimationClip[]` (tracks cho `offset`, `size`, `opacity`, `scale`, `rotation`, `color`, `bgColor`, `progress`; easing curves; trigger `OnMount | OnHover | OnClick | OnShow | OnHide | Manual`), `layoutAlignment` (`Start | Center | End | SpaceBetween`), `childForceExpand`, `onValueChangedScriptMethod`, và `UICanvasComponent` bổ sung `billboardMode` (`Fixed3D | FaceCamera | YAxisOnly`), `worldSize` (`[w, h]`), `maxInteractDistance`.
   - Lưu trạng thái runtime của UI controls (slider value, checkbox, text input, active UI tweens) đồng bộ qua cầu nối `CSharpRuntime` để `UI.GetSliderValue()`, `UI.PlayAnimation()`, `OnSliderChanged()` hoạt động thật trong Play Mode và Standalone Player.

2. **Animation System**:
   - Mở rộng `AnimatorComponent` với cấu hình `ikChains` (danh sách chuỗi xương Two-Bone hoặc FABRIK đa khớp kèm pole vector, target entity ID, weight, maxIterations), `rootMotionMode` (`None | ApplyXZ | ApplyFull`), và `retargetSourceScale` / `retargetBoneMap`.
   - Bộ giải runtime đánh giá theo thứ tự chuẩn mỗi tick: **State Machine / Motion Matching -> Blend Tree 1D/2D weights -> Layered Animation + Avatar Mask -> Retargeting -> Root Motion Delta -> Two-Bone & FABRIK IK Pass -> Animation Events -> Secondary Springs**.

3. **Shader Graph 2.0**:
   - Chuẩn hóa `SubGraph` node đệ quy có kiểm tra vòng lặp (cycle guard), mở rộng trình biên dịch để tiêm khối `VertexDisplacement`, `ParallaxOcclusion`, `TriplanarMapping`, `Subsurface`, và `CustomFunction` vào cả pipeline `MeshPhysicalMaterial.onBeforeCompile` (WebGL2) lẫn TSL (WebGPU).
   - Bổ sung bộ kiểm tra biên dịch GLSL trả về `ShaderDiagnostic` gắn `nodeId`, `line`, `severity`, `message`.

4. **Asset Pipeline 2.0**:
   - Bảng chỉ mục `AssetDatabase` (GUID <-> Normalized Path) kết hợp đồ thị phụ thuộc 2 tầng (Entity -> Asset và Asset -> Asset).
   - Trình phân tích tự động nhận diện bộ PBR maps khi import model/texture để sinh preset Material hoàn chỉnh.
   - Cơ chế Hot Reload trên `server.ts` theo dõi thay đổi trong thư mục dự án và phát sự kiện cập nhật cache-busting sang client; trình đóng gói `.orvexbundle` kèm nén texture KTX2 và đọc giải mã via `KTX2Loader`.

5. **Performance & Debugging**:
   - Dữ liệu telemetry mở rộng gồm `passTimings` (Shadow, Opaque PBR, Transparent, PostProcess, UI), `frameDebuggerMode` (`None | PassIsolation | Wireframe | Overdraw | Normals | Depth | Roughness | Metallic | ShadowCascades`), `physicsDebugFlags` (Colliders, ContactNormals, Velocities, Hitboxes, JointLimits), và `SceneRecoverySnapshot` kèm cờ phiên làm việc (`dirtySession`) để phát hiện crash/đóng tab bất thường.

### Interactive Component & State Mapping

- **Viewport UI RectTool & 8-Handle Resize**:
  - Khi bật `UI Edit Mode` và chọn một widget `UIElement`: render khung chọn có 8 tay nắm biên/góc, chốt **Anchor Pin** gắn trên mép/tâm vùng cha, đường kích thước (`offsetX`, `offsetY`) và **Snap Guides** (căn tâm dọc/ngang, căn mép anh em trong cùng Canvas với ngưỡng snap 6px).
  - Kéo tay nắm cập nhật tức thì `size` và `offset` (giữ ổn định cạnh đối diện), ghi nhận lịch sử Undo/Redo.
- **Inspector UI & Animation Binding**:
  - Bổ sung đầy đủ các trường còn thiếu vào `UIElementInspector` & `UICanvasInspector`: Layout Group (`Direction`, `Gap`, `Padding`, `Columns`, `Alignment`), Slider (`Min/Max/Value/Step`), Image (`Asset Picker` + tint), `OnClick / OnValueChanged` script methods, `UI Animation Clips` builder + nút Preview Tween, và `WorldSpace` billboard/size controls.
- **Animation Timeline, Blend Tree & IK Gizmos**:
  - State Machine canvas cho phép tạo/nối node, chỉnh điều kiện transition, đánh dấu Default State; Blend Tree cho phép thêm/xóa clip và kéo điểm thử trực tiếp trên mặt phẳng 1D/2D để xem trọng số thay đổi theo thời gian thực; Viewport hiển thị xương (`SkeletonHelper`) và điểm mục tiêu IK có thể chọn/kéo.
- **Shader Graph 2.0 Canvas & Diagnostics**:
  - Tích hợp SubGraph drawer (vào/ra SubGraph đang chỉnh sửa), khung code GLSL có highlight/line-number cho `CustomFunction`, live swatch trên từng node, preview 3D xoay mượt, và danh sách diagnostics bấm vào là tự pan/select đúng node lỗi.
- **Asset Pipeline & Profiler Consoles**:
  - Tab Assets/Pipeline cho phép import kéo-thả FBX/GLB/HDRI/Texture, xem sơ đồ dependency, bấm Auto-Generate Material, chọn Texture Compression & Build Asset Bundle, kích hoạt Hot Reload thủ công/tự động.
  - Tab Profiler chuyển đổi mượt giữa các tab con: **Overview / Flame**, **GPU & Memory**, **Frame Debugger** (chọn render pass / G-buffer channel để cách ly hiển thị trực tiếp trên Viewport), **Physics Debugger** (bật/tắt wireframe/normals/velocities/hitboxes & xem danh sách body đang active), và **Crash Recovery** (lịch sử autosave snapshots + khôi phục tức thì).
