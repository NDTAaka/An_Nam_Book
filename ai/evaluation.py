"""Temporal holdout using the same ranker and popularity fallback as serving."""
from collections import Counter, defaultdict
from math import log2

from ranker import rank


def quality(predictions, relevant):
    hits = [1 / log2(i + 2) for i, book in enumerate(predictions[:5]) if book in relevant]
    ideal = sum(1 / log2(i + 2) for i in range(min(len(relevant), 5)))
    return int(bool(hits)), sum(hits) / ideal


def evaluate(products, profiles, baskets, popularity):
    owners = defaultdict(set)
    for reader, books in enumerate(baskets):
        for book in books:
            owners[book].add(reader)
    catalog = {p["id"] for p in products}
    popular = sorted(catalog, key=lambda book: (-popularity.get(book, 0), book))
    results = {"popular": [], "content": [], "hybrid": []}
    for profile in profiles:
        history = profile["history"]
        seen = {e["id"] for e in history}
        bought = {e["id"] for e in history if e["type"] == "purchase"}
        candidates = [book for book in popular if book not in bought]
        relevant = set(profile["targets"]).intersection(candidates)
        if not relevant or not seen.intersection(catalog):
            continue
        peers = set().union(*(owners[book] for book in seen))
        related = Counter(book for peer in peers for book in set(baskets[peer]) if book not in bought)
        results["popular"].append(quality(candidates, relevant))
        for name, weights in (("content", {}), ("hybrid", related)):
            suggestions = rank(products, history, candidates, related=weights)
            top = list(dict.fromkeys([r["id"] for r in suggestions] + candidates))
            results[name].append(quality(top, relevant))
    size = len(results["popular"])
    rows = []
    if size:
        for name, values in results.items():
            hits, ndcg = zip(*values)
            rows.append({"method": name, "hits": sum(hits), "hitRate": sum(hits) / size,
                         "ndcg": sum(ndcg) / size})
    return {"users": size, "rows": rows}
