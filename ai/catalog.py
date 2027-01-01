"""Content-only index for imported titles. Unpublished IDs never leave the admin boundary."""
from collections import OrderedDict
from threading import Lock

import numpy as np
from fastapi import APIRouter, HTTPException
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.preprocessing import normalize

from intelligence import clean

router = APIRouter(prefix="/internal")
TOPICS = {
    "Văn học Việt Nam": "truyện ngắn tản văn thơ việt nam nhà văn việt nam miền tây hà nội ký ức sài gòn làng quê",
    "Văn học nước ngoài": "văn học thế giới kinh điển dịch giả truyện cổ tích thế giới tác phẩm văn học nga pháp nước ngoài",
    "Tiểu thuyết": "tiểu thuyết ngôn tình tình yêu nhân vật lãng mạn câu chuyện tình yêu tác giả cuốn truyện",
    "Trinh thám": "trinh thám thám tử án mạng hung thủ điều tra bí ẩn phá án vụ án tội phạm conan",
    "Kinh dị": "kinh dị hồn ma quỷ ám ma quái kinh hoàng rùng rợn truyện ma ác mộng",
    "Khoa học viễn tưởng": "khoa học viễn tưởng người ngoài hành tinh vũ trụ không gian tương lai du hành thời gian",
    "Kinh tế": "kinh tế vĩ mô vi mô thị trường tăng trưởng kinh tế học kinh tế thế giới",
    "Kinh doanh": "doanh nghiệp quản trị khởi nghiệp lãnh đạo bán hàng kinh doanh doanh nhân quản lý",
    "Marketing": "marketing tiếp thị truyền thông quảng cáo thương hiệu khách hàng digital nhãn hiệu",
    "Tài chính": "tài chính tiền tệ đầu tư chứng khoán ngân hàng kế toán cổ phiếu làm giàu",
    "Tâm lý học": "tâm lý học tâm lý hành vi cảm xúc vô thức nhận thức chữa lành trị liệu",
    "Kỹ năng sống": "kỹ năng sống giao tiếp ứng xử kỹ năng đàm phán thuyết trình giải quyết vấn đề",
    "Phát triển bản thân": "phát triển bản thân thành công thói quen mục tiêu động lực thay đổi chính mình tư duy tích cực",
    "Lịch sử": "lịch sử triều đại chính sử chiến tranh hoàng đế cách mạng thời đại lịch sử việt nam",
    "Triết học": "triết học triết gia triết lý minh triết tư tưởng nhân sinh đạo đức phật giáo",
    "Khoa học công nghệ": "khoa học công nghệ vật lý phát minh nhà khoa học toán học khám phá thiên văn sinh học",
    "Công nghệ thông tin": "lập trình máy tính tin học phần mềm python công nghệ thông tin trí tuệ nhân tạo mạng máy tính",
    "Thiếu nhi": "thiếu nhi bé trẻ em truyện tranh thiếu nhi bạn nhỏ em nhỏ tô màu thiếu niên nhi đồng sách lật mở truyện cổ tích tranh màu",
    "Manga và truyện tranh": "manga truyện tranh nhật bản tác giả manga tập truyện tranh dragon ball kimetsu doraemon one piece pokémon naruto",
    "Ngoại ngữ": "tiếng anh ngoại ngữ tiếng nhật tiếng hàn tiếng trung từ vựng english ielts toeic ngữ pháp song ngữ",
    "Giáo dục": "giáo dục nuôi dạy con cha mẹ giáo viên học tập học sinh phương pháp dạy trẻ mầm non",
    "Sách tham khảo": "bài tập ôn thi lớp đề thi luyện thi toán học giáo khoa sách tham khảo tập viết luyện tập",
    "Sức khỏe": "sức khỏe dinh dưỡng thực phẩm y học bệnh bác sĩ y khoa điều trị chăm sóc sức khoẻ",
}
indexes = OrderedDict()
lock = Lock()


@router.post("/classify")
def classify(books: list[dict]):
    keys = list(TOPICS)
    labels = [clean(k + " " + v) for k, v in TOPICS.items()]
    texts = [clean(p["title"] + " " + p["description"]) for p in books]
    vectorizer = TfidfVectorizer(ngram_range=(1, 2), sublinear_tf=True)
    features = vectorizer.fit_transform(labels + texts)
    titles = vectorizer.transform([clean(p["title"]) for p in books])
    profiles = normalize(features[len(keys):] + 1.8 * titles)
    scores = (profiles @ features[:len(keys)].T).toarray()
    results = []
    for row in scores:
        best = int(row.argmax())
        results.append({"name": keys[best] if row[best] else "Chưa phân loại",
                        "score": round(float(row[best]), 6)})
    return {"categories": keys, "results": results}


@router.post("/catalog")
def build_index(data: dict):
    books = data["books"]
    if not books:
        raise HTTPException(422, "Empty catalog")
    vectorizer = TfidfVectorizer(ngram_range=(1, 2), sublinear_tf=True, max_features=100000)
    descriptions = vectorizer.fit_transform([clean(b["name"] + " " + b.get("category", "") + " " + b["description"]) for b in books])
    titles = vectorizer.transform([clean(b["name"] + " " + b["author"]) for b in books])
    vectors = normalize(descriptions + 1.4 * titles)
    with lock:
        indexes[data["key"]] = (vectorizer, vectors, [b["id"] for b in books])
        while len(indexes) > 6:
            indexes.popitem(last=False)
    return {"books": vectors.shape[0], "features": vectors.shape[1], "nonzero": vectors.nnz}


@router.post("/neighbors")
def neighbors(data: dict):
    model = indexes.get(data["key"])
    if model is None:
        raise HTTPException(404, "Index not loaded")
    vectorizer, vectors, ids = model
    book = data.get("book")
    if book:
        if book not in ids:
            return []
        query = vectors[ids.index(book)]
    else:
        query = vectorizer.transform([clean(data["query"])])
    scores = (vectors @ query.T).toarray().ravel()
    order = np.argsort(-scores, kind="stable")
    return [{"id": ids[i], "score": round(float(scores[i]), 6)} for i in order
            if scores[i] > 0 and ids[i] != book][:30]
