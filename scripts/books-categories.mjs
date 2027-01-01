import reviewedGroups from './books-reviewed.json' with { type: 'json' };

// Only catalog metadata is curated here. Prices and descriptions always come from the source.
export const reviewed = new Map();
for (const [name, numbers] of Object.entries(reviewedGroups)) {
  for (const number of numbers) {
    const id = 'fahasa_' + number;
    if (reviewed.has(id)) throw Error('Trùng mã duyệt danh mục ' + id);
    reviewed.set(id, name);
  }
}

// Title and series evidence takes priority over isolated words in a long synopsis.
const rules = [
  [
    'Manga và truyện tranh',
    /dragon ball|conan|kimetsu|sasaki và miyano|one piece|doraemon|manga|naruto|mỹ vị hầm ngục|shin - cậu bé|bóng ma nhà hát.*truyện tranh|chú thuật hồi chiến|thanh gươm diệt quỷ|thanh gươm diệt quỉ|anime comics|bảy viên ngọc rồng|boruto|spy x family|haikyu|tokyo revengers|đảo hải tặc|thủy thủ mặt trăng|fairy tail|pokemon|pokémon|one.punch man|thanh xuân.*manga/,
  ],
  [
    'Nuôi dạy con',
    /nuôi dạy|làm cha mẹ|làm bố|làm mẹ|dạy con|dạy trẻ|cha mẹ|ăn dặm|nuôi con|làm cha |thai giáo|mang thai|nuôi dưỡng những đứa trẻ/,
  ],
  [
    'Ngoại ngữ',
    /tiếng (anh|nhật|hàn|trung|hoa|pháp|đức|thái)|toeic|ielts|english|langmaster|ngữ pháp|từ vựng|song ngữ|cambridge|hsk \d|jlpt|phonics|let.s go|oxford|grammar/,
  ],
  [
    'Sách tham khảo',
    /lớp \d|ôn thi|luyện thi|luyện đề|trung học phổ thông|thpt|đề thi|bài tập|sách giáo khoa|học sinh giỏi|ôn tập|giải toán|bồi dưỡng toán|giáo trình|luyện viết chữ/,
  ],
  [
    'Thiếu nhi',
    /cho bé|bé học|bé tập|bé yêu|thiếu nhi|mầm non|vỡ lòng|trẻ em|tô màu|truyện cổ tích|tranh truyện|đạo đức|nhi đồng|dành cho trẻ|peppa|truyện kể cho|truyện ngụ ngôn|thế nào và tại sao|10 vạn câu hỏi|truyện cổ |cho con trước|vườn cổ tích|phát triển iq|bé ngoan/,
  ],
  [
    'Chính trị - Pháp luật',
    /pháp lý|pháp luật|bộ luật|luật |hiến pháp|chính trị|chủ nghĩa xã hội|đảng cộng sản/,
  ],
  ['Nấu ăn - Gia đình', /nấu ăn|món ăn|làm bánh|thực đơn|bếp |ẩm thực|món ngon|nấu ngon/],
  [
    'Nghệ thuật',
    /học vẽ|hội họa|mỹ thuật|nghệ thuật vẽ|vẽ tranh|nhiếp ảnh|âm nhạc|piano|guitar|thiết kế đồ họa|thư pháp|màu nước/,
  ],
  ['Tiểu sử - Hồi ký', /tiểu sử|hồi ký|hồi kí|tự truyện|hồi ức của/],
  [
    'Sức khỏe',
    /sức kho[eẻ]|sức khỏe|sức khoẻ|chữa bệnh|đông y|y học|dinh dưỡng|y khoa|điều trị|ung thư|giảm cân|yoga|huyệt|bệnh lý|bệnh học/,
  ],
  ['Lịch sử', /lịch sử|việt sử|lược sử thế giới|sử ký|sử việt|sử nước|thế chiến/],
  ['Tài chính', /tài chính|chứng khoán|cổ phiếu|đầu tư|quỹ đầu tư|kế toán|tiền tệ|ngân hàng/],
  ['Marketing', /marketing|tiếp thị|quảng cáo|thương hiệu|truyền thông xã hội/],
  [
    'Kinh doanh',
    /kinh doanh|bán hàng|quản trị|doanh nghiệp|doanh nhân|khởi nghiệp|nhà lãnh đạo|lãnh đạo|quản lý nhân sự/,
  ],
  ['Kinh tế', /kinh tế|kinh tế học|kinh tế vĩ mô/],
  [
    'Công nghệ thông tin',
    /lập trình|python|máy tính|excel|tin học|trí tuệ nhân tạo|javascript|công nghệ thông tin|học máy/,
  ],
  ['Tâm lý học', /tâm lý|tâm lí/],
  ['Kỹ năng sống', /kỹ năng sống|giao tiếp|kĩ năng sống|thuyết trình|đàm phán|ứng xử/],
  ['Triết học', /triết học|triết lý|phật giáo|đạo phật|thiền định|đạo đức kinh/],
  ['Trinh thám', /trinh thám|thám tử|án mạng|phá án|vụ án/],
  ['Tiểu thuyết', /tiểu thuyết|ngôn tình/],
  ['Đời sống', /phong thủy|phong thuỷ|bát tự|tử vi/],
];
export function categoryFor(row, prediction) {
  if (reviewed.has(row.sourceId)) return reviewed.get(row.sourceId);
  const title = row.title.normalize('NFC').toLowerCase();
  const match = rules.find(([, pattern]) => pattern.test(title));
  if (match) return match[0];
  if (/akira toriyama|gosho aoyama|eiichiro oda|masashi kishimoto|fujiko f\. fujio/i.test(row.author))
    return 'Manga và truyện tranh';
  if (/nguyễn nhật ánh|tô hoài|nam cao|nguyễn ngọc tư/i.test(row.author)) return 'Văn học Việt Nam';
  if (/nuôi dạy con|các bậc cha mẹ|các bậc phụ huynh/i.test(row.description)) return 'Nuôi dạy con';
  if (/bộ manga|tập truyện tranh nhật bản/i.test(row.description)) return 'Manga và truyện tranh';
  return prediction.score < 0.015 ? 'Sách khác' : prediction.name;
}
