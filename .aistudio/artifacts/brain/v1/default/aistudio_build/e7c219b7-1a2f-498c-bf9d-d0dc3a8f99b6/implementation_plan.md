# Lộ Trình Nâng Cấp 100 Tính Năng Cho ORVEX (Không Nâng Cấp AI)

Kế hoạch này rà soát những gì **ORVEX** đã có sẵn, loại bỏ trùng lặp và đề xuất đúng **100 tính năng mới hoặc nâng cấp tương tác sâu** — gồm **70 tính năng 3D Animation & 3D** và **30 tính năng nền tảng khác (UX, Audio, Vật lý, Hiệu năng, Đóng gói)**, tuyệt đối **không đụng tới AI**. Toàn bộ được chia thành **4 đợt triển khai**, trong đó **Đợt 1 (16 tính năng cốt lõi)** sẽ được xây dựng hoàn chỉnh ngay khi bạn bấm duyệt.

---

## Đánh Giá & Các Quyết Định Quan Trọng

> [!IMPORTANT]
> Vì bạn chọn đi thẳng vào bước lập kế hoạch, tài liệu áp dụng các lựa chọn **mặc định khuyến nghị** bên dưới. Nếu bạn muốn đổi nhóm ưu tiên, chỉ lấy danh sách tham khảo mà chưa viết mã, hoặc đổi danh sách 16 mục của Đợt 1, hãy phản hồi để mình cập nhật kế hoạch trước khi thực hiện.

- **Mức độ triển khai (mặc định khuyến nghị)**: Chốt đủ lộ trình **100 tính năng** theo 4 đợt và **triển khai ngay Đợt 1 gồm 16 tính năng trọng tâm** (tương tác thật, không làm khung rỗng/placeholder).
- **Trọng tâm 70 tính năng 3D**: Ưu tiên trực tiếp **3D Animation** (Timeline, Graph Editor, Rigging/Pose, Biểu cảm) kết hợp **Cinematic, chẩn đoán Viewport và xuất/nhập 3D chuẩn**.
- **Trọng tâm 30 tính năng còn lại**: Phân bổ cân bằng giữa **UX Editor (10)**, **Audio/Vật lý/Gameplay (8)** và **Hiệu năng/Kiểm thử/Đóng gói (12)**.
- **Phạm vi nền tảng**: Tập trung **tương tác mượt trực tiếp trên Viewport 3D web** trước; các phần đồng bộ lõi C++ sẽ được tách sang vòng sau nếu bạn yêu cầu.
- **Ràng buộc nghiêm ngặt (Không AI)**: Mọi tính năng sinh tự động (chớp mắt, liếc mắt, đồng bộ môi, auto-skinning, biến điệu đường cong) đều dùng **toán học, hình học và xử lý tín hiệu DSP thuần**, không thêm mô hình AI hay chatbot.

### Đã Rà Soát — Không Lặp Lại Các Phân Hệ Sẵn Có

Qua kiểm tra hiện trạng ORVEX, ứng dụng đã sở hữu sẵn nhiều nền tảng nên **không đưa vào danh sách trùng lặp**: Timeline 4 tab cơ bản (Dope Sheet, State Machine, Blend Tree, Rigging), phát clip GLTF bằng `AnimationMixer`, khung xương hiển thị cơ bản, thanh trượt morph target thô, các hàm toán IK (Two-Bone, FABRIK, Look-At, Foot/Hand IK), lò xo thứ cấp, bộ đọc BVH, hàm trộn NLA, nhập FBX/OBJ/Collada/STL/GLTF, Shader Graph, Terrain Brush, CSG, LOD, Lightmap Baker, Voxel GI, Fluid Solver, cloth XPBD, Voronoi Fracture, WebGPU/CPU renderer, NavMesh, Netcode, Live Sync, Visual Scripting, C# Runtime và Profiler cơ bản.

Các mục được gắn nhãn **Nâng cấp từ lõi sẵn có** trong bảng dưới là biến những hàm toán học/dữ liệu vốn mới chạy ngầm hoặc dạng số thành **công cụ kéo-thả trực quan ngay trên Viewport và Timeline**.

---

## 1. Tổng Quan & Danh Sách Đầy Đủ 100 Tính Năng

- **Mục tiêu**: Biến ORVEX từ một editor giàu thư viện lõi thành một **xưởng diễn hoạt 3D và làm game mượt tay**, nơi nghệ sĩ 3D và lập trình viên thao tác trực quan bằng chuột, quỹ đạo 3D, đường cong Bezier, dáng mẫu và xuất thành phẩm (GLB/Video) ngay trong trình duyệt.
- **Đối tượng sử dụng**: Nhà phát triển game indie 3D, họa sĩ diễn hoạt nhân vật (animator), kỹ thuật viên rig/lookdev và người dựng cutscene/phim ngắn 3D.
- **Giá trị cốt lõi**: Rút ngắn thời gian tạo dáng–chỉnh nhịp–kiểm lỗi thị giác, đồng thời giữ khung hình ổn định và bộ nhớ GPU sạch sẽ.

### Tóm Tắt Phân Bổ 4 Đợt Triển Khai

| Đợt | Chủ đề chính | Số mục 3D | Số mục khác (không AI) | Tổng |
| :--- | :--- | :---: | :---: | :---: |
| **Đợt 1** | Nền tảng Animation, Viewport, Xuất GLB/Video & Công cụ cốt lõi *(làm ngay khi duyệt)* | 13 | 3 | **16** |
| **Đợt 2** | Dope Sheet chuyên sâu, Rigging, IK/FK, Skinning & Biểu cảm cơ bản | 34 | 0 | **34** |
| **Đợt 3** | Biểu cảm nâng cao, Cinematic, Dựng hình, UV & Định dạng 3D | 23 | 0 | **23** |
| **Đợt 4** | UX Editor, Audio khớp nhịp, Vật lý, Hiệu năng & Đóng gói | 0 | 27 | **27** |
| **Tổng** | **Toàn bộ lộ trình nâng cấp** | **70** | **30** | **100** |

---

### Phần A — 70 Tính Năng 3D Animation & Liên Quan 3D (01 – 70)

#### Nhóm A1: Timeline, Dope Sheet & Graph Editor (20 mục: 01 – 20)

| # | Tính năng | Loại | Đợt | Mô tả ngắn |
| :-: | :--- | :--- | :-: | :--- |
| 01 | **Graph Editor (F-Curve) tương tác** | Mới | Đợt 1 | Vẽ đường cong Position/Rotation/Scale theo thời gian với tay nắm tiếp tuyến Bezier kéo thả trực tiếp. |
| 02 | **Auto-Key Recording** | Mới | Đợt 1 | Tự động ghi keyframe tại playhead mỗi khi di chuyển, xoay, scale vật thể hoặc đổi thông số. |
| 03 | **Bộ kiểu tiếp tuyến Bezier nâng cao** | Mới | Đợt 2 | Hỗ trợ Auto, Clamped, Flat, Linear, Free (gãy), Aligned, Weighted và Vector cho từng keyframe. |
| 04 | **Box Select Keyframe & Time Scale** | Mới | Đợt 2 | Quét chọn nhiều keyframe để kéo dời, nhân bản hoặc co giãn tốc độ theo mốc playhead. |
| 05 | **SMPTE Timecode & chọn FPS chuẩn** | Mới | Đợt 1 | Hiển thị giờ:phút:giây:frame, chuyển nhanh 12/24/25/30/50/60/120 FPS kèm nút bước từng frame. |
| 06 | **Vùng lặp làm việc (In/Out Work Area)** | Mới | Đợt 1 | Thanh kéo hai đầu ngay trên thước thời gian để phát lặp đúng một đoạn diễn hoạt đang sửa. |
| 07 | **Thanh Breakdown / Tween Machine** | Mới | Đợt 2 | Trượt tỷ lệ -20% đến +120% để chèn nhanh dáng trung gian hoặc overshoot giữa 2 keyframe. |
| 08 | **Chế độ xem Blocking / Stepped (1s/2s/3s)** | Mới | Đợt 1 | Xem nhảy bậc mỗi 1, 2 hoặc 3 frame mà không phá dữ liệu đường cong mượt gốc. |
| 09 | **Chỉnh sửa gợn sóng (Ripple Edit)** | Mới | Đợt 2 | Chèn/xóa khoảng thời gian khiến toàn bộ keyframe phía sau tự động dịch đồng bộ. |
| 10 | **Copy, Paste, Reverse & Paste Offset** | Mới | Đợt 2 | Sao chép, dán đảo ngược chiều chạy và dán nối tiếp giá trị để ghép chu kỳ di chuyển. |
| 11 | **Ngoại suy vòng lặp (Pre/Post-Infinity)** | Mới | Đợt 2 | Tự kéo dài vô hạn trước/sau clip theo Constant, Linear, Cycle, Cycle with Offset và Ping-Pong. |
| 12 | **F-Curve Modifiers thủ tục** | Mới | Đợt 2 | Cộng thêm nhiễu Perlin, sóng Sin, bước bậc hoặc giới hạn biên độ không phá hủy lên đường cong. |
| 13 | **Khóa, Tắt & Cô lập kênh (Mute/Solo/Lock)** | Mới | Đợt 2 | Ẩn, cô lập hoặc khóa riêng từng trục X/Y/Z để chỉnh sửa an toàn không chạm nhầm kênh khác. |
| 14 | **Bộ lọc chống khóa khớp (Euler Filter)** | Mới | Đợt 2 | Tự động gỡ các cú xoay lật 360° bất thường do gimbal lock trên đường cong xoay Euler. |
| 15 | **Rút gọn & làm mượt Keyframe** | Mới | Đợt 2 | Giảm keyframe dư thừa sau khi nhập mocap BVH bằng Ramer-Douglas-Peucker kèm xem trước sai số. |
| 16 | **Keying Sets (Bộ thuộc tính ghi nhanh)** | Mới | Đợt 2 | Gom sẵn nhóm thuộc tính (Loc, LocRot, Tay phải, Biểu cảm) để bấm 1 phím ghi toàn bộ. |
| 17 | **Bake Curve & Sample Keys** | Mới | Đợt 2 | Đóng băng ràng buộc/modifier thành keyframe thuần theo bước frame tùy chọn (1, 2, 4 frame). |
| 18 | **Trình biên tập NLA Strip kéo thả** | Nâng cấp từ lõi sẵn có | Đợt 2 | Kéo thả, cắt, xếp chồng, chỉnh blend-in/out và số lần lặp cho các dải clip NLA trực quan. |
| 19 | **Quỹ đạo chuyển động 3D (Motion Paths)** | Mới | Đợt 1 | Vẽ đường bay 3D của vật thể trong Viewport kèm chấm tick từng frame và dải màu theo tốc độ. |
| 20 | **Onion-Skinning / Ghosting 3D nâng cao** | Nâng cấp từ lõi sẵn có | Đợt 2 | Tùy chỉnh số frame trước/sau, bước nhảy, độ mờ và màu tint riêng cho bóng ma quá khứ/tương lai. |

#### Nhóm A2: Rigging, Skinning, IK/FK & Diễn Hoạt Nhân Vật (18 mục: 21 – 38)

| # | Tính năng | Loại | Đợt | Mô tả ngắn |
| :-: | :--- | :--- | :-: | :--- |
| 21 | **Chọn & tạo dáng xương trực tiếp trên Viewport** | Mới | Đợt 2 | Click thẳng vào xương trong model để gắn gizmo xoay/di chuyển, kèm làm nổi bật cây cha-con. |
| 22 | **Chế độ hiển thị xương đa dạng & X-Ray** | Nâng cấp từ lõi sẵn có | Đợt 2 | Đổi kiểu Octahedral, Stick, Joint Sphere, chỉnh kích thước và bật X-Ray nhìn xuyên lưới. |
| 23 | **Thư viện dáng (Pose Library)** | Mới | Đợt 1 | Lưu dáng hiện tại (toàn thân hoặc nhóm xương/vật thể), đặt tên và trộn tỷ lệ 0–100% vào dáng đang có. |
| 24 | **Lật dáng đối xứng Trái–Phải (Mirror Pose)** | Mới | Đợt 1 | Đảo gương dáng theo trục X dựa trên quy ước tên xương (`_L/_R`, `.L/.R`, `Left/Right`). |
| 25 | **Chuyển đổi & bắt khớp IK/FK (IK/FK Snap)** | Mới | Đợt 2 | Chuyển tay/chân giữa IK và FK tại mọi frame mà không giật vị trí, hỗ trợ bake cả đoạn. |
| 26 | **Chuyển hệ quy chiếu động (Space Switching)** | Mới | Đợt 2 | Đổi cha tạm thời cho tay hoặc đạo cụ (World/Root/Hips/Hand) có tự bù tọa độ khi cầm/thả đồ. |
| 27 | **Tay nắm Aim & Pole Vector 3D** | Nâng cấp từ lõi sẵn có | Đợt 2 | Gizmo 3D kéo thả định hướng khuỷu tay, đầu gối và điểm nhìn thay vì chỉ nhập số. |
| 28 | **Ngăn xếp ràng buộc (Constraint Stack)** | Mới | Đợt 2 | Ghép nhiều ràng buộc có trọng số: Copy Transform, Track To, Damped Track, Child Of, Floor, Limit. |
| 29 | **Bảng chọn xương 2D (Rig Picker)** | Mới | Đợt 2 | Sơ đồ hình người 2D cho phép click chọn nhanh khớp, chọn cả chi hoặc lưu nhóm chọn xương. |
| 30 | **Tô trọng số trực quan (Weight Painting)** | Mới | Đợt 2 | Bản đồ nhiệt xanh–đỏ trên lưới với cọ Add/Subtract/Smooth, đối xứng gương, Normalize và Prune. |
| 31 | **Tự động gán xương (Auto-Skinning)** | Mới | Đợt 2 | Bind nhanh lưới chưa có skin vào khung xương bằng khoảng cách hình học/nhiệt (không AI). |
| 32 | **Trình đặt mốc Auto-Rig chuẩn** | Mới | Đợt 2 | Đặt các điểm mốc giải phẫu cơ bản để sinh khung xương Humanoid/Quadruped đúng hướng trục. |
| 33 | **Chỉnh hướng trục xương (Bone Roll/Orient)** | Mới | Đợt 2 | Căn lại trục cục bộ, hiển thị mũi tên trục X/Y/Z trên khớp và nhân bản đối xứng nhánh xương. |
| 34 | **Vòng cung giới hạn góc khớp 3D** | Mới | Đợt 2 | Vẽ cung/nón giới hạn xoay ngay tại khớp để thấy rõ biên độ tự nhiên của vai, khuỷu, cổ. |
| 35 | **Tâm xoay tạm thời (Temp Pivot)** | Mới | Đợt 2 | Đặt điểm xoay tạm ở gót chân, mũi chân hoặc đầu ngón tay mà không cần sửa cấu trúc rig. |
| 36 | **Skinning Dual-Quaternion (DQS)** | Mới | Đợt 2 | Tùy chọn chuyển từ Linear Blend Skinning sang DQS để tránh hiện tượng xoắn kẹo ở cổ tay/vai. |
| 37 | **Xương xoắn & Xương cong (Twist/Bendy Bone)** | Mới | Đợt 2 | Chia đoạn cong mượt theo đường Bezier cho cẳng tay, cột sống, đuôi và nhân vật stylized. |
| 38 | **Cắt Clip, Time-Warp & In-Place Baker** | Mới | Đợt 2 | Tách sub-clip, chỉnh đường cong biến tốc và khóa Root Motion về tại chỗ cho chu kỳ chạy/đi. |

#### Nhóm A3: Biểu Cảm Khuôn Mặt, Ánh Mắt & Lip-Sync (9 mục: 39 – 47)

| # | Tính năng | Loại | Đợt | Mô tả ngắn |
| :-: | :--- | :--- | :-: | :--- |
| 39 | **Bảng chuẩn Blendshape FACS / ARKit 52** | Nâng cấp từ lõi sẵn có | Đợt 2 | Tự gom nhóm 52 morph target chuẩn (Mày, Mắt, Mũi, Má, Miệng, Hàm) kèm nút reset từng vùng. |
| 40 | **Bộ điều khiển mặt 2D (Joystick Pads)** | Mới | Đợt 2 | Các ô kéo 2D trực quan cho miệng, lông mày, má để tạo biểu cảm nhanh hơn kéo từng slider. |
| 41 | **Chớp mắt & liếc mắt vi mô thủ tục** | Mới | Đợt 2 | Tạo nhịp chớp mắt tự nhiên, chớp đôi ngẫu nhiên và dao động đồng tử bằng toán học thuần. |
| 42 | **Hội tụ ánh mắt & mi mắt bám theo** | Mới | Đợt 3 | Hai mắt tự xoay tụ về 1 điểm nhìn 3D và tự đẩy nhẹ blendshape mi trên/mi dưới theo góc nhìn. |
| 43 | **Track Viseme & Lip-Sync theo DSP** | Nâng cấp từ lõi sẵn có | Đợt 3 | Phân tích biên độ và dải formant FFT từ file âm thanh (DSP thuần, không AI) để đặt key khẩu hình. |
| 44 | **Tổ hợp Blendshape (Combo Shapes)** | Mới | Đợt 3 | Gộp nhiều morph target đang bật thành 1 dáng kết hợp duy nhất có thể điều khiển riêng. |
| 45 | **Trình chỉnh Corrective Shape theo khớp** | Nâng cấp từ lõi sẵn có | Đợt 3 | Gán đường cong driver kích hoạt morph sửa lỗi da (nách, gối, khuỷu) theo góc xoay khớp. |
| 46 | **Tách đối xứng Blendshape Trái/Phải** | Mới | Đợt 3 | Tách 1 morph toàn mặt thành `_L` và `_R` với dải chuyển mềm quanh mặt phẳng X = 0. |
| 47 | **Kho preset biểu cảm & trộn chuyển tiếp** | Mới | Đợt 2 | Lưu biểu cảm mẫu (Vui, Giận, Ngạc nhiên, Mệt) và chèn keyframe chuyển mượt vào Timeline. |

#### Nhóm A4: Cinematic, Camera Rig & Xuất Video 3D (6 mục: 48 – 53)

| # | Tính năng | Loại | Đợt | Mô tả ngắn |
| :-: | :--- | :--- | :-: | :--- |
| 48 | **Xuất Video Playblast (WebM)** | Mới | Đợt 1 | Ghi trực tiếp Viewport 3D theo đoạn In/Out và FPS đã chọn ra file video WebM (kèm tùy chọn độ phân giải). |
| 49 | **Cinematic Sequencer đa track** | Nâng cấp từ lõi sẵn có | Đợt 3 | Dựng phim nhiều góc máy, chuyển cảnh (Cut/Crossfade/Fade-to-Black), đa nhân vật và slow-mo. |
| 50 | **Camera ống kính vật lý & Rack Focus** | Mới | Đợt 3 | Chọn cỡ cảm biến, keyframe tiêu cự (mm), khẩu độ f-stop và click chọn vật thể làm điểm lấy nét động. |
| 51 | **Quay Turntable 360° tự động** | Mới | Đợt 1 | Xoay mượt camera hoặc vật thể đúng 1 vòng 360° với tốc độ tùy chọn để duyệt silhouette/showreel. |
| 52 | **Khung ngắm điện ảnh & Lưới bố cục** | Mới | Đợt 1 | Phủ Gate Mask (2.39:1, 16:9, 9:16, 1:1) kèm đường 1/3, tỷ lệ vàng và tâm ngắm không chắn thao tác. |
| 53 | **Vẽ ghi chú khung hình (Grease Pencil)** | Mới | Đợt 3 | Vẽ phác thảo cung chuyển động, mũi tên timing và ghi chú theo từng frame ngay trên Viewport 3D. |

#### Nhóm A5: Viewport 3D, Dựng Hình, UV, Vật Liệu & Định Dạng 3D (17 mục: 54 – 70)

| # | Tính năng | Loại | Đợt | Mô tả ngắn |
| :-: | :--- | :--- | :-: | :--- |
| 54 | **Chế độ xem 4 góc (Quad / Split View)** | Mới | Đợt 3 | Chuyển nhanh giữa 1 khung và 4 khung (Top, Front, Right, Perspective) đồng bộ lựa chọn và gizmo. |
| 55 | **Chế độ chẩn đoán bề mặt 3D** | Mới | Đợt 1 | Bổ sung Silhouette (soi dáng animation), Clay, Wireframe-on-Shaded, UV Checker và Backface Highlight. |
| 56 | **Xuất 3D chuẩn GLB/GLTF kèm Animation** | Mới | Đợt 1 | Xuất toàn cảnh hoặc vật thể đang chọn ra `.glb`/`.gltf` giữ nguyên hình học, vật liệu, xương và clip animation. |
| 57 | **Bộ giải nén DRACO & KTX2/Basis** | Mới | Đợt 3 | Nạp trực tiếp file GLB/GLTF nén nặng chuẩn công nghiệp giúp giảm dung lượng tải 60–85%. |
| 58 | **Nhập thêm USDZ, PLY & VRM cơ bản** | Mới | Đợt 3 | Mở rộng nguồn tài sản 3D, hỗ trợ avatar VRM có khung xương humanoid và bộ blendshape chuẩn. |
| 59 | **Ngăn xếp Modifier không phá hủy** | Mới | Đợt 3 | Xếp chồng Mirror, Subdivision, Solidify, Bevel, Wireframe và Decimate có thể đổi thứ tự và Apply. |
| 60 | **Bộ biến dạng animatable (Deformers)** | Mới | Đợt 3 | Lattice (FFD), Bend, Twist, Taper và Stretch hỗ trợ squash-and-stretch có thể đặt keyframe. |
| 61 | **Công cụ sửa lưới 3D (Edit Mode cơ bản)** | Mới | Đợt 3 | Chọn Vertex/Edge/Face, Extrude, Inset, Bevel, Merge-by-Distance, Flip/Recalculate Normals. |
| 62 | **Tạo hình theo đường cong (Sweep/Lathe)** | Nâng cấp từ lõi sẵn có | Đợt 3 | Xoay tròn biên dạng và vuốt tiết diện tùy chỉnh dọc spline để dựng dây cáp, cột, bình, đường ray. |
| 63 | **Mặt cắt 3D trực tiếp (Clipping Box)** | Mới | Đợt 3 | Kéo 1–6 mặt phẳng cắt để quan sát cấu trúc bên trong công trình hoặc cỗ máy mà không sửa lưới. |
| 64 | **Điều khiển & diễn hoạt Exploded View** | Mới | Đợt 3 | Tách bung các chi tiết con ra khỏi tâm khối bằng thanh trượt có thể đặt keyframe trình diễn. |
| 65 | **Trình chỉnh sửa UV 2D tương tác** | Nâng cấp từ lõi sẵn có | Đợt 3 | Hiển thị đảo UV trên nền checker, chọn/xoay/scale island, đánh dấu seam và tô đỏ vùng chồng UV. |
| 66 | **Cọ điêu khắc & tô Vertex Color trên Viewport** | Nâng cấp từ lõi sẵn có | Đợt 3 | Nối bộ cọ Grab/Smooth/Inflate/Crease/Pinch và tô màu đỉnh kèm vòng cọ & đối xứng gương trực tiếp. |
| 67 | **Con trỏ 3D, Sửa tâm Pivot & Bắt dính 3D** | Mới | Đợt 3 | Đặt 3D Cursor, dời Origin về tâm khối/đáy giữa/con trỏ và bật bắt dính Vertex/Edge/Face/Grid. |
| 68 | **Cô lập đối tượng (Isolate Selected `/`)** | Mới | Đợt 3 | Tạm ẩn toàn cảnh, chỉ giữ lại vật thể đang chọn để làm việc thoáng mắt và nhẹ máy hơn. |
| 69 | **Thư viện MatCap thủ tục & Đèn Studio nhanh** | Mới | Đợt 3 | Đổi nhanh 8–12 chất liệu MatCap (đất sét, bạc, gốm, ngọc) và preset 3-point lighting không cần ảnh ngoài. |
| 70 | **Nén Animation & Xuất Vertex Cache (MDD/PC2)** | Mới | Đợt 3 | Lượng tử hóa track quaternion để giảm dung lượng clip và bake biến dạng vải/lưới sang vertex cache. |

---

### Phần B — 30 Tính Năng Còn Lại (Không Nâng Cấp AI) (71 – 100)

#### Nhóm B1: Trải Nghiệm Editor, Giao Diện & Tăng Tốc Thao Tác (10 mục: 71 – 80)

| # | Tính năng | Loại | Đợt | Mô tả ngắn |
| :-: | :--- | :--- | :-: | :--- |
| 71 | **Bộ bố cục Workspace Presets** | Mới | Đợt 4 | Chuyển nhanh bố cục Layout, Animation, Modeling, Lighting, Scripting và Compact, tự nhớ tỷ lệ panel. |
| 72 | **Trình tùy chỉnh phím tắt (Keymap Editor)** | Nâng cấp từ lõi sẵn có | Đợt 4 | Đổi phím tắt cho mọi lệnh, báo xung đột ngay và cung cấp bộ mẫu kiểu Blender/Maya/Unity. |
| 73 | **Ô nhập số kéo trượt (Scrubber Input)** | Mới | Đợt 4 | Kéo chuột ngang trên ô số, giữ `Shift` tinh chỉnh mịn và hỗ trợ gõ phép tính (`360/6`, `*0.5`). |
| 74 | **Bảng lịch sử Undo/Redo trực quan** | Mới | Đợt 1 | Hiển thị danh sách thao tác gần nhất kèm dấu thời gian, bấm 1 lần để nhảy thẳng về mốc cần khôi phục. |
| 75 | **Thư mục / Collection gắn màu trong Hierarchy** | Mới | Đợt 4 | Gom thực thể vào bộ sưu tập gọn gàng với nút ẩn/hiện, khóa chọn, cô lập và nhãn màu phân loại. |
| 76 | **Đổi tên hàng loạt (Batch Rename)** | Mới | Đợt 4 | Đổi tên nhiều đối tượng/xương/clip cùng lúc bằng tiền tố, hậu tố, tìm-thay-thế, đánh số và Regex. |
| 77 | **Menu Yêu thích nhanh (`Q` Quick Favorites)** | Mới | Đợt 4 | Ghim các lệnh hay dùng nhất vào menu bật ngay tại vị trí con trỏ chuột. |
| 78 | **Trình duyệt Asset nâng cao** | Mới | Đợt 4 | Lọc theo thẻ/loại/dung lượng, kéo thả thẳng vào cảnh và tự xoay nhẹ thumbnail 3D khi rê chuột. |
| 79 | **Thước đo góc & khoảng cách ghim lâu dài** | Nâng cấp từ lõi sẵn có | Đợt 4 | Ghim nhiều đường đo kích thước/góc trong cảnh để đối chiếu tỷ lệ nhân vật, cửa và độ cao nhảy. |
| 80 | **Chế độ tương phản cao & Accessibility** | Mới | Đợt 4 | Tăng độ tương phản tùy chọn, điều hướng trọn vẹn bằng bàn phím và tôn trọng giảm chuyển động. |

#### Nhóm B2: Âm Thanh, Vật Lý & Gameplay (8 mục: 81 – 88)

| # | Tính năng | Loại | Đợt | Mô tả ngắn |
| :-: | :--- | :--- | :-: | :--- |
| 81 | **Track Âm thanh kèm Waveform trên Timeline** | Mới | Đợt 4 | Nạp WAV/MP3/OGG, hiển thị sóng âm trong Timeline kèm Mute, Solo, Offset và đường cong âm lượng. |
| 82 | **Audio Scrubbing & Lưới nhịp BPM** | Mới | Đợt 4 | Nghe thoáng âm thanh khi kéo playhead và bật lưới chia nhịp theo BPM để căn hoạt ảnh khớp nhạc. |
| 83 | **Fixed-Timestep & Bước từng frame vật lý** | Mới | Đợt 4 | Tạm dừng vật lý, chạy từng bước `+1 frame` và chỉnh số sub-step để kiểm lỗi va chạm/ragdoll. |
| 84 | **Bộ thử nghiệm Ragdoll trực tiếp** | Mới | Đợt 4 | Bắn xung lực thử nghiệm (impulse poke) vào từng khúc xương để chỉnh độ cứng/damping ngay trong editor. |
| 85 | **Ràng buộc bám đường Spline cho Actor** | Nâng cấp từ lõi sẵn có | Đợt 4 | Cho nhân vật, nền di động hoặc camera chạy theo spline kèm nghiêng khi cua (banking) và auto-orient. |
| 86 | **Bộ kiểm thử Input & Tay cầm ảo** | Mới | Đợt 4 | Hiển thị nút/cần analog đang nhấn và cho phép test điều khiển ngay trên laptop không cần tay cầm rời. |
| 87 | **Kho Preset dùng lại (JSON Export/Import)** | Mới | Đợt 4 | Lưu và chia sẻ preset vật liệu, ánh sáng hoặc đoạn animation mẫu giữa các dự án khác nhau. |
| 88 | **Trình gỡ lỗi Event Bus trực tiếp** | Nâng cấp từ lõi sẵn có | Đợt 4 | Theo dõi luồng sự kiện (animation event, va chạm, input) theo thời gian thực kèm nút phát thử thủ công. |

#### Nhóm B3: Hiệu Năng, Kiểm Thử, Đóng Gói & Quản Lý Dự Án (12 mục: 89 – 100)

| # | Tính năng | Loại | Đợt | Mô tả ngắn |
| :-: | :--- | :--- | :-: | :--- |
| 89 | **Render theo yêu cầu & Bảo vệ Software WebGL** | Mới | Đợt 4 | Dừng vẽ liên tục khi cảnh đứng yên; tự nhận diện GPU phần mềm để giảm chi phí hậu kỳ mà giữ nguyên cảnh. |
| 90 | **Trình thanh tra bộ nhớ GPU & Dọn rò rỉ** | Mới | Đợt 1 | Hiển thị số geometry, texture, shader program, draw calls theo thời gian thực kèm nút dọn tài nguyên mồ côi. |
| 91 | **Cảnh báo ngân sách Draw-Call & Tam giác** | Mới | Đợt 4 | Bảng xếp hạng đối tượng nặng nhất trong cảnh kèm ngưỡng cảnh báo và gợi ý bật LOD/Instancing. |
| 92 | **Cắt tỉa cập nhật Animation (Anim-LOD)** | Mới | Đợt 1 | Tạm dừng cập nhật mixer khi nhân vật ra khỏi khung nhìn camera và giảm tần số cập nhật ở cự ly xa. |
| 93 | **Tối ưu & nén Texture hàng loạt khi Export** | Mới | Đợt 4 | Hạ cỡ ảnh tối đa (512/1024/2048), chuyển sang WebP/PNG ngay trên trình duyệt và báo dung lượng tiết kiệm. |
| 94 | **Đóng gói / Nhập trọn bộ dự án `.zip`** | Mới | Đợt 4 | Gom scene, script, texture và clip thành 1 gói di động kèm checksum kiểm tra đường dẫn hỏng. |
| 95 | **Xuất trình xem 3D độc lập (HTML5 Viewer)** | Mới | Đợt 4 | Đóng gói cảnh/nhân vật kèm nút chọn animation và turntable thành bản web gọn để gửi xem trước. |
| 96 | **So sánh ảnh hồi quy cho Animation** | Nâng cấp từ lõi sẵn có | Đợt 4 | Chụp mốc frame chuẩn của clip và so pixel-diff sau khi chỉnh rig/shader để phát hiện sai lệch. |
| 97 | **Kho lưu tự động & Khôi phục sự cố** | Nâng cấp từ lõi sẵn có | Đợt 4 | Lưu snapshot định kỳ có dấu thời gian, cho phép duyệt danh sách và khôi phục an toàn sau crash. |
| 98 | **Nén lịch sử Undo theo sai khác (Delta)** | Mới | Đợt 4 | Chỉ lưu phần thay đổi thay vì chép nguyên scene, đặt giới hạn RAM khi chỉnh sửa mesh/animation dài. |
| 99 | **Báo cáo thống kê & kiểm toán dự án** | Mới | Đợt 4 | Xuất file CSV/JSON tổng hợp đa giác, số xương, số clip, dung lượng texture và các cảnh báo hiệu năng. |
| 100 | **Bộ nhớ đệm ngoại tuyến & Quét tài nguyên hỏng** | Mới | Đợt 4 | Lưu đệm asset qua IndexedDB để mở nhanh khi mạng yếu và tự quét/thay thế tham chiếu thiếu an toàn. |

---

## 2. Trải Nghiệm Người Dùng & Thiết Kế Thị Giác (Cho Đợt 1)

### Luồng Thao Tác Chính

1. **Diễn hoạt bằng Graph Editor & Auto-Key**: Chọn vật thể trong cảnh → mở tab **Timeline** ở ngăn dưới → chuyển sang chế độ **Graph Editor** → bật **Auto-Key**, chọn **FPS (24/30/60)**, kéo vùng lặp **In/Out** → di chuyển vật thể trong Viewport để tự sinh keyframe → kéo tay nắm tiếp tuyến Bezier hoặc bật **Stepped 2s** để duyệt nhịp.
2. **Kiểm tra quỹ đạo & dáng mẫu**: Bật **Motion Path** trên thanh công cụ để thấy đường bay 3D có chấm từng frame và màu theo tốc độ; chuyển sang bảng **Pose Library** để lưu dáng hiện tại, chọn dáng khác và trượt thanh trộn 0–100%, hoặc bấm **Mirror L↔R** để lật dáng đối xứng.
3. **Duyệt hình & Xuất thành phẩm**: Đổi chế độ chẩn đoán bề mặt sang **Silhouette**, **Clay**, **Wireframe-on-Shaded** hoặc **UV Checker** → bật **Gate Mask** (ví dụ 2.39:1 + đường 1/3) → bật **Turntable 360°** → bấm **Playblast** để xuất video `.webm` hoặc **Xuất GLB** kèm toàn bộ animation.
4. **An toàn thao tác & kiểm soát hiệu năng**: Mở **History Panel** để xem và nhảy thẳng tới mọi mốc Undo/Redo; mở **GPU Memory Inspector** để kiểm tra số geometry/texture/draw calls, dọn tài nguyên thừa và bật/tắt **Anim-LOD Culling**.

### Nhận Diện Thị Giác & Hệ Thống Token (Kế Thừa ORVEX)

- **Định hướng thẩm mỹ**: Trạm làm việc 3D tối giản, sắc nét kiểu studio chuyên nghiệp — đặt **Viewport 3D ở trung tâm không bị che khuất**, giữ nguyên ngôn ngữ thiết kế tối hiện có của ORVEX và tuân thủ kỷ luật không lạm dụng badge/pill trang trí.
- **Bảng màu 60–30–10**:
  - *60% Nền trung tính sâu*: `--orvex-bg` (`#09090b`) và canvas 3D tối hài hòa.
  - *30% Bề mặt cấu trúc*: `--orvex-panel` (`#18181b`), `--orvex-surface` (`#27272a`), viền mảnh `--orvex-border` (`rgba(255, 255, 255, 0.08)`).
  - *10% Điểm nhấn có chủ đích*: `--orvex-accent` (`#3b82f6`) cho tab/trạng thái đang bật, `--orvex-cyan` (`#06b6d4`) cho đường tham chiếu, đỏ trầm (`#ef4444`) riêng cho trạng thái **Auto-Key / đang ghi Playblast**, và bộ màu trục chuẩn 3D (X đỏ, Y lục, Z lam) trên Graph Editor và Motion Path.
- **Kiểu chữ & Phân cấp**: Giữ nguyên bộ đôi sẵn có **Plus Jakarta Sans** cho nhãn điều khiển và **JetBrains Mono** với **chữ số thẳng hàng (`tabular-nums`)** cho toàn bộ SMPTE Timecode, FPS, tọa độ keyframe và số liệu bộ nhớ GPU.
- **Bố cục & Chống che Viewport**:
  - Các nút mới của Viewport (Motion Path, Chẩn đoán bề mặt, Gate Mask, Turntable, Playblast, Xuất GLB) nằm gọn trên thanh công cụ có sẵn hoặc menu xổ xuống đơn dòng (`whitespace-nowrap`), **không thêm thẻ nổi che hai bên sườn 3D**.
  - Graph Editor và Pose Library tích hợp trực tiếp như các chế độ trong **Timeline** ở ngăn dưới có thể thu gọn.
  - **Không dùng `backdrop-filter` / `backdrop-blur` đè lên canvas WebGL** để tránh tụt khung hình trên GPU phần mềm; dùng nền mờ đặc `rgba(20, 20, 24, 0.94)` với viền mảnh.
  - Dán nhãn **tĩnh, rõ chữ** cho mọi trạng thái (không dùng chấm tròn nhấp nháy trang trí).
- **Phản hồi & Chuyển động**: Chuyển tab/menu mượt dưới 150ms bằng `transform` và `opacity`; hiển thị rõ trạng thái rỗng (khi chưa chọn vật thể hoặc chưa có keyframe/pose) và thông báo gọn khi xuất GLB/Playblast hoàn tất hoặc bị lỗi.

---

## 3. Các Quyết Định Sản Phẩm & Đánh Đổi Chính

- **Quyết định 1: Triển khai theo 4 đợt thay vì nhồi 100 tính năng cùng lúc**
  - *Hướng chọn*: Xây dựng 16 tính năng Đợt 1 thật hoàn chỉnh, sau đó mở tiếp Đợt 2–4 theo ưu tiên của bạn.
  - *Lý do*: Đảm bảo mọi nút bấm, tay nắm kéo thả, xuất GLB và quay video đều chạy thật, có kiểm thử biên dịch sạch, không tạo giao diện rỗng hoặc làm phình rối các màn hình vốn đã rất lớn.
  - *Phương án đã loại*: Tạo 100 stub giả hoặc chỉ viết danh sách chữ — không mang lại giá trị sử dụng ngay.

- **Quyết định 2: Graph Editor & Playblast chạy hoàn toàn phía trình duyệt**
  - *Hướng chọn*: Vẽ Graph Editor bằng Canvas/SVG vector phản hồi nhanh với kéo thả con trỏ trực tiếp; quay Playblast bằng `captureStream` + `MediaRecorder` (WebM) có dự phòng codec an toàn; xuất 3D bằng `GLTFExporter` của Three.js.
  - *Lý do*: Không phụ thuộc FFmpeg trên server, không tạo độ trễ tải lên/xuống, hoạt động mượt cả khi dùng ngoại tuyến.
  - *Đánh đổi*: Định dạng video mặc định là WebM (VP9/VP8 tùy trình duyệt) thay vì MP4 H.264.

- **Quyết định 3: Tách mô-đun gọn, tái sử dụng lõi sẵn có**
  - *Hướng chọn*: Mọi công cụ mới của Đợt 1 (Graph Editor, Pose Library, Motion Path Overlay, Chẩn đoán vật liệu, Gate Mask, Trình xuất Playblast/GLB, GPU Inspector, History Panel) được viết thành các khối độc lập và chỉ nối điểm gọi tối thiểu vào Viewport, Timeline và kho trạng thái hiện tại.
  - *Lý do*: Tránh làm phình thêm các thành phần lớn đang có, giảm rủi ro vỡ tính năng cũ và dễ bảo trì cho các đợt 2–4.

- **Quyết định 4: Kỷ luật hiệu năng & dọn tài nguyên WebGL**
  - *Hướng chọn*: Mọi geometry/material/texture sinh ra bởi Motion Path, UV Checker, Clay, Silhouette đều được cấp phát tái sử dụng và gọi `dispose()` khi gỡ bỏ; `Anim-LOD` chỉ cập nhật mixer cho đối tượng trong tầm nhìn hoặc theo tần số giảm dần ở khoảng cách xa.
  - *Lý do*: Ngăn rò rỉ bộ nhớ GPU trong phiên làm việc dài và giữ FPS ổn định khi bật nhiều công cụ hỗ trợ cùng lúc.

---

## 4. Kiến Trúc Kỹ Thuật & Chiến Lược Dữ Liệu *(Đợt 1)*

### Sơ Đồ Kiến Trúc Thành Phần

```text
┌────────────────────────────────────────────────────────────────────────────┐
│                           KHO TRẠNG THÁI EDITOR                            │
│  Scene & Keyframes · FPS / In-Out / Stepped · Auto-Key · Pose Library      │
│  Lịch sử Undo/Redo (có mốc thời gian & nhãn thao tác)                      │
└───────────────┬────────────────────────────────────────────┬───────────────┘
                │                                            │
                ▼                                            ▼
┌────────────────────────────────────────┐  ┌────────────────────────────────┐
│        KHỐI VIEWPORT 3D & RENDER       │  │     NGĂN DƯỚI & BẢNG PHỤ       │
│                                        │  │                                │
│  ┌──────────────────────────────────┐  │  │  ┌──────────────────────────┐  │
│  │ Lớp phủ 3D & Quản lý Vật liệu    │  │  │  │ Timeline Diễn Hoạt       │  │
│  │ • Quỹ đạo 3D (Motion Path)       │  │  │  │ • Dope Sheet (sẵn có)    │  │
│  │ • Ghi đè vật liệu chẩn đoán      │  │  │  │ • Graph Editor (Bezier)  │  │
│  │   (Silhouette/Clay/UV/Wire/Back) │  │  │  │ • Pose Library + Mirror  │  │
│  │ • Bộ điều khiển Turntable 360°   │  │  │  │ • SMPTE · FPS · In/Out   │  │
│  └──────────────────────────────────┘  │  │  │ • Auto-Key · Stepped     │  │
│  ┌──────────────────────────────────┐  │  │  └──────────────────────────┘  │
│  │ Bộ tối ưu & Xuất thành phẩm      │  │  │  ┌──────────────────────────┐  │
│  │ • Anim-LOD (Frustum + khoảng cách)│ │  │  │ Tiện Ích Studio          │  │
│  │ • Quay Playblast (WebM)          │  │  │  │ • Bảng Lịch Sử Undo/Redo │  │
│  │ • Xuất GLB/GLTF kèm Animation    │  │  │  │ • Thanh Tra Bộ Nhớ GPU   │  │
│  │ • Gate Mask Overlay (SVG/DOM)    │  │  │  │   (đọc thống kê WebGL)   │  │
│  └──────────────────────────────────┘  │  │  └──────────────────────────┘  │
└────────────────────────────────────────┘  └────────────────────────────────┘
```

### Mô Hình Dữ Liệu & Trạng Thái Bổ Sung

- **Cài đặt Timeline của Animator / Scene**: Lưu `fps` (12–120), `loopIn`, `loopOut`, `steppedInterval` (1, 2 hoặc 3 frame) và cờ `autoKeyEnabled`.
- **Tiếp tuyến Keyframe (mở rộng tương thích ngược)**: Mỗi keyframe có tùy chọn `inTangent` / `outTangent` (độ lệch thời gian & giá trị theo từng kênh) và `tangentMode`; các scene cũ không có trường này sẽ tự dùng đường cong mặc định sẵn có.
- **Bản ghi Pose Library**: Lưu `id`, `name`, `createdAt`, `targetKind` (transform hoặc bản đồ góc xoay theo tên xương) và `values` trong dữ liệu scene/dự án (đồng bộ cùng Undo/Redo và lưu cục bộ).
- **Trạng thái hiển thị Viewport (tạm thời theo phiên)**: `shadingDiagnostic` (`none | silhouette | clay | wireframeOverlay | uvChecker | backface`), `showMotionPath`, `turntableEnabled` + tốc độ/chiều quay, `gateMaskPreset` (`off | 2.39:1 | 16:9 | 9:16 | 1:1`) + `guideOverlay` (`none | thirds | golden | crosshair`), và `animLodEnabled`.
- **Mục lịch sử Undo/Redo**: Mỗi bản ghi gắn nhãn hành động dễ đọc và dấu thời gian để nhảy trực tiếp qua lại mà không phá cấu trúc ngăn xếp hiện tại.

### Ánh Xạ Tương Tác & Luồng Cập Nhật Trạng Thái

- **Kéo điểm/tay nắm trong Graph Editor**: Cập nhật bản xem trước mượt trong lúc kéo (không spam lịch sử Undo), chỉ ghi 1 mốc Undo duy nhất khi thả chuột; đồng bộ ngay vị trí/góc xoay vật thể nếu playhead nằm trong đoạn ảnh hưởng.
- **Bật Auto-Key & kéo Gizmo**: Khi kết thúc thao tác transform trên vật thể đang chọn, tự chèn hoặc cập nhật keyframe tại `scrubTime` (đã làm tròn theo bước frame của FPS hiện tại).
- **Áp dụng / Trộn / Lật Pose**: Kéo thanh trượt trộn nội suy tuyến tính vị trí & SLERP góc xoay giữa dáng gốc trước khi kéo và dáng mẫu; bấm Mirror tự đổi tên cặp xương trái/phải và đảo dấu trục tương ứng.
- **Quay Playblast & Xuất GLB**: Nút Playblast kiểm tra codec trình duyệt hỗ trợ, khóa nhẹ thao tác ghi đè, chạy tự động từ `loopIn` đến `loopOut`, sau đó tự tải xuống file `.webm` và hiển thị thông báo kết quả (hoặc báo lỗi rõ ràng nếu trình duyệt không hỗ trợ). Nút Xuất GLB gom cây 3D đích, chuyển đổi keyframes hiện có thành `AnimationClip` chuẩn Three.js, xuất nhị phân `.glb` và tự động tải về.
- **Thanh tra GPU & Dọn dọn tài nguyên**: Đọc số liệu trực tiếp từ renderer khi bảng mở (cập nhật định kỳ nhẹ, dừng khi đóng); nút dọn rác giải phóng các vật liệu/texture đệm không còn tham chiếu và cập nhật lại số đếm ngay lập tức.
