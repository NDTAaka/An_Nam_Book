"""Sparse item profiles. No catalogue-by-catalogue similarity matrix."""
import math
import re
import time
import unicodedata
from collections import Counter, defaultdict
from functools import lru_cache

import numpy as np
from scipy import sparse
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.preprocessing import normalize

VERSION = "ans-sparse-2"
SIGNALS = {"view_product": 1, "favorite": 3, "add_to_cart": 4, "purchase": 5}
FIELDS = {"name": 1.4, "author": 2, "category": 2, "description": 1, "keywords": 1.6, "publisher": .6, "topic": 1.3}
DEFAULT = [.4, .4, .2]
STOP = set("các từ là và có của cho những trong được với đến về một này sách".split())
DAY = 86400000


def clean(value):
    text = unicodedata.normalize("NFC", str(value or "")).casefold()
    return " ".join(w for w in re.findall(r"[^\W_]+", text) if w not in STOP)


@lru_cache(maxsize=2)
def text_vectors(documents):
    blocks = []
    for col, weight in enumerate(FIELDS.values()):
        values = [doc[col] for doc in documents]
        if any(values):
            tf = TfidfVectorizer(token_pattern=r"(?u)\b\w+\b", ngram_range=(1, 2), sublinear_tf=True)
            blocks.append(tf.fit_transform(values) * math.sqrt(weight))
    if not blocks:
        return sparse.csr_matrix((len(documents), 1))
    return normalize(sparse.hstack(blocks, format="csr"))


def signals(events, now, weights=None):
    # Sort most recent first. A removal invalidates older events of its type.
    per_item = Counter()
    removed, disliked = set(), set()
    ratings = set()
    weights = {**SIGNALS, **(weights or {})}
    profile = Counter()
    for book, kind, at, qty in sorted(events, key=lambda e: -e[2]):
        if at >= now:
            continue
        key = (book, kind)
        if kind in ("remove_favorite", "remove_cart"):
            removed.add((book, "favorite" if kind == "remove_favorite" else "add_to_cart"))
            continue
        if key in removed:
            continue
        if kind == "rate_product":
            if book in ratings:
                continue
            ratings.add(book)
            if qty <= 2:
                disliked.add(book)
            value = max(0, qty - 3) * 2
        else:
            value = weights.get(kind, 0)
        if not value:
            continue
        n = per_item[key]
        per_item[key] += 1
        if n >= (1 if kind == "favorite" else 5):
            continue
        decay = 2 ** (-(now - at) / (45 * DAY))
        profile[book] += value * decay * (min(qty, 5) if kind == "purchase" else 1) / (n+1)
    for book in disliked:
        profile.pop(book, None)
    return profile, disliked


def scale(values):
    positive = np.maximum(0, np.asarray(values).ravel())
    return positive / positive.max() if positive.size and positive.max() else positive


class Model:
    def __init__(self, products, events, cutoff, weights=None):
        self.products = [p for p in products if p.get("created", 0) < cutoff]
        self.index = {p["id"]: i for i, p in enumerate(self.products)}
        self.weights = weights
        self.cutoff = cutoff
        self.history = defaultdict(list)
        for user, book, kind, at, qty in events:
            if at < cutoff and book in self.index:
                self.history[user].append((book, kind, at, qty))
        self.text = text_vectors(tuple(tuple(clean(p.get(k)) for k in FIELDS) for p in self.products))
        rows, cols, values = [], [], []
        for col, history in enumerate(self.history.values()):
            profile, _ = signals(history, cutoff, weights)
            for book, value in profile.items():
                rows.append(self.index[book])
                cols.append(col)
                values.append(value)
        x = sparse.csr_matrix((values, (rows, cols)), shape=(len(self.products), max(1, len(self.history))))
        self.cf = normalize(x) if self.products else x
        self.diag = np.asarray(self.cf.multiply(self.cf).sum(axis=1)).ravel()
        self.pop = scale(x.sum(axis=1))

    def scores(self, history, now, excluded=(), recent=()):
        profile, bad = signals(history, now, self.weights)
        extra, negative = signals(recent, now, self.weights)
        bad.update(negative)
        for book, value in extra.items():
            profile[book] += 1.5 * value
        excluded = set(excluded) | bad | {e[0] for e in history if e[1] == "purchase"}
        vector = np.zeros(len(self.products))
        for book, value in profile.items():
            if book in self.index and book not in bad:
                vector[self.index[book]] = value
        mask = np.array([p["id"] not in excluded for p in self.products], dtype=bool)
        content = self.text @ (self.text.T @ vector)
        collaborative = self.cf @ (self.cf.T @ vector) - self.diag * vector
        collaborative[collaborative < 1e-9] = 0
        scores = np.stack([scale(s * mask) for s in (content, collaborative, self.pop)])
        return scores, vector, mask

    def rank(self, prepared, mode="hybrid", blend=None, limit=10, explain=False):
        scores, vector, mask = prepared
        weights = np.array(blend or DEFAULT, dtype=float)
        n = np.count_nonzero(vector)
        if mode != "hybrid":
            weights = np.eye(3)[["content", "collaborative", "popular"].index(mode)]
        elif n < 3:
            weights = np.array([.7, .1, .2]) if n else np.array([0., 0., 1.])
        weights *= scores.any(axis=1)
        if mode == "hybrid" and not weights.sum():
            weights = scores.any(axis=1).astype(float)
        if weights.sum():
            weights /= weights.sum()
        parts = weights[:, None] * scores
        if mode == "hybrid" and n:
            new = (self.diag == 0) & (scores[0] > 0)
            parts[0, new] += weights[1] * scores[0, new]
        total = parts.sum(axis=0)
        pool = np.flatnonzero(mask & (total > 0))
        pool = pool[np.argsort(-total[pool], kind="stable")[:max(100, limit)]]
        result, authors, groups = [], Counter(), Counter()
        while len(pool) and len(result) < limit:
            if mode == "hybrid":
                def adjusted(i):
                    p = self.products[i]
                    return total[i] / (1 + .35 * authors[p["author"]] + .18 * groups[p["category"]])
                i = max(pool, key=adjusted)
            else:
                i = pool[0]
            pool = pool[pool != i]
            p = self.products[i]
            authors[p["author"]] += 1
            groups[p["category"]] += 1
            if not explain:
                result.append(int(i))
                continue
            component = int(parts[:, i].argmax())
            reason = ["Phù hợp nội dung bạn quan tâm", "Độc giả có sở thích tương tự cũng quan tâm",
                      "Được nhiều độc giả quan tâm"][component]
            if component == 0:
                source = int(np.argmax(self.text.dot(self.text[i].T).toarray().ravel() * vector))
                reason = "Gần với “" + self.products[source]["name"] + "” theo nội dung"
            result.append(dict(id=p["id"], reason=reason, score=round(float(total[i]), 5),
                               components=parts[:, i].tolist()))
        return result


def metrics(ids, relevant, k):
    hit = [i + 1 for i, item in enumerate(ids[:k]) if item in relevant]
    ideal = sum(1/math.log2(i+2) for i in range(min(k, len(relevant))))
    return [len(hit)/k, len(hit)/len(relevant), sum(1/math.log2(i+1) for i in hit)/ideal,
            int(bool(hit)), sum((n+1)/i for n, i in enumerate(hit))/min(k, len(relevant))]


def benchmark(data):
    products, events = data["products"], data["events"]
    valid, test, end = data["bounds"]
    if not valid < test < end:
        raise ValueError("Invalid dates")
    seed = data.get("seed", 1701)
    options = [DEFAULT, [.6, .2, .2], [.3, .5, .2], [.3, .3, .4]]
    selected = DEFAULT
    output = {"version": VERSION, "seed": seed, "bounds": data["bounds"]}
    for phase, start, stop in [("validation", valid, test), ("test", test, end)]:
        model = Model(products, events, start, data.get("weights"))
        targets = defaultdict(set)
        for user, book, kind, at, _ in events:
            if start <= at < stop and kind == "purchase" and book in model.index:
                targets[user].add(model.index[book])
        runs = options if phase == "validation" else ["popular", "content", "collaborative", "hybrid"]
        results = [[] for _ in runs]
        users = sorted(targets)
        np.random.default_rng(seed).shuffle(users)
        for user in users:
            history = model.history.get(user, [])
            relevant = targets[user] - {model.index[b] for b,t,*_ in history if t == "purchase"}
            if not relevant:
                continue
            t0 = time.perf_counter()
            prep = model.scores(history, start)
            common_ms = (time.perf_counter()-t0)*1000
            for j, run in enumerate(runs):
                before = time.perf_counter()
                ids = model.rank(prep, "hybrid" if phase == "validation" else run,
                                 run if phase == "validation" else selected)
                latency = common_ms + (time.perf_counter()-before)*1000
                diversity = 0.
                if len(ids) > 1:
                    x = model.text[ids]
                    diversity = 1 - ((x @ x.T).sum()-len(ids))/(len(ids)*(len(ids)-1))
                results[j].append((not history, ids, metrics(ids,relevant,5)[:3]+metrics(ids,relevant,10)+[diversity,latency]))
        if not results[0]:
            output[phase] = []
            continue
        if phase == "validation":
            values = [float(np.mean([e[2][5] for e in row])) for row in results]
            selected = options[int(np.argmax(values))]
            output[phase] = [dict(weights=w, ndcg=v, users=len(results[0])) for w,v in zip(options,values)]
            continue
        columns = ["precision5","recall5","ndcg5","precision10","recall10","ndcg10","hit10","map10","diversity","ms"]
        output["test"] = []
        for name, row in zip(runs, results):
            for group in ["all", "cold", "warm"]:
                subset = [r for r in row if group=="all" or (group=="cold")==r[0]]
                if not subset:
                    continue
                values = np.mean([r[2] for r in subset], axis=0).tolist()
                coverage = len(set(i for _, ids, _ in subset for i in ids))/len(model.products)
                output["test"].append(dict(method=name, group=group, users=len(subset), coverage=coverage,
                                           **dict(zip(columns, values))))
    output["blend"] = selected
    return output
