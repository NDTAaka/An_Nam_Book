import unittest

from evaluation import evaluate, quality
from ranker import rank


class RankerTest(unittest.TestCase):
    def test_temporal_evaluation(self):
        self.assertEqual(quality(["a", "b", "c"], {"c"}), (1, 0.5))
        products = [{"id": book, "category": "sách", "description": "văn học", "author": "An"}
                    for book in "abcdefg"]
        profile = {"history": [{"type": "purchase", "id": "a"}], "targets": ["a", "g"]}
        scores = evaluate(products, [profile, dict(profile, targets=["a"]), dict(profile, history=[])],
                          [["a", "g"], ["a", "g"]], {})
        self.assertEqual(scores["users"], 1)
        self.assertEqual([r["hits"] for r in scores["rows"]], [0, 0, 1])
        self.assertEqual(scores["rows"][-1]["ndcg"], 1)
        self.assertEqual(evaluate(products, [], [], {})["rows"], [])

    def test_two_readers(self):
        products = [
            {"id": str(i), "category": cat, "author": cat, "description": cat}
            for i, cat in enumerate(["lịch sử", "lập trình", "lịch sử", "lập trình"])
        ]
        for source, target in [("0", "2"), ("1", "3")]:
            result = rank(products, [{"id": source, "type": "purchase"}], ["2", "3"])
            self.assertEqual(result[0]["id"], target)
            self.assertIn(source, result[0]["reason"])


if __name__ == "__main__":
    unittest.main()
