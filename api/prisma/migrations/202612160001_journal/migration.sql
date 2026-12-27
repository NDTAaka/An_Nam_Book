-- Move the three original published articles to the CMS. Preserve any existing version, even drafts.
INSERT INTO "Post" (id,slug,title,tag,image,summary,content,visible,"createdAt") VALUES
  (gen_random_uuid()::text,'khoang-lang-giua-nhung-ngay-voi-va','Tìm một khoảng lặng giữa những ngày vội vã','Nhịp đọc chậm','/art/hero.png','Một góc ngồi quen, một cuốn sách hay. Bắt đầu thói quen đọc từ những điều thật nhỏ.',
    'Trên bậu cửa có một vệt nắng vừa đủ rộng để đặt cuốn sách. Bạn ngồi xuống khi ấm nước còn chưa sôi. Đọc hết hai trang, đánh dấu ở một câu mình thích. Một buổi đọc có thể ngắn như thế.
Hãy để cuốn đang đọc ở nơi bạn vẫn dừng chân mỗi ngày. Khi chỉ có vài phút, một truyện ngắn hay một đoạn tản văn cũng đủ để bạn theo trọn một ý nghĩ. Nếu một câu làm bạn chậm lại, thử chép nó lên mặt sau tấm thẻ đánh dấu.
Ngày hôm sau, mở lại đúng câu ấy. Có khi điều khiến ta muốn đọc tiếp chỉ là tò mò xem nhân vật sẽ nói gì sau một khoảng im lặng.',true,'2026-11-20T00:00:00Z'),
  (gen_random_uuid()::text,'sach-cho-mot-cuoi-tuan-diu-dang','Những cuốn sách cho một cuối tuần dịu dàng','Gợi ý cuối tuần','/art/literature.png','Gấp lại những lo toan, mở ra những câu chuyện giúp bạn tìm về với chính mình.',
    'Trước khi chọn sách cho ngày nghỉ, thử tự hỏi bạn muốn ở đâu trong vài giờ tới. Trong căn bếp thơm mùi rau mới, trên chuyến tàu qua miền đất lạ, hay dưới tán cây của một khu rừng?
Nếu thích một buổi sáng thong thả, hãy đọc vài trang về đời sống hoặc thiên nhiên. Buổi chiều dài hơn có thể dành cho một truyện vừa. Đọc thử trang đầu của hai cuốn rồi chọn giọng kể khiến bạn muốn lật sang trang thứ hai.
Cuối buổi, để lại một mảnh giấy ghi tên chương mình thích. Lần sau khi cần một khoảng nghỉ, bạn đã có sẵn nơi để trở về.',true,'2026-11-14T00:00:00Z'),
  (gen_random_uuid()::text,'mot-cuon-sach-de-se-chia','Một cuốn sách hay xứng đáng được sẻ chia','Văn hóa đọc','/art/arts.png','Để mỗi câu chuyện được đi xa hơn, từ kệ sách của bạn đến trái tim một người khác.',
    'Một món quà đôi khi bắt đầu bằng câu nói tình cờ: người bạn cùng bàn muốn trồng cây, chị gái nhớ căn bếp cũ, hoặc bố đang tìm lại tên một con phố. Những chi tiết ấy là gợi ý chọn sách rất riêng.
Khi tìm được cuốn phù hợp, hãy kẹp vào đó một lá thư ngắn. Kể vì sao một trang sách làm bạn nhớ đến người nhận. Một lời đề tặng cụ thể khiến cả cuốn sách trở thành phần tiếp theo của cuộc trò chuyện.
Vài tuần sau, có thể hỏi người nhận về một nhân vật, một bức tranh hay một món ăn trong sách. Biết đâu từ hai cách đọc lại nảy ra câu chuyện thứ ba.',true,'2026-11-07T00:00:00Z')
ON CONFLICT (slug) DO NOTHING;
