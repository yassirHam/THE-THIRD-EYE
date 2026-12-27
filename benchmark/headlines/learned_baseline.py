"""Would a small learned model read headlines better than the word lists used on the site?

Trains a character n-gram classifier on dev.tsv, scores it on test.tsv. It only has to find the direction (or refuse),
an easier task than the site's, which must also find the place and the month.
Run: python benchmark/headlines/learned_baseline.py
"""
from pathlib import Path

from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import make_pipeline

HERE = Path(__file__).parent


def load(name: str) -> tuple[list[str], list[str]]:
    rows = [line.split("\t") for line in (HERE / f"{name}.tsv").read_text(encoding="utf-8").splitlines()[1:]]
    return [r[2] for r in rows], ["refuse" if r[1].startswith("refuse:") else r[1].split()[2] for r in rows]


if __name__ == "__main__":
    train_x, train_y = load("dev")
    test_x, test_y = load("test")
    for c in (1, 10, 100):
        model = make_pipeline(
            TfidfVectorizer(analyzer="char_wb", ngram_range=(2, 5), sublinear_tf=True),
            LogisticRegression(C=c, max_iter=2000),
        ).fit(train_x, train_y)
        got = model.predict(test_x)
        ok = sum(g == t != "refuse" for g, t in zip(got, test_y))
        wrong = sum(g not in ("refuse", t) for g, t in zip(got, test_y))
        print(f"C={c}: {ok} of {sum(t != 'refuse' for t in test_y)} read correctly, {wrong} wrong readings of {len(test_y)}")
