# ORVEX Next-Gen Upgrade Plan — 30 Tính Năng Nâng Cấp Toàn Diện

Kế hoạch này đề xuất và thiết kế kiến trúc triển khai **30 tính năng nâng cấp mới** (bổ sung thêm 10 tính năng #21–#30 theo yêu cầu) cho ORVEX 3D Engine & Editor, lấp đầy các khoảng trống chuyên sâu chưa có trong bộ 50 tính năng Studio hiện tại để đưa ORVEX lên chuẩn công cụ làm game 3D indie toàn diện.

---

### User Review & Critical Decisions

> [!IMPORTANT] Bản kế hoạch đã được cập nhật từ 20 lên **30 tính năng nâng cấp** trải đều 5 mảng (6 tính năng mỗi mảng). Bạn có thể duyệt triển khai theo lộ trình 6 đợt (5 tính năng/đợt) hoặc chọn ưu tiên triển khai trước một nhóm tính năng cụ thể.

- **Phạm vi 30 tính năng**: Cân bằng đều trên cả 5 trụ cột của Engine (6 tính năng mỗi trụ cột), hoàn toàn không trùng lặp với bộ 50 tính năng Studio và 80 hệ thống lõi đã có.
- **Mức độ tích hợp**: Mỗi tính năng đều có lõi xử lý TypeScript chuẩn xác (kèm kiểm thử đơn vị tự động) kết nối đồng bộ với Viewport 3D, Inspector và Bottom Dock để thao tác trực tiếp theo thời gian thực.
- **Thể loại game mục tiêu**: Đa năng cho game 3D indie (Hành động/RPG, FPS/Multiplayer, Sandbox vật lý, Mô phỏng).

---

### 1. Tổng Quan & Danh Sách 30 Tính Năng Nâng Cấp Đề Xuất

#### A. Đồ Họa & Render Thế Hệ Mới (01 – 04 & 21 – 22)
1. **01. Hybrid Ray-Traced Contact Shadows & Reflections (WebGPU BVH / WebGL2 Fallback)**: Tính toán bóng đổ tiếp xúc siêu nét và phản xạ bề mặt bóng bằng BVH Compute trên WebGPU, tự động chuyển sang raymarching màn hình trên WebGL2.
2. **02. Temporal Anti-Aliasing (TAA) & Spatial Upscaling (FSR-Lite)**: Giảm răng cưa và nhấp nháy cạnh mảnh/tán cây bằng Halton sub-pixel jitter, bộ đệm vector chuyển động (Motion Vectors) và tái chiếu lịch sử khung hình, kèm thanh trượt tỷ lệ phân giải nội bộ (50%–100%).
3. **03. Subsurface Scattering (SSS) & Dual-Specular Shader**: Bổ sung tán xạ ánh sáng xuyên bề mặt (da nhân vật, lá cây, sáp, ngọc) và lớp bóng kép vào bảng vật liệu PBR và trình biên dịch Shader Graph.
4. **04. 3D Decal Projector & Dynamic Weather Surface Wetness**: Volume chiếu decal 3D (vết đạn, vết nứt, vũng nước, graffiti) bám theo hình học mặt đất và hiệu ứng mặt đường ẩm ướt/giảm độ nhám tự động khi bật thời tiết mưa.
5. **21. Virtual Shadow Maps (VSM) & Page Caching**: Chia bản đồ bóng độ phân giải cao thành từng trang (pages), chỉ vẽ lại các trang có ánh sáng hoặc vật thể động thay đổi vị trí để tối ưu hiệu năng cho bản đồ rộng lớn.
6. **22. Per-Object Motion Blur & Anamorphic Lens Effects**: Hậu kỳ điện ảnh dùng bộ đệm vận tốc (Motion Vectors) để tạo nhòe chuyển động theo hướng đối tượng/camera, kèm vệt sáng thấu kính anamorphic và quang sai rìa ống kính trong Post-Process Volume.

#### B. AI, Gameplay & Thế Giới Sống Động (05 – 08 & 23 – 24)
7. **05. Visual Behavior Tree & Blackboard AI Editor**: Trình dựng cây hành vi AI dạng node (`Selector`, `Sequence`, `Decorator`, `Cooldown`, `Blackboard`) với đèn báo nhánh đang thực thi trực tiếp trong Play Mode.
8. **06. Branching Dialogue Graph & Voice/Subtitle Sequencer**: Trình dựng hội thoại phân nhánh cho NPC (kiểm tra điều kiện Quest/Inventory, chọn câu trả lời, cắt góc camera hội thoại, liên kết khóa đa ngôn ngữ).
9. **07. Combat Combo State, Input Buffer & Hit-Stop System**: Hệ thống chuỗi đòn đánh theo pha khung hình (`Startup`, `Active`, `Recovery`, `Cancel`), bộ đệm bấm nút trước, hiệu ứng khựng khung hình (Hit-Stop) khi trúng đòn và rung camera theo lò xo.
10. **08. Dynamic Day-Night NPC Schedule & World Ecosystem**: Liên kết đồng hồ ngày/đêm với lịch trình sinh hoạt của NPC (tuần tra, làm việc, nghỉ ngơi), trạng thái đóng/mở cửa tương tác và biến đổi sắc thái thảm thực vật.
11. **23. Utility AI & Smart Object Interaction Slots**: Hệ thống chấm điểm nhu cầu theo đường cong (Utility Scoring) kết hợp khái niệm Smart Object (ghế, bàn chế tạo, trạm hồi máu) cho phép NPC tự đặt chỗ (reserve slot) và tránh tranh chấp tự nhiên.
12. **24. Faction Reputation Matrix, Aggro Table & Status Effect Stacker**: Bảng quan hệ phe phái (Friendly/Neutral/Hostile), bảng đe dọa (Threat/Aggro cho Boss) và bộ xử lý hiệu ứng trạng thái cộng dồn (Burn, Freeze, Stun, Poison kèm kháng hiệu ứng).

#### C. Vật Lý, Hoạt Họa & Tạo Màn Chơi Tự Động (09 – 12 & 25 – 26)
13. **09. XPBD Cloth, Cape & Soft-Body Simulation**: Bộ giải vật lý vải, áo choàng, cờ bay và vật thể mềm theo ràng buộc khoảng cách/góc kết hợp lực gió và va chạm với capsule nhân vật.
14. **10. Motion Matching & Terrain Foot-Locking IK**: Chọn pose chuyển động mượt mà từ cơ sở dữ liệu vận tốc kết hợp raycast khóa bàn chân lên bậc thang và địa hình dốc bằng FABRIK.
15. **11. Wave Function Collapse (WFC) Procedural Level Generator**: Trình sinh màn chơi/nội thất theo luật khớp cạnh (Socket Constraints) và hạt giống cố định, xuất thẳng thành cụm Prefab có NavMesh sẵn sàng.
16. **12. Raycast Vehicle Suspension, Tire Grip & Drivetrain**: Mô phỏng xe 4 bánh/đa bánh dùng raycast lò xo giảm chấn, đường cong bám đường (slip ratio/angle), hộp số và đồng hồ tua máy RPM.
17. **25. Real-Time Destructible Mesh Slicing & Buoyancy Coupling**: Cắt lưới 3D theo mặt phẳng nhát chém theo thời gian thực (tạo 2 mảnh lưới kín nắp mới kèm collider riêng) và gắn lực nổi Archimedes cho từng mảnh rơi xuống nước.
18. **26. Skeletal Bone Retargeting & Audio-Driven Lip-Sync**: Bản đồ ánh xạ khung xương (Retargeting Rig) chuyển hoạt họa giữa các nhân vật khác tỷ lệ và bộ giải biên độ âm thanh lái Morph Target môi/miệng khi NPC nói.

#### D. Công Cụ Editor, Tác Nghiệp & Gỡ Lỗi (13 – 16 & 27 – 28)
19. **13. In-Viewport 3D Vertex Paint & Weight/Mask Brush**: Cọ vẽ trực tiếp trong Viewport 3D để tô màu đỉnh (Vertex Color), vẽ mật độ cỏ/đá hoặc trọng số xương (Skin Weight) kèm lớp phủ trực quan.
20. **14. Semantic Scene Diff & Selective Merge Tool**: So sánh hai phiên bản scene (thực thể thêm/xóa, thành phần thay đổi giá trị) và cho phép trộn hoặc hoàn nguyên từng thực thể riêng lẻ.
21. **15. Live Frame-Time Flamegraph & GC Spike Profiler**: Biểu đồ ngọn lửa (Flamegraph) đo chi tiết từng mili-giây cho ECS, Vật lý, Hoạt họa, từng Pass RenderGraph và cảnh báo đỉnh thu gom rác (GC Spike).
22. **16. Automated Playtest Bot & Regression Recorder**: Ghi và phát lại chuỗi thao tác người chơi kèm kiểm chứng tự động (FPS tối thiểu, không lỗi NaN tọa độ, đường đi NavMesh thông suốt).
23. **27. In-Editor Gameplay Test Runner & Scenario Assertions**: Bảng viết và chạy kiểm thử kịch bản gameplay (va chạm, sát thương, điều kiện Quest) ngay trong Editor với báo cáo Pass/Fail từng mốc thời gian.
24. **28. Procedural Foliage Wind Zones & Biome Mask Painter**: Đặt vùng trường gió (hình cầu/hướng) uốn cong tán cây/cỏ instanced bằng vertex shader kết hợp cọ vẽ bản đồ phân vùng sinh quyển (Biome Mask) trên địa hình.

#### E. Âm Thanh, Multiplayer, Cộng Tác & Xuất Bản (17 – 20 & 29 – 30)
25. **17. Spatial HRTF Binaural Audio & Raytraced Room Occlusion**: Âm thanh 3D định hướng hai tai kết hợp raycast xuyên tường để tự động lọc tần số cao (Low-Pass) và điều chỉnh độ vang theo thể tích phòng.
26. **18. Server Lag Compensation & Hitbox Rewind Buffer**: Bộ đệm lịch sử snapshot 250ms phía máy chủ Multiplayer cho phép tua ngược vị trí hitbox theo ping người bắn để xác thực trúng đòn công bằng và làm mượt sai số dự đoán client.
27. **19. Live 3D Collaborator Frustums & Named Scene Checkpoints**: Hiển thị nón camera và vùng chọn 3D của đồng đội theo thời gian thực trong Viewport kèm hệ thống tạo mốc checkpoint đặt tên trước khi sửa lớn.
28. **20. Meshlet GPU Culling & Progressive World Streaming**: Chia lưới 3D thành các cụm Meshlet nhỏ để loại bỏ mặt khuất/ngoài khung hình chi tiết hơn, kết hợp nạp/xả tài nguyên lũy tiến theo khoảng cách World Partition.
29. **29. Adaptive Music Stems & Beat-Synced Quantizer**: Trộn đa lớp nhạc nền (Exploration, Tension, Combat, Victory stems) chuyển mượt đúng nhịp phách (bar/beat quantize) theo diễn biến gameplay.
30. **30. In-Game Keybind Remapper, Crash Telemetry & Mod Bundle Loader**: Giao diện cho người chơi gán lại phím/tay cầm ngay trong Play Mode, trình ghi nhận lỗi kèm snapshot trạng thái scene khi crash, và trình nạp gói Mod/DLC (`.orvexbundle` ngoài).

---

### 2. Trải Nghiệm Người Dùng & Thiết Kế Giao Diện (UX & Visual Design)

- **Giữ nguyên sự thông thoáng của Viewport 3D (Zero Viewport Occlusion)**:
  - Toàn bộ công cụ mới (cọ vẽ Vertex/Biome Paint, trình chiếu Decal, nón tầm nhìn đồng đội, biểu đồ Flamegraph, trình dựng Behavior Tree, Dialogue Graph và Test Runner) được tích hợp gọn vào hệ thống dock hợp nhất (Inspector theo ngữ cảnh và Bottom Dock có thể thu gọn), không đè nổi các thẻ rời lên vùng trung tâm Viewport 3D.
  - Hỗ trợ chế độ thu gọn nhanh (Cinema / Zen Mode) để quan sát cảnh 3D toàn màn hình với độ trễ phản hồi thao tác $\le 200\text{ms}$.
- **Ngôn ngữ thị giác Studio Tối Giản (Obsidian Dark Slate)**:
  - Phân bổ màu chuẩn **60-30-10**: 60% nền tối trung tính sâu (`#09090b`), 30% bề mặt dock và đường chia mảnh (`#18181b`, viền mảnh `rgba(255,255,255,0.08)`), 10% màu nhấn cho nút hành động chính, tab đang chọn và thanh trượt (`--orvex-accent`).
  - Không dùng thẻ dạng viên thuốc (Zero-Pill Discipline) cho nhãn trạng thái hay thông số; hiển thị dữ liệu phụ bằng chữ gọn phân tách bởi dấu `·` hoặc `/`.
  - Không dùng chấm tròn nhấp nháy trang trí, không dùng khung viền trái dày hay chữ chìm làm nhiễu tầm nhìn.
- **Hệ thống chữ & số liệu chuẩn xác**:
  - Giữ cặp font `Plus Jakarta Sans` cho giao diện điều khiển và `JetBrains Mono` với `tabular-nums` cho toàn bộ thông số Frame-Time Flamegraph, tọa độ Vertex, RPM xe, Ping/Rewind ms, BPM nhạc nền và bộ đếm FPS.
- **Tiêu chuẩn Render & An toàn WebGL/WebGPU**:
  - Tự động nhận diện `isSoftwareGl` qua WebGL renderer string để điều chỉnh hợp lý chi phí hậu kỳ (TAA, Motion Blur, VSM, Ray-Traced Shadows, DPR) và dùng `afterDraw` khi chạy trên phần mềm giả lập, đảm bảo cảnh 3D và UI hiển thị đồng nhất trên mọi thiết bị.
  - Duy trì `RoomEnvironment` + `PMREMGenerator` để vật liệu kim loại, kính và lớp SSS mới luôn có ánh sáng phản chiếu tự nhiên; hỗ trợ `webglcontextlost` / `webglcontextrestored` an toàn.

---

### 3. Các Quyết Định Thiết Kế & Đánh Đổi Cốt Lõi

- **Quyết định 1: Lộ trình triển khai theo 6 đợt (6 Waves × 5 tính năng)**
  - *Giải pháp chọn*: Chia 30 tính năng thành 6 đợt nhỏ độc lập, mỗi đợt kết hợp cả lõi Engine + UI Editor + Unit Test (`node:test`) trước khi sang đợt tiếp theo.
  - *Lý do*: Tránh phình to một lần gây xung đột state trong `SceneDocument` và `Viewport3D`; dễ nghiệm thu từng cụm tính năng ngay trên dự án thật.
  - *Phương án khác đã loại*: Triển khai ồ ạt cả 30 module cùng lúc dẫn đến khó kiểm soát hồi quy hiệu năng khung hình.

- **Quyết định 2: Dual-Backend Render Pipeline (WebGPU Compute + WebGL2 Fallback)**
  - *Giải pháp chọn*: Các nâng cấp đồ họa (01–04, 21–22) viết trừu tượng trên `RenderGraph` hiện có, tận dụng compute shader khi có WebGPU và shader pass / `onBeforeCompile` trên WebGL2.
  - *Lý do*: Đảm bảo 100% trình duyệt và môi trường headless đều chạy mượt mà không lỗi trắng màn hình.

- **Quyết định 3: Tái sử dụng lõi Node Graph (`NodeGraphCanvas`) & Bộ đệm Zero-GC**
  - *Giải pháp chọn*: Mở rộng thành phần canvas node hiện có cho **Behavior Tree (05)** và **Dialogue Graph (06)**; đồng thời dùng chung bộ đệm `MotionVectors` cho **TAA (02)**, **Motion Blur (22)** và **VSM Page Caching (21)**.
  - *Lý do*: Tránh lặp mã giao diện và tối đa hóa hiệu năng GPU nhờ dùng lại kết quả render pass.

---

### 4. Kiến Trúc Kỹ Thuật & Chiến Lược Dữ Liệu

#### Sơ đồ Kiến trúc Tích hợp 30 Tính Năng

```
┌───────────────────────────────────────────────────────────────────────────┐
│                         ORVEX STUDIO WORKSPACE UI                         │
│  ┌──────────────┐  ┌──────────────────────────────────┐  ┌─────────────┐  │
│  │  Hierarchy   │  │       3D Viewport & HUD          │  │  Inspector  │  │
│  │  & Diff/Merge│  │  • TAA/VSM/MotionBlur/SSS/Decal  │  │  • Vehicle  │  │
│  │  • Checkpts  │  │  • Vertex/Biome Brush & Frustum  │  │  • Cloth/IK │  │
│  │  • Factions  │  │  • Live Mesh Slice & Wind Zones  │  │  • Retarget │  │
│  └──────┬───────┘  └────────────────┬─────────────────┘  └──────┬──────┘  │
│         │                           │                           │         │
│  ┌──────┴───────────────────────────┴───────────────────────────┴──────┐  │
│  │                   Unified Collapsible Bottom Dock                   │  │
│  │  [Behavior Tree] [Dialogue] [WFC Gen] [Flamegraph] [Test/Playtest]  │  │
│  └──────────────────────────────────┬──────────────────────────────────┘  │
└─────────────────────────────────────┼─────────────────────────────────────┘
                                      ▼
┌───────────────────────────────────────────────────────────────────────────┐
│                      CORE ENGINE & SIMULATION RUNTIME                     │
│  ┌─────────────────────┐  ┌──────────────────────┐  ┌──────────────────┐  │
│  │  RenderGraph & GPU  │  │ Gameplay, AI & Sim   │  │ Net & Audio Core │  │
│  │  • BVH & VSM Cache  │  │ • BT & Utility AI    │  │ • HRTF & RoomRay │  │
│  │  • TAA VelocityPass │  │ • Combat/Status/Fact │  │ • Music Stems    │  │
│  │  • Meshlet Culler   │  │ • XPBD/Slice/Vehicle │  │ • Rewind & Mods  │  │
│  └──────────┬──────────┘  └──────────┬───────────┘  └────────┬─────────┘  │
│             └────────────────────────┼───────────────────────┘            │
│                                      ▼                                    │
│             ┌─────────────────────────────────────────────────┐           │
│             │  SceneDocument Schema + Undo/Diff + Express API │           │
│             └─────────────────────────────────────────────────┘           │
└───────────────────────────────────────────────────────────────────────────┘
```

#### Mô Hình Dữ Liệu & Trạng Thái Chính
- **Mở rộng Thực thể & Component (`EntityData`)**: Bổ sung cấu hình tuần tự hóa JSON tương thích ngược cho `decalProjector`, `behaviorTree`, `dialogueGraph`, `utilityAi`, `smartObject`, `combatActor`, `statusEffects`, `xpbdCloth`, `vehicleController`, `sliceableMesh`, `windZone`, `roomAcoustics`, và `meshletLod`.
- **Dữ liệu Cảnh & Lịch sử (`SceneDocument`)**: Lưu danh sách mốc Checkpoint nội bộ, ma trận Phe phái (`factions`), bảng biến `Blackboard` mặc định, hạt giống sinh màn chơi `WFC`, các bộ nhạc nền đa lớp (`musicStems`), và kịch bản `PlaytestBot` / `GameplayTestSuite`.
- **Bộ đệm Runtime hiệu năng cao (Zero-GC)**: Sử dụng `TypedArray` tái sử dụng cố định cho hạt vải XPBD, trang bóng VSM, mảng điểm lưới Meshlet, lịch sử snapshot tua ngược 250ms phía server và ring-buffer flamegraph từng khung hình.

#### Ánh Xạ Tương Tác & Vòng Đời Trạng Thái
- **Thao tác Viewport (Brush / Decal / Slice / Collab)**: Raycast vào lớp proxy hoặc lưới mục tiêu → ghi trực tiếp thuộc tính đỉnh/decal/mảnh cắt qua hàng đợi Undo/Redo → cập nhật ngay buffer GPU mà không dựng lại toàn bộ scene React.
- **Vòng lặp Play Mode**: Mỗi `tick(dt)` chạy lần lượt: Đọc Input Buffer & Keybind → Bước Raycast Vehicle, XPBD Cloth & Wind Zone → Bước Behavior Tree, Utility AI & Lịch trình NPC → Giải quyết va chạm Combat/Hit-Stop & Status Stacker → Trộn Music Stems theo BPM → Ghi Telemetry vào Flamegraph → Đồng bộ gói tin Rewind qua WebSocket.
- **So sánh, Kiểm thử & Khôi phục Scene (Diff, Checkpoints & Test Runner)**: Chụp bản băm cấu trúc JSON theo từng `entityId` → tính tập thay đổi (Added / Removed / Modified) → cho phép áp dụng chọn lọc từng thực thể hoặc chạy chuỗi assertion tự động trên `editorStore`.

#### Tích Hợp Hệ Thống Hiện Có
- **Nền tảng Render**: Tận dụng `RenderGraph` và `ViewportRenderPipeline` để chèn các pass `VSMShadowCachePass`, `TAAVelocityPass`, `ContactShadowPass`, `DecalPass`, và `AnamorphicMotionBlurPass` theo đúng thứ tự barrier.
- **Máy chủ Multiplayer & Gói Mở rộng (`DedicatedNetcodeHub`)**: Mở rộng vòng lặp server WebSocket sẵn có để lưu lịch sử hitbox theo tick server (`serverTick`) phục vụ thuật toán tua ngược bù trễ, đồng thời bổ sung API nạp/kiểm tra gói `.orvexbundle` ngoài cho hệ thống Modding.
- **Kiểm thử & Độ tin cậy**: Mỗi cụm module đều kèm bộ kiểm thử đơn vị (`tsx --test`) xác minh toán học XPBD, Mesh Slicing, WFC, Utility AI, Behavior Tree, Rewind Interpolation và Scene Diff trước khi xuất bản.
