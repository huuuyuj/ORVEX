# Kế Hoạch Tái Thiết Kế Giao Diện ORVEX (Chuẩn Unreal Engine 5 & Unity 6 Pro)

Chuyển đổi toàn diện giao diện hiện tại của **ORVEX — 3D Game Engine & Editor** từ kiểu thẻ nổi rời rạc sang một **workstation làm game chuyên nghiệp, liền mạch, tối ưu không gian 3D** lấy cảm hứng trực tiếp từ **Unreal Engine 5.5** và **Unity 6 Pro**, đồng thời bảo toàn **100% tính năng và luồng nghiệp vụ hiện có** (Physics, C# Runtime, Shader Graph, Visual Scripting, Animation Timeline, LiveSync, AI Copilot, Export, Cloud Vault).

---

## Tổng Quan Quyết Định & Điểm Cần Xác Nhận

> [!IMPORTANT]
> Vì bạn chọn lập kế hoạch trực tiếp với cấu hình mặc định đề xuất, kế hoạch dưới đây áp dụng **bộ tiêu chuẩn tối ưu nhất** của UE5 & Unity 6. Bạn có thể bấm **Proceed** để bắt đầu triển khai hoặc phản hồi nếu muốn thay đổi bất kỳ mục nào:

- **Ngôn ngữ thẩm mỹ (Đề xuất mặc định)**: **Hybrid UE5 Obsidian Graphite + Unity 6 Pro** — nền xám than trung tính sắc nét, tách lớp bằng đường kẻ hairline `1px` và độ chênh sáng bề mặt tinh tế thay vì thẻ bo góc nổi lơ lửng.
- **Bố cục mặc định (Đề xuất mặc định)**: **Seam-Docked Workstation** với **Content Drawer trượt (`Ctrl + Space`)** kiểu UE5 và khả năng ghim cố định (Dock in Layout) như Unity Classic.
- **Phạm vi thiết kế lại (Đề xuất mặc định)**: Toàn bộ **Project Hub**, **Editor Shell** (Menu Bar + Action Bar + Status Bar), **Viewport Overlay**, **World Outliner**, **Details/Inspector**, **Content Drawer / Bottom Tabs**, **Workbenches** và **hệ thống Modals**.
- **Ngôn ngữ giao diện (Đề xuất mặc định)**: Thuật ngữ tiếng Anh chuẩn ngành game engine (gọn gàng, không tràn dòng), giữ nguyên hỗ trợ đa ngôn ngữ `EN / VI` sẵn có trong Settings và tương thích với hệ thống Accent Color tùy chỉnh.

> [!NOTE]
> Trong quá trình tái thiết kế, **tuyệt đối không dùng `backdrop-filter` / `blur`** đè lên WebGL `<canvas>` nhằm duy trì FPS ổn định và tránh giật khung hình trên cả GPU rời lẫn software WebGL.

---

## 1. Tổng Quan & Chẩn Đoán Giao Diện Hiện Tại

- **Mục tiêu cốt lõi**: Tạo ra cảm giác mở một phần mềm làm game AAA thực thụ (như Unreal Editor 5.5 hoặc Unity 6) — nơi khung cảnh 3D luôn là trung tâm, mọi bảng công cụ sắc nét, gọn gàng, thao tác nhanh bằng chuột và phím tắt.
- **Đối tượng sử dụng**: Lập trình viên game, Technical Artist, Level Designer và nhà phát triển độc lập cần làm việc lâu dài với mật độ thông tin cao nhưng không bị mỏi mắt.
- **Những điểm yếu lớn của giao diện hiện tại cần khắc phục triệt để**:
  1. **Hiệu ứng "thẻ web nổi" rời rạc**: Các bảng Hierarchy, Inspector và Bottom Dock đang bị tách cách lề màn hình bằng khoảng trống `10px`, bo góc lớn và đổ bóng nặng, làm lãng phí diện tích Viewport và phá vỡ tính liền khối của một IDE 3D.
  2. **Thanh trên cùng quá tải**: Quá nhiều nút, biểu tượng sặc sỡ và menu chen chúc trên cùng một hàng ngang khiến thị giác phân tán, khó tìm nút **Play / Pause / Step** và công cụ biến đổi (Transform).
  3. **Màu icon thiếu kiểm soát**: Xanh dương, xanh ngọc, lục bảo, vàng, tím, cam xuất hiện đồng thời trên cùng thanh tab gây rối mắt thay vì tập trung điểm nhấn màu vào trạng thái đang hoạt động.
  4. **Thanh tab dưới cùng chật chội**: Nhiều tab cấp 1 cạnh tranh ngang hàng, thiếu sự phân tách giữa **Content Browser / Drawer** (thao tác thường xuyên nhất) và các bảng chẩn đoán/soạn thảo chuyên sâu.
  5. **Inspector kiểu form web**: Các ô nhập số chưa có cảm giác công cụ 3D chuyên nghiệp (thiếu thanh kéo scrubbable theo trục RGB, thiếu nút reset nhanh về mặc định từng thuộc tính, viền lồng viền dày).
  6. **Project Hub thiên về SaaS**: Chưa mang khí chất của **Unreal Project Browser** hay **Unity Hub** hiện đại với thumbnail sắc nét và phân cấp trực quan giữa dự án gần đây, Template và Engine Installs.

---

## 2. Trải Nghiệm Người Dùng & Thiết Kế Thị Giác

### Bản Đồ Bố Cục Không Gian (Seam-Docked UE5/Unity Layout)

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│ [◇ ORVEX]  File  Edit  Assets  Window  Build  Tools     Sandbox · MainScene* │  ← Title/Menu Bar (28px, phẳng)
├──────────────────────────────────────────────────────────────────────────────┤
│ [Mode: Select ▾] [+] [Save] │  [ ▶ Play ] [ ⏸ ] [ ⏭ ]  │ [Grid][Snap][AI][⚙]│  ← Main Action Bar (40px)
├─────────────────┬──────────────────────────────────────────┬─────────────────┤
│ World Outliner  │ [Persp ▾] [Lit ▾] [Show ▾]   [W][E][R]   │ Details         │
│ [Search...] [+] │  [W/L] [Snap 0.5] [15°] [Cam 1.0x]       │ [Entity|World|C#│
│ ─────────────── │                                          │ ─────────────── │
│ Name    Type 👁 │                                          │ [✓] Actor Name  │
│ ▾ Sun    Dir 👁 │              3D VIEWPORT                 │ Tag · Layer ·🔒 │
│ ▾ Arena  Grp 👁 │      (Tối đa hóa diện tích, sắc nét)     │ ▾ Transform     │
│   Crate  Msh 👁 │                                          │  Loc [X][Y][Z]  │
│   Floor  Msh 👁 │                                          │  Rot [X][Y][Z]  │
│                 │                                          │  Scl [X][Y][Z]  │
│                 │ [Hint: Orbit · RMB Fly]  [60 FPS · 16ms] │ [+ Add Comp...] │
├─────────────────┴──────────────────────────────────────────┴─────────────────┤
│ [▤ Content Drawer] [Output Log] [C# IDE] [Timeline] [Profiler] [Studio Hub]  │  ← Drawer Bar (30px, trượt lên)
└──────────────────────────────────────────────────────────────────────────────┘
```

### Luồng Người Dùng Trọng Tâm

1. **Từ Project Hub vào Editor**:
   - Mở vào **Project Browser** chuẩn studio: Sidebar trái gọn gàng (`Projects`, `Pinned`, `Cloud Vault`, `Templates`, `Installs`), vùng chính hiển thị thẻ dự án tỷ lệ `16:9` sắc nét kèm thông số dạng văn bản sạch (`3D HDR · Edited 2h ago`), nút **New Project** và **Open Folder** nổi bật duy nhất ở góc phải.
2. **Thiết lập & Điều khiển trong 3D Viewport**:
   - Khung 3D chiếm tối đa diện tích, bo góc `0px` (edge-to-edge) ngăn cách với panel bằng đường kẻ `1px` sắc lạnh.
   - Thanh overlay **Top-Left** siêu mỏng: `Scene / Game`, `Perspective / Ortho`, `Lit / Unlit / Wireframe / Debug`, `Show Overlays`.
   - Thanh overlay **Top-Right** kiểu UE5: chọn nhanh `Select / Move / Rotate / Scale`, `World / Local`, `Pivot`, bật/tắt `Grid` & `Snap Value`, tốc độ bay camera và chuyển đổi `Quad View`.
   - Chế độ **Focus / Zen Mode (`F11` hoặc `Shift+Space`)** ẩn toàn bộ panel xung quanh trong `<150ms` để xem 3D toàn màn hình.
3. **Quản lý Scene trong World Outliner**:
   - Chuyển thành bảng phân cấp mật độ cao (`24px–26px` mỗi dòng) có cột rõ ràng: tên thực thể (kèm cây phân cấp hairline sắc nét), loại đối tượng (ký hiệu mảnh đồng màu), công tắc hiển thị (`Eye`), khóa chọn (`Lock`) và cô lập (`Isolate`) hiện mượt khi di chuột.
   - Có thanh lọc nhanh, chọn Layer, nút tạo nhanh `+` và footer siêu nhỏ ghi tổng số thực thể (`14 entities · 1 selected`).
4. **Chỉnh sửa thuộc tính trong Details / Inspector**:
   - Phân tầng rõ ràng: Header cố định (checkbox Active, tên chỉnh sửa trực tiếp, Tag/Layer/Static, khóa Inspector Lock, Solo).
   - Các khối Component gập/mở kiểu UE5: thanh tiêu đề phẳng chênh sáng nhẹ (`#2B2B2E`), không viền hộp lồng hộp.
   - **Trường Vector3 chuyên nghiệp**: Nhãn `X / Y / Z` có vạch màu trục đỏ/lục/lam mảnh tinh tế, hỗ trợ **nhấn kéo chuột ngang (scrubbing)** để thay đổi giá trị mượt, giữ `Shift` để chỉnh tinh, double-click để nhập số và nút mũi tên `↺` để trả về giá trị mặc định.
   - Ô tìm kiếm nhanh thuộc tính ngay đầu Details Panel (`Search Details...`) giống hệt UE5.
   - Nút **`+ Add Component`** dạng dropdown có tìm kiếm, phân nhóm rõ (`Rendering`, `Physics`, `Lighting`, `Audio`, `Gameplay`, `UI`).
5. **Content Drawer trượt (`Ctrl + Space`) & Output Tabs**:
   - Mặc định thanh dưới chỉ là **Studio Status & Drawer Bar (`30px`)** cực kỳ tiết kiệm chiều cao — mở rộng không gian Viewport thêm ~20% so với giao diện cũ.
   - Nhấn **`Content Drawer`** hoặc `Ctrl + Space` để trượt bảng quản lý Assets lên mượt mà; có nút **`Dock in Layout`** để ghim cố định xuống đáy như Unity Classic.
   - Toàn bộ bảng chuyên sâu (`Output Log`, `C# Runtime`, `Sequencer / Timeline`, `Shader Graph`, `Visual Script`, `Profiler`, `GPU`, `History`, `Health`, `Studio Hub`, `3D Tools`) tổ chức gọn gàng thành các tab phẳng với gạch chân màu nhấn (`2px`) khi kích hoạt.
   - Phần **Output Log / Console** sử dụng bảng dòng mảnh chuẩn kỹ thuật, lọc nhanh `Info / Warning / Error`, tìm kiếm tức thì và font monospace canh thẳng cột.
6. **Hệ Thống Modals, Command Palette & Pie Menu**:
   - Đồng bộ toàn bộ (`Settings`, `Export Build`, `Lighting Debugger`, `AI Copilot`, `Cloud Vault`, `Scene Diff`, `Command Palette Ctrl+P`, `Viewport Pie Menu`) về cùng một ngôn ngữ bề mặt graphite phẳng, hairline `1px`, nút hành động rõ ràng và phím tắt hiển thị dạng chữ mảnh căn phải.

### Hệ Thống Thị Giác & Token Màu Sắc (60-30-10)

Sử dụng hệ màu **Neutral Obsidian Graphite** thuần (độ bão hòa trung tính `< 3%` giúp màu sắc ánh sáng 3D trong Viewport hoàn toàn trung thực, không bị sai lệch mắt):

| Vai trò | Tailwind / CSS Token | Mã màu | Công dụng |
| --- | --- | --- | --- |
| **60% Khung nền gốc / Khe rãnh** | `--orvex-bg-void` | `#121214` | Khe giữa các panel, nền Viewport mặc định, ô nhập liệu chìm |
| **Nền lõm / Recessed Well** | `--orvex-bg-recess` | `#18181B` | Ô search, field số, code editor, track timeline |
| **30% Bề mặt panel chính** | `--orvex-bg-panel` | `#202023` | World Outliner, Details, Content Drawer, Modals |
| **Thanh tiêu đề / Section Header** | `--orvex-bg-header` | `#28282C` | Title Bar, Action Bar, tiêu đề khối Component gập/mở |
| **Bề mặt tương tác / Hover** | `--orvex-bg-elevated` | `#323237` | Nút hover, dòng đang chọn phụ, menu thả xuống |
| **Đường kẻ cấu trúc (Hairline)** | `--orvex-border` | `rgba(255,255,255,0.08)` | Chia tách seam giữa các panel, divider bảng |
| **Đường kẻ nhấn / Active focus** | `--orvex-border-strong` | `rgba(255,255,255,0.16)` | Viền menu nổi, thanh kéo splitter khi hover |
| **10% Màu nhấn chính (UE5 Blue)** | `--orvex-accent` | `#0E76D8` (hỗ trợ đổi động) | Tab đang mở, hàng Outliner đang chọn, nút Play/Save chính |
| **Văn bản chính / phụ / mờ** | `--orvex-text-*` | `#ECECEF` / `#A0A0A8` / `#6E6E77` | Phân cấp 3 tầng độ tương phản đạt WCAG AA |
| **Màu ngữ nghĩa (chỉ dùng cho trạng thái thật)** | Play / Warn / Error | `#22A559` / `#E59F1A` / `#DC4446` | Chế độ Play-in-Editor, cảnh báo shader/FPS, lỗi compile |
| **Màu trục 3D chuẩn công nghiệp** | Axis X / Y / Z | `#E05252` / `#52B755` / `#4A90E2` | Vạch mỏng nhãn trục Vector3 trong Inspector & Gizmo |

- **Typography & Mật độ**:
  - Giữ cặp font sắc nét hiện tại: **`Plus Jakarta Sans`** cho giao diện & tiêu đề mục (tạo độ đọc cực rõ ở kích thước nhỏ `11px–13px` với bù quang học trên nền tối) + **`JetBrains Mono`** với **`tabular-nums`** cho mọi toạ độ, thời gian, FPS, bộ nhớ, log và mã C#.
  - Không dùng chữ in hoa toàn bộ gây gắt mắt ở micro-label; dùng Title Case tự nhiên kiểu UE5 (`World Outliner`, `Static Mesh`, `Lighting & Shadows`).
  - Không dùng pill/chip đóng khung xung quanh thông tin tĩnh (dùng chữ trần ngăn cách bằng dấu `·`).
  - Không chấm tròn nhấp nháy trang trí.

### Phản Hồi Tương Tác & Chuyển Động

- **Phản hồi nhanh `<= 160ms`** (chỉ anim `transform` và `opacity` bằng đường cong `cubic-bezier(0.16, 1, 0.3, 1)`), tôn trọng tuyệt đối `prefers-reduced-motion` và tùy chọn Reduced Motion trong Settings.
- **Splitter kéo giãn thông minh**: Rãnh `4px` vô hình mở rộng vùng bắt chuột, khi rê vào đổi sang đường sáng accent `2px` giống UE5/Unity, hỗ trợ double-click để reset độ rộng chuẩn.
- **Đánh dấu chế độ Play-in-Editor rõ rệt**: Khi bấm **Play**, viền Viewport và Action Bar chuyển nhẹ sắc xanh lá / xanh dương tinh tế để lập trình viên không bao giờ nhầm giữa đang chỉnh sửa (Edit) và đang chạy thử (Play).
- **Trạng thái rỗng, tải & lỗi**: Mọi danh sách (Assets, Outliner, Log, Scripts, Backups) đều có trạng thái rỗng hướng dẫn rõ kèm nút hành động trực tiếp.

---

## 3. Các Quyết Định Sản Phẩm & Đánh Đổi Chính

1. **Bố cục Seam-Docked thay vì Floating Rounded Glass**
   - *Phương án chọn*: Panel gắn sát biên nhau (`gap: 1px`, `border-radius: 0px` ở shell chính, `4px–6px` ở nút/ô nhập/dropdown nổi).
   - *Lý do*: Trả lại thêm ~15–20% diện tích màn hình cho khung cảnh 3D, tạo cảm giác công cụ kỹ thuật chính xác như UE5.5 và Unity 6, loại bỏ cảm giác "web dashboard dán đè lên canvas".
   - *Phương án đã loại*: Giữ nguyên floating cards có bóng đổ lớn (gây tốn diện tích, mất cân bằng thị giác khi thu nhỏ màn hình).

2. **Tách thanh trên thành 2 tầng siêu mỏng (28px Menu + 40px Action Bar)**
   - *Phương án chọn*: Tầng 1 chỉ chứa Logo ORVEX, Menu chữ (`File`, `Edit`, `Assets`, `Window`, `Build`, `Tools`), tên Project/Scene (kèm dấu `*` khi chưa lưu) và nút về Project Hub. Tầng 2 dành riêng cho `Mode Switcher`, `Save`, cụm nút **Play / Pause / Step** căn chính giữa tuyệt đối, và các tiện ích nhanh (`AI`, `Cloud`, `Export`, `Settings`).
   - *Lý do*: Tái tạo chính xác cấu trúc bộ nhớ cơ bắp (muscle memory) của cả UE5 lẫn Unity, giảm quá tải thị giác hơn 50%.
   - *Phương án đã loại*: Nhồi thêm thanh thứ 3 hoặc gom toàn bộ công cụ vào 1 hàng quá đông.

3. **Content Drawer trượt (`Ctrl+Space`) có chế độ Ghim (Dock)**
   - *Phương án chọn*: Thanh dưới mặc định thu gọn dạng Strip (`30px`) chứa nút `Content Drawer` + tab chuyển nhanh. Nhấn mở sẽ trượt mượt lên mà không làm giật/re-layout WebGL `<canvas>` liên tục; người dùng thích kiểu Unity có thể bấm nút Pin để cố định.
   - *Lý do*: Giúp Viewport rộng gần như toàn màn hình ở màn hình laptop 13–15 inch, đồng thời vẫn linh hoạt cho người dùng 2 màn hình hoặc quen bố cục Unity 4-panel.
   - *Phương án đã loại*: Luôn mở cố định bảng dưới cao `180px–220px` (chiếm gần 1/3 chiều cao màn hình chuẩn).

4. **Thanh Icon Đơn Sắc Thông Minh (Monochrome Icon Grammar)**
   - *Phương án chọn*: Chuyển toàn bộ icon trên Toolbar, Tab và Outliner sang tông xám trung tính đồng bộ, chỉ tô màu accent hoặc màu ngữ nghĩa cho: (a) trạng thái đang chọn/bật, (b) trục `X/Y/Z`, (c) loại đèn/lỗi nghiêm trọng.
   - *Lý do*: Ngay lập tức nâng cấp vẻ chuyên nghiệp, sang trọng, giúp mắt tập trung vào vật thể 3D trong Viewport thay vì bị nhiễu bởi "cầu vồng icon".

5. **Kiến trúc CSS Theme Token tập trung (Không sửa phá logic engine)**
   - *Phương án chọn*: Chuẩn hóa toàn bộ bảng màu, khoảng cách, mật độ và trạng thái component qua hệ thống semantic CSS tokens và các UI primitives dùng chung (PanelHeader, Vector3Field, CollapsibleSection, PropertyRow, ToolButton, SplitterHandle). Toàn bộ logic scene store, Rapier3D, Three.js, undo/redo, networking, scripting được **giữ nguyên tuyệt đối**.
   - *Lý do*: Triển khai an toàn, đồng nhất tuyệt đối trên hơn 30 màn hình/panel và dễ bảo trì hoặc mở rộng Light Theme sau này.

---

## 4. Kiến Trúc Kỹ Thuật & Bản Đồ Thành Phần *(Tham Khảo Kỹ Thuật)*

### Sơ Đồ Kiến Trúc Hệ Thống Giao Diện Mới

```text
┌─────────────────────────────────────────────────────────────────────────┐
│                    Design Token & Theme Foundation                      │
│  (Graphite Surface Ramp · Hairline Borders · Tabular Mono · Primitives) │
└───────────────────────────────────┬─────────────────────────────────────┘
                                    │
              ┌─────────────────────┴─────────────────────┐
              ▼                                           ▼
┌──────────────────────────────┐        ┌─────────────────────────────────┐
│       Project Browser        │        │      ORVEX Editor Shell         │
│  Sidebar · Template Tiles    │        │  (Seam-Docked CSS Grid/Flex)    │
│  Recent Grid · Cloud Vault   │        └───────────┬─────────────────────┘
└──────────────────────────────┘                    │
        ┌───────────────────┬───────────────────────┼───────────────────┐
        ▼                   ▼                       ▼                   ▼
┌───────────────┐  ┌─────────────────┐     ┌─────────────────┐  ┌───────────────┐
│  Top Chrome   │  │  Side Panels    │     │  3D Viewport    │  │ Bottom Shell  │
│ 28px MenuBar  │  │ World Outliner  │     │ Unobstructed    │  │ Drawer Bar    │
│ 40px ActionBar│  │ Details/Inspect │     │ Top-Left View   │  │ Ctrl+Space    │
│ Center Play   │  │ Search + Scrub  │     │ Top-Right Gizmo │  │ Pin/Dock Mode │
└───────┬───────┘  └────────┬────────┘     └────────┬────────┘  └───────┬───────┘
        │                   │                       │                   │
        └───────────────────┴───────────┬───────────┴───────────────────┘
                                        ▼
         ┌─────────────────────────────────────────────────────────────┐
         │    Existing Engine State, Store & Real-Time Render Core     │
         │ (editorStore · UndoHistory · Three.js · Rapier3D · C# VM)   │
         └─────────────────────────────────────────────────────────────┘
```

### Các Nhóm Tương Tác & Trạng Thái Chính

- **Shared UI Primitives**: Chuẩn hóa các khối tái sử dụng (`DockPanelHeader`, `CollapsibleSection`, `PropertyRow`, `ScrubVector3`, `HairlineSplitter`, `SegmentedControl`, `MonoBadge`, `CompactMenu`) giúp mọi panel từ Inspector đến Profiler và Shader Graph mang cùng độ hoàn thiện từng pixel.
- **Top Chrome (2 tầng)**: Kết nối toàn bộ lệnh menu (`File/Edit/Assets/Window/Build/Tools`), chuyển chế độ làm việc (`Scene / Terrain / UI / Lighting / Sculpt / Spline`), cụm điều khiển Play-in-Editor (kèm visual cue khi đang Play/Pause), lịch sử Undo/Redo, LiveSync peer popover, AI Copilot và Export.
- **Viewport Overlay**: Thanh điều khiển nổi gọn sát mép trên (không `backdrop-blur`), thanh đo đạc `Measure`, thanh tốc độ thời gian trong Play Mode, góc `Orientation/Camera View` và thanh gợi ý phím tắt siêu mảnh có thể ẩn.
- **World Outliner**: Bảng cây phân cấp có virtual scrolling sẵn có, lọc theo tên/loại/layer, kéo-thả reparent mượt, nút `Eye / Lock / Solo / Color Tag` và menu chuột phải tạo/nhân bản/xóa/tạo Prefab.
- **Details / Inspector**:
  - Ô tìm kiếm lọc trực tiếp các section/component theo tên.
  - Component Accordion chuẩn UE5 với reset mặc định từng trường và menu dấu `⋮` cho thao tác Remove/Copy.
  - Multi-selection batch editing hiển thị trạng thái `Mixed` rõ ràng.
  - Giữ đầy đủ 3 tab chính (`Entity Details`, `World Settings`, `C# Script`) và toàn bộ inspector chuyên sâu (Lighting, Physics, Audio, UI, Gameplay/AI, Studio Pro, Prefab Overrides).
- **Content Drawer & Bottom Tabs**: Hỗ trợ chuyển đổi mượt giữa chế độ **Overlay Drawer (`Ctrl+Space`)** và **Docked Panel**, tích hợp sạch sẽ Assets Browser (có breadcrumb thư mục + slider kích thước thumbnail), Output Log, C# IDE, Timeline, Shader Graph, Visual Script, Profiler, History, GPU, Project Health, Studio Hub và Scene JSON.
- **Workbenches & Modals**: Làm mới bảng màu, spacing, header, border và nút bấm cho toàn bộ các dialog (`Settings`, `Export`, `Lighting Debugger`, `AI Copilot`, `Cloud Vault`, `Scene Diff`, `Command Palette`, `Dev Console`, `Viewport Pie Menu`) để không còn bất kỳ thành phần nào lạc tông.
- **Cơ chế Bảo Vệ Toàn Vẹn**:
  - Giữ nguyên toàn bộ `data-testid`, prop contracts và phím tắt hiện có (`Ctrl+S`, `Ctrl+Z`, `Ctrl+Y`, `Ctrl+P`, `W/E/R`, `F`, `Ctrl+Space` mở Content Drawer).
  - Kiểm tra biên dịch TypeScript và build toàn dự án sau mỗi giai đoạn hoàn thiện.

---

## 5. Lộ Trình Triển Khai Theo Từng Bước

1. **Nền tảng Design System & Primitives**: Cập nhật bộ biến màu graphite, hairline borders, typography optical tweaks và tạo bộ UI primitives dùng chung (`ScrubVector3`, `CollapsibleSection`, `PropertyRow`, `DockHeader`, `Splitter`).
2. **Tái thiết kế Editor Shell & Top Chrome 2 tầng**: Chuyển layout chính sang seam-docked edge-to-edge, xây dựng Menu Bar `28px` + Action Bar `40px` kiểu UE5/Unity và Status/Drawer Bar `30px` ở đáy.
3. **Viewport Overlay & Content Drawer (`Ctrl+Space`)**: Gọt gọn toàn bộ thanh công cụ nổi trong 3D Viewport, bổ sung cơ chế Drawer trượt + nút Dock in Layout cho toàn bộ nhóm tab phía dưới.
4. **World Outliner & Details / Inspector Pro**: Thiết kế lại cây phân cấp dạng cột gọn gàng, tích hợp ô tìm kiếm Details, nâng cấp các ô nhập Transform/PBR sang dạng thanh kéo RGB scrubbable có reset nhanh.
5. **Project Browser (Hub), Workbenches & Toàn Bộ Modals**: Đồng bộ giao diện Project Hub theo phong cách UE5/Unity Hub và làm sạch visual language cho tất cả Workbenches, Graph Editors và Modals.
6. **Kiểm tra Build, Accessibility & Tinh chỉnh cuối**: Chạy kiểm tra TypeScript/build, rà soát không tràn dòng, độ tương phản WCAG AA, phím tắt và chuyển động mượt ở mọi kích thước màn hình.
