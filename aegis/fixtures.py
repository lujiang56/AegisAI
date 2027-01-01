"""Fictional, closed set of policy examples. Never treat input paths as files."""
import json

OWASP = 'https://cheatsheetseries.owasp.org/cheatsheets/'
SESSION = OWASP + 'Session_Management_Cheat_Sheet.html'
HEADERS = OWASP + 'HTTP_Headers_Cheat_Sheet.html'
DOCS = [
    ('SECURE', '会话 Cookie 的 Secure 属性', 'CWE-614', '会话管理', 'cookie secure https 传输 标记 加密',
     '为 HTTPS 会话设置 Secure，限制浏览器通过加密连接发送 Cookie。核对网关后的最终响应。', SESSION+'#secure-attribute'),
    ('LOG', '日志中的敏感字段', 'CWE-532', '日志安全', 'logging log token 日志 脱敏 凭据 authorization',
     '写入日志前移除或脱敏访问令牌和会话标识，只保留排障必需的请求编号等字段。', OWASP+'Logging_Cheat_Sheet.html#data-to-exclude'),
    ('ERROR', '异常响应的信息边界', 'CWE-209', '异常处理', 'traceback debug exception stack error 异常 堆栈 错误',
     '对外返回通用错误和追踪编号，详细的异常信息仅保留在受控的内部日志中。', OWASP+'Error_Handling_Cheat_Sheet.html'),
    ('HTTPONLY', '限制脚本读取会话 Cookie', 'CWE-1004', '会话管理', 'httponly cookie 脚本 会话 属性',
     '对无需由页面脚本读取的会话 Cookie 设置 HttpOnly。检查实际的 Set-Cookie 响应。', SESSION+'#httponly-attribute'),
    ('CACHE', '敏感响应的缓存策略', 'CWE-525', '响应头', 'cache no-store control 存储 缓存 敏感',
     '敏感页面如无需存储，可设置 Cache-Control 为 no-store。对公开静态资源单独制定策略。', HEADERS+'#cache-control'),
    ('MIME', '明确响应的媒体类型', 'CWE-693', '响应头', 'mime nosniff x-content-type-options 嗅探 媒体 类型',
     '声明正确的 Content-Type，并将 X-Content-Type-Options 设为 nosniff，限制浏览器自行推断类型。', HEADERS+'#x-content-type-options'),
    ('SAMESITE', '明确跨站 Cookie 策略', 'CWE-1275', '会话管理', 'cookie samesite lax strict 跨站 策略',
     '根据跨站登录等业务需求显式选择 SameSite 策略，并在实际登录流程中验证兼容性。', SESSION+'#samesite-attribute'),
    ('REFERRER', '控制来源信息范围', 'CWE-200', '响应头', 'referrer policy 来源 隐私 跳转 域名',
     '根据来源信息的用途配置 Referrer-Policy，检查跨站跳转时发送的信息范围。', HEADERS+'#referrer-policy')
]
KB = [dict(zip(('id','title','cwe','topic','keywords','body','url'),row)) for row in DOCS]

# Each fixture is a complete, isolated configuration. The write target is always a copy.
FIXTURES = {
    'SECURE': (dict(name='sid', httpOnly=True, secure=False, sameSite='Lax', path='/'), 'secure', True,
               '只在 HTTPS 入口启用此策略。保留会话名、HttpOnly 和原有跨站策略。'),
    'LOG': (dict(level='info', requestId=True, maskToken=False, keepDays=7), 'maskToken', True,
            '记录请求编号，写入前遮盖令牌，保留日志级别和留存天数。'),
    'ERROR': (dict(status=500, includeTrace=True, requestId=True), 'includeTrace', False,
              '仅在响应中保留追踪编号和通用错误，维持原有状态码。'),
    'HTTPONLY': (dict(name='portal', secure=True, httpOnly=False, path='/'), 'httpOnly', True,
                 '此样例的会话只供服务端使用，前端脚本无需读取。'),
    'CACHE': (dict(scope='profile', cacheControl='public', contentType='application/json'), 'cacheControl', 'no-store',
              '只修改个人资料页面的策略，保留业务响应类型。'),
    'MIME': (dict(contentType='text/plain', typeOptions='off', encoding='utf-8'), 'typeOptions', 'nosniff',
             '为文本响应添加类型保护，同时保留原始编码和媒体类型。')
}

# rule, severity, display name, file, evidence, proposed template? 
ROWS = [
    ('SECURE','error','会话 Cookie 缺少 Secure 属性','config/session.json','当前配置将 secure 设为 false，线上实测返回的会话 Cookie 缺少 Secure 标记。',True),
    ('LOG','error','访问令牌写入应用日志','config/logger.json','实际日志包含未脱敏的访问令牌，当前日志配置关闭了掩码。',True),
    ('ERROR','error','错误响应暴露内部堆栈','api/errors.json','生产实例在错误响应中仍然返回原始异常详情。',True),
    ('LOG','error','审计日志可能包含会话标识','services/audit.py','日志策略取决于部署环境，未提供可验证的输出样本。',False),
    ('HTTPONLY','warning','会话 Cookie 未启用 HttpOnly','portal/cookie.json','线上会话保护开关处于关闭状态，实测 Cookie 未启用 HttpOnly。',True),
    ('CACHE','warning','个人资料响应允许缓存','account/profile.json','个人信息页面实测允许缓存，生产环境仍在返回公开缓存策略。',True),
    ('SAMESITE','warning','跨站 Cookie 策略不明确','gateway/auth.py','登录流程使用外部配置，实际生效的策略未知，需人工核实。',False),
    ('SECURE','warning','测试会话缺少安全属性','tests/session_test.py','已确认是测试数据，相关夹具不参与部署。',False),
    ('ERROR','warning','调试信息可能对外可见','dev/exception.py','该文件仅为说明文档中的示例，未打包上线。',False),
    ('MIME','note','未限制响应类型嗅探','config/content.json','实际返回中缺少媒体类型保护，当前配置未设置 nosniff。',True),
    ('REFERRER','note','来源信息策略待确认','gateway/policy.py','未提供网关运行记录，无法判断最终响应。',False),
    ('MIME','note','静态资源未声明类型保护','static/headers.py','实测网关已统一添加保护，实际响应已正确设置。',False),
]


def sample():
    rules = [dict(id='AURORA.'+d['id'], shortDescription={'text':d['title']},
                  properties={'tags':[d['cwe']]}) for d in KB]
    results, patches = [], {}
    for i, (rule, level, title, path, evidence, has_patch) in enumerate(ROWS):
        rid = 'AURORA.' + rule
        loc = dict(artifactLocation={'uri':path},region={'startLine':12+5*i})
        if has_patch:
            original, key, value, note = FIXTURES[rule]
            loc['region']['startLine'] = list(original).index(key)+2
            loc['region']['snippet'] = {'text':json.dumps(original,indent=2)}
            patches[str(i)] = dict(original=original, key=key, value=value, note=note, rule=rule)
        results.append(dict(ruleId=rid, level=level, message={'text':evidence},
                            properties={'displayTitle':title}, locations=[{'physicalLocation':loc}]))
    return {'version':'2.1.0','runs':[{'tool':{'driver':{'name':'Aurora Policy Lab','rules':rules}},
                                       'results':results}]}, patches
