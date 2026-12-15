import json
from pathlib import Path
from functools import lru_cache

import numpy as np
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity

MODEL = json.loads(Path(__file__).with_name("model.json").read_text(encoding="utf-8"))


@lru_cache(maxsize=2)
def vectors(documents):
    return TfidfVectorizer().fit_transform(documents)


def documents_for(products):
    return tuple(" ".join([p["category"], p["author"], p["description"]]) for p in products)


def rank(products, history, candidates, weights=None, related=None):
    weights = weights or MODEL["weights"]
    if not products or not history or not candidates:
        return []
    docs = documents_for(products)
    matrix = vectors(docs)
    index = {p["id"]: i for i, p in enumerate(products)}
    activity = np.zeros(len(products))
    for event in history:
        if event["id"] in index:
            activity[index[event["id"]]] += weights.get(event["type"], 0)
    if not activity.any():
        return []
    profile = np.asarray(matrix.T @ activity).reshape(1, -1)
    scores = cosine_similarity(matrix, profile).ravel()
    related = related or {}
    peak = max((related.get(i, 0) for i in candidates), default=0)
    if peak:
        scores = 0.7 * scores + 0.3 * np.array([related.get(p["id"], 0) / peak for p in products])
    ids = sorted({i for i in candidates if i in index and scores[index[i]] > 0},
                 key=lambda i: (-round(float(scores[index[i]]), 10), i))
    active = np.flatnonzero(activity)
    result = []
    for book in ids[:5]:
        row = matrix[index[book]]
        similarity = cosine_similarity(row, matrix[active]).ravel() * activity[active]
        source = products[active[similarity.argmax()]]
        reason = f'Gần với sách {source["id"]} ({source["category"]}) trong lịch sử của bạn.'
        if related.get(book):
            reason = 'Bạn đọc có cùng sở thích cũng đã mua cuốn này.'
        result.append({"id": book, "reason": reason, "score": round(float(scores[index[book]]), 5)})
    return result
