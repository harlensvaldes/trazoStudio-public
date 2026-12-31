"""Protected HTTP client for legacy Scene smoke tests, using the official contract handshake."""
import json
from urllib.request import build_opener, ProxyHandler, Request

OPENER = build_opener(ProxyHandler({}))
_RECEIPTS = {}

def scene_post(base, path, body, timeout=90):
    prefix=base+'/api/headless'
    def call(method, route, data=None, receipt=None):
        headers={'Content-Type':'application/json'}
        if receipt: headers['X-Trazo-Contract']=receipt
        req=Request(prefix+route,method=method,headers=headers,data=None if data is None else json.dumps(data,ensure_ascii=False).encode('utf-8'))
        with OPENER.open(req,timeout=timeout) as response:
            return json.load(response),response.headers
    if base not in _RECEIPTS:
        challenge,_=call('GET','/discovery/contract')
        digest=challenge['contract_digest']
        acknowledged,_=call('POST','/discovery/contract/ack',{'challenge':challenge['challenge'],'contract_digest':digest})
        _RECEIPTS[base]=(digest,acknowledged['receipt'])
    digest,receipt=_RECEIPTS[base]
    value,headers=call('POST','/scenes/'+path,body,receipt)
    if path in {'render','apply','timeline/frame'}:
        assert headers.get('X-Trazo-Contract-Digest')==digest
        assert headers.get('X-Trazo-Contract-Mode')=='required'
    return value
