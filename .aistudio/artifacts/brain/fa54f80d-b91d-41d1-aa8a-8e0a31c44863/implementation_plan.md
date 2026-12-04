# Kế hoạch Toàn diện Master 100 Tính năng: Sửa lỗi Triệt để 2D UI & Nâng cấp Hệ sinh thái NovaEngine

Kế hoạch này là bản thiết kế tối thượng nâng cấp **NovaEngine** thành một Studio Game Engine đỉnh cao với đúng **100 tính năng toàn diện**, trong đó ưu tiên số 1 là **sửa lỗi hoàn toàn hệ thống 2D UI / HUD Canvas** (hết sạch lỗi neo đậu, hiển thị mượt mà cả Screen-Space và World-Space, API C# NovaUI an toàn tuyệt đối) song hành cùng đại tu Animation State Machine, siêu Shader Graph và bộ công cụ Gameplay Vật lý.

---

## User Review & Critical Decisions

> [!IMPORTANT]
> Dưới đây là các định hướng cốt lõi đã được xác nhận và đặc tả cụ thể:

- **Confirmed Decision 1 (Sửa lỗi triệt để 2D UI / HUD Canvas)**:
  - Khắc phục hoàn toàn lỗi lệch tọa độ, mất hiển thị khi chuyển giữa Edit và Play mode.
  - Hỗ trợ đầy đủ cả 2 chế độ `ScreenSpaceOverlay` (HUD cố định theo màn hình) và `WorldSpace` (bảng máu/tên hiển thị 3D theo đầu nhân vật trong không gian thế giới).
  - Neo đậu 9 hướng (9-slice Anchoring: TopLeft, TopCenter, TopRight, Center, BottomLeft, BottomCenter, BottomRight, Stretch) chuẩn xác không bị giật lag khi co giãn cửa sổ.
  - Bộ API kịch bản `NovaUI` trong C# runtime (`SetText`, `SetProgress`, `SetColor`, `SetActive`) an toàn 100%, có cơ chế bọc kiểm tra null tự động, không bao giờ làm crash engine.
- **Confirmed Decision 2 (Quy mô 100 Tính năng Toàn diện)**: Phân bổ đều đặn thành 10 nhóm tính năng chuyên biệt (mỗi nhóm đúng 10 tính năng), bao trùm toàn bộ các khía cạnh: 2D UI, Animation, Shader Graph, Gameplay, Âm thanh, Vật lý, Đồ họa điện ảnh, AI, Level Design, và DevTools.
- **Confirmed Decision 3 (Visual Animator State Machine & Shader Graph)**: Hệ thống máy trạng thái trực quan với Parameters/Transitions và Shader Graph với Subsurface Scattering, Triplanar, Voronoi/Worley, POM và Vertex Displacement.

---

## 1. Sơ đồ Kiến trúc Hệ thống 2D UI Hoàn hảo (Zero-Error 2D UI Architecture)

```text
┌────────────────────────────────────────────────────────────────────────────────────────┐
│                              NovaEngine UI Subsystem                                   │
│  Entity Component: UICanvasComponent + UIElementComponent (Panel/Text/Image/Button/Bar)│
└───────────────────────────────────────────┬────────────────────────────────────────────┘
                                            │
        ┌───────────────────────────────────┴────────────────────────────────────┐
        ▼                                                                        ▼
┌───────────────────────────────────────────────┐        ┌───────────────────────────────────────────────┐
│       Chế độ 1: ScreenSpaceOverlay            │        │          Chế độ 2: WorldSpace 3D              │
│  - Neo đậu chuẩn xác 9 hướng (9-Slice Anchor) │        │  - Chiếu tọa độ 3D Transform ra 2D Screen     │
│  - Tự động co giãn theo độ phân giải Viewport │        │  - Raycast kiểm tra vật cản tầm nhìn          │
│  - Hiển thị trực tiếp cả trong Edit Mode      │        │  - Thanh máu/tên lơ lửng trên đầu nhân vật    │
│  - Bắt sự kiện Click Button mượt mà           │        │  - Thu phóng kích thước theo khoảng cách cam  │
└───────────────────────┬───────────────────────┘        └───────────────────────┬───────────────────────┘
                        │                                                        │
                        └───────────────────────────┬────────────────────────────┘
                                                    │
                                                    ▼
┌────────────────────────────────────────────────────────────────────────────────────────┐
│                      An toàn Tuyệt đối: C# Runtime NovaUI API                          │
│  - NovaUI.SetText(name, val)       ──► Tự động tìm Entity, cập nhật state không crash  │
│  - NovaUI.SetProgress(name, pct)   ──► Cập nhật mượt mà thanh máu/năng lượng (0.0-1.0) │
│  - NovaUI.SetColor(name, r, g, b)  ──► Đổi màu cảnh báo (máu thấp chuyển đỏ)           │
│  - NovaUI.SetActive(name, bool)    ──► Ẩn/Hiện bảng Menu / Game Over / Victory         │
└────────────────────────────────────────────────────────────────────────────────────────┘
```

---

## 2. Danh mục Toàn diện 100 Tính năng (The 100 Features Master Roadmap)

### Nhóm 1: Đại tu & Sửa lỗi Triệt để 2D UI / HUD Canvas (Features 1 – 10)
1. **Flawless 2D Screen-Space & World-Space Dual Pipeline**: Hệ thống hiển thị 2D Canvas không lỗi, hỗ trợ đồng thời HUD cố định màn hình và bảng chỉ số 3D nổi trên đầu nhân vật.
2. **Interactive 2D UI Visual Layout & Anchor Gizmo**: Bộ neo đậu 9 hướng (TopLeft, TopCenter, TopRight, Center, BottomLeft, BottomCenter, BottomRight, Stretch) không bị lệch tỉ lệ.
3. **Viewport UI Edit Mode Preview**: Hiển thị và cho phép chọn, kéo chỉnh các thành phần UI 2D trực tiếp trong chế độ Edit mà không cần bật Play mode.
4. **Crash-Proof C# NovaUI Scripting API**: Bộ hàm kịch bản an toàn (`NovaUI.SetText`, `NovaUI.SetProgress`, `NovaUI.SetColor`, `NovaUI.SetActive`) không bao giờ phát sinh lỗi ngoại lệ.
5. **Interactive Button State Machine**: Nút bấm hỗ trợ 4 trạng thái trực quan (Normal, Hover, Pressed, Disabled) kèm hiệu ứng đổi màu và âm thanh click.
6. **Dynamic Floating Damage Numbers**: Số sát thương nhảy lên khi bắn trúng mục tiêu, tự động bay lên cao và mờ dần trong không gian 3D.
7. **Animated Health & Stamina Bars with Ghost Depletion**: Thanh máu kép hiển thị vệt trắng hao hụt chậm (Ghost Damage Bar) phong cách game AAA.
8. **Circular & Radial Progress Fill**: Đồng hồ đo năng lượng dạng vòng tròn cho thời gian hồi chiêu và nhẫn thể lực.
9. **UI Template Kit (1-Click HUD Presets)**: Bộ mẫu dựng sẵn: HUD Hành động RPG, HUD Bắn súng Khoa học viễn tưởng, HUD Tối giản và Đồng hồ tính giờ.
10. **Interactive Dialogue & Subtitle Box Component**: Hộp thoại phụ đề có hiệu ứng chữ chạy từng ký tự (Typewriter effect), tên nhân vật và ảnh đại diện.

### Nhóm 2: Đại tu Hệ thống Animation (Features 11 – 20)
11. **Visual Animator State Machine Canvas**: Không gian đồ thị nút trực quan cho các trạng thái hoạt ảnh (Entry, States, AnyState).
12. **Animator Runtime Parameter Blackboard**: Quản lý tham số điều khiển runtime (Float, Int, Bool, Trigger) như `Speed`, `IsGrounded`.
13. **Transition Rules & Comparison Logic**: Mũi tên chuyển cảnh có điều kiện so sánh (`Greater`, `Less`, `Equals`, `NotEquals`).
14. **Cross-Fade & Blend Duration**: Thời gian hòa trộn chuyển tiếp mượt mà (0.05s – 1.0s) loại bỏ hiện tượng giật frame hoạt ảnh.
15. **AnyState Global Interrupt Nodes**: Cắt ngang khẩn cấp từ mọi trạng thái khi bị trúng đòn, chết hoặc ngã.
16. **Interactive Dope Sheet Timeline**: Chọn nhiều keyframe cùng lúc, kéo dãn dòng thời gian và tinh chỉnh đường cong Bezier.
17. **Additive Animation Layering**: Trộn lớp cử động phụ (ngắm súng, thở dốc) đè lên chuyển động di chuyển chính.
18. **Animation Event Callbacks**: Mốc sự kiện trên timeline kích hoạt âm thanh bước chân hoặc phương thức C#.
19. **Two-Bone IK & FABRIK Foot Grounding**: Khung xương chân tự động thích ứng tiếp đất theo góc nghiêng của địa hình.
20. **Root Motion Translation & Yaw Extraction**: Trích xuất dịch chuyển từ gốc animation đưa vào vật lý nhân vật.

### Nhóm 3: Nâng cấp Shader Graph Siêu cấp (Features 21 – 30)
21. **Subsurface Scattering (SSS) Master Node**: Tán xạ dưới da, ngọc bích, sáp nến và lá cây với độ trong suốt Translucency.
22. **Triplanar World-Space Mapping Node**: Chiếu vân texture 3 trục thế giới không cần tọa độ UV, chống méo texture ở vách núi dốc.
23. **Voronoi / Cellular Noise Node**: Nhiễu đa giác tế bào với các độ đo khoảng cách (Euclidean, Manhattan, Chebychev).
24. **Worley Fractal (FBM) Multi-Octave Node**: Nhiễu mây khói hữu cơ đa tầng tùy chỉnh tần số và biên độ.
25. **Parallax Occlusion Mapping (POM) Node**: Tạo độ sâu 3D chân thực cho gạch đá lồi lõm không tốn đa giác.
26. **Vertex Position Offset (Displacement) Node**: Biến dạng đỉnh hình học thời gian thực (sóng biển nhấp nhô, cờ bay theo gió).
27. **Real-time Node Preview Swatches**: Ô xem trước hình ảnh tính toán hiển thị trực tiếp trên từng nút trong đồ thị.
28. **Custom Code (GLSL) Injection Node**: Nút viết mã GLSL tự do với cổng đầu vào và đầu ra động.
29. **Fresnel & Iridescence Node**: Hiệu ứng phát sáng viền và màng mỏng cầu vồng óng ánh cho thủy tinh, bong bóng và kim loại.
30. **Normal Map Blending & Reorient Node**: Hòa trộn vân pháp tuyến chi tiết lên vân pháp tuyến cơ sở chuẩn xác.

### Nhóm 4: Gameplay Mechanics & First-Person Suite (Features 31 – 40)
31. **Interactive Physics Grabber (Gravity Beam)**: Phím `E` hút và giữ vật thể RigidBody lơ lửng trước mặt bằng lò xo vật lý.
32. **Projectile Cannon Blaster**: Chuột trái bắn đạn pháo vật lý nảy va chạm với vận tốc và khối lượng thực.
33. **Multi-Ammo Projectile Selector**: Đạn sắt nặng (Heavy Iron), đạn cao su siêu nảy (Rubber), và cầu plasma phát sáng (Plasma).
34. **Throwable Impulse & Physics Fling**: Ném vật thể đang giữ văng xa theo hướng nhìn với xung lực cực mạnh.
35. **First-Person Camera Flashlight**: Phím `F` bật/tắt đèn pin gắn theo camera với nón chiếu sáng chân thực trong bóng tối.
36. **Interactive Destructible Stacks & Toppling Boxes**: Tháp thùng gỗ bị bắn trúng xô đổ và phát tán mảnh vỡ vật lý.
37. **Physics Jump Pad & Bounce Volumes**: Bệ phóng đẩy người chơi và vật thể bay lên cao theo vector lực tùy biến.
38. **Interactive Trigger Doors & Sliding Gates**: Cửa trượt hoặc cửa xoay tự động mở khi người chơi bước vào vùng cảm biến.
39. **Moving Platforms with Character Adhesion**: Bệ nâng di chuyển đồng bộ, giữ chân nhân vật không bị trượt té khi đang di chuyển.
40. **Collectible Items with Floating Bob & Spin**: Đồng xu, ngọc báu xoay lơ lửng và tự động kích hoạt hiệu ứng khi người chơi chạm vào.

### Nhóm 5: WebAudio Procedural Sound & Spatial Acoustics (Features 41 – 50)
41. **WebAudio Procedural Synthesizer Engine**: Tự tổng hợp âm thanh bằng AudioContext (tiếng súng, tiếng va đập, tiếng ném, tiếng hút).
42. **3D Spatial Audio Attenuation**: Suy giảm âm lượng theo khoảng cách không gian 3D và định hướng 2 tai người nghe.
43. **Acoustic Reverb Zones (EAX Volumes)**: Vùng vang âm thanh: Hang động (Cave), Phòng tắm (Bathroom), Nhà kho (Hangar).
44. **Doppler Effect Simulation**: Biến thiên cao độ tần số khi đạn bay xé gió hoặc xe chạy vụt qua camera.
45. **Low-Pass Filter Audio Occlusion**: Âm thanh bị nghẹt âm tần số cao khi nguồn phát bị chắn sau tường dày hoặc chìm dưới nước.
46. **Multi-Track Audio Mixer & Volume Buses**: Bàn trộn âm thanh Master, Music, SFX, Voice, Ambience kèm thanh trượt và nút tắt/mở tiếng.
47. **Footstep Material Acoustic Detector**: Bắn tia xuống sàn phát hiện chất liệu (Cỏ, Gỗ, Kim loại, Đá, Nước) để phát tiếng bước chân tương ứng.
48. **Dynamic Interactive Music Stems**: Chuyển đổi mượt mà các tầng nhạc nền (Khám phá ➔ Hồi hộp ➔ Giao tranh).
49. **Real-time FFT Audio Spectrum Visualizer**: Cột sóng âm tần số thời gian thực hiển thị trong dock âm thanh và profiler.
50. **Sound Cones & Directional Emitters**: Suy giảm âm lượng theo góc nón cho loa phóng thanh, ống xả xe và đèn hiệu.

### Nhóm 6: Vật lý Chuyên sâu, Ragdoll & Biến dạng (Features 51 – 60)
51. **Active Ragdoll & Bone Joint Constraints**: Biến đổi khung xương thành hình nhân vật lý khi nhân vật bị hạ gục hoặc trúng bom.
52. **Explosion Radial Force Shockwave**: Xung lực nổ hình cầu hất tung các vật thể xung quanh với độ suy giảm theo nghịch đảo bình phương.
53. **Verlet Integration Physics Rope & Cable**: Dây cáp/dây thừng uốn lượn có độ chùng, đung đưa tự nhiên và va chạm với môi trường.
54. **Multi-Probe Archimedes Water Buoyancy**: Lực đẩy nổi Archimedes đa điểm cho tàu thuyền và thùng gỗ bập bềnh theo sóng nước.
55. **4-Wheel Raycast Vehicle Suspension**: Bộ mô phỏng xe 4 bánh với lò xo giảm xóc, bẻ lái Ackerman và cơ chế trôi bánh (drift).
56. **Cloth Banner Mass-Spring Flutter**: Khăn trải bàn, cờ vải bay phấp phới chân thực theo vector gió và độ nhiễu loạn khí động học.
57. **SPH Particle Fluid Simulation**: Mô phỏng hạt chất lỏng dẻo, dòng chảy dung nham và chất nhờn đặc sánh.
58. **Soft Body Jelly Squash-and-Stretch**: Biến dạng đàn hồi giữ nguyên thể tích cho quái vật slime chất dẻo và bóng nảy.
59. **Physics Material Library**: Thư viện vật liệu vật lý cấu hình sẵn: Băng trơn (Ice), Cao su nảy (Rubber), Bê tông, Cát lún.
60. **Continuous Collision Detection (CCD)**: Bắt va chạm liên tục chống hiện tượng đạn xuyên tường và vật thể rơi lọt sàn.

### Nhóm 7: Đồ họa Điện ảnh, VFX & Ánh sáng Khí quyển (Features 61 – 70)
61. **Volumetric God Rays & Sun Shafts**: Tia nắng tán xạ xuyên qua vách núi và kẽ hở tán lá cây.
62. **Atmospheric Height Fog with Valley Pooling**: Sương mù độ cao tụ dày ở đáy thung lũng và loãng dần lên cao.
63. **Screen-Space Decal Projector System**: Chiếu vết đạn, vũng dầu, vết chân, biểu tượng phát sáng lên mọi bề mặt 3D.
64. **Cinematic Lens Post-FX**: Bộ lọc Vignette, Chromatic Aberration, hạt phim Film Grain và méo ống kính Anamorphic.
65. **Procedural Cloud & Weather Simulator**: Lớp mây trôi theo gió, chớp giật tia sét và làm ướt sẫm bề mặt khi trời mưa.
66. **Dynamic Day/Night Celestial Skybox**: Mặt trời mọc/lặn, dải Ngân Hà lấp lánh và chu kỳ trăng khuyết/tròn.
67. **Bloom Dirt Mask (Lens Grime)**: Vết bụi và vết xước ống kính máy ảnh hiện rõ khi hướng ống kính về mặt trời.
68. **Screen-Space Contact Shadows**: Bóng tiếp xúc vi mô raymarching cho các kẽ chân đá, gót giày và sỏi nhỏ.
69. **Depth of Field (Bokeh DoF)**: Làm mờ hậu cảnh ống kính máy quay điện ảnh với Focus Distance và khẩu độ F-stop.
70. **Camera Motion Blur**: Làm mờ vệt chuyển động theo vận tốc camera cho cảm giác tốc độ vượt trội.

### Nhóm 8: Trí tuệ Nhân tạo (AI), Kịch bản C# & Nhiệm vụ (Features 71 – 80)
71. **Visual Behavior Tree Editor**: Cây hành vi trực quan (Sequence, Selector, Decorator, Leaf Action) cho AI kẻ địch.
72. **Dynamic NavMesh Obstacle Carving**: Thùng gỗ bị xô đẩy hoặc cửa đóng lại tự động khoét lỗ cản đường trên lưới NavMesh.
73. **Off-Mesh Links (Jump & Vault)**: Điểm nối ngoài lưới cho phép NPC nhảy qua vực thẳm hoặc trèo lên bậc thang cao.
74. **AI Perception System (Sight & Hearing)**: Nón tầm nhìn hình học và vùng phát hiện tiếng động của người chơi.
75. **Visual State Machine Runtime for C#**: Kết nối máy trạng thái trực quan với mã nguồn C# qua `OnStateEnter` và `OnStateExit`.
76. **Pre-built C# Gameplay Script Templates**: Thư viện script: `PlayerInventory.cs`, `EnemyPatrolAI.cs`, `HealthAndDamage.cs`, `InteractiveDoor.cs`, `FloatingCollectible.cs`, `CameraShake.cs`.
77. **Hierarchical Task Network (HTN) Planner**: Lập kế hoạch hành động chiến thuật theo nhóm cho kẻ địch phối hợp tác chiến.
78. **Interactive Dialogue & Quest Tree System**: Cây hội thoại phân nhánh với ảnh đại diện, lựa chọn lời thoại và cờ nhiệm vụ.
79. **Game Save & Checkpoint Persistence**: Lưu trạng thái vị trí, máu, đồ đạc vào LocalStorage với 1 lệnh gọi.
80. **In-Game Replay & Time Rewind Ring Buffer**: Bộ đệm xoay tua cho phép người chơi tua ngược thời gian trong game.

### Nhóm 9: Dựng màn Địa hình, CSG & Thế giới Mở (Features 81 – 90)
81. **Modular CSG Stairs & Arch Generator**: Bộ sinh cầu thang thẳng, cầu thang xoắn ốc và cổng vòm tự động.
82. **Surface Magnet & Normal Align**: Giữ phím `Shift` kéo thả vật thể tự động hút dính vào địa hình theo vector pháp tuyến.
83. **Kitbash 3D Prop Palette**: Thư viện đạo cụ 1-click: Hòm gỗ, thùng phuy xăng, cột đèn đường, rương kho báu, mốc pha lê.
84. **Procedural Dungeon / Maze Room Generator**: Bộ sinh hầm ngục và mê cung ngẫu nhiên nối các phòng bằng hành lang.
85. **Spline Path & Road / Rollercoaster Builder**: Đường cong Catmull-Rom 3D để trải đường nhựa, ray tàu lượn và ray chạy camera dolly.
86. **Terrain Splatmap 4-Layer Texture Blending**: Pha trộn 4 lớp vân địa hình (Cỏ, Đá, Cát, Tuyết) theo độ dốc tự động.
87. **Foliage Density Wind Sway**: Shader đung đưa ngọn cỏ và cành cây theo nhịp gió thời gian thực.
88. **Grid & Vertex Snapping with Bounding Box Bounds**: Hút dính theo lưới 0.1m, 0.5m, 1m và hút các góc hộp vật thể vào nhau.
89. **Pivot Point Editor & Center Offset**: Điều chỉnh tâm xoay của vật thể (ở đáy, ở giữa hoặc góc đỉnh) ngay trên Viewport.
90. **Mesh Boolean / CSG Operations (Union, Difference, Intersection)**: Đục lỗ cửa sổ trên tường và ghép nối hình khối trực tiếp.

### Nhóm 10: Tiện ích Biên tập, Profiler, Netcode & Xuất bản (Features 91 – 100)
91. **High-Res Viewport Screenshot Capture (4K/HD)**: Nút chụp ảnh phối cảnh 1-click xuất file PNG sạch bóng không dính UI editor.
92. **Bilingual Tooltips & UI Labels (Vietnamese - English)**: Giải thích thông số và hướng dẫn song ngữ chi tiết khi rê chuột.
93. **Prefab Variant & Overrides System**: Kế thừa Prefab và ghi đè riêng từng thông số mà vẫn giữ nguyên liên kết gốc.
94. **One-Click Standalone Player Tab**: Mở bản game chạy độc lập trong tab trình duyệt mới chỉ với 1 cú click.
95. **Replication Graph & Client-Side Prediction**: Dự đoán chuyển động client và bù trừ độ trễ mạng trong chế độ nhiều người chơi.
96. **Real-time Memory & Draw Call Profiler**: Phân tích chi tiết bộ nhớ VRAM kết cấu, số lượng Draw Call và thời gian dựng khung hình.
97. **Visual Physics Debug Ray & Shape Cast Visualizer**: Vẽ trực quan các tia Raycast, Spherecast trong Viewport với điểm chạm và vector pháp tuyến.
98. **One-Click Standalone Desktop & Web Export**: Xuất bản gói game hoàn chỉnh gồm file html, script bundle và tài nguyên đóng gói sẵn.
99. **Crash Recovery & Autosave Vault**: Tự động lưu cảnh ngầm và hiển thị hộp thoại khôi phục nguyên vẹn nếu trình duyệt bị tắt đột ngột.
100. **Command Palette & Keyboard Shortcut Manager**: Hộp tìm kiếm lệnh nhanh (Ctrl+K) kèm bộ tùy biến phím tắt toàn năng.

---

## 3. Kế hoạch Triển khai & Xác minh Kỹ thuật (Verification Plan)

1. **Bộ Kiểm thử Tự động Toàn diện (`npm test`)**:
   - Viết test suite chuyên sâu `src/engine/features100.test.ts` kiểm định toàn bộ:
     - Khắc phục lỗi 2D UI: Kiểm tra neo đậu 9 hướng của `HUDCanvasOverlay`, chế độ ScreenSpace vs WorldSpace, và các hàm gọi an toàn của `NovaUI` API.
     - Kiểm tra Animator State Machine (tham số, điều kiện chuyển cảnh, ngắt AnyState).
     - Kiểm tra biên dịch Shader Graph mở rộng (Triplanar, Voronoi, Worley, Subsurface, Vertex Offset).
     - Kiểm tra Physics Grabber, xung ném đạn và nảy đàn hồi.
     - Kiểm tra âm thanh WebAudio Synth và sinh hình học CSG.
   - Chạy toàn bộ test hiện có để xác nhận 100% test vượt qua (zero regression).
2. **Kiểm tra Biên dịch & Lint (`compile_applet` & `lint_applet`)**:
   - Chạy song song cả hai công cụ đảm bảo không có bất kỳ lỗi kiểu dữ liệu TypeScript hay import thiếu.
3. **Xác minh Trực quan & Trải nghiệm Người dùng**:
   - Kiểm tra hệ thống **2D UI**: Tạo canvas, thêm Panel/Text/Button/ProgressBar, kiểm tra neo đậu các góc, xem trước trong Edit Mode và bấm nút trong Play Mode xác nhận không có bất kỳ lỗi hiển thị nào.
   - Thử nghiệm các tính năng **Animation State Machine**, **Shader Graph**, và **Gameplay Physics** trong Play Mode.
