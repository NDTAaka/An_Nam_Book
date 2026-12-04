from fastapi import FastAPI
from pydantic import BaseModel
from ranker import MODEL, rank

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


@app.get("/health")
def health():
    return {"version": MODEL["version"]}


@app.post("/internal/rank")
def recommend(query: Query):
    ranks = rank([p.model_dump() for p in query.products],
                 [e.model_dump() for e in query.history], query.candidates)
    return {"version": MODEL["version"], "ranks": ranks}
