"""Small reproducible text classifier. No network, runtime packages or random seeds."""
import json
import math
import re
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
LABELS = ('fix', 'review', 'noise')


def terms(text):
    for word in re.findall(r'[a-z0-9]+|[\u4e00-\u9fff]+', text.lower()):
        if '\u4e00' <= word[0] <= '\u9fff':
            for n in (2, 3):
                for i in range(len(word) - n + 1):
                    yield word[i:i+n]
        else:
            yield word


def load_split(split):
    rows = (ROOT / 'data' / (split + '.tsv')).read_text('utf-8').splitlines()
    return [r.split('\t', 1) for r in rows if r.strip()]


def vector(text, idf):
    raw = {k: f * idf[k] for k, f in Counter(terms(text)).items() if k in idf}
    norm = math.sqrt(sum(v*v for v in raw.values())) or 1
    return {k: v / norm for k, v in raw.items()}


def probabilities(vec, weights):
    scores = [sum(w[k]*v for k, v in vec.items()) for w in weights]
    probs = [math.exp(s-max(scores)) for s in scores]
    return [p / sum(probs) for p in probs]


def train(rows, epochs=22):
    df = Counter(k for _, t in rows for k in sorted(set(terms(t))))
    idf = {k: round(math.log((len(rows)+1)/(f+1)) + 1, 6) for k, f in df.items()}
    x = [(LABELS.index(c), vector(t, idf)) for c, t in rows]
    weights = [dict.fromkeys(df, 0.0) for _ in LABELS]
    for epoch in range(epochs):
        lr = 0.9 / (1 + 0.015 * epoch)
        for y, v in x:
            for j, p in enumerate(probabilities(v, weights)):
                for k, value in v.items():
                    weights[j][k] += lr * ((y == j) - p) * value
    return dict(idf=idf, labels=LABELS, count=len(rows), epochs=epochs,
                weights=[{k:round(v, 6) for k,v in w.items()} for w in weights])


def predict(model, text, threshold=0.60):
    vec = vector(text, model['idf'])
    probs = probabilities(vec, model['weights'])
    label = model['labels'][probs.index(max(probs))]
    if max(probs) < threshold or len(vec) < 2:
        label = 'review'
    return label, max(probs)


def evaluate(model, rows, threshold=0.60):
    cm = [[0 for _ in LABELS] for _ in LABELS]
    for gold, text in rows:
        label, _ = predict(model, text, threshold)
        cm[LABELS.index(gold)][LABELS.index(label)] += 1
    f1 = [2*cm[i][i]/max(1, sum(cm[i])+sum(r[i] for r in cm)) for i in range(len(LABELS))]
    return {'threshold':threshold, 'labels':LABELS, 'confusion':cm, 'n':len(rows),
            'accuracy':sum(cm[i][i] for i in range(3))/len(rows),
            'macroF1':sum(f1)/len(f1), 'manual':sum(r[1] for r in cm)}


if __name__ == '__main__':
    m = train(load_split('train'))
    print(json.dumps(evaluate(m, load_split('eval')), ensure_ascii=False, indent=2))
