# Sâm Lốc — bàn chơi miền Bắc

Web app nhỏ để tạo phòng, chia sẻ mã phòng và chơi Sâm Lốc qua mạng nội bộ hoặc Internet.

## Chạy trên máy

Cài Node.js 18 trở lên. Mở terminal tại thư mục này và chạy:

```powershell
node server.js
```

Truy cập [http://localhost:4173](http://localhost:4173). Máy khác cùng mạng Wi-Fi có thể truy cập `http://IP-máy-chủ:4173`. Để chơi qua Internet, triển khai cả thư mục này lên một máy chủ Node.js có địa chỉ công khai; người chơi cùng vào địa chỉ đó.

## Đưa lên Render để bạn bè vào qua Internet

Thư mục này đã có `render.yaml` để Render nhận ra cách chạy ứng dụng. Render cần mã nguồn nằm trong một GitHub repository.

1. Tạo repository GitHub mới. Nếu muốn giữ mã nguồn riêng tư, chọn **Private**.
2. Tải các tệp trong thư mục này lên repository, ở ngay thư mục gốc: `server.js`, `index.html`, `app.js`, `style.css`, `package.json`, và `render.yaml`.
3. Đăng nhập Render, chọn **New → Blueprint**, kết nối GitHub rồi chọn repository vừa tạo.
4. Chọn triển khai blueprint `sam-loc-ban-choi`. Khi trạng thái hiển thị **Live**, Render cung cấp một địa chỉ `onrender.com` để gửi cho người chơi.

Không cần để máy tính cá nhân hoặc PowerShell mở sau khi dịch vụ chạy trên Render. Gói miễn phí có thể ngủ sau 15 phút không có lượt truy cập; lượt vào sau đó có thể phải chờ máy chủ khởi động lại, và các phòng trong bộ nhớ sẽ bị xóa khi máy chủ khởi động lại.

## Có trong bản này

- Tạo phòng 4 hoặc 5 chỗ và tham gia bằng mã 6 ký tự.
- Cập nhật lượt chơi cho các trình duyệt đang kết nối.
- Chia 10 lá mỗi người ở bàn 4 hoặc 5 người. Tất cả người trong bàn phải bấm “Chia bài” mới được chia. Ván đầu chủ phòng đánh trước; các ván sau người thắng trước đi đầu.
- Thứ tự bài 3 đến 2; 2 cao nhất bình thường. Chỉ khi còn đúng một lá 2 thì lá đó không chặn được bài đang có; đôi 2 giữ sức mạnh bình thường. Không phạt thối 2. Chất không phân thắng thua. Có lá lẻ, đôi, sám, tứ quý, sảnh từ 3 lá (không có 2); chặn cùng loại/cùng số lá bằng bộ lớn hơn; tứ quý chặt một lá 2.
- Báo 1 tự động; người ngồi trước người báo theo thứ tự lượt phải chặn nếu có thể. Nếu đánh lẻ thì phải dùng lá lớn nhất; bộ khác phải chặn đúng loại đang nằm.
- Có 20 giây báo/hủy báo Sâm sau khi chia, và 20 giây suy nghĩ mỗi lượt. Hủy toàn bàn thì bắt đầu sớm; hết giờ sẽ tự đánh lá nhỏ nhất hoặc tự bỏ lượt.
- Tới trắng chỉ với sảnh 10 lá, 5 đôi, 10 lá cùng màu đỏ/đen, hoặc tứ quý 2. Không áp dụng thối 2.
- Tới trắng kết thúc ván ngay, được tính như báo Sâm và thông báo trong giai đoạn xem lại bài.
- Người chơi không đánh được lá nào trong cả ván bị tính cháy: tính đúng 15 lá tổng cộng cho người thắng, thay cho số lá còn trên tay.
- Báo Sâm trong 20 giây sau khi chia bài sẽ khóa quyền báo của những người còn lại và cho người báo đánh đầu ngay. Nếu người khác chặn được bài do người báo đánh ra, ván kết thúc ngay; người bắt nhận số điểm bằng số người trong ván nhân 20 (40/60/80/100), toàn bộ điểm trừ vào người báo Sâm.
- Tứ quý chặt một lá 2 trong ván thường được +20 điểm cho người chặt và -20 điểm cho người đánh 2. Nếu tứ quý bắt được người báo Sâm, chỉ tính điểm bắt Sâm theo số người ×20, không cộng thêm 20.
- Khi ván kết thúc, lật bài còn lại của tất cả người chơi trong 10 giây. Người chơi chỉ rời bàn sau giai đoạn này.
- Xếp bài, bỏ lượt, báo Sâm, hủy báo Sâm và xác định người thắng.
- Ghi số lá còn lại của từng đối thủ theo từng lần người thắng về nhất; các cột kết quả tự tăng không giới hạn.
- Thời gian suy nghĩ không hiện bằng số ở giữa bàn; avatar người tới lượt có vòng xanh chạy ngược và ngắn dần trong 20 giây.
- Người chơi chỉ rời bàn khi chưa chia bài hoặc sau khi ván kết thúc. Khi rời, chỉ người đó về trang chủ; những người còn lại tiếp tục, lịch sử không đổi và người đã rời không nằm trong danh sách các ván sau.
- Người vào phòng khi ván đang chơi sẽ xem được bàn ở trạng thái chờ, không tham gia lượt hiện tại. Hết thời gian xem lại, họ được thêm vào bàn để cùng xác nhận chia ván kế tiếp.
- Mọi người còn trong bàn có thể mở bảng kết quả bất cứ lúc nào và tải Excel. W là tổng số lá còn lại; Y là chênh lệch tổng với kết quả đối đầu ngược lại; Z để trống theo bảng mẫu; AA là tổng Y:Z theo người thắng. Bàn chỉ có hai người thì để trống cột B. File Excel có thêm trang “Điểm trong bàn” ghi tổng điểm và lịch sử bắt Sâm/tứ quý.
- Mỗi phòng mới bắt đầu bảng kết quả trống; dữ liệu mẫu cũ không được đưa vào file tải.
- Giao diện dùng được trên màn hình điện thoại.

## Giới hạn hiện tại

Trạng thái phòng và kết quả được lưu trong bộ nhớ máy chủ, nên khởi động lại máy chủ sẽ xóa các phòng và kết quả chưa tải xuống. Bản này chưa có tài khoản, lưu lịch sử lâu dài, khôi phục phòng hoặc chống gian lận. Thư mục có cấu hình Render; để cập nhật phiên bản đang chạy, cần triển khai lại mã nguồn mới lên dịch vụ đã kết nối.
