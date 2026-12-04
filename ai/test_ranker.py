import unittest

from ranker import rank


class RankerTest(unittest.TestCase):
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
