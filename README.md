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
