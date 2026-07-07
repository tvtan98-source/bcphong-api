import urllib.request
import urllib.error
import json

req = urllib.request.Request(
    'http://localhost:3000/api/ai/proxy-fetch', 
    method='POST', 
    headers={'Content-Type': 'application/json'}, 
    data=json.dumps({
        'url': 'https://httpbin.org/post', 
        'method': 'POST', 
        'body': '{}'
    }).encode('utf-8')
)

try:
    resp = urllib.request.urlopen(req)
    print('200 OK', resp.read().decode('utf-8'))
except urllib.error.HTTPError as e:
    print(e.code, e.read().decode('utf-8'))
