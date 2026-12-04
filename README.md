# ORVEX

**ORVEX là một dự án phần mềm tạo game 3D.** Dự án hướng đến việc cung cấp một môi trường để tạo, chỉnh sửa và chạy thử nội dung game 3D.

> **Lưu ý:** ORVEX được tạo ra hoàn toàn bằng AI. Đây là phiên bản đầu tiên và vẫn đang ở giai đoạn rất sớm, vì vậy dự án còn nhiều thiếu sót, tính năng có thể chưa hoàn thiện và có thể phát sinh lỗi. Hãy xem đây là một dự án thử nghiệm, không phải phần mềm ổn định dành cho sản phẩm thực tế.

## Chạy dự án trên máy của bạn

### Yêu cầu

- Node.js và npm
- Gemini API key để sử dụng các chức năng cần Gemini

### Cài đặt

```bash
git clone https://github.com/huuuyuj/ORVEX.git
cd ORVEX
npm install
```

Tạo file `.env.local` ở thư mục gốc và thêm API key:

```env
GEMINI_API_KEY=your_gemini_api_key
```

Sau đó khởi chạy ứng dụng:

```bash
npm run dev
```

## Các lệnh có sẵn

```bash
npm run dev      # Chạy ứng dụng ở chế độ phát triển
npm run build    # Tạo bản build
npm run preview  # Xem thử bản build
npm run lint     # Kiểm tra TypeScript
npm test         # Chạy test
```

## Tình trạng dự án

ORVEX hiện là phiên bản đầu tiên. Chức năng, trải nghiệm sử dụng, độ ổn định và tài liệu vẫn có thể thay đổi. Nếu gặp lỗi hoặc điều gì chưa hoạt động như mong đợi, đó có thể là một phần của quá trình phát triển ban đầu.

## Giấy phép

Xem thông tin tại [LICENSE](LICENSE).
