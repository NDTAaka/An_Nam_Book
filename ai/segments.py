from collections import Counter
import numpy as np
from scipy.stats import rankdata
from sklearn.cluster import KMeans
from sklearn.metrics import silhouette_score
from sklearn.preprocessing import StandardScaler
from threadpoolctl import threadpool_limits

# Ordered inclusive bounds on recency, frequency and monetary scores.
RULES = [
    ("champions", 4, 5, 4, 5, 4, 5),
    ("loyal", 3, 5, 4, 5, 1, 5),
    ("potential", 4, 5, 2, 3, 1, 5),
    ("new", 5, 5, 1, 1, 1, 5),
    ("promising", 4, 4, 1, 1, 1, 5),
    ("attention", 3, 3, 1, 3, 1, 5),
    ("cannot_lose", 1, 2, 4, 5, 4, 5),
    ("risk", 1, 2, 3, 5, 1, 5),
    ("hibernating", 2, 2, 1, 2, 1, 5),
    ("lost", 1, 1, 1, 2, 1, 5),
]


def segments(rows, rules=None):
    result = {"members": [], "clusters": [], "curve": [], "version": "rfm-kmeans-1"}
    if not rows:
        return result
    raw = np.asarray(rows, dtype=float)
    if not np.isfinite(raw).all() or raw.min() < 0:
        raise ValueError("Invalid RFM")
    scores = [np.clip(np.ceil((rankdata(col)-.5) * 5 / len(col)), 1, 5).astype(int)
              for col in [-raw[:, 0], raw[:, 1], raw[:, 2]]]
    labels = [None] * len(raw)
    x = StandardScaler().fit_transform(np.log1p(np.minimum(raw, np.quantile(raw, .99, axis=0))))
    best = -2
    with threadpool_limits(limits=1):
        for k in range(2, min(8, len(raw)-1, len(np.unique(x, axis=0))) + 1):
            fit = KMeans(n_clusters=k, n_init=10, random_state=1701).fit(x)
            if len(np.unique(fit.labels_)) < 2:
                continue
            silhouette = float(silhouette_score(x, fit.labels_, sample_size=2000, random_state=1701))
            result["curve"].append(dict(k=k, inertia=fit.inertia_, silhouette=silhouette))
            if silhouette > best:
                best, labels = silhouette, fit.labels_.tolist()
    for (r, f, m), cluster in zip(zip(*scores), labels):
        name = next(group for group, a,b,c,d,e,g in (rules or RULES)
                    if a<=r<=b and c<=f<=d and e<=m<=g)
        result["members"].append(dict(segment=name, cluster=cluster, r=int(r), f=int(f), m=int(m)))
    for label in sorted(set(labels)-{None}):
        members = [i for i, v in enumerate(labels) if v == label]
        recency, frequency, monetary = raw[members].mean(axis=0).tolist()
        mix = Counter(result["members"][i]["segment"] for i in members)
        result["clusters"].append(dict(id=label, count=len(members), recency=recency,
                                       frequency=frequency, monetary=monetary, mix=mix))
    return result
