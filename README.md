# BuildPAPixi
Web Playground cho playable PixiJS. Studio đọc các field do game khai báo, preview nhiều kích thước màn hình và xuất artifact theo network.

## Chạy local
Cần Node.js 22.12+ và Python 3.10+. Từ thư mục gốc của repo:

```sh
npm --prefix pixi-scene ci
npm --prefix pixi-scene run build
python playable-studio/server.py
```

Mở http://127.0.0.1:8011 trong trình duyệt. Studio ghi artifact mới vào `playable-studio/builds/` và lưu playable nhập vào `playable-studio/uploads/`.

Xem [hướng dẫn Playground](playable-studio/PLAYGROUND.md) để khai báo field, nối CTA và kiểm tra endcard.

## Creative Library

Trang chủ quản lý **App → Concept → Build → Creative**. Tạo app và thêm một hoặc hai URL store. Chọn **Add Build** để chọn concept đích và chụp bản workspace hoặc nhập playable standalone. Mỗi build có một creative mặc định.

Mở creative để sửa Game Settings rồi bấm **Save Creative**. Dùng menu **⋮** để Duplicate, Move hoặc Delete. Trang **Download** chuẩn bị file từ settings đã lưu và URL hiện tại của app. Mỗi network có dung lượng, preview và link tải riêng. Chọn nhiều network để tải một ZIP chứa các artifact.

Thư viện local lưu tại `playable-studio/library-data.json`; hãy sao lưu cùng `uploads/` và `builds/` để giữ cả source snapshot và file xuất. Trang Playground độc lập vẫn có ở `/editor`.
