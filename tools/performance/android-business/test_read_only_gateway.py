import http.client
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import threading
import unittest
from read_only_gateway import Gate, route

class Fixture(BaseHTTPRequestHandler):
    received = []
    def log_message(self, *args):
        pass
    def do_GET(self):
        self.received.append(("GET", self.path))
        self.send_response(403 if self.headers.get("x-seller-id") == "foreign" else 200)
        self.end_headers()
        self.wfile.write(b'{}')
    def do_POST(self):
        self.rfile.read(int(self.headers.get("Content-Length", 0)))
        self.received.append(("POST", self.path))
        self.send_response(200)
        self.end_headers()
        self.wfile.write(b'{}')

class PolicyTest(unittest.TestCase):
    def test_allowlist(self):
        self.assertEqual(route("GET", "/negocio/vendor/products?limit=50"),
                         (19183, "/negocio/vendor/products?limit=50", "seller-read"))
        self.assertEqual(route("POST", "/admin-app/auth/user/emailpass")[0], 19188)
        self.assertEqual(route("GET", "/buyer/store/agestyles/maintenance")[0], 19081)
    def test_reject_bypasses(self):
        for method, target in [
            ("POST", "/negocio/vendor/products"), ("POST", "/negocio/vendor/agestyles/inventory-movements"),
            ("DELETE", "/negocio/vendor/products/prod_x"), ("POST", "/buyer/store/carts"),
            ("POST", "/negocio/auth/member/emailpass/register"), ("GET", "/admin-app/admin/products"),
            ("GET", "/negocio/vendor/agestyles/products/prod_x/photo"),
            ("POST", "/negocio/vendor/sellers/select?outside=1"),
            ("GET", "/negocio/vendor/products/../inventory-items"),
            ("GET", "/negocio/vendor/%70roducts"), ("GET", "http://127.0.0.1/negocio/vendor/products"),
            ("GET", "//127.0.0.1/negocio/vendor/products"), ("GET", "/negocio/vendor/products#other"),
        ]:
            self.assertIsNone(route(method,target), (method,target))

    def test_real_http_denial_forward_counts(self):
        Fixture.received.clear()
        Gate.counts.clear(); Gate.denied=0
        # Fixed local fixture host; never run while a real lab is listening.
        upstream = ThreadingHTTPServer(("127.0.0.1",19183),Fixture)
        gateway = ThreadingHTTPServer(("127.0.0.1",0),Gate)
        for server in (upstream,gateway):
            threading.Thread(target=server.serve_forever,daemon=True).start()
        def req(method,path,headers=None,body=None):
            conn=http.client.HTTPConnection("127.0.0.1",gateway.server_port,timeout=5)
            try:
                conn.request(method,path,headers=headers or {},body=body)
                res=conn.getresponse()
                return res.status,json.loads(res.read())
            finally:
                conn.close()
        try:
            self.assertEqual(req("POST","/negocio/auth/member/emailpass",body='{}')[0],200)
            self.assertEqual(req("GET","/negocio/vendor/products")[0],200)
            self.assertEqual(req("GET","/negocio/vendor/inventory-items",{"x-seller-id":"foreign"})[0],403)
            self.assertEqual(req("POST","/negocio/vendor/products",body='{}')[0],405)
            self.assertEqual(req("PATCH","/negocio/vendor/inventory-items",body='{}')[0],405)
            proof=req("GET","/__proof")[1]
            self.assertEqual(proof,{"counts":{"member-auth:200":1,"seller-read:200":1,"seller-read:403":1},"denied":2})
            self.assertEqual(Fixture.received,[("POST","/negocio/auth/member/emailpass"),("GET","/negocio/vendor/products"),("GET","/negocio/vendor/inventory-items")])
        finally:
            for server in (gateway,upstream):
                server.shutdown();server.server_close()

if __name__=="__main__":
    unittest.main()
