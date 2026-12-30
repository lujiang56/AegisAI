"""Local demo server. Python 3.10+ standard library only."""
import argparse
import json
import os
import threading
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from aegis.checks import verify, PATCHES
from aegis.advisor import consult
from aegis.fixtures import ROWS, KB
from build import build

model_slot = threading.BoundedSemaphore(1)


class App(BaseHTTPRequestHandler):
    server_version = 'AegisAI/1.0'

    def reply(self, code, value):
        html = isinstance(value,bytes)
        data = value if html else json.dumps(value,ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header('Content-Type',('text/html' if html else 'application/json')+'; charset=utf-8')
        self.send_header('Cache-Control','no-store')
        self.send_header('X-Content-Type-Options','nosniff')
        self.send_header('X-Frame-Options','DENY')
        self.send_header('Content-Length',str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        if self.headers.get('Host')!=self.server.authority:
            return self.reply(403,{'error':'只接受本地连接'})
        if self.path in ('/', '/index.html'):
            return self.reply(200,self.server.page)
        if self.path=='/api/status':
            return self.reply(200,{'engine':'python','model':self.server.model or None})
        return self.reply(404,{})

    def do_POST(self):
        origin = 'http://'+self.server.authority
        if (self.headers.get('Host')!=self.server.authority or self.headers.get('Origin')!=origin
                or self.headers.get_content_type()!='application/json'):
            return self.reply(403,{'error':'仅接受同源 JSON 请求'})
        try:
            n = int(self.headers.get('Content-Length','0'))
            if not 0<n<=1024:
                raise ValueError()
            obj=json.loads(self.rfile.read(n))
            index=obj['index']
            if type(index) is not int or not 0<=index<len(ROWS):
                raise ValueError()
        except (TypeError,KeyError,ValueError,RecursionError):
            return self.reply(400,{'error':'无效的内置样例编号'})
        if self.path=='/api/verify':
            if str(index) not in PATCHES or set(obj)!={'index','approved'} or obj['approved'] is not True:
                return self.reply(400,{'error':'需明确批准内置补丁'})
            return self.reply(200,verify(index))
        if self.path!='/api/advice':
            return self.reply(404,{})
        if not self.server.model:
            return self.reply(409,{'error':'未设置 AEGIS_MODEL，当前使用离线分类器。'})
        refs=obj.get('references')
        if (not isinstance(refs,list) or not 1<=len(refs)<=2
            or not all(isinstance(r,str) and r in {d['id'] for d in KB} for r in refs)):
            return self.reply(400,{'error':'引用不在白名单中'})
        if not model_slot.acquire(False):
            return self.reply(429,{'error':'本地模型正在处理另一条告警，请稍后再试。'})
        try:
            result=consult(index, refs, self.server.model)
        except Exception:
            return self.reply(502,{'error':'模型不可用或输出未通过校验。已保留原研判。'})
        finally:
            model_slot.release()
        return self.reply(200,result)


def make_server(port, page, model=''):
    server=ThreadingHTTPServer(('127.0.0.1',port), App)
    server.authority='127.0.0.1:'+str(server.server_port)
    server.page=page.replace('data-server="off"', 'data-server="on"').encode()
    server.model=model
    return server


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--port',type=int,default=8765)
    parser.add_argument('--no-browser',action='store_true')
    args=parser.parse_args()
    page=build()
    try:
        app=make_server(args.port,page,os.getenv('AEGIS_MODEL',''))
    except OSError:
        app=make_server(0,page,os.getenv('AEGIS_MODEL',''))
    url='http://'+app.authority+'/'
    print('Local: '+url+'    Ctrl+C to stop',flush=True)
    if not args.no_browser:
        webbrowser.open(url)
    with app:
        try:
            app.serve_forever()
        except KeyboardInterrupt:
            pass
