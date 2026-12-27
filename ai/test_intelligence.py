import unittest
from intelligence import Model, metrics, signals, clean, benchmark
from segments import segments


class IntelligenceTests(unittest.TestCase):
    def test_feedback(self):
        s, bad = signals([("a","favorite",1,1), ("a","remove_favorite",2,1),
                          ("b","rate_product",3,1), ("c","purchase",6,1)],5)
        self.assertEqual(s, {})
        self.assertEqual(bad, {"b"})
        self.assertEqual(clean("VÀ KINH TẾ"),"kinh tế")

    def test_holdout(self):
        products = [dict(id=i, author=i, name=i, category="a") for i in "abcd"]
        model = Model(products, [["u","a","purchase",1,1],["u","b","purchase",1,1],
                                 ["u","c","purchase",10,1]],5)
        self.assertEqual(model.rank(model.scores([("a","purchase",1,1)],5),"collaborative"),[1])
        self.assertEqual(metrics([0,1], {1}, 5), [.2,1,1/__import__('math').log2(3),1,.5])

    def test_temporal_split(self):
        products = [dict(id=i, author=i, name=i, category="a") for i in "abcd"]
        products[-1]["created"] = 7
        events = [["u","a","purchase",1,1], ["u","b","purchase",3,1],
                  ["u","c","purchase",5,1], ["v","a","purchase",6,1],
                  ["w","d","purchase",8,1], ["future","a","purchase",10,1]]
        test = benchmark(dict(products=products, events=events, bounds=[2,4,10]))
        self.assertTrue(all(r["users"] == 1 for r in test["validation"]))
        self.assertEqual([r["users"] for r in test["test"] if r["group"] == "all"], [2]*4)
        self.assertEqual([r["users"] for r in test["test"] if r["group"] == "cold"], [1]*4)

    def test_session_interest(self):
        rows = [dict(id=i, author=str(i), name=name, category=name) for i,name in
                enumerate(["Marketing", "Marketing", "Lịch sử", "Lịch sử"])]
        model = Model(rows, [["p",2,"purchase",1,1]], 2)
        self.assertEqual(model.rank(model.scores([],3))[0], 2)
        views = [(0,"view_product",t,1) for t in range(3,9)]
        prepared = model.scores(views,10,[0],views)
        self.assertEqual(model.rank(prepared)[0],1)
        self.assertEqual(model.rank(prepared,blend=[0,1,0])[0],1)
        self.assertFalse(set(model.rank(prepared)) & {0})

    def test_ties(self):
        equal = segments([[7,1,200]]*4)
        self.assertFalse(equal["curve"])
        self.assertTrue(all(m["r"]==3 for m in equal["members"]))
        distinct = segments([[1,10,1000],[2,10,990],[300,1,10],[301,1,11]])
        self.assertEqual(len(distinct["clusters"]),2)
