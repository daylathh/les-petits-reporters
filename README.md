# Les Petits Reporters — Studio d'Interview Vocal (Backend Bảo mật + Frontend Học sinh)

Ứng dụng web đóng vai phỏng vấn bằng giọng nói **tiếng Pháp** dành cho trẻ em 8–10 tuổi, sử dụng **Gemini Live API** qua **Backend Proxy bảo mật**.

## Kiến trúc bảo mật (Học sinh vs Giáo viên)
- **Trang Học sinh (`/`):** 100% chỉ dành cho trẻ sử dụng trên iPad. **Không có nút Cài đặt, không có API Key, không lộ kịch bản/Guide** trong mã nguồn trình duyệt.
- **Cổng Giáo viên (`/admin`):** Trang quản trị tách biệt hoàn toàn, yêu cầu mật khẩu (`ADMIN_PASSWORD`, mặc định `admin1234`). Giáo viên chỉ cần chỉnh sửa 1 lần ở `/admin` là **tất cả các iPad tự động cập nhật ngay**.
- **Backend Proxy (`server.js`):** Giữ `GEMINI_API_KEY` hoàn toàn trên server, tự bơm kịch bản/Guide khi kết nối Gemini Live WebSocket và tự lưu nhật ký phỏng vấn riêng cho từng nhóm.

## Cách chạy nhanh tại máy (Local)
```bash
npm install
cp .env.example .env
# Mở file .env và dán GEMINI_API_KEY của bạn vào (lấy miễn phí tại https://aistudio.google.com/apikey)
npm start
```
- Trang Học sinh: `http://localhost:3000/`
- Trang Quản trị Giáo viên: `http://localhost:3000/admin` (mật khẩu mặc định: `admin1234`)

## Cách đưa lên mạng MIỄN PHÍ cho 3 iPad (Render.com — hỗ trợ HTTPS + WebSocket)
*(iPad Safari bắt buộc HTTPS để bật Micro).*
1. Đẩy thư mục `les-petits-reporters` lên một repository GitHub (hoặc GitLab) của bạn.
2. Vào **[render.com](https://render.com)** → **New +** → **Web Service** → chọn repo vừa tạo (gói **Free**).
3. Trong mục **Environment Variables**, thêm 2 biến:
   - `GEMINI_API_KEY` = *(API Key miễn phí lấy từ [aistudio.google.com/apikey](https://aistudio.google.com/apikey))*
   - `ADMIN_PASSWORD` = *(mật khẩu giáo viên của bạn, ví dụ `rep2026`)*
4. Bấm **Create Web Service** → nhận link `https://les-petits-reporters.onrender.com`.
5. Mở link khóa riêng trên từng iPad (lấy sẵn ở `/admin` → tab **3. Link khóa iPad & Nhật ký**):
   - iPad Nhóm 1: `https://.../ ?team=equipe-1&lock=1`
   - iPad Nhóm 2: `https://.../ ?team=equipe-2&lock=1`
   - iPad Nhóm 3: `https://.../ ?team=equipe-3&lock=1`
6. Trên Safari iPad, bấm **Chia sẻ → Thêm vào Màn hình chính** để học sinh dùng toàn màn hình.
