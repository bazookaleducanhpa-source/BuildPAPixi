# Kế hoạch triển khai Playable Studio bằng Docker

**Mục tiêu:** Đưa Studio trong repo `bazookaleducanhpa-source/BuildPAPixi` lên một địa chỉ chung. Team có thể chọn app/concept từ VS Code hoặc Go Live, upload creative, sửa Playground và tải bản theo network. Thư viện và file build phải còn sau khi thay container.

**Trạng thái:** Repo đã có Dockerfile và Compose. Chưa xác nhận image chạy thành công trên Docker, chưa triển khai production. Đây là kế hoạch thực hiện và nghiệm thu.

## 1. Chọn nơi chạy và hiểu yêu cầu bật máy

| Phương án | Khi bạn tắt máy cá nhân | Phù hợp khi |
|---|---|---|
| Docker Desktop trên chính máy Windows của bạn | Studio ngừng phục vụ khi máy tắt, sleep, hibernate hoặc Docker dừng. Dữ liệu vẫn nằm trên volume nếu ổ đĩa và volume còn nguyên. | Một người phát triển hoặc thử nghiệm trong giờ làm. |
| Docker trên máy chủ nội bộ luôn bật | Team vẫn truy cập được khi laptop của bạn tắt. Máy chủ và kết nối LAN/VPN phải hoạt động. | Team có hạ tầng nội bộ và chỉ cần truy cập qua mạng công ty. |
| Docker trên VPS Linux có ổ đĩa bền vững | Web tiếp tục chạy trên VPS. Bạn chỉ cần bật máy cá nhân lúc code, build từ VS Code hoặc sử dụng web. | Team cần dùng từ nhiều nơi hoặc cần dịch vụ hoạt động cả ngày. |

**Đề xuất:** Dùng Windows thử trước, dùng VPS hoặc server công ty cho bản chính. Nếu chỉ dùng cá nhân vài giờ mỗi ngày thì có thể bật Docker lúc cần. Nếu yêu cầu truy cập 24/24, máy **đang host Studio** phải hoạt động 24/24. Tắt màn hình Windows vẫn được miễn là máy không sleep. Chính sách tự khởi động lại container chỉ có tác dụng khi Docker Engine đang chạy.

Khâu build bằng extension vẫn chạy trên máy lập trình viên khi họ bấm Build. Khâu xuất ZIP theo network trên trang Download chạy trên máy host Studio. Deploy Studio chưa tự kết nối Reporting API hoặc cấp quyền đọc số liệu UA.

## 2. Chuẩn bị code và dữ liệu

- Chốt máy đích, người vận hành, URL nội bộ hoặc tên miền, người được phép xem/sửa, vị trí lưu backup và thời điểm tạm dừng ghi dữ liệu.
- Backend hiện dùng một tiến trình và file JSON. Chạy **một instance** ghi vào thư viện. Tách mã nguồn trong image khỏi volume gắn tại `/data`.
- Kiểm kê ba mục sau ở **đúng Studio đang chạy** trước khi chuyển. Không lấy nhầm bản sao ở repo game khác.

| Dữ liệu local trong playable-studio | Đích trong container | Cách đối chiếu |
|---|---|---|
| library-data.json | /data/library-data.json | Số app, concept, version, creative và liên kết giữa chúng |
| uploads/ | /data/uploads/ | ID nguồn đã lưu có HTML và metadata, mở được creative cũ |
| builds/ | /data/builds/ | ID bản xuất có artifact tương ứng, link Download cũ tải được |

- Rà soát các URL cố định trong Publisher, Go Live và trang preview. Cho phép cấu hình URL Studio đích. Kiểm tra backend chấp nhận đúng Origin và Host của tên miền triển khai.
- Tạo bản sao nhất quán của cả ba mục trong cùng khoảng tạm dừng upload/save/export. Giữ một bản ngoài máy đích. Ghi số lượng bản ghi, tổng dung lượng và checksum của bản backup để đối chiếu.
- Kiểm tra diff trước khi push. Chỉ đưa mã nguồn, tài nguyên cần để build, Compose và hướng dẫn vào Git. Kiểm tra cả Git index lẫn Docker build context để tránh đưa dữ liệu thư viện, ZIP và bí mật vào image hoặc repo.

## 3. Chạy thử trên Windows

Điều kiện: Docker Desktop đang chạy Linux containers, có lệnh `docker compose`, có dung lượng cho image, volume và bản sao. Dùng cổng 8012 để Studio cũ ở 8011 vẫn hoạt động. Chạy trong PowerShell tại repo BuildPAPixi.

```powershell
cd E:\DucAnh_PA\BuildPAPixi
docker version
docker compose version
$env:STUDIO_PORT = '8012'
docker compose -p studio-test config
docker compose -p studio-test build
```

Dùng một thư mục backup có đủ ba mục ở bước 2. Đổi đường dẫn ví dụ dưới đây thành đường dẫn backup thật. Lệnh copy dành cho volume thử **đang trống**. Nếu đã có dữ liệu, kiểm tra volume trước khi làm tiếp.

```powershell
$studioBackup = 'E:\Backups\studio-before-deploy'
docker compose -p studio-test run --rm -v "${studioBackup}:/seed:ro" studio sh -ec 'test -z "$(ls -A /data)" && cp -R /seed/library-data.json /seed/uploads /seed/builds /data/'
docker compose -p studio-test up -d
docker compose -p studio-test ps
docker compose -p studio-test logs --tail=80 studio
```

Mở `http://127.0.0.1:8012`. Kiểm tra danh sách app/concept, preview, âm thanh và xuất file. Tạo một creative thử, ghi lại ID và tải ít nhất một ZIP. Chạy `docker compose -p studio-test up -d --force-recreate`; xác nhận creative, setting và link ZIP còn hoạt động. Dùng cùng project name cho các lệnh sau để Compose gắn lại đúng volume.

## 4. Push và triển khai production

1. Sau khi chạy thử thành công, commit các thay đổi đã rà soát và push lên GitHub. Ghi lại commit SHA đã kiểm thử để có thể dựng lại cùng bản.
2. Trên máy chủ, chuẩn bị Docker Engine, Compose, ổ đĩa bền vững và backup ngoài máy. Checkout đúng commit SHA. Dùng project name riêng, ví dụ `studio-prod`.
3. Cấu hình `STUDIO_PUBLIC_ORIGIN` bằng URL thực tế, ví dụ `https://studio.example.com`. Compose hiện publish cổng trên loopback. Đặt reverse proxy trên máy chủ để chuyển tiếp từ tên miền HTTPS vào cổng local và giữ đúng Host.
4. Giới hạn truy cập qua VPN hoặc thêm xác thực trước khi mở cho team. Với đăng nhập ở proxy, kiểm tra cả luồng extension và Go Live gọi API, vì extension không tự dùng phiên đăng nhập của trình duyệt. Chưa mở endpoint chỉnh sửa ra Internet cho tới khi kiểm thử được quyền truy cập.
5. Build image rồi khôi phục backup vào volume production trống, giữ quyền đọc/ghi cho user chạy container. Khởi động dịch vụ, xem log và đối chiếu dữ liệu trước khi chuyển URL của team. Nếu Studio cũ phát sinh chỉnh sửa sau bản sao thử, lấy bản sao cuối khi đã tạm dừng ghi.
6. Chuyển Publisher/Go Live sang URL mới. Kiểm tra thực tế từ **một máy thứ hai** với tài khoản người dùng bình thường. Giữ Studio cũ và backup trong thời gian nghiệm thu.

## 5. Điều kiện bàn giao

- Mở app → concept → creatives, đổi tên, lưu setting rồi tải lại trang vẫn thấy thay đổi.
- Mở HTML bằng Go Live, gọi panel, thấy đúng app/concept trên máy chủ, upload một creative và kiểm tra URL store kế thừa.
- Xuất Unity Ads, AppLovin, Mintegral, Google Ads và Pangle. Kiểm tra tên file, dung lượng thực, mở HTML, CTA và endcard trên mẫu đại diện. Với Mintegral kiểm tra ZIP có một HTML và có thể chạy cục bộ.
- Khởi động lại container và kiểm tra persistence. Thử khôi phục backup vào volume độc lập, mở được một creative và tải được ZIP cũ.
- Tắt máy lập trình viên rồi truy cập Studio từ máy khác. Phép thử này áp dụng khi host trên VPS hoặc server nội bộ và xác nhận team không còn phụ thuộc vào máy cá nhân.

## 6. Vận hành và quay lui

- Trước mỗi lần cập nhật, lưu commit SHA, cấu hình triển khai và bản sao dữ liệu. Sau cập nhật, kiểm tra log, dung lượng ổ đĩa và thực hiện một lần export mẫu. Theo dõi thư mục builds vì dung lượng tăng theo số lần xuất.
- Compose giữ volume qua việc tạo lại container. Lệnh `docker compose down -v` xóa volume do Compose quản lý; tránh dùng lệnh này với thư viện cần giữ.
- Nếu bản mới lỗi, tạm dừng ghi, chuyển về image/commit đã kiểm thử và kiểm tra tương thích dữ liệu. Nếu cần phục hồi backup, khôi phục vào volume khác trước để giữ bản dữ liệu mới nhất và có thể đối chiếu những creative phát sinh sau thời điểm backup.
