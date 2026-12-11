# Dùng Playground với playable PixiJS

Mở Studio tại `http://127.0.0.1:8011`. Để chạy lại server từ thư mục dự án, dùng `python playable-studio/server.py`.

**Khai báo trong code.** Với project Vite mới, chép thư mục `pixi-scene/playground-sdk` vào project và đăng ký `playgroundFields()` trong `plugins` của Vite như file `pixi-scene/vite.config.mjs`. Sau đó khai báo ngay chỗ game dùng giá trị:

```js
import { playgroundField } from './playground-sdk/field.js';
const lives = playgroundField('lives', 3, {label: 'Số mạng', min: 1, max: 9, step: 1});
```

Plugin quét các module JS đã import khi build. Key, giá trị mặc định và options phải là literal. Kiểu number, boolean và text được suy ra từ mặc định. Dùng option type cho select, color hoặc image. Mỗi key chỉ khai báo một lần. Plugin nhúng schema vào HTML đầu ra trước bước đóng gói standalone. Upload HTML đó để thấy các field của riêng project. Sand Bucket khai báo ở `pixi-scene/settings.js`.

**Kiểm tra endcard.** Xuất bản network rồi chọn **Xem thử** trong lịch sử. Khi chơi đến cuối, Studio ghi riêng sự kiện kết thúc, callback SDK gameEnd() của Mintegral và CTA sau kết thúc. Các chỉ báo phản ánh lượt chơi với SDK mô phỏng. Unity Ads và AppLovin nhận App Store, Google Play hoặc cả hai URL; nếu chỉ có một URL, mọi thiết bị dùng URL đó.

**Playable khác.** Build thành HTML UTF-8 độc lập, nhúng JS, ảnh và âm thanh vào file. Nhập HTML hoặc ZIP chứa một HTML standalone. Với thư mục dist của Sand Bucket đã nén, Studio chọn `sand-bucket.html`. Một ZIP còn phụ thuộc các file JS, ảnh hoặc âm thanh bên ngoài cần được bundle thành standalone trước khi nhập.

Nếu dùng bundler khác, có thể nhúng schema tương thích vào HTML để Studio sinh điều khiển. Các kiểu hỗ trợ gồm `number`, `boolean`, `text`, `select`, `color` và `image`. Giá trị ảnh là data URL PNG, JPEG hoặc WebP. Ví dụ:

```html
<script type="application/json" id="playground-fields">
{"fields":[
  {"key":"duration","label":"Thời gian","type":"number","default":60,"min":5,"max":300,"step":1},
  {"key":"theme","label":"Theme","type":"select","options":["day","night"],"default":"day"}
]}
</script>
```

Game đọc `window.playgroundValues?.duration ?? 60` và `window.playgroundValues?.theme ?? 'day'` khi khởi tạo. Preset lưu trong trình duyệt theo từng nguồn. Giá trị đã chọn được nhúng vào file xuất.

Gắn `data-playable-cta` lên nút HTML để Studio nối CTA. Với nút vẽ trên canvas, gọi `window.playableInstall?.()` từ thao tác nhấn thực tế. Để dùng đầy đủ lifecycle của Unity Ads và Mintegral, game cần dừng/chạy theo `window.playableActive` và sự kiện `playable-view`, đặt `window.playableEngaged=true` sau tương tác game, phát `playable-ready` sau khi sẵn sàng và `playable-end` khi kết thúc. Sand Bucket đã tích hợp các hook này.

Preset màn hình thay đổi kích thước viewport CSS của iframe. **Xoay** hoán đổi chiều rộng và chiều cao ngay trong ván đang chơi. Kích thước này không mô phỏng GPU, hệ điều hành hoặc hiệu năng của điện thoại thật.
