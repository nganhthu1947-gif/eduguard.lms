# EduGuard LMS — Bản Full-Stack (Nhiều người đăng nhập & Lưu dữ liệu lâu dài)

Phiên bản này gồm **máy chủ Node.js + Express + cơ sở dữ liệu lưu trên ổ đĩa (`data/db.json` & `uploads/`)**, giúp giáo viên và học sinh ở **nhiều máy tính / điện thoại khác nhau** có thể đăng nhập bằng tài khoản riêng và dùng lâu dài.

## Cách 1: Chạy trực tiếp trên máy tính của bạn
1. Cài đặt **Node.js** (https://nodejs.org) nếu máy chưa có.
2. Giải nén thư mục này, mở Terminal / Command Prompt tại thư mục dự án và chạy:
   ```bash
   npm install
   npm start
   ```
3. Mở trình duyệt truy cập `http://localhost:3000`.

## Cách 2: Đưa lên mạng miễn phí để học sinh ở nhà đăng nhập
1. Đưa thư mục này lên GitHub (hoặc tải thẳng lên **Render.com** / **Railway.app**).
2. Chọn loại dịch vụ **Web Service (Node.js)**:
   - Build Command: `npm install`
   - Start Command: `npm start`
3. Sau khi triển khai xong, bạn gửi đường link trang web cho học sinh; các em chỉ cần nhập đúng tài khoản & mật khẩu bạn cấp là vào làm bài ngay.
