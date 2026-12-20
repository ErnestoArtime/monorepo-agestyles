"""Forward the AVD Store API to the offline Commerce container. No host networking."""
import json, os, subprocess
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit

assert os.environ['RUNNER_ENVIRONMENT']=='github-hosted'
assert subprocess.check_output(['docker','inspect','-f','{{.HostConfig.NetworkMode}}','cu-pg']).strip()==b'none'
sequence=[]
calls=dict(cart=0, catalog=0, rejected_writes=0)
bridge="""
const fs=require('node:fs');
const {url,method,body}=JSON.parse(fs.readFileSync(0,'utf8'));
const {ownerToken,cartId}=JSON.parse(fs.readFileSync('/tmp/qa-session'));
const headers={'x-publishable-api-key':process.env.EXPO_PUBLIC_MEDUSA_PUBLISHABLE_API_KEY,
 authorization:'Bearer '+ownerToken,'content-type':'application/json'};
const seeded=url==='FIRST';
fetch('http://127.0.0.1:19081'+(seeded?'/store/carts/'+cartId+'?fields=%2Bitems.*':url),
 {method:seeded?'GET':method,headers,redirect:'error',body:seeded||!body?undefined:body})
 .then(async r=>process.stdout.write(JSON.stringify([r.status,r.headers.get("content-type")?.includes("json") ? await r.json() : {message:r.statusText}])));
"""
class Relay(BaseHTTPRequestHandler):
    def log_message(self,*args): pass
    def reply(self,status,data):
        raw=json.dumps(data).encode()
        self.send_response(status)
        self.send_header('Content-Type','application/json')
        self.send_header('Content-Length',str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)
    def forward(self):
        path=urlsplit(self.path).path.rstrip('/')
        if path=='/__counts': return self.reply(200,calls)
        if path=='/__sequence': return self.reply(200,sequence)
        if not path.startswith('/store/') or '..' in path: return self.reply(404,{})
        size=int(self.headers.get('Content-Length',0))
        if size>65536: return self.reply(413,{})
        first=path=='/store/carts' and self.command=='POST' and not calls['cart']
        if path=='/store/carts' and self.command=='POST': calls['cart']+=1
        if path=='/store/agestyles/catalog': calls['catalog']+=1
        args=dict(url='FIRST' if first else self.path,method=self.command,body=self.rfile.read(size).decode())
        status,data=json.loads(subprocess.check_output(
            ['docker','exec','-i','-e','EXPO_PUBLIC_MEDUSA_PUBLISHABLE_API_KEY','cu-api','node','-e',bridge],
            input=json.dumps(args).encode(),timeout=35))
        if self.command=='POST' or status>=400:
            print(self.command,path,status,flush=True)
        if status>=400 and self.command=='POST': calls['rejected_writes']+=1
        if path.endswith('/complete') and status==200:
            orders=data['order_group']['orders']
            assert len({o['id'] for o in orders})==2
            sequence.append('two-orders')
        return self.reply(status,data)
    do_GET=do_POST=forward

ThreadingHTTPServer(('127.0.0.1',19081),Relay).serve_forever()
