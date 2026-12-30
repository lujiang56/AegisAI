"""Re-train the model and assemble a genuinely standalone HTML application."""
import json
from aegis.fixtures import KB, sample
from aegis.model import ROOT, load_split, train, evaluate


def build():
    dist = ROOT / 'dist'
    dist.mkdir(exist_ok=True)
    train_set, evaluation = load_split('train'), load_split('eval')
    assert not {s for _,s in train_set}.intersection(s for _,s in evaluation)
    model = train(train_set)
    sarif, patches = sample()
    data = dict(docs=KB, sample=sarif, patches=patches, model=model, evaluation=evaluation)
    (ROOT/'data'/'aurora.sarif').write_text(json.dumps(sarif,ensure_ascii=False,indent=2),'utf-8')
    (dist/'bundle.json').write_text(json.dumps(data,ensure_ascii=False,separators=(',',':')),'utf-8')
    (dist/'metrics.json').write_text(json.dumps(evaluate(model,evaluation),indent=2),'utf-8')
    def read(f):
        return (ROOT/'web'/f).read_text('utf-8')
    page = read('index.html').replace('/*STYLE*/',read('style.css'))
    for name in ['engine','icons','workbench','views','app']:
        page = page.replace('/*'+name.upper()+'*/',read(name+'.js'))
    page = page.replace('/*DATA*/',(dist/'bundle.json').read_text('utf-8').replace('<','\\u003c'))
    (dist/'AegisAI.html').write_text(page,'utf-8')
    print('Built dist/AegisAI.html')
    return page


if __name__=='__main__':
    build()
