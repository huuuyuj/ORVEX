# Kế hoạch sửa toàn bộ lỗi & Nâng cấp 50 tính năng mới cho ORVEX

> [!IMPORTANT]
> **Xác nhận định hướng trước khi triển khai**
> - Trước khi sửa code, tôi đã kiểm tra thực tế và xác nhận baseline hiện tại: biên dịch TypeScript sạch (`0` lỗi) và bộ test đơn vị đạt **191/191 pass**. Tuy nhiên, các lỗi nghiêm trọng nhất nằm ở **thời gian chạy thực tế (WebGL compile, GLSL/WGSL/TSL, đồng bộ thời gian animation, ma trận pháp tuyến, tích lũy góc xoay IK và phản hồi thao tác đồ thị)** — những phần mà unit test thuần logic chưa bao phủ.
> - Do kế hoạch rất lớn (sửa toàn bộ lỗi lõi + 50 tính năng mới), tôi đề xuất **ưu tiên sửa sạch toàn bộ lỗi nền tảng ở Đợt 1** để Shader Graph và Animation ổn định tuyệt đối, sau đó triển khai 50 tính năng mới theo **3 đợt rõ ràng (Đợt 2A → 2B → 3)** có kiểm thử hồi quy sau mỗi đợt.
> - Vui lòng xác nhận nếu bạn muốn ưu tiên làm ngay **Đợt 1 (Sửa toàn bộ lỗi)** + chọn các nhóm tính năng bạn muốn ưu tiên trước trong 50 tính năng bên dưới.

---

## 1. Tổng quan & Phân tích nguyên nhân gốc rễ

### Vì sao test vẫn xanh nhưng thực tế vẫn còn nhiều lỗi?
1. **Lệch chữ ký giữa bộ sinh mã Shader và khung Preview/Viewport**: Bộ sinh shader (`orvexSurface`, `orvexPostProcess`, `orvexVertexOffset`) và các nơi nhúng vào `onBeforeCompile` / khung preview được viết tách rời, dùng ngưỡng cắt alpha, công thức gamma và cache key khác nhau.
2. **Đánh giá Animation bị phân mảnh giữa 3 nguồn sự thật**: Logic lõi dùng `elapsedSec * speed`, timeline dùng `scrubTime` với thời lượng động theo clip, còn `Three.js AnimationMixer` lại bị gọi `setTime()` nhiều lần mỗi frame trong Viewport — phá hỏng `crossFadeTo`, root motion và animation layer.
3. **Thiếu lớp kiểm định bất biến (Invariants)**: Chưa có test biên dịch ma trận đầy đủ mọi domain Shader Graph trên WebGL/WGSL/TSL thật và chưa có bộ kiểm tra tự động góc xoay lật `±350°`, `NaN`, hoặc cộng dồn góc quay xương qua nhiều frame.
4. **Hiệu năng & trải nghiệm đồ thị bị ràng buộc cứng**: Việc dùng chuỗi JSON toàn bộ đồ thị (kể cả tọa độ kéo `x/y` của node) làm cache key khiến GPU phải biên dịch lại shader program liên tục chỉ khi người dùng di chuyển node.

---

## 2. Kế hoạch sửa toàn bộ lỗi (Đã xác minh trên mã nguồn)

### 2.1. Nhóm Shader Graph & Material Pipeline

| Mức độ | Lỗi phát hiện | Nguyên nhân gốc rễ | Giải pháp khắc phục triệt để |
| :--- | :--- | :--- | :--- |
| **Nghiêm trọng** | **Preview `PostProcess` bị crash WebGL 100%** | Khung preview khai báo `vec3 ppCol` và truyền biến `vec4` vào tham số `sampler2D tDiffuse` của `orvexPostProcess(sampler2D, vec2, out vec4)`. | Đồng nhất chữ ký `orvexPostProcess`, bổ sung uniform `tDiffuse` (Offscreen render target mẫu) hoặc nhánh hàm nhận `vec4 baseColor` riêng cho preview, đảm bảo biên dịch WebGL 0 lỗi. |
| **Nghiêm trọng** | **Cổng `Normal` trên `SurfaceOutput` không hoạt động** | Cổng `normal` đã khai báo trên node nhưng trình biên dịch không đọc cạnh nối vào cổng này và không chèn biến đổi pháp tuyến vào GLSL/WGSL/TSL/`onBeforeCompile`. | Đọc đúng cạnh nối `normal`, sinh mã `orvexNormalTS` / perturbation tangent-space (an toàn qua TBN) và tiêm đồng bộ vào `#include <normal_fragment_maps>` trên cả Viewport, Preview và bộ dựng material. |
| **Nghiêm trọng** | **Lệch `alphaClipThreshold` & rò rỉ cache GPU khi kéo node** | Viewport và builder cứng hóa ngưỡng `0.35`, preview dùng `0.25` (mặc định bỏ qua threshold biên dịch); cache key và `customProgramCacheKey` dùng `JSON.stringify` toàn bộ đồ thị (bao gồm tọa độ node). | Tạo hàm băm chuẩn `computeShaderSemanticHash(compiled)` chỉ băm code shader & hằng số thực sự ảnh hưởng chương trình; đọc đúng `compiled.alphaClipThreshold` và chỉ `discard` khi thực sự nối cổng `alphaClip`. |
| **Cao** | **Sai lệch ánh sáng/pháp tuyến khi `VertexDisplacement` hoặc scale không đều** | `vOrvexNormalW` tính bằng `mat3(modelMatrix) * normal` (sai khi scale khác nhau theo trục) và không cập nhật lại normal sau khi dịch chuyển đỉnh; albedo dùng xấp xỉ `pow(x, 2.2)` thay vì chuyển đổi sRGB→Linear chuẩn. | Dùng `normalMatrix` / nghịch đảo chuyển vị; thêm tính toán normal theo sai phân hữu hạn tùy chọn cho lưới bị dịch chuyển; dùng hàm chuyển đổi sRGB-to-Linear chuẩn xác của Three.js; ngừng ghi đè `mat.color`/`metalness`/`roughness` sau khi đã gắn Shader Graph. |
| **Cao** | **`SubGraph` bị phẳng hóa thành hằng số & `CustomFunction` lỗi thay thế chuỗi** | `SubGraph` bỏ qua thân logic bên trong mà chỉ gán màu preview cố định; `CustomFunction` thay thế regex lần lượt `a`→`b`→`uv` khiến biểu thức chứa ký tự `b` sau khi mở rộng `a` bị biến dạng; ngõ ra `rgb` chỉ bọc scalar. | Biên dịch đệ quy `SubGraph` (có namespace prefix chống trùng tên biến & kiểm tra vòng lặp); viết bộ tokenizer định danh 1 lượt (single-pass identifier replacer) cho `CustomFunction` và hỗ trợ biểu thức `vec3` thật. |
| **Cao** | **`ParallaxOcclusion`, `TriplanarMapping` & `VertexDisplacement` sai không gian / cứng hóa** | `POM` truyền view vector không gian thế giới (`vViewDirW`) vào công thức vốn cần không gian tangent; `TriplanarMapping` nhánh scalar bỏ qua `scale` và TSL chỉ dùng `uv()`; `VertexDisplacement` dùng sóng `sin` cố định. | Chuyển `viewDir` sang tangent-space bằng TBN trước khi chạy `POM`; đồng bộ `TriplanarMapping` theo vị trí & pháp tuyến world-space ở cả GLSL/TSL; hỗ trợ biểu thức đầu vào tùy ý cho `VertexDisplacement`. |
| **Cao** | **Lỗi cú pháp WGSL & thiếu đồng nhất TSL** | `glslExprToWgsl` không chuyển dạng broadcast `vec3(x)` thành `vec3<f32>(x)`; `orvexVoronoi` thiếu vòng lặp láng giềng `3×3` (gãy đường biên ô) và thiếu metric Chebychev; `TSL` thiếu bọc `float(...)` ở một số nhánh và thiếu `normalize` pháp tuyến. | Viết helper chuyển đổi vector broadcast chuẩn WGSL, bổ sung vòng lặp `3×3` và Chebychev cho Voronoi, sửa `CustomFunction`/`NormalMap`/`Texture2D` mặc định trả `0.5` trong TSL runtime, thêm `normalize` nhất quán. |
| **Trung bình** | **Tương tác `NodeGraphCanvas` & trạng thái `ShaderGraphEditor` chưa mượt** | Chưa hỗ trợ kéo dây ngược từ `input → output`; tọa độ dây đang kéo lệch khi vừa cuộn vừa pan/zoom; không kiểm tra `disabled`/`readOnly`; ID node mới dùng `Math.random() * 100` dễ trùng; đổi Entity không cập nhật `presetId`/`editingSubGraphId`; slider `Float` khóa `0..1`. | Hỗ trợ kéo dây hai chiều tự đảo chiều đích; chuẩn hóa `clientToWorld` theo 1 hệ ma trận pan/zoom duy nhất; tôn trọng `readOnly`; sinh ID tuần tự/UUID ngắn; đồng bộ reset trạng thái khi đổi Entity; mở rộng giới hạn slider theo kiểu node. |

### 2.2. Nhóm Animation, Rigging & Timeline

| Mức độ | Lỗi phát hiện | Nguyên nhân gốc rễ | Giải pháp khắc phục triệt để |
| :--- | :--- | :--- | :--- |
| **Nghiêm trọng** | **Layer `Additive` hoạt động sai thành `Override`** | Nhánh `layer.blendMode === 'Additive'` đang gọi `_layerBaseQuat.slerp(_layerDeltaQuat, lw)` giống hệt Override thay vì nhân phần chênh lệch (delta) so với tư thế gốc (reference/bind pose). | Lưu trữ quaternion tham chiếu gốc (rest pose), tính delta `qDelta = qRef^-1 * qLayer`, áp dụng `qResult = qBase * slerp(identity, qDelta, weight)` và tôn trọng `startTime`/chế độ lặp của từng layer. |
| **Nghiêm trọng** | **`AnimationMixer` bị phá hủy bởi gọi `setTime()` nhiều lần** | Mỗi frame gọi `setTime()` lặp lại theo từng layer rồi reset, làm hỏng lịch trình `crossFadeTo` vốn yêu cầu `mixer.update(delta)` tăng đều đơn điệu; dải NLA thiếu loop wrap và pop trọng số `0.15` ở mép. | Tách `AnimationAction` cho từng layer/clip bằng weight + mask chính thống, chỉ gọi `mixer.update(dt)` đúng 1 lần/frame (chỉ dùng `setTime` khi đang ở chế độ scrub timeline); làm mượt fade-in/out NLA về `0.0`. |
| **Nghiêm trọng** | **Lệch thời gian Keyframe, Event và Root Motion (giật/nhảy khi đổi tốc độ)** | `events` cứng hóa `clipDur = 5.0`, keyframes lấy mẫu bằng `elapsedSec * speed` (đổi `speed` gây dịch chuyển tức thời), `previewPoseAtTime` tắt loop trong khi `step` bật loop; `rootMotion` bỏ rơi frame vòng lặp và không unwrap `deltaYawDeg`. | Hợp nhất bộ đếm thời gian `clipTime` riêng cho từng entity (tích phân `clipTime += dt * speed` theo `loopIn..loopOut` thật của clip); đồng bộ hoàn toàn Preview và Runtime; tính đúng phần bù wrap-around khi loop và unwrap góc quay `[-180, 180]`. |
| **Nghiêm trọng** | **Cộng dồn góc quay vô hạn ở `LookAtIK` / `FootIK` và lỗi `HandIK`** | `LookAtIK` và `FootIK` dùng toán tử `+=` / `-=` trực tiếp lên góc xoay/vị trí xương (nếu mixer không ghi đè hoặc bị Anim-LOD bỏ qua, xương quay tròn mãi); `HandIK` bỏ qua `handIkWeight` và hướng trục nghỉ; `bonePoseOverrides` chạy sau làm đè hỏng IK. | Lưu tư thế gốc trước IK hoặc áp dụng **chỉ sau** khi đã có base pose mới của frame; đổi thứ tự thực thi chuẩn: `Base/Layers → Pose Overrides → FootIK → HandIK → LookAtIK → Constraints`; tôn trọng trọng số và quaternion thế giới của xương. |
| **Nghiêm trọng** | **Spring Solver tự phản hồi chính mình & khóa kênh góc quay** | `solver.step` đọc rồi ghi đè trực tiếp vào `entity.transform.position` khiến vị trí bị kẹt/lì nếu không có keyframe đè lại; khi sửa **một** tay nắm tangent ở bất kỳ kênh nào, `sampleEntityKeyframes` chuyển **tất cả 9 kênh** sang chế độ bỏ unwrap góc quay ngắn nhất, gây lật `350°`. | Tách rõ `targetPosition` (đầu vào) và `simulatedOffset` (đầu ra phụ); xử lý `hasExplicitTangents` độc lập **theo từng kênh**; luôn áp dụng góc xoay ngắn nhất cho `rotX/rotY/rotZ` kể cả trong Blend Tree 1D/2D và F-Curve. |
| **Cao** | **Không đồng nhất `Step` curve, Ragdoll & Full-Body IK** | `sampleChannelAtTime` kiểm tra `a.curveMode === 'Step'` trong khi nơi khác kiểm tra `b.curveMode`; `FullBodyIK` cứng hóa pole vector đầu gối `[0, 0, 1]`; `Ragdoll` dùng `bindPosition` cục bộ sai hệ và chỉ đẩy lực ở trục X; Blend Tree 2D có thể chia cho `0` (`1/d²`) khi 2 clip trùng tọa độ. | Thống nhất quy tắc `Step` dựa trên keyframe xuất phát `a`; tính pole vector đầu gối theo hướng mặt nhân vật; chuẩn hóa tọa độ local/world và vector xung lực 3D kèm blend hồi phục tư thế cho Active Ragdoll; thêm epsilon an toàn cho Blend Tree 2D và chuẩn hóa pha chu kỳ. |
| **Trung bình** | **Lỗi đồng bộ Timeline UI & đóng băng closure** | Playback scrub cục bộ bỏ qua `steppedInterval`, không dừng khi đổi entity; kéo thả nút trong State Machine giữ closure `states` cũ gây mất cập nhật; object mặc định `states`/`paramDefs` tạo mới mỗi render; điều kiện kích hoạt Event bỏ lỡ mốc `0.0s` và cuối clip không loop. | Gắn reset `scrubPlaying` khi đổi entity, áp dụng `quantizeSteppedTime` cho cả scrub và SVG curve preview; cập nhật State Machine qua functional updater; memoize cấu trúc mặc định; đổi điều kiện kích hoạt Event sang cửa sổ đóng-mở chính xác `[prev, next]` bao gồm `t=0` và `t=end`. |

### 2.3. Nhóm Render Pipeline, Weather Shader, Particle & Serialization

| Mức độ | Lỗi phát hiện | Giải pháp khắc phục triệt để |
| :--- | :--- | :--- |
| **Cao** | **Lỗi Exposure kép & AA chạy trên HDR tuyến tính (`RenderPipeline`)** | Khi tắt HDR nâng cao, `envState.exposure` bị nhân hai lần (cả `toneMappingExposure` lẫn `uExposureGain`). Khi xem chế độ `HDR`, `OutputPass` tắt nhưng `FXAA`/`SMAA` vẫn chạy trên dải màu tuyến tính. Đồng thời `colorGradingPass` nhận ma trận `uProjMat` chưa jitter khi bật TAA. → Chuẩn hóa một nguồn exposure duy nhất, vô hiệu hóa AA khi debug tuyến tính và truyền đúng projection state cho các pass dùng depth. |
| **Cao** | **Chế độ WebGPU bỏ rơi hầu hết hậu kỳ** | Nhánh `WebGPU` trong pipeline chưa truyền LUT, vignette, chromatic aberration, film grain, color grading và volumetric fog. → Bổ sung đầy đủ node TSL tương ứng hoặc hiển thị cảnh báo giới hạn tính năng rõ ràng khi backend là WebGPU. |
| **Trung bình** | **Weather Shader pháp tuyến sai & Particle bị giật ngang** | `injectWeatherSurfaceShader` dùng `mat3(modelMatrix) * objectNormal` (sai khi scale khác nhau) và vũng nước hình sọc `sin(x+z)` lặp giả. `VfxCurveParticleEngine` dùng chỉ số mảng `i` cho nhiễu turbulence nên mỗi khi một hạt phía trước chết và bị `splice`, toàn bộ hạt sau nhảy ngang! → Đổi sang normal world-space đúng + fBm noise mềm mại; gán `seed` ổn định riêng cho từng hạt ngay lúc spawn. |
| **Trung bình** | **Kiểm tra toàn vẹn dữ liệu Scene khi Lưu/Mở & Khởi tạo** | Đảm bảo toàn bộ trường mới (`subGraphs`, `tangents`, `bonePoseOverrides`, `ikChains`, `layers`, `nlaTracks`, `ragdoll`, `alphaClipThreshold`) không bị cắt gọt trong `sanitizeEntityData`, `cloneScene` và nâng cấp migration an toàn khi mở file cũ. |

---

## 3. Danh mục 50 tính năng nâng cấp mới (Đã kiểm tra không trùng lặp)

> Danh sách dưới đây đã được đối chiếu toàn bộ với các gói tính năng hiện có của ORVEX (`studioWave1`, `nextWave`, `nextGen`, `horizon100`, `engineSystems80`, `upgradeRoadmap60`) để bảo đảm **100% là tính năng mới, thiết thực và lấp đúng khoảng trống kỹ thuật của engine**.

### Trụ cột A — Shader Graph & Material Pipeline chuyên sâu (1–10)
1. **[Đợt 2A] Live Animated Per-Node Thumbnails**: Ảnh thu nhỏ trên từng node tự động chuyển động theo thời gian thực (Time, Noise, Wave, Normal, POM) dùng chung 1 offscreen WebGL atlas (không tốn thêm WebGL context).
2. **[Đợt 2A] Master ShaderGraph vs Material Instance Overrides**: Một đồ thị shader dùng chung cho hàng trăm vật thể, mỗi vật chỉ lưu bảng ghi đè tham số (`Float`, `Color`, `Vector`, `Texture`) cực nhẹ.
3. **[Đợt 2A] Shader Preview Pixel Probe**: Di chuột trực tiếp lên preview để đọc tức thì giá trị RGBA, Normal, Roughness, Metalness, Luminance và độ sâu từng điểm ảnh.
4. **[Đợt 2A] Custom GLSL/WGSL Signature Parser (Multi-Output)**: Cho phép định nghĩa nhiều cổng vào/ra tùy chỉnh cho `CustomFunction`, phân tích cú pháp an toàn và báo lỗi từng dòng ngay trên node.
5. **[Đợt 2A] Channel-Wise Wire Swizzle & Auto Coercion Badges**: Tự động chuyển kiểu kèm nhãn rõ ràng trên dây nối (`vec4→vec3`, `vec3→float`, `float→vec3`) và đổi nhanh `.rgb / .xy / .r / .a` ngay tại dây.
6. **[Đợt 2B] Decal & UI/SDF Shader Domains**: Bổ sung hai domain biên dịch mới chuyên cho vết chiếu bề mặt (`DecalProjected`) và giao diện/viền phát sáng sắc nét (`CanvasUI/SDF`).
7. **[Đợt 2B] Compile-Time Static Switch (`#ifdef`) Permutations**: Node bật/tắt nhánh code ở thời điểm biên dịch (không tốn lệnh `if` trên GPU), giúp tách cấu hình Low/Med/High dễ dàng.
8. **[Đợt 2B] Procedural Seamless PBR Map Bakery (PNG/WebP)**: Kết xuất trực tiếp nhánh node bất kỳ thành bộ texture không viền nối (`Albedo`, `Normal`, `Roughness`, `Height`) độ phân giải `1K–2K`.
9. **[Đợt 2A] Reroute Dots & Named Portal Bus (Dây nối không dây)**: Gom nhóm và đặt tên biến nối xuyên đồ thị (`Register`/`Get`), giúp sơ đồ 40+ node luôn sạch đẹp, dễ bảo trì.
10. **[Đợt 3] Grab-Screen Refraction & Soft Depth-Fade Node**: Node lấy mẫu nền màn hình và khoảng cách độ sâu camera để tạo kính khúc xạ thật, sóng năng lượng, khiên lực và mép nước mềm mượt.

### Trụ cột B — Animation, Rigging & Motion Authoring chuyên sâu (11–20)
11. **[Đợt 2A] In-Viewport Skeleton Bone Gizmo Picker & Direct FK**: Hiển thị khung xương hình chóp nối cha–con ngay trên Viewport 3D, click chọn từng xương và xoay bằng gizmo để đặt keyframe trực tiếp.
12. **[Đợt 2A] 3D Onion Skinning (Ghost Frames)**: Hiển thị bóng mờ bán trong suốt màu xanh (frame trước) và cam (frame sau) giúp cân chỉnh nhịp chuyển động, độ văng và silhouette cực chuẩn.
13. **[Đợt 2A] Mirror Pose & Flip Left↔Right Keyframes**: Tự động sao chép đối xứng tư thế và toàn bộ keyframe giữa nhánh xương Trái/Phải chỉ bằng 1 thao tác.
14. **[Đợt 2B] Animation Sync Markers & Foot-Phase Warping**: Đánh dấu điểm đặt/nhấc chân (`L_Plant`, `R_Lift`...) để đồng bộ pha tự động khi trộn Walk↔Run↔Strafe, triệt tiêu hiện tượng trượt chân.
15. **[Đợt 2B] Keyframeable Space Switching Constraint**: Đổi hệ quy chiếu gắn cha theo thời gian (vd: vũ khí từ `Hips` → `RightHand` → `World`) mượt mà không nhảy vị trí world-space.
16. **[Đợt 2A] Dope Sheet Box Select, Ripple Edit & Time Stretch**: Chọn hàng loạt keyframe bằng khung kéo chuột, kéo dãn/nén thời lượng theo tỉ lệ và dịch dây chuyền các key phía sau.
17. **[Đợt 2B] Two-Way IK/FK Seamless Snap & Keyframe Baker**: Chuyển đổi hai chiều giữa chế độ điều khiển IK và FK ngay tại frame hiện tại kèm nướng keyframe mà không đổi dáng nhân vật.
18. **[Đợt 2A] Quaternion Slerp / Unwrapped Euler Graph Mode**: Tùy chọn xem và chỉnh đường cong xoay bằng Quaternion (triệt tiêu Gimbal Lock) hoặc Euler mở góc liên tục không gãy `±180°`.
19. **[Đợt 2B] Physics Jiggle Chain & Collision Capsule Editor**: Thiết lập chuỗi xương phụ (tóc, áo choàng, dây đai) kèm các viên nang va chạm gắn trên vai/đầu/đùi trực quan trong scene để chống xuyên mô hình.
20. **[Đợt 2A] Animation Layer Solo/Mute & Influence Envelope Curve**: Mute/Solo từng layer animation và vẽ đường cong trọng số theo thời gian phát thay vì chỉ một con số cố định.

### Trụ cột C — Viewport, Editing & Level Design Precision (21–30)
21. **[Đợt 2B] Spline Scatter Conform-to-Terrain**: Rải tự động vật thể (hàng rào, đèn đường, đá, bụi cây) dọc đường cong Spline với khoảng cách ngẫu nhiên, xoay theo tiếp tuyến và nghiêng bám độ dốc địa hình.
22. **[Đợt 3] Orthographic Blueprint Underlay & Scale Calibrator**: Ghim ảnh bản vẽ 2D (top/front/side) vào nền góc nhìn trực giao với thanh độ mờ và thước chuẩn hóa tỷ lệ mét thực tế.
23. **[Đợt 2B] Interactive Decal Projection Cage Gizmo**: Hiển thị hộp khung dây chiều chiếu của Decal trong Viewport để kéo xoay hướng, chỉnh độ sâu falloff và góc cắt bề mặt trực quan.
24. **[Đợt 3] Shadow & UV Texel Density Checker Overlay**: Lớp phủ bàn cờ kiểm tra độ căng/giãn UV và mật độ bóng trên từng mesh, chỉ ngay khu vực lệch tỷ lệ hoặc lãng phí bộ nhớ.
25. **[Đợt 2A] Quick Isolate-by-Component Lens**: Bộ lọc 1 click làm mờ cảnh xung quanh và chỉ làm nổi các entity chứa `Light`, `Collider`, `Trigger`, `Animator` hoặc `NavObstacle` mà không ảnh hưởng trạng thái Play.
26. **[Đợt 2B] Batch Prefab Replacer & Randomize Transform Brush**: Thay thế hàng loạt object đã chọn bằng một Prefab khác giữ nguyên transform kèm bảng ngẫu nhiên xoay Y, tỷ lệ ±% và độ lệch nhẹ.
27. **[Đợt 2A] Adaptive Camera Near/Far Auto-Clipper**: Tự động điều chỉnh mặt phẳng `near`/`far` của camera editor theo khoảng cách zoom để giảm tối đa z-fighting ở xa và lỗi cắt lưới khi zoom sát.
28. **[Đợt 2B] Smart World-Space Measurement Badges**: Khi kéo vật thể di chuyển, tự hiện nhãn khoảng cách mét tới mặt sàn và vật thể lân cận gần nhất theo kiểu CAD/Figma.
29. **[Đợt 3] Floating Picture-in-Picture (PiP) Camera Monitor**: Cửa sổ xem trực tiếp nhỏ (kéo góc chỉnh kích thước) từ camera cắt cảnh/camera phụ ngay khi đang thao tác bằng camera editor.
30. **[Đợt 2A] Wireframe-on-Shaded & Studio Turntable Toggle**: Bật nhanh đường lưới mảnh đè lên bề mặt đổ bóng thật kết hợp xoay bàn xoay tự động để soi hình khối sản phẩm.

### Trụ cột D — Physics, Audio, AI & Gameplay Simulation nâng cao (31–40)
31. **[Đợt 2B] Interactive Ragdoll Joint Limit & Impulse Cannon**: Kéo mũi tên lực trong Viewport ở Play Mode để bắn xung lực thử nghiệm va chạm, giới hạn góc khớp và phản ứng active ragdoll ngay tại chỗ.
32. **[Đợt 3] Cloth & Soft-Body Pin Weight Brush**: Cọ sơn trực tiếp trọng số ghim/độ cứng lên đỉnh lưới vải/cờ ngay trong Viewport thay vì nhập danh sách chỉ số thủ công.
33. **[Đợt 2B] 3D Spatial Audio Cone & Rolloff Gizmo**: Vẽ hình nón hướng phát và vòng suy giảm min/max của nguồn âm trong Viewport kèm nút nghe thử từ vị trí camera hiện tại.
34. **[Đợt 3] Off-Mesh Link Jump & Ladder Arc Editor**: Tạo cặp điểm kết nối địa hình (nhảy vực, leo thang, vượt rào) trên NavMesh kèm đường cong quỹ đạo và phân quyền theo loại agent.
35. **[Đợt 3] Phoneme Lip-Sync Timeline & Emotion Blendshape Mapper**: Bảng ánh xạ âm vị (`A/E/I/O/U/M/F`) và trạng thái cảm xúc sang morph target khuôn mặt, chỉnh từng mốc trực tiếp trên timeline.
36. **[Đợt 3] Play-Mode Physics Frame Rewind Ring Buffer**: Bộ đệm vòng lưu 300 tick gần nhất cho phép tạm dừng Play và kéo tua ngược lại vài giây trước để bắt tận gốc lỗi xuyên tường/va chạm.
37. **[Đợt 2B] Live AI Vision Cone & Hearing Radius Overlay**: Hiển thị nón tầm nhìn thực (có raycast bị chắn tường) và bán kính nghe của NPC trong Play Mode với màu đổi theo trạng thái cảnh giác.
38. **[Đợt 2B] Surface Material Interaction Matrix**: Bảng quy tắc giữa loại bề mặt (`Wood`, `Stone`, `Metal`, `Grass`, `Water`, `Glass`) tự gán tiếng bước chân, vết đạn decal, bụi/tia lửa và độ ma sát.
39. **[Đợt 3] Velocity-Mapped Procedural Impact Audio Synth**: Bộ tổng hợp âm thanh va chạm động bằng Web Audio theo vận tốc và khối lượng thực, đa dạng tiếng kêu mà không cần tải thêm hàng trăm tệp âm thanh.
40. **[Đợt 3] Deterministic Scenario Snapshot & Seed Replay**: Đóng băng toàn bộ trạng thái vật lý + seed ngẫu nhiên tại bất kỳ khung hình nào để tái lập chính xác cùng một lỗi hoặc test cân bằng.

### Trụ cột E — Chất lượng, Hiệu năng, Pipeline & Công cụ Nhóm (41–50)
41. **[Đợt 1/2A] Automated Multi-Backend Shader Compile Matrix Gate**: Bộ kiểm thử tự động biên dịch toàn bộ node, preset và domain qua GLSL, WGSL, TSL và WebGL validator thật để chặn vĩnh viễn lỗi shader.
42. **[Đợt 1/2A] Animation Invariant & Rig Sanity Linter**: Tự động quét clip phát hiện góc quay nhảy `>180°/frame`, giá trị `NaN`, trượt chân khi `Plant`, lệch mốc event/duration hoặc cộng dồn góc IK.
43. **[Đợt 2A] Progressive Shader Compilation Warmup**: Biên dịch sẵn biến thể shader khi nạp scene (chia nhỏ theo idle frame), triệt tiêu hiện tượng khựng frame đầu khi vật thể/hiệu ứng mới xuất hiện.
44. **[Đợt 2B] Interactive Asset Dependency Graph**: Sơ đồ quan hệ trực quan `Texture → Material → ShaderGraph → Prefab → Scene`, phát hiện vòng lặp và bảo vệ asset khỏi bị xóa nhầm.
45. **[Đợt 3] Live Texture Residency & Mipmap Level Visualizer**: Chế độ tô màu trong Viewport theo cấp mipmap thực tế đang tải để phát hiện ngay texture quá khổ/xa không dùng mipmap.
46. **[Đợt 2B] Light & Shadow Cost Over-Lit Heatmap**: Quét cảnh hiển thị vùng chồng lấn quá nhiều đèn và đề xuất 1-click tắt bóng đổ hoặc hạ phạm vi cho đèn phụ ít ảnh hưởng.
47. **[Đợt 3] Collaborative Entity Lock & Ownership Badges**: Đánh dấu khóa tạm entity/nhánh hierarchy khi làm việc nhiều người để tránh ghi đè xung đột dữ liệu.
48. **[Đợt 2A] Component Clipboard & Selective Property Paste**: Sao chép một component và dán **có chọn lọc** (chỉ Transform, chỉ PBR color/roughness, hoặc chỉ thông số Physics) sang nhiều vật thể cùng lúc.
49. **[Đợt 2A] Contextual Command Palette (`Ctrl+K`) with Recent Actions**: Nâng cấp bảng lệnh nhanh tìm kiếm mờ cho mọi thao tác Shader, Animation, Transform, Audit có ghi nhớ thao tác gần nhất và phím tắt đi kèm.
50. **[Đợt 3] Export Pre-Flight Budget Gate & One-Click Fixes**: Bảng chấm điểm sẵn sàng xuất bản kiểm tra số tam giác, draw call, texture oversized, lỗi shader, keyframe thừa kèm nút tự sửa nhanh.

---

## 4. Trải nghiệm người dùng & Thiết kế giao diện

- **Giữ nguyên ngôn ngữ thiết kế tối chuẩn Studio của ORVEX**: nền tối sâu tương phản cao (`zinc/slate`), nhấn xanh lam cho chọn lựa/khớp nối và màu hổ phách cho cảnh báo/timeline playhead; giữ font `monospace tabular-nums` cho mọi tọa độ, frame, chi phí shader.
- **Không che khuất Viewport 3D**: Mọi công cụ mới trong Viewport (Onion Skinning, Skeleton Gizmo, Measurement Badges, PiP Monitor, Lens Filter) đều hoạt động dưới dạng lớp phủ gọn nhẹ tắt/bật 1 click từ thanh dock dưới hoặc phím tắt.
- **Phản hồi đồ thị tức thời, không giật**: Kéo node/dây mượt mà 60fps bằng cách tách hoàn toàn *trạng thái bố cục (x/y)* khỏi *chữ ký biên dịch GPU (semantic hash)*. Hiển thị rõ trạng thái lỗi ngay trên node bị sai kèm biểu tượng cảnh báo màu đỏ và thông điệp ngắn gọn tiếng Việt/Anh dễ hiểu.

---

## 5. Quyết định kỹ thuật & Đánh đổi

| Quyết định | Lý do lựa chọn | Đánh đổi cần lưu ý |
| :--- | :--- | :--- |
| **Tách semantic hash khỏi JSON toàn đồ thị** | Triệt tiêu hoàn toàn việc biên dịch lại GPU mỗi lần kéo node, giữ editor cực mượt và ngăn rò rỉ WebGL program cache. | Cần chuẩn hóa kỹ danh sách trường ảnh hưởng shader để không vô tình bỏ sót khi thêm node mới. |
| **Chuyển `AnimationMixer` sang `update(dt)` + pose snapshot** | Sửa tận gốc lỗi `crossFadeTo`, `Additive Layer`, `LookAtIK`/`FootIK` tích lũy góc quay vô hạn. | Cần tách riêng nhánh scrub thời gian (edit mode) khỏi nhánh tích phân thời gian thực (play mode). |
| **Thay thế regex `CustomFunction` bằng tokenizer 1 lượt** | Loại bỏ lỗi thay thế dây chuyền (`a` mở rộng ra chứa `b` rồi bị thay `b`) và hỗ trợ nhiều ngõ ra an toàn. | Tốn thêm một hàm phân tích nhỏ (~100 dòng) nhưng dễ mở rộng cho WGSL/TSL. |
| **Dùng chung 1 Offscreen Atlas cho Animated Node Thumbnails** | Đạt hiệu ứng thumbnail động chuyên nghiệp mà **không** vi phạm giới hạn 8–16 WebGL context của trình duyệt. | Kích thước thumbnail nên giới hạn `64×64` hoặc `96×96` để nhẹ GPU trên máy cấu hình thấp/Software WebGL. |
| **Phân đợt rõ ràng (Fix → Đợt 2A → 2B → 3)** | Giảm rủi ro hồi quy, người dùng nhận được ngay bản ổn định ở Đợt 1 trước khi xếp chồng tính năng lớn. | Tổng phạm vi 50 tính năng nên được hoàn thành qua nhiều chu kỳ ngắn để bảo đảm chất lượng từng mô-đun. |

---

## 6. Kiến trúc kỹ thuật & Chiến lược kiểm thử

### 6.1. Luồng biên dịch & Preview Shader Graph sau khi sửa

```text
  ┌─────────────────────────┐
  │   ShaderGraphDocument   │  (tọa độ x/y, node, edges, subGraphs, domain)
  └────────────┬────────────┘
               │
               ▼
  ┌─────────────────────────┐     Tách bố cục (x/y) khỏi Semantic Graph
  │ Semantic Normalizer &   │───► kiểm tra vòng lặp + đệ quy SubGraph
  │ Tokenizer (1-pass)      │     + đọc cổng Normal / AlphaClip / Displacement
  └────────────┬────────────┘
               │
       ┌───────┴───────┬────────────────┐
       ▼               ▼                ▼
  ┌─────────┐     ┌─────────┐     ┌──────────┐
  │  GLSL   │     │  WGSL   │     │   TSL    │  (đồng bộ Voronoi 3×3, vec3<f32>,
  │ Backend │     │ Backend │     │ Backend  │   Normal TS, sRGB→Linear chuẩn)
  └────┬────┘     └────┬────┘     └────┬─────┘
       │               │               │
       ▼               ▼               ▼
  ┌──────────────────────────────────────────┐
  │    Semantic Hash Cache (0 recompile      │
  │    khi chỉ kéo node / đổi tên hiển thị)  │
  └────────────┬─────────────────────────────┘
               │
        ┌──────┴──────┐
        ▼             ▼
  ┌───────────┐  ┌──────────────┐
  │  Preview  │  │ Viewport 3D  │  (dùng chung hàm tiêm onBeforeCompile,
  │  (Surface │  │  SceneNodes  │   cùng alphaClipThreshold & tDiffuse
  │  / PP)    │  │              │   cho PostProcess)
  └───────────┘  └──────────────┘
```

### 6.2. Luồng đánh giá Animation, IK & Physics sau khi sửa

```text
  ┌──────────────────────────────┐
  │  Single Clock Integrator     │  Play: clipTime += dt * speed (mod loop span)
  │  (Đồng bộ Edit Scrub & Play) │  Scrub: effectiveTime = quantizeStepped(scrub)
  └──────────────┬───────────────┘
                 │
                 ▼
  ┌──────────────────────────────┐
  │  Base Layer & Action Blend   │  mixer.update(dt) 1 lần/frame (KHÔNG setTime lặp)
  │  + BlendTree 1D/2D (Slerp)   │  + Unwrap góc ngắn nhất theo TỪNG kênh riêng lẻ
  └──────────────┬───────────────┘
                 │
                 ▼
  ┌──────────────────────────────┐
  │  Additive / Override Layers  │  Additive thật: qBase * slerp(I, qRef⁻¹·qL, w)
  │  & Avatar Bone Masking       │  Fade NLA mượt về 0.0 tại biên strip
  └──────────────┬───────────────┘
                 │
                 ▼
  ┌──────────────────────────────┐
  │  Procedural Rig Stack        │  Pose Overrides ─► Foot IK ─► Hand IK (w)
  │  (Không cộng dồn += vô hạn)  │  ─► LookAt IK ─► Spring/Jiggle (target≠state)
  └──────────────┬───────────────┘
                 │
                 ▼
  ┌──────────────────────────────┐
  │  Event Dispatcher &          │  Cửa sổ [prev, next] chuẩn (gồm 0.0 & end),
  │  Root Motion (Unwrapped Yaw) │  tính bù chính xác khi wrap loop
  └──────────────────────────────┘
```

### 6.3. Lộ trình triển khai đề xuất

```text
  Đợt 1 (Ưu tiên cao nhất — Ổn định nền tảng)
  ├── Sửa toàn bộ lỗi nghiêm trọng & cao ở Shader Graph (PP, Normal, Cache, SubGraph, POM, WGSL/TSL)
  ├── Sửa toàn bộ lỗi nghiêm trọng & cao ở Animation (Additive, Mixer, Time Desync, IK, Tangents, Spring)
  ├── Sửa lỗi RenderPipeline (Exposure kép, HDR AA, WebGPU gap), Weather Normal & Particle Seed
  └── Bổ sung 2 cổng kiểm thử tự động (#41 Shader Matrix Gate & #42 Animation Invariant Linter)

  Đợt 2A (Nâng cấp trải nghiệm lõi hàng ngày)
  └── Features: 1, 2, 3, 4, 5, 9, 11, 12, 13, 16, 18, 20, 25, 27, 30, 43, 48, 49

  Đợt 2B (Mở rộng sản xuất & thiết kế màn chơi)
  └── Features: 6, 7, 8, 14, 15, 17, 19, 21, 23, 26, 28, 31, 33, 37, 38, 44, 46

  Đợt 3 (Công cụ chuyên sâu & xuất bản chuyên nghiệp)
  └── Features: 10, 22, 24, 29, 32, 34, 35, 36, 39, 40, 45, 47, 50
```

### 6.4. Chiến lược kiểm thử & xác minh bắt buộc
- **Kiểm tra tĩnh & Unit Test**: Sau mỗi đợt, chạy biên dịch TypeScript (`tsc --noEmit`) và mở rộng bộ test đơn vị hiện có từ `191` test lên bao phủ:
  - Shader Graph: chữ ký `orvexPostProcess`, nối cổng `normal`, `alphaClipThreshold` tùy chỉnh, `CustomFunction` có biến trùng tên, đệ quy `SubGraph`, cú pháp WGSL (`vec3<f32>`, Voronoi 3×3) và TSL `normalize`.
  - Animation: phép nhân delta `Additive` chuẩn, tích hợp `clipTime` khi thay đổi `speed`, góc quay ngắn nhất khi chỉ 1 kênh có tangent `Bezier`, không tích lũy góc quay ở `LookAtIK`/`FootIK` sau `120` tick liên tiếp không có mixer, và Spring Solver hội tụ đúng về target.
  - Render/VFX: kiểm tra không còn hiện tượng nhảy hạt khi xóa phần tử đầu danh sách và exposure không bị nhân đôi khi tắt HDR.
- **Kiểm tra WebGL runtime trực tiếp**: Xác minh thủ công và bằng script test không còn lỗi shader compile warning/error trên Console khi chuyển đổi qua lại tất cả preset (`Standard`, `Water`, `Magma`, `Glass`, `Foliage`, `PostProcess`) và khi mở nhiều Animation Layer / IK cùng lúc trong Play Mode.
