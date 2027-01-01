"""Offline tests. No network or browser needed."""
import io
import json
import unittest
from types import SimpleNamespace
from unittest.mock import Mock, patch
from aegis.advisor import consult
from aegis.checks import PATCHES, verify
from aegis.fixtures import ROWS, sample
from aegis.model import train, load_split, evaluate, predict, ROOT
from run import App


class ModelTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.model=train(load_split('train'))

    def test_no_exact_overlap(self):
        train_text={text for _,text in load_split('train')}
        eval_text={text for _,text in load_split('eval')}
        self.assertEqual((len(train_text),len(eval_text)),(72,30))
        self.assertFalse(train_text.intersection(eval_text))
        self.assertFalse((train_text|eval_text).intersection(r[-2] for r in ROWS))

    def test_baseline(self):
        result=evaluate(self.model,load_split('eval'))
        self.assertEqual(result['confusion'],[[9,1,0],[0,10,0],[0,1,9]])
        self.assertAlmostEqual(result['accuracy'],28/30)
        self.assertEqual(result['manual'],12)

    def test_package_parity(self):
        built=json.loads((ROOT/'dist'/'bundle.json').read_text(encoding='utf-8'))
        self.assertEqual(built['model'],json.loads(json.dumps(self.model)))
        self.assertEqual(built['sample'],sample()[0])

    def test_gibberish_routes_to_review(self):
        for text in ('', '1242 zzzzzq', 'unknown'):
            self.assertEqual(predict(self.model,text)[0],'review')

    def test_threshold(self):
        low=evaluate(self.model,load_split('eval'),0.45)
        high=evaluate(self.model,load_split('eval'),0.90)
        self.assertGreater(high['manual'],low['manual'])


class Checks(unittest.TestCase):
    def test_six_reference_behaviors(self):
        self.assertEqual(len(PATCHES),6)
        for index in PATCHES:
            with self.subTest(index=index):
                result=verify(index)
                self.assertTrue(result['passed'])
                self.assertEqual(len(result['checks']),3)
                self.assertNotEqual(result['before'], result['after'])

    def test_no_change_fails(self):
        for i,p in PATCHES.items():
            self.assertFalse(verify(i,p['original'])['passed'])

    def test_unrelated_change_fails(self):
        p=PATCHES['0']
        self.assertFalse(verify(0,{**p['original'],'secure':True,'path':'/other'})['passed'])
        self.assertFalse(p['original']['secure'])

    def test_no_fixture(self):
        with self.assertRaises(KeyError):
            verify(3)


class Agent(unittest.TestCase):
    def fake(self, *answers):
        factory=Mock()
        resp=factory.return_value.getresponse.return_value
        resp.status=200
        resp.read.side_effect=[json.dumps({'message':{'content':json.dumps(a)}}).encode() for a in answers]
        return factory

    plan={'reference':'SECURE','read_sample':True}
    result={'decision':'fix','summary':'设置已关闭','citation':'SECURE'}

    def test_bounded_agent(self):
        conn=self.fake(self.plan,self.result)
        out=consult(0,['SECURE','LOG'],'fixture',conn)
        self.assertEqual(out['trace'],['read_note(SECURE)','read_sample(0)'])
        self.assertEqual(conn.call_count,2)
        conn.assert_called_with('127.0.0.1',11434,timeout=22)
        payloads=[json.loads(c.args[2]) for c in conn.return_value.request.call_args_list]
        self.assertNotIn('sample',json.loads(payloads[0]['messages'][1]['content']))
        self.assertFalse(json.loads(payloads[1]['messages'][1]['content'])['sample']['secure'])

    def test_skip_optional_sample(self):
        conn=self.fake({**self.plan,'read_sample':False}, self.result)
        self.assertEqual(consult(0,['SECURE'],'fixture',conn)['trace'],['read_note(SECURE)'])

    def test_reject_unapproved_actions(self):
        for a in ({**self.plan,'action':'write'}, {**self.plan,'reference':'EXTERNAL'},
                  {**self.plan,'read_sample':'true'}):
            with self.assertRaises(ValueError):
                consult(0,['SECURE'],'fixture',self.fake(a))

    def test_no_missing_fixture(self):
        with self.assertRaises(ValueError):
            consult(3,['LOG'],'fixture',self.fake({'reference':'LOG','read_sample':True}))

    def test_bad_report_is_rejected(self):
        for a in ({**self.result,'citation':'LOG'},{**self.result,'decision':'approve'},
                  {**self.result,'summary':'a'*321},{**self.result,'extra':'data'}):
            with self.assertRaises(ValueError):
                consult(0,['SECURE'],'fixture',self.fake(self.plan,a))

    def test_transport_error(self):
        conn=Mock(side_effect=TimeoutError)
        with self.assertRaises(TimeoutError):
            consult(0,['SECURE'],'fixture',conn)


class Request:
    """In-memory interface used by BaseHTTPRequestHandler."""
    def __init__(self,data):
        self.input=io.BytesIO(data)
        self.sent=bytearray()
    def makefile(self,*_):
        return self.input
    def sendall(self,b):
        self.sent.extend(b)


class HandlerTests(unittest.TestCase):
    def request(self,path,obj=None,origin='http://127.0.0.1:8765',model='',host='127.0.0.1:8765'):
        method='GET' if obj is None else 'POST'
        data=b'' if obj is None else json.dumps(obj).encode()
        raw=(f'{method} {path} HTTP/1.0\r\nHost: {host}\r\nOrigin: {origin}\r\n'
             f'Content-Type: application/json\r\nContent-Length: {len(data)}\r\n\r\n')
        req=Request(raw.encode()+data)
        server=SimpleNamespace(authority='127.0.0.1:8765',model=model,page=b'HTML')
        with patch.object(App,'log_message'):
            App(req,('127.0.0.1',9876),server)
        head,body=req.sent.split(b'\r\n\r\n')
        return int(head.split()[1]), body if body==b'HTML' else json.loads(body)

    def test_get(self):
        self.assertEqual(self.request('/'),(200,b'HTML'))
        self.assertIsNone(self.request('/api/status')[1]['model'])
        self.assertEqual(self.request('/not-served')[0],404)

    def test_approved(self):
        status,value=self.request('/api/verify',{'index':0,'approved':True})
        self.assertEqual(status,200)
        self.assertTrue(value['passed'])

    def test_no_approval(self):
        for obj in ({'index':0},{'index':0,'approved':'yes'},{'index':3,'approved':True},
                    {'index':0,'approved':True,'extra':0},{'index':-1},{'index':True}):
            self.assertEqual(self.request('/api/verify',obj)[0],400)

    def test_origin_and_host(self):
        self.assertEqual(self.request('/api/verify',{},origin='null')[0],403)
        self.assertEqual(self.request('/',host='example.test')[0],403)

    def test_disabled_and_unavailable_model(self):
        obj={'index':0,'references':['SECURE']}
        self.assertEqual(self.request('/api/advice',obj)[0],409)
        with patch('run.consult',side_effect=TimeoutError):
            self.assertEqual(self.request('/api/advice',obj,model='fixture')[0],502)

    def test_reference_filter(self):
        self.assertEqual(self.request('/api/advice',{'index':0,'references':['BAD']},model='fixture')[0],400)


if __name__=='__main__':
    unittest.main()
