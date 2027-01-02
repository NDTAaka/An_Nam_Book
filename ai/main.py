from collections import OrderedDict
from fastapi import FastAPI, HTTPException
from catalog import router as catalog_router
from intelligence import Model, benchmark, VERSION
from segments import segments
from pydantic import BaseModel
from datetime import datetime, timezone
from threading import Lock
from evaluation import evaluate
from ranker import MODEL, rank, vectors, documents_for

training = Lock()
last_fit = None

app = FastAPI(title="Gợi ý sách")
app.include_router(catalog_router)


class Product(BaseModel):
    id: str
    category: str
    author: str
    description: str


class Interaction(BaseModel):
    id: str
    type: str


class Query(BaseModel):
    products: list[Product]
    history: list[Interaction]
    candidates: list[str]
    related: dict[str, int] = {}


@app.get("/health")
def health():
    return {"version": MODEL["version"], "mode": "hybrid", "training": training.locked(), "lastFit": last_fit}


@app.post("/internal/refit")
def refit(products: list[Product]):
    global last_fit
    with training:
        docs = documents_for([p.model_dump() for p in products])
        vectors.cache_clear()
        matrix = vectors(docs)
        last_fit = datetime.now(timezone.utc)
        return {"products": matrix.shape[0], "features": matrix.shape[1], "at": last_fit}


@app.post("/internal/rank")
def recommend(query: Query):
    ranks = rank([p.model_dump() for p in query.products],
                 [e.model_dump() for e in query.history], query.candidates, related=query.related)
    return {"version": MODEL["version"], "ranks": ranks}


class Profile(BaseModel):
    history: list[Interaction]
    targets: list[str]


class Evaluation(BaseModel):
    products: list[Product]
    profiles: list[Profile]
    baskets: list[list[str]]
    popularity: dict[str, int]


@app.post("/internal/evaluate")
def score(query: Evaluation):
    return {"version": MODEL["version"], **evaluate(**query.model_dump())}

models = OrderedDict()


@app.post("/internal/build")
def build(data: dict):
    with training:
        model = Model(data["products"], data["events"], data["cutoff"], data.get("weights"))
        # Live requests can use text and session signals before the first recorded interaction.
        live = data["id"].startswith("live-")
        if not model.products or not model.text.nnz or (not live and not model.cf.nnz):
            raise HTTPException(422, "Insufficient data")
        models[data["id"]] = model
        while len(models) > 4:
            models.popitem(last=False)
    return dict(algorithm=VERSION, products=len(model.products), users=len(model.history),
                interactions=len(data["events"]), features=model.text.shape[1])


@app.post("/internal/suggest")
def suggest(data: dict):
    model = models.get(data["id"])
    if model is None:
        raise HTTPException(404, "Reload snapshot")
    recent = data.get("recent", [])
    history = [e for e in model.history.get(data.get("subject"), []) if e[0] not in data.get("reset", [])]
    if data.get("isolated"):
        history = []
    # A live build can already contain some of the most recent events.
    existing = set(history)
    combined = history + [tuple(e) for e in recent if tuple(e) not in existing]
    prepared = model.scores(combined, data["now"], data.get("excluded", []), recent)
    return model.rank(prepared, data["mode"], data.get("blend"), limit=min(20, data.get("limit", 10)), explain=True)


@app.post("/internal/benchmark")
def evaluate_temporal(data: dict):
    return benchmark(data)


@app.post("/internal/segments")
def cluster(data: dict):
    return segments(data["rows"], data.get("rules"))
