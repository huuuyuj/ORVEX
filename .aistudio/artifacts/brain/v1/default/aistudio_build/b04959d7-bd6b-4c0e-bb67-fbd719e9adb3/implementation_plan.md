# Lộ Trình Nâng Cấp ORVEX — 100 Tính Năng Mới Đột Phá

Kế hoạch này tổng hợp phân tích thực trạng kiến trúc hiện tại của **ORVEX (3D Game Engine & Editor)** và đề xuất **100 tính năng nâng cấp mới, thiết thực và khác biệt** (tránh trùng lặp với các module nền tảng đã có sẵn như ECS, Rapier3D, LiveSync locking, Shader Graph cơ bản, Terrain Brush, Visual Scripting hay các pack tiện ích hiện hữu), được tổ chức thành 10 trụ cột và phân kỳ triển khai theo 4 giai đoạn rõ ràng cho indie dev làm game 3D ngay trên trình duyệt.

## Đánh Giá & Quyết Định Trọng Tâm

> [!IMPORTANT]
> **Xác nhận định hướng mặc định cho bản kế hoạch** (dựa trên lựa chọn đề xuất khi bạn yêu cầu lập kế hoạch ngay):
> - **Chiến lược nâng cấp**: Cân bằng toàn diện trên cả Đồ họa, Vật lý, AI, Công cụ sáng tạo và Trải nghiệm Editor.
> - **Cách tiếp cận**: Xây dựng lộ trình theo 4 giai đoạn ưu tiên (`P0` → `P3`) để bạn duyệt trước khi bắt tay vào triển khai mã nguồn.
> - **Đối tượng mục tiêu**: Nhà phát triển indie làm game 3D trực tiếp trên trình duyệt, chú trọng tốc độ dựng prototype → playable → xuất bản.
> - **Mức độ tích hợp AI**: Tích hợp sâu AI đa phương thức (hình ảnh, skybox, âm thanh, lồng tiếng, video cutscene, thế giới tương tác, QA tự động) thông qua server proxy.

> [!NOTE]
> **Lưu ý về mô hình AI cao cấp**: Một số tính năng trong Nhóm 2 sử dụng các mô hình yêu cầu khóa API trả phí (`gemini-nano-banana-3`, `gemini-3.1-flash-lite-image`, `lyria-4`, `lyria-3.5`, `lyria-3-clip-preview`, `gemini-omni-1.2-flash`, `genie-4`, `gemini-4-neon`, `gemini-4-carbon`). Khi triển khai các tính năng đó ở giai đoạn sau, hệ thống sẽ hướng dẫn người dùng kích hoạt khóa trả phí trước khi sử dụng.

---

## 1. Tổng Quan & Tầm Nhìn Nâng Cấp

- **Hiện trạng & Điểm nghẽn lớn nhất**: ORVEX đã có nền tảng ấn tượng (WebGL2/Three.js, Rapier3D, Scene v4, LiveSync locking, nhiều công cụ toán học và workbench chuyên sâu, AI Copilot văn bản). Tuy nhiên, để trở thành một **công cụ làm game 3D hoàn chỉnh từ ý tưởng đến phát hành**, điểm cần nâng cấp nhất là: (1) đưa các hệ thống từ bảng tính/workbench rời rạc vào **tương tác trực tiếp 100% trong Viewport3D**; (2) mở rộng năng lực **dựng hình, cutscene, lồng tiếng & âm nhạc** ngay trong trình duyệt; (3) nâng cấp **AI Copilot thành AI Production Studio đa phương thức**; và (4) hoàn thiện chuỗi **debug trực quan, kiểm thử tự động và xuất bản đa nền tảng một chạm**.
- **Người dùng mục tiêu**: Indie game developer, solo creator và nhóm nhỏ 2–5 người muốn dựng game 3D chất lượng cao mà không cần cài đặt toolchain nặng hàng chục GB.
- **Giá trị cốt lõi đạt được**: Rút ngắn thời gian từ ý tưởng → bản chơi thử từ nhiều tuần xuống vài giờ, đồng thời giữ kiến trúc sạch, mở rộng được sang WebGPU và C++20/WASM.

---

## 2. Trải Nghiệm Người Dùng & Định Hướng Thiết Kế

- **Luồng người dùng chính**:
  1. **Khởi tạo nhanh (0 → Scene sống động)**: Chọn Game Template (FPS / Racing / Platformer / RPG / Horror) hoặc tạo bối cảnh bằng prompt + phác thảo tay → cảnh 3D mở ra với ánh sáng 3 điểm, bầu trời HDRI và nhân vật chạy được ngay.
  2. **Biên tập trực tiếp trong Viewport3D**: Mọi công cụ điêu khắc, cắt lưới, đặt spline, vẽ vật liệu, ghim bình luận 3D, xem trước Cutscene và debug Draw Call đều thao tác thẳng trên khung nhìn 3D không che khuất tầm nhìn trung tâm.
  3. **Kiểm thử & Hoàn thiện**: Nhấn Play Mode → kích hoạt Live Breakpoints, AI Playtest Bot tự dò lỗi kẹt địa hình, chỉnh Game Feel trực tiếp khi đang chơi → xuất bản bằng 1 cú nhấp chuột với mã QR chơi thử trên điện thoại.
- **Ngôn ngữ thị giác & Bố cục Editor**:
  - *Phong cách*: Studio kỹ thuật tối giản, độ tập trung cao vào khung nhìn 3D (chiếm tối đa diện tích trung tâm).
  - *Bảng màu (tỉ lệ 60-30-10)*: 60% nền tối trung tính (obsidian/slate dịu mắt để không làm sai lệch màu render), 30% bề mặt bảng điều khiển và đường kẻ mảnh (`hairline border`), 10% màu nhấn tập trung cho hành động chính (`Play`, `Export`, tab đang chọn). Không dùng thẻ pill bao quanh metadata tĩnh; phân biệt trạng thái bằng chữ + biểu tượng rõ ràng.
  - *Kiểu chữ*: Kết hợp font hình học sắc nét (`Plus Jakarta Sans` / `DM Sans`) cho giao diện, kết hợp `JetBrains Mono` với `tabular-nums` cho thông số Transform, Profiler và Timeline.
  - *Bố cục gọn thoáng*: Thanh trên cùng giữ đúng 3 vùng cân đối (Tên thương hiệu — điều hướng chính — hành động ưu tiên). Các điều khiển viewport khi xem/chơi game gộp vào **dock đáy có thể thu gọn** (phím `H` bật Cinema Mode). Tránh hiệu ứng mờ nền (`backdrop-filter`) đè lên canvas WebGL đang hoạt động để không gây giật trên GPU yếu hoặc software WebGL.
- **Phản hồi tương tác & Chuyển động**:
  - Phản hồi hover/chuyển tab ≤ 200ms chỉ bằng `transform` và `opacity`.
  - Mọi thao tác camera preset, đổi góc nhìn và focus vật thể dùng nội suy giảm chấn mượt (`damp`), tự ngắt ngay khi người dùng kéo chuột.
  - Xử lý an toàn sự kiện mất ngữ cảnh WebGL (`webglcontextlost` / `webglcontextrestored`) cùng màn hình chờ và phục hồi tự động.

---

## 3. Danh Sách 100 Tính Năng Nâng Cấp Mới Cho ORVEX

> Chú giải ưu tiên: **P0** (Tác động cực lớn, nên làm trước) · **P1** (Rất nên có trong bản kế tiếp) · **P2** (Mở rộng sức mạnh studio) · **P3** (Tầm nhìn đột phá dài hạn)

### Nhóm 1: Đồ Họa, Ánh Sáng & Viewport3D Thế Hệ Mới (01–10)

| # | Tính năng | Ưu tiên | Điểm nổi bật & giá trị thực tế |
|---|---|---|---|
| 01 | **Trình Xem & Chỉnh Sửa 3D Gaussian Splatting (`.splat`/`.ply`)** | P1 | Nhập cảnh quét thực tế từ điện thoại (Luma/Polycam) làm bối cảnh 3D siêu thực, hỗ trợ cắt xén (crop box) và hòa trộn với mesh PBR. |
| 02 | **Tán Xạ Khí Quyển Vật Lý (Rayleigh/Mie) & Đèn Thần (God-Rays)** | P0 | Chu kỳ bình minh, trưa, hoàng hôn, đêm trăng với tia nắng xuyên mây và tán xạ màu bầu trời chân thực theo độ cao mặt trời. |
| 03 | **Hiệu Ứng Sóng Bờ, Bọt Biển & Phản Xạ Nước Sống** | P0 | Tự động tạo vệt bọt trắng nơi mặt nước giao cắt với địa hình/vật thể, kèm sóng gợn lan tỏa khi nhân vật hoặc vật thể rơi xuống nước. |
| 04 | **Thảm Cỏ, Lá Rừng Tương Tác Gió & Vết Chân GPU Instancing** | P0 | Hàng chục nghìn bụi cỏ nghiêng theo hướng gió và rẽ sang hai bên khi nhân vật/xe đi qua bằng shader `onBeforeCompile`. |
| 05 | **Backend Vật Liệu TSL / WebGPU Thực Chiến** | P2 | Bộ biên dịch chuyển đổi Shader Graph hiện có sang Three.js Node Material (TSL) chạy song song WebGPU với fallback WebGL2 liền mạch. |
| 06 | **Hệ Thống Cổng Không Gian Trực Tiếp (Live Render Portals)** | P2 | Nhìn xuyên qua cổng dịch chuyển, gương cầu thang hoặc màn hình camera an ninh (CCTV) với render-to-texture thời gian thực. |
| 07 | **Bộ So Sánh Khung Hình Trước / Sau (Wipe Slider)** | P1 | Thanh trượt kéo ngang trực tiếp trên Viewport3D để so sánh trước và sau khi bật ánh sáng, LUT, post-processing hoặc tối ưu LOD. |
| 08 | **Bản Đồ Nhiệt Độ Sâu, Overdraw & Mật Độ Texel Trực Tiếp** | P1 | Chế độ xem chẩn đoán màu sắc phủ thẳng lên scene 3D để phát hiện vật thể quá nặng, bóng chồng chéo hoặc UV thiếu độ nét. |
| 09 | **Hiệu Ứng Kính Khúc Xạ, Mưa Chảy Trên Kính & Hơi Nước** | P1 | Shader kính `MeshPhysicalMaterial` kết hợp giọt mưa trượt dọc theo trọng lực, phù hợp game kinh dị, đua xe và buồng lái. |
| 10 | **Phát Lại Chuyển Động Nhòe Theo Vật Thể & Camera (Motion Blur & Radial Speed Lines)** | P2 | Tạo cảm giác tốc độ bùng nổ cho game đua xe, hành động và chém kiếm dựa trên vận tốc tương đối của camera và thực thể. |

### Nhóm 2: AI Production Studio Đa Phương Thức (11–20)

| # | Tính năng | Ưu tiên | Điểm nổi bật & giá trị thực tế |
|---|---|---|---|
| 11 | **Tạo Skybox / Môi Trường 360° HDRI Bằng AI** | P0 | Sinh ảnh panorama 360° (`gemini-nano-banana-3` / `gemini-3.1-flash-lite-image`) và tự động tạo PMREM reflections + màu sương mù khớp nền. |
| 12 | **Studio Nhạc Nền & Stem Tương Tác Bằng AI (Lyria)** | P0 | Tạo nhạc nền đầy đủ (`lyria-4`), loop ngắn 30s (`lyria-3-clip-preview`) hoặc nhạc theo ảnh concept (`lyria-3.5`) xuất thẳng vào Asset Browser. |
| 13 | **Lồng Tiếng NPC, Giọng Kể Chuyện & Hiệu Ứng Giọng Nói AI** | P0 | Tạo giọng nói nhân vật đa vai với sắc thái cười/thở dài (`gemini-3.8-flash-tts`) và bản địa hóa nhanh (`gemini-3.8-flash-lite-tts`), tự gắn vào Dialogue node. |
| 14 | **Trình Tạo Video Cutscene & Teaser Trailer Bằng AI** | P2 | Chuyển ảnh chụp Viewport3D hoặc mô tả kịch bản thành đoạn video intro/trailer ngắn (`gemini-omni-1.2-flash`) để chèn vào màn hình loading. |
| 15 | **Chế Độ Phác Thảo Thế Giới Tương Tác Trực Tiếp (Genie 4 Sandbox)** | P3 | Cho phép gõ ý tưởng để thử nghiệm cảm giác gameplay trực tiếp trong thế giới tương tác thời gian thực (`genie-4` WebRTC ephemeral token) trước khi dựng scene 3D. |
| 16 | **Điều Khiển Editor Bằng Giọng Nói Thời Gian Thực (Voice Copilot)** | P2 | Ra lệnh vừa xoay camera vừa nói: *"Thêm 3 ngọn đèn vàng dọc hành lang này"* thông qua Live API (`gemini-4-live`) kèm chuyển âm trực tiếp (`gemini-3.5-transcribe`). |
| 17 | **Chuyển Bản Vẽ Tay / Ảnh Mặt Bằng Thành Màn Chơi Blockout 3D** | P1 | Kéo ảnh vẽ giấy phác thảo mê cung hoặc bản đồ RPG vào editor → AI (`gemini-helium` / `gemini-4-neon` multimodal) tự dựng tường, cửa, phòng và điểm spawn. |
| 18 | **Tìm Kiếm Asset Theo Ngữ Nghĩa & Gợi Ý Phối Đồ Scene** | P1 | Tạo vector nhúng (`gemini-embedding-2`) cho toàn bộ texture/prefab/script; gõ *"gỗ cũ ẩm mốc"* hay *"đạo cụ quán rượu"* để tìm tức thì. |
| 19 | **Chấm Điểm Chất Lượng Scene & Playtest Tự Động (QA Rubric)** | P1 | Sử dụng Decisions API (`gemini-decision-2`) chấm điểm có hiệu chuẩn cho độ cân bằng ánh sáng, khả năng đọc đường đi và rủi ro lỗi gameplay. |
| 20 | **AI Sinh Biểu Cảm, Khớp Môi & Lời Thoại Ngẫu Nhiên Khi Chơi** | P2 | NPC tự đối thoại có cá tính theo ngữ cảnh nhiệm vụ, giới hạn ngân sách token và cache cục bộ để không trễ khung hình khi chơi. |

### Nhóm 3: Dựng Hình, Vật Liệu & Hoạt Hình Ngay Trong Trình Duyệt (21–30)

| # | Tính năng | Ưu tiên | Điểm nổi bật & giá trị thực tế |
|---|---|---|---|
| 21 | **Trình Dựng Lưới Đa Giác Trong Editor (Poly Modeler)** | P0 | Chỉnh trực tiếp Vertex / Edge / Face với Loop Cut, Bevel, Extrude, Inset, Bridge và Mirror Symmetry — không cần mở Blender cho asset đơn giản. |
| 22 | **Máy Tạo Cây Cối, Rừng & Đá Tự Nhiên (L-System / Noise)** | P0 | Chỉnh thanh trượt tuổi cây, độ rẽ nhánh, kiểu tán lá và tự sinh cụm 3D chuẩn PBR (thân + cành + tán lá) có sẵn va chạm và LOD. |
| 23 | **Trình Tạo Kiến Trúc Mô-Đun (Nhà, Tháp, Hành Lang, Cầu)** | P1 | Kéo một khung hộp → tự chia tầng, cửa sổ, ban công, mái ngói theo quy tắc ngữ pháp kiến trúc (Shape Grammar). |
| 24 | **Công Cụ Đắp Đường Cong Lathe / Sweep / Extrude 2D→3D** | P1 | Vẽ biên dạng 2D (ly, cột, lan can, vỏ tàu, logo) rồi xoay hoặc kéo dọc spline thành mesh 3D có cạnh vát (`bevel`) sắc nét. |
| 25 | **Vẽ Texture & Mặt Nạ Trực Tiếp Lên Bề Mặt Mô Hình 3D** | P1 | Cọ vẽ Albedo / Roughness / Metallic / Emission xoay quanh model thật, có layer opacity, tẩy xóa và Undo/Redo đầy đủ. |
| 26 | **Bộ Chuyển Đổi Asset Tự Động (Smart GLB Optimizer & UV Preview)** | P1 | Kéo file `.glb`/`.gltf` vào tự giảm đa giác, kiểm tra UV chồng lấn, gộp material trùng và sinh lại thumbnail 3D sắc nét. |
| 27 | **Chế Độ Phối Cảnh Bóc Tách & Cắt Lớp (Exploded View & Section Plane)** | P2 | Công cụ hữu ích cho game giải đố cơ khí, mô phỏng kỹ thuật hoặc trình diễn model 3D theo mặt cắt ngang/dọc. |
| 28 | **Trình Tự Động Gắn Xương Nhân Dạng (Auto-Rigging & Weight Mirror)** | P2 | Đặt điểm mốc vai/khuỷu/hông/đầu gối trên mesh T-pose → tự tạo bộ xương humanoid, đối xứng trọng số và kiểm thử pose ngay. |
| 29 | **Kho Chuyển Động Retargeting & Trộn Animation Theo Lớp** | P1 | Áp dụng một bộ animation (Đi/Chạy/Nhảy/Chém) cho mọi nhân vật khác tỉ lệ xương và xem trước ngay trong viewport với mặt nạ thân trên/dưới. |
| 30 | **Khớp Môi Tự Động Từ File Âm Thanh (Audio-Driven Lip-Sync)** | P2 | Phân tích biên độ & dải tần âm thanh WAV/MP3/TTS để tự tạo đường cong keyframe morph target mở miệng/cảm xúc. |

### Nhóm 4: Vật Lý Nâng Cao, Phá Hủy & Giả Lập (31–40)

| # | Tính năng | Ưu tiên | Điểm nổi bật & giá trị thực tế |
|---|---|---|---|
| 31 | **Lực Nổi & Thủy Động Lực Ghép Nối Nước — RigidBody** | P0 | Thuyền bè, thùng gỗ và nhân vật tự chìm/nổi, nghiêng lắc thật theo đúng chiều cao sóng Gerstner thời gian thực. |
| 32 | **Hệ Thống Parkour Nhân Vật (Leo Tường, Bám Mép, Trượt, Đu Dây)** | P1 | Preset điều khiển nhân vật góc nhìn 1 và 3 có sẵn Mantle, Vault, Wall-Run, Ledge Grab và Crouching Slide tùy biến thông số trực quan. |
| 33 | **Cơ Chế Phá Hủy Vật Thể Thời Gian Thực (Live Voronoi Impact)** | P1 | Đạn hoặc va chạm mạnh tự bẻ gãy kính, thùng gỗ, tường gạch thành mảnh vụn Rapier có âm thanh vỡ tương ứng lực va chạm. |
| 34 | **Đào Hầm & Biến Dạng Địa Hình Voxel Phá Hủy Được** | P2 | Cho phép nổ mìn xuyên đất, đào hang hoặc đục tường chắn ngay trong Play Mode kèm tự cập nhật va chạm. |
| 35 | **Trường Lực Vật Lý (Gió, Lốc Xoáy, Nam Châm, Sóng Nổ, Hố Đen)** | P0 | Component kéo-thả tạo vùng lực đẩy/hút ảnh hưởng đồng thời tới RigidBody, hạt particle, cỏ và vải. |
| 36 | **Trình Biên Tập Khớp Nối & Robot Có Giới Hạn Góc (Joint Gizmos)** | P1 | Hiển thị vòng cung giới hạn góc quay trực tiếp trong viewport cho bản lề cửa, cầu treo, cần trục và cánh tay robot. |
| 37 | **Vật Lý Dây Cáp, Xích & Móc Câu (Grappling Hook Solver)** | P1 | Dây có độ co giãn, quấn quanh góc tường và tạo lực kéo/đu dây mượt mà cho game hành động. |
| 38 | **Tự Động Đóng Băng & Gộp Va Chạm Theo Cụm (Sleeping & Cluster Islands)** | P2 | Hiển thị màu trạng thái ngủ/thức của vật thể vật lý và tối ưu khi có hàng trăm khối gạch sụp đổ cùng lúc. |
| 39 | **Chế Độ Phóng Tới Trước (Physics Trajectory Preview)** | P1 | Kéo thả lựu đạn, bóng hay mũi tên trong editor để xem trước đường cong bay và điểm bật nảy dự kiến trước khi nhấn Play. |
| 40 | **Mô Phỏng Đám Đông Không Va Chạm Cứng (Boids / Flow-Field Crowd)** | P2 | Hàng trăm NPC, đàn chim hoặc bầy quái di chuyển tránh chướng ngại vật mượt mà bằng bản đồ dòng chảy (Flow Field). |

### Nhóm 5: Gameplay, Cốt Truyện, Cutscene & Game Feel (41–50)

| # | Tính năng | Ưu tiên | Điểm nổi bật & giá trị thực tế |
|---|---|---|---|
| 41 | **Cinematic Cutscene Sequencer Đa Đường Ray (Timeline Pro)** | P0 | Đạo diễn đoạn cắt cảnh bằng nhiều track: Camera Switching, Animation, Audio/SFX, Subtitle, Post-Processing và Sự kiện kích hoạt. |
| 42 | **Trình Thiết Kế Nhiệm Vụ & Tiến Trình Câu Chuyện (Quest Graph)** | P0 | Biểu đồ node trực quan nối mục tiêu chính/phụ, điều kiện vật phẩm, đếm số lượng tiêu diệt, phần thưởng và nhánh kết thúc. |
| 43 | **Phòng Thí Nghiệm Cảm Giác Chơi (Game Feel Tuner)** | P0 | Chỉnh trực tiếp Coyote Time, Jump Buffer, Hit-Stop, Camera Recoil, FOV kick và Screen Shake bằng biểu đồ đường cong ngay khi đang chơi thử. |
| 44 | **Hệ Thống UI Canvas Kéo-Thả Cho Game (HUD Designer)** | P0 | Trình thiết kế thanh máu, minimap, kho đồ, màn hình tạm dừng với Neo (Anchors), co giãn đa tỷ lệ và ràng buộc dữ liệu (Data Binding) trực tiếp tới component. |
| 45 | **Tự Động Nướng Bản Đồ Nhỏ (Mini-Map & Radar Auto-Baker)** | P1 | Chụp thẳng đứng scene 3D để tạo ảnh minimap chuẩn xác, tự động hiển thị biểu tượng người chơi, mục tiêu nhiệm vụ và sương mù chiến tranh (Fog of War). |
| 46 | **Bộ Cân Bằng Kinh Tế, Kỹ Năng & Chỉ Số (Balance Simulator)** | P2 | Chạy giả lập 1.000 lượt đánh/chơi thử nhanh để biểu diễn đồ thị DPS, tỉ lệ thắng và lạm phát tiền tệ trong game RPG/Survival. |
| 47 | **Hệ Thống Thời Tiết & Sự Kiện Động Liên Kết Gameplay** | P1 | Mưa làm trơn đường đua & dập lửa, sương mù giảm tầm nhìn AI, sét đánh có bóng chiếu sáng và âm thanh trễ theo khoảng cách. |
| 48 | **Trình Biên Tập Hệ Thống Hội Thoại + Nhập/Xuất Kịch Bản CSV/JSON** | P1 | Quản lý thoại đa ngôn ngữ kèm thẻ cảm xúc, cho phép dịch giả chỉnh trên bảng tính rồi nhập ngược lại không gãy node. |
| 49 | **Hệ Thống Thành Tựu, Bảng Xếp Hạng & Thống Kê Phiên Chơi** | P2 | Tạo badge thành tựu, điều kiện mở khóa và API bảng xếp hạng tích hợp sẵn cho bản export web. |
| 50 | **Kiểm Tra Khả Năng Tiếp Cận (Accessibility Audit & Presets)** | P1 | Đánh giá độ tương phản UI, kích cỡ chữ phụ đề, tùy chọn giảm say sóng chuyển động (tâm ngắm tĩnh, giới hạn FOV) và hỗ trợ phím một tay. |

### Nhóm 6: Multiplayer, Cộng Tác & Live Ops (51–60)

| # | Tính năng | Ưu tiên | Điểm nổi bật & giá trị thực tế |
|---|---|---|---|
| 51 | **Con Trỏ 3D, Camera Frustum & Chat Nhóm Khi Đồng Biên Tập** | P0 | Thấy ngay bạn cùng nhóm đang nhìn góc nào và đang chọn vật thể nào trong Viewport3D qua LiveSync WebSocket thực tế. |
| 52 | **Voice Chat Không Gian (Spatial Proximity Voice via WebRTC)** | P2 | Người chơi trong phòng Multiplayer nghe thấy giọng nhau lớn/nhỏ theo khoảng cách và hướng đứng trong thế giới 3D. |
| 53 | **Quản Lý Nhánh Cảnh & Yêu Cầu Gộp (Scene Branching & PR UI)** | P1 | Tạo nhánh thử nghiệm màn chơi (`level-boss-v2`), xem khác biệt trực quan và gộp từng thực thể được chọn về cảnh chính. |
| 54 | **Ghim Bình Luận & Giao Việc Ngay Trên Tọa Độ XYZ Trong Cảnh 3D** | P1 | Nhấp chuột phải lên một góc tường để ghim ghi chú lỗi ánh sáng/va chạm; thành viên khác bấm vào sẽ bay thẳng camera tới đúng góc đó. |
| 55 | **Trình Duyệt Phòng Chơi, Tạo Sảnh & Chọn Nhân Vật (Lobby Browser)** | P1 | Component dựng sẵn danh sách phòng, mật khẩu, ping thực tế, chat sảnh và nút sẵn sàng để làm game co-op/PvP nhanh. |
| 56 | **Chế Độ Khán Giả & Chia Sẻ Liên Kết Xem Lại Trận Đấu** | P2 | Bay tự do hoặc bám theo từng người chơi trong bản replay; xuất link tua lại khoảnh khắc nổi bật. |
| 57 | **Bộ Kiểm Định Quyền Máy Chủ Chống Gian Lận (Server Authority Validator)** | P2 | Tự kiểm tra giới hạn tốc độ di chuyển, tầm đánh và sát thương trên server nhằm ngăn chặn sửa packet từ trình duyệt. |
| 58 | **Bảng Biến Cấu Hình Từ Xa & Cờ Tính Năng (Remote Config / Flags)** | P2 | Điều chỉnh thông số cân bằng (HP boss, tỉ lệ rơi đồ, sự kiện mùa) cho game đã xuất bản mà không cần build lại. |
| 59 | **Bản Đồ Nhiệt Hành Vi Người Chơi Từ Phiên Chơi Thật** | P2 | Ghi nhận vị trí chết nhiều nhất, khu vực bị kẹt và thời gian hoàn thành màn chơi từ bản test chia sẻ rồi vẽ phủ lên Viewport3D. |
| 60 | **Thư Viện Cloud Prefab & Asset Chung Theo Nhóm** | P1 | Đồng bộ gói mô hình, shader và script tái sử dụng giữa nhiều dự án ORVEX khác nhau kèm đánh số phiên bản. |

### Nhóm 7: Xuất Bản, Đa Nền Tảng, Di Động & XR (61–70)

| # | Tính năng | Ưu tiên | Điểm nổi bật & giá trị thực tế |
|---|---|---|---|
| 61 | **Liên Kết Chơi Thử Tức Thì & Mã QR Cho Điện Thoại** | P0 | Tạo link chơi thử trực tiếp và mã QR ngay trong Export Modal để quét và test cảm ứng/FPS trên smartphone thật trong vài giây. |
| 62 | **Trình Thiết Kế Điều Khiển Cảm Ứng Ảo (Touch Layout Designer)** | P0 | Kéo-thả joystick ảo, nút nhảy/bắn/kỹ năng cho màn hình dọc/ngang, có rung phản hồi (haptics) và độ mờ tùy chỉnh. |
| 63 | **Hỗ Trợ Tay Cầm Chơi Game Toàn Diện (Gamepad Studio & Rumble)** | P1 | Bản đồ nút Xbox/PlayStation tự động nhận diện, deadzone analog, rung kép và hiển thị icon nút đúng theo tay cầm đang cắm. |
| 64 | **Chế Độ Xem Trước VR / AR Qua WebXR** | P2 | Bật kính VR hoặc điện thoại hỗ trợ AR xem mô hình 3D tỉ lệ thật 1:1 và thử cơ chế teleport/cầm nắm vật thể. |
| 65 | **Nén Asset Tự Động Khi Xuất Bản (Draco/Meshopt, KTX2, Opus)** | P0 | Tự động chuyển đổi model, texture và âm thanh sang định dạng siêu nhẹ kèm báo cáo dung lượng giảm theo từng file trước khi tải gói build. |
| 66 | **Đóng Gói Sẵn Cho itch.io, CrazyGames & Embed Iframe** | P1 | Xuất ZIP chuẩn kích thước khung nhúng, màn hình loading có thanh tiến trình thật, tự kiểm tra tỉ lệ khung hình và nút toàn màn hình. |
| 67 | **Bộ Đóng Gói Desktop Thực Thụ (Tauri / Electron Preset)** | P2 | Kèm cấu hình cửa sổ không viền, biểu tượng app, tự lưu thư mục cục bộ và thiết lập màn hình khóa tỷ lệ chuẩn PC. |
| 68 | **Gói PWA Game Chơi Offline Hoàn Toàn** | P1 | Xuất game kèm Service Worker tự động lưu bộ nhớ đệm scene & asset để người chơi mở ngay trên màn hình chính ngay cả khi mất mạng. |
| 69 | **Chụp Ảnh Cửa Hàng & Quay GIF/WebM Trailer Tự Động** | P1 | Chạy chuỗi Camera Bookmarks để xuất bộ ảnh bìa (16:9, 4:3, icon vuông) và clip gameplay mượt không giật dùng đăng showcase. |
| 70 | **Móc Kết Nối Discord Rich Presence & Khung Đánh Giá Phản Hồi** | P3 | Hiển thị trạng thái màn chơi lên Discord (bản desktop) và nút gửi phản hồi nhanh kèm ảnh chụp màn hình/log lỗi cho người chơi thử. |

### Nhóm 8: Debug, Visual Scripting & Kiểm Thử Tự Động (71–80)

| # | Tính năng | Ưu tiên | Điểm nổi bật & giá trị thực tế |
|---|---|---|---|
| 71 | **Breakpoint & Chạy Từng Bước Trực Tiếp Trên Visual Scripting** | P0 | Đặt điểm dừng ngay trên node, làm sáng dây dẫn tín hiệu đang chạy và xem giá trị biến theo thời gian thực khi tạm dừng game. |
| 72 | **Node Nhóm Con Tái Sử Dụng (Sub-Graph / Custom Macros)** | P1 | Đóng gói một cụm node logic phức tạp thành một node duy nhất có cổng vào/ra tùy chỉnh để dùng lại ở nhiều nhân vật. |
| 73 | **Trình Soi Draw Call Tương Tác (Click-to-Highlight Mesh)** | P0 | Trong Profiler, nhấp vào bất kỳ dòng draw call hay material nặng nào sẽ làm nhấp nháy đúng vật thể đó trong Viewport3D. |
| 74 | **Bot AI Tự Động Chơi Thử & Dò Lỗi Màn Chơi (Soak Tester)** | P1 | Thả bot đi khám phá toàn bộ NavMesh để tự phát hiện hố rơi vô hạn, tường xuyên qua, vùng tụt FPS và lỗi ngoại lệ runtime. |
| 75 | **Trình Ghi & Phát Lại Thao Tác Editor (Macro Recorder)** | P2 | Ghi lại chuỗi lệnh thường làm (gắn collider + đổi layer + đặt bóng) thành một nút bấm tắt chạy hàng loạt cho hàng trăm vật thể. |
| 76 | **Reload Nóng Shader & Diff Trực Tiếp Song Song** | P1 | Sửa GLSL thấy ngay kết quả mà không reset Play Mode, báo rõ số dòng lỗi màu đỏ trực tiếp trên node/trình soạn thảo. |
| 77 | **Hệ Thống Cảnh Báo Rò Rỉ Bộ Nhớ GPU & Geometry Disposal** | P1 | Theo dõi số lượng buffer, texture và render target tăng bất thường theo từng lần đổi cảnh để phát hiện memory leak sớm. |
| 78 | **Cảnh Báo Mật Độ Lưới & Tự Sinh Bản Báo Cáo Sức Khỏe FPS** | P1 | Chẩn đoán từng góc nhìn trong scene xem đâu là nguyên nhân gây sụt giảm khung hình (shadow map, overdraw, shader hay script). |
| 79 | **Kiểm Thử Đơn Vị Cho Logic Game Ngay Trong Giao Diện Editor** | P2 | Chạy danh sách assert kịch bản gameplay (máu giảm đúng, nhặt đồ đủ số lượng, mở cửa) và xem kết quả Xanh/Đỏ sau mỗi lần sửa. |
| 80 | **Chụp Gói Báo Cáo Lỗi Đầy Đủ Một Chạm (Crash Snapshot Bundle)** | P1 | Khi xảy ra lỗi trong Play Mode, tự đóng gói scene diff, console log, trạng thái biến và ảnh khung hình cuối để dễ sửa lỗi. |

### Nhóm 9: Kiến Trúc, Hiệu Năng & Đồng Bộ Lõi (81–90)

| # | Tính năng | Ưu tiên | Điểm nổi bật & giá trị thực tế |
|---|---|---|---|
| 81 | **Nhóm Luồng Web Worker Đa Nhân Cho AI, Pathfinding & Baking** | P0 | Đẩy tính toán NavMesh, ánh sáng nướng và nén texture sang luồng nền để giao diện Editor và viewport luôn mượt 60 FPS. |
| 82 | **Phát Luồng Cảnh Lớn Kèm Bộ Nhớ Đệm IndexedDB Offline** | P1 | Tải dần các ô World Partition theo khoảng cách camera và lưu cache cục bộ giúp mở dự án thế giới mở lớn gần như tức thì. |
| 83 | **Tự Động Phân Tầng Chất Lượng Theo Phần Cứng (Auto-Quality Tiering)** | P0 | Tự đo GPU (bao gồm nhận diện software WebGL như SwiftShader/llvmpipe) để tự điều chỉnh pixel ratio, bóng đổ, post-processing mà không đổi logic game. |
| 84 | **Trình Tạo Vùng Hồ Chứa Đối Tượng Tự Động (Zero-GC Object Pooler)** | P1 | Quản lý sẵn đạn, tia lửa, dấu vết, số sát thương nhảy lên mà không cấp phát bộ nhớ liên tục gây khựng GC giữa trận. |
| 85 | **OffscreenCanvas Render Ảnh Thumbnail & Baking Không Chặn UI** | P2 | Tạo ảnh xem trước PBR cho hàng trăm material và prefab ở luồng nền thay vì làm đơ thanh Asset Browser. |
| 86 | **Trình Kiểm Tra Đồng Bộ Schema Tự Động TS ↔ C++20 ↔ WASM** | P2 | Báo lỗi ngay nếu kiểu dữ liệu component trên Web Runtime lệch với header C++20 hoặc gói serialization nhị phân. |
| 87 | **Chế Độ Dự Phòng Mỏng Cho Thiết Bị Yếu (Adaptive Resolution + Frame Pacing)** | P1 | Giữ trải nghiệm chơi mượt trên laptop văn phòng và điện thoại tầm trung bằng cách tự co giãn độ phân giải render nội bộ khi khung hình quá hạn. |
| 88 | **Hệ Thống Plugin An Toàn Với Sandbox SDK** | P3 | Cho phép cộng đồng viết thêm panel công cụ, shader node hoặc importer mới mà không có nguy cơ làm sập Editor chính. |
| 89 | **Nén Trạng Thái Undo/Redo Theo Delta Nhị Phân** | P1 | Tiết kiệm hàng trăm MB RAM khi điêu khắc địa hình hoặc di chuyển hàng nghìn vật thể liên tục trong phiên dài. |
| 90 | **Bộ Lập Lịch Tải Tài Nguyên Ưu Tiên Theo Camera (Priority Streaming Queue)** | P2 | Tải trước texture độ nét cao cho vật thể ngay trước mặt người chơi và trì hoãn vật thể ở xa sau lưng. |

### Nhóm 10: Trải Nghiệm Editor, Sáng Tạo & Cộng Đồng (91–100)

| # | Tính năng | Ưu tiên | Điểm nổi bật & giá trị thực tế |
|---|---|---|---|
| 91 | **6 Bộ Dự Án Mẫu Chơi Được Ngay (Starter Game Templates)** | P0 | Khởi tạo dự án mới với template chuẩn: First-Person Shooter, 3D Arcade Racing, 3D Platformer, Action RPG, Survival Horror và Isometric Strategy. |
| 92 | **Tách Cửa Sổ Phụ Hỗ Trợ Đa Màn Hình (Pop-Out Panels)** | P1 | Tách Inspector, Timeline, Visual Scripting hoặc Console sang màn hình thứ hai để có Viewport3D toàn màn hình siêu rộng. |
| 93 | **Cấu Hình Phím Tắt Theo Thói Quen (Unity / Unreal / Blender / Godot)** | P0 | Chuyển đổi toàn bộ phím tắt xoay camera, di chuyển gizmo và tìm lệnh chỉ với 1 cú chọn, cộng tùy chỉnh từng phím. |
| 94 | **Cây Lịch Sử Undo/Redo Trực Quan Có Rẽ Nhánh** | P1 | Xem trực quan từng bước thay đổi, quay ngược lại nhánh ý tưởng cũ mà không bị mất chuỗi thao tác vừa thử. |
| 95 | **Thước Căn Gióng Thông Minh & Snap Bề Mặt Theo Pháp Tuyến** | P0 | Kéo vật thể tự căn tâm/mép với vật thể bên cạnh (giống Figma) và tự nghiêng bám khít mặt dốc địa hình hoặc mặt tường. |
| 96 | **Menu Tròn Theo Ngữ Cảnh (Context Pie Menu Nâng Cao)** | P1 | Giữ `Space` / chuột phải gọi vòng tròn lệnh thích ứng đúng loại vật thể đang chọn (Mesh / Light / Camera / Terrain). |
| 97 | **Trình Tùy Biến Giao Diện & Chế Độ Sáng / Tối Độ Tương Phản Cao** | P2 | Cho phép chỉnh bộ màu nhấn, cỡ chữ inspector và chế độ tương phản cao dành cho môi trường làm việc nhiều ánh sáng hoặc người khiếm thị nhẹ. |
| 98 | **Chế Độ Học Tập Tương Tác & Hướng Dẫn Dẫn Đường Trong Editor** | P1 | Nhiệm vụ hướng dẫn từng bước làm sáng đúng nút bấm thật trong Editor (tạo cảnh, gắn vật lý, thêm ánh sáng, xuất game) cho người mới. |
| 99 | **Bộ Sưu Tập Asset Procedural Có Sẵn Trong Một Cú Nhấp (Zero-404 Kit)** | P0 | Kho 50+ cụm vật thể nhiều thành phần (cột đèn, cây thông, xe địa hình, bàn ghế, cổng đá, container) sinh bằng code 100%, không cần tải mạng. |
| 100 | **Chế Độ Trình Diễn Portfolio / Showcase Tương Tác (Zen Viewer)** | P1 | Đóng gói scene thành trang web trưng bày 3D tương tác tối giản (giấu toàn bộ thanh editor, chỉ giữ dock điều khiển ánh sáng/góc máy có thể thu gọn). |

---

## 4. Lộ Trình Triển Khai Đề Xuất (4 Giai Đoạn)

```
┌─────────────────────────────────────────────────────────────────────────┐
│ GIAI ĐOẠN 1 — Nền Tảng Đột Phá (P0 · Ưu tiên cao nhất)                  │
│ Tác động trực quan & tốc độ làm game thấy rõ ngay lập tức               │
│ 02, 03, 04 · 11, 12, 13 · 21, 22 · 31, 35 · 41, 42, 43, 44 · 51         │
│ 61, 62, 65 · 71, 73 · 81, 83 · 91, 93, 95, 99                           │
└───────────────────────────────────┬─────────────────────────────────────┘
                                    ▼
┌─────────────────────────────────────────────────────────────────────────┐
│ GIAI ĐOẠN 2 — Studio Sáng Tạo Hoàn Chỉnh (P1)                           │
│ Đa dạng công cụ dựng hình, kiểm thử, hợp tác & xuất bản indie           │
│ 01, 07, 08, 09 · 17, 18, 19 · 23, 24, 25, 26, 29 · 32, 33, 36, 37, 39   │
│ 45, 47, 48, 50 · 53, 54, 55, 60 · 63, 66, 68, 69 · 72, 74, 76, 77, 78   │
│ 80, 82, 84, 87, 89 · 92, 94, 96, 98, 100                                │
└───────────────────────────────────┬─────────────────────────────────────┘
                                    ▼
┌─────────────────────────────────────────────────────────────────────────┐
│ GIAI ĐOẠN 3 — Chuyên Nghiệp Hóa & Quy Mô Lớn (P2)                       │
│ WebGPU, multiplayer sâu, tối ưu hóa studio & desktop/XR                 │
│ 05, 06, 10 · 14, 16, 20 · 27, 28, 30 · 34, 38, 40 · 46, 49              │
│ 52, 56, 57, 58, 59 · 64, 67 · 75, 79 · 85, 86, 90 · 97                  │
└───────────────────────────────────┬─────────────────────────────────────┘
                                    ▼
┌─────────────────────────────────────────────────────────────────────────┐
│ GIAI ĐOẠN 4 — Tầm Nhìn Tương Lai & Hệ Sinh Thái Mở (P3)                 │
│ Interactive world simulation, plugin sandbox & hệ sinh thái cộng đồng   │
│ 15 (Genie 4 Sandbox) · 70 (Discord/Feedback Hooks) · 88 (Plugin SDK)    │
└─────────────────────────────────────────────────────────────────────────┘
```

---

## 5. Quyết Định Kiến Trúc & Đánh Đổi Chính

- **Quyết định 1: Gộp công cụ vào Viewport3D thay vì thêm workbench rời rạc**
  - *Giải pháp chọn*: Đưa các công cụ Poly Modeler, Cutscene Camera, Snap/Ruler, 3D Comments và Draw-Call Highlight trực tiếp vào khung nhìn chính.
  - *Lý do*: Giảm việc chuyển tab liên tục, giúp indie dev cảm nhận kết quả thẩm mỹ và va chạm ngay trên cảnh thật.
  - *Phương án đã loại*: Tạo thêm nhiều tab phụ tách rời khiến giao diện chật chội và khó thao tác song song.
- **Quyết định 2: AI đa phương thức luôn đi qua Backend Proxy**
  - *Giải pháp chọn*: Mọi lời gọi `@google/genai` (bao gồm `interactions.create`, `lyria-4`, `gemini-3.8-flash-tts`, `gemini-nano-banana-3`, `gemini-omni-1.2-flash`, `gemini-embedding-2`, `gemini-decision-2`) chạy qua server Express, riêng `genie-4` sử dụng ephemeral auth token cho luồng WebRTC.
  - *Lý do*: Giữ cấu trúc sạch, xử lý timeout/retry/cache asset generated đồng nhất và tuân thủ chuẩn bảo mật ứng dụng full-stack.
- **Quyết định 3: Nền tảng hiệu năng kép GPU / Software WebGL**
  - *Giải pháp chọn*: Đẩy tác vụ nặng sang Web Worker và tự điều tiết chất lượng render theo GPU thực tế nhưng giữ nguyên nội dung scene, bố cục và logic trò chơi.
  - *Lý do*: Game xuất ra chạy mượt cả trên máy gaming lẫn laptop văn phòng hay trình duyệt di động.
- **Quyết định 4: Cộng tác thời gian thực dựa trên Server làm nguồn chân lý**
  - *Giải pháp chọn*: Mở rộng giao thức WebSocket `/ws/sync` hiện có (đã có room + lock TTL + revision guard) bằng sự kiện delta nhỏ gọn cho con trỏ 3D, camera frustum và bình luận XYZ với xử lý idempotent và tự động kết nối lại.
  - *Lý do*: Tránh mất dữ liệu hoặc xung đột nhân bản thực thể khi nhiều người cùng chỉnh một màn chơi.

---

## 6. Kiến Trúc Hệ Thống & Luồng Dữ Liệu Mục Tiêu

```
┌────────────────────────────────────────────────────────────────────────────┐
│                      ORVEX Web Editor & Showcase Shell                     │
│  ┌─────────────┐  ┌──────────────────────────────────┐  ┌───────────────┐  │
│  │ Scene Tree  │  │       Viewport3D Interactive     │  │   Inspector   │  │
│  │ & Templates │  │ (Gizmos · Poly · Sculpt · Pins · │  │  & Material / │  │
│  │  & Assets   │  │  Cutscene Cam · Heatmaps · XR)   │  │  Game Feel    │  │
│  └──────┬──────┘  └────────────────┬─────────────────┘  └───────┬───────┘  │
│         │                          │                            │          │
│  ┌──────▼──────────────────────────▼────────────────────────────▼───────┐  │
│  │ Bottom Dock (Có thể thu gọn): Timeline · Cutscene · Visual Script    │  │
│  │ Breakpoints · HUD Designer · Console · Profiler · AI Studio          │  │
│  └─────────────────────────────────┬────────────────────────────────────┘  │
└────────────────────────────────────┼───────────────────────────────────────┘
                                     ▼
┌────────────────────────────────────────────────────────────────────────────┐
│                  Client Engine Runtime & Worker Pool                       │
│  ┌────────────────────┐  ┌─────────────────────┐  ┌─────────────────────┐  │
│  │ Dual Renderer      │  │ Physics & Gameplay  │  │ Background Workers  │  │
│  │ WebGL2 + WebGPU    │  │ Rapier3D · Buoyancy │  │ NavMesh · Baking ·  │  │
│  │ (TSL) + Auto-Tier  │  │ Destruction · Parkour│ │ Draco/KTX2 · Thumbs │  │
│  └────────────────────┘  └─────────────────────┘  └─────────────────────┘  │
│  ┌──────────────────────────────────────────────────────────────────────┐  │
│  │ IndexedDB Offline Cache · Zero-GC Pools · Input / Gamepad / Touch   │  │
│  └──────────────────────────────────────────────────────────────────────┘  │
└────────────────────────────────────┬───────────────────────────────────────┘
                                     ▼
┌────────────────────────────────────────────────────────────────────────────┐
│                  Full-Stack Server Proxy & LiveSync Hub                    │
│  ┌─────────────────────────┐  ┌──────────────────────┐  ┌───────────────┐  │
│  │ AI Multimodal Gateway   │  │ WebSocket /ws/sync   │  │ Export & Pack │  │
│  │ Gemini · Lyria · TTS ·  │  │ Entity Locks · Cursor│  │ PWA · Zip ·   │  │
│  │ Omni Video · Genie Token│  │ Spatial Pins · Voice │  │ QR · Desktop  │  │
│  └─────────────────────────┘  └──────────────────────┘  └───────────────┘  │
└────────────────────────────────────────────────────────────────────────────┘
```

### Ánh xạ dữ liệu & Tương tác trạng thái chính

- **Tài liệu Scene mở rộng (tương thích ngược v4 → v5)**: Bổ sung các trường tùy chọn cho `cutsceneTracks`, `questGraph`, `hudCanvas`, `spatialPins`, `forceFields` và `gameFeelConfig` mà không làm hỏng file `.orvexscene` cũ.
- **Chu trình AI Asset Pipeline**: Người dùng gửi prompt → Editor hiển thị trạng thái chờ rõ ràng → Server gọi mô hình chuyên trách và ghi kết quả thật vào kho tài nguyên dự án → Client tự động gắn thumbnail, hoàn tất đăng ký phụ thuộc và cho phép Undo bước áp dụng lên scene.
- **Chu trình cộng tác LiveSync**: Mọi thay đổi thực thể, vị trí con trỏ 3D và bình luận tọa độ gửi bản tin delta tối giản kèm ID phòng; client áp dụng lạc quan (optimistic) và tự đồng bộ lại toàn cảnh nếu có từ chối khóa (`lock:denied`) hoặc mất kết nối.
- **Chu trình Xuất bản một chạm**: Thu thập toàn bộ scene + asset được tham chiếu → nén qua worker (Draco/KTX2/Opus) → hiển thị báo cáo dung lượng & danh sách lỗi sức khỏe → tạo gói ZIP/PWA và mã QR chơi thử trên thiết bị thật.

---

### Bước Tiếp Theo Sau Khi Bạn Duyệt Kế Hoạch

Bạn có thể phản hồi để:
1. **Duyệt & bắt đầu ngay Giai đoạn 1 (P0)** — chọn 1 cụm ưu tiên cụ thể (ví dụ: *Bộ Starter Templates + Atmospheric Sky/Water/Grass + Procedural Zero-404 Kit*, hoặc *AI Skybox + Lyria Music + NPC TTS Studio*, hoặc *Cutscene Sequencer + Game Feel Tuner*) để triển khai trước thành từng bản nâng cấp chất lượng cao.
2. **Điều chỉnh thứ tự ưu tiên** — đẩy bất kỳ tính năng nào trong danh sách 100 tính năng lên `P0` theo đúng dòng game bạn đang muốn làm.
