from fastapi import FastAPI
from pydantic import BaseModel
from datetime import datetime, timezone
from threading import Lock
from ranker import MODEL, rank, vectors, documents_for

training = Lock()
last_fit = None

app = FastAPI(title="Gợi ý sách")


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
