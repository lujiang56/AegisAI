"""Reference behavior of the in-memory demo. Only pre-defined fixture IDs are accepted."""
from http.cookies import SimpleCookie
from .fixtures import sample

_, PATCHES = sample()


def render(rule, cfg):
    if rule in ('SECURE', 'HTTPONLY'):
        jar = SimpleCookie()
        jar[cfg['name']] = 'example'
        item = jar[cfg['name']]
        for key in ['path', 'secure', 'httpOnly', 'sameSite']:
            if key in cfg:
                item[key.lower()] = cfg[key]
        return {'cookie':item.OutputString()}
    if rule == 'LOG':
        return {'requestId':'demo-42' if cfg['requestId'] else '',
                'token':'***' if cfg['maskToken'] else 'example-value'}
    if rule == 'ERROR':
        return {'status':cfg['status'], 'message':'Request failed',
                **({'trace':'fixture'} if cfg['includeTrace'] else {})}
    if rule == 'CACHE':
        return {'type':cfg['contentType'], 'cache':cfg['cacheControl']}
    if rule == 'MIME':
        return {'type':cfg['contentType'], 'options':cfg['typeOptions']}
    raise ValueError('Unknown rule')


CONTRACTS = {
    'SECURE': ('响应包含 Secure 标记', lambda r: 'Secure' in r['cookie'].split('; ')),
    'HTTPONLY': ('响应包含 HttpOnly 标记', lambda r: 'HttpOnly' in r['cookie'].split('; ')),
    'LOG': ('日志掩码生效且保留请求编号', lambda r: r['token']=='***' and r['requestId']=='demo-42'),
    'ERROR': ('省略堆栈并保持错误码', lambda r: 'trace' not in r and r['status']==500),
    'CACHE': ('禁用存储并保持响应类型', lambda r: r['cache']=='no-store' and r['type']=='application/json'),
    'MIME': ('保留原类型并禁用嗅探', lambda r: r['options']=='nosniff' and r['type']=='text/plain')
}


def verify(index, candidate=None):
    patch = PATCHES[str(index)]
    rule, orig, key = patch['rule'], patch['original'], patch['key']
    cfg = candidate if candidate is not None else {**orig, key:patch['value']}
    before, after = render(rule, orig), render(rule, cfg)
    name, ok = CONTRACTS[rule]
    same = cfg.keys()==orig.keys() and all(cfg[k]==v for k,v in orig.items() if k!=key)
    checks = [{'name':'修复前样例未通过目标检查', 'pass':not ok(before)},
              {'name':name,'pass':ok(after)},
              {'name':'其余配置字段保持不变','pass':same}]
    return dict(before=before, after=after, checks=checks, passed=all(c['pass'] for c in checks), engine='Python')
