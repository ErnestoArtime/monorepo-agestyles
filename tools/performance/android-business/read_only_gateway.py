"""AG343: deny all commercial writes; forward known synthetic reads/auth to loopback.
No URL/header/body/token retained or printed. Read-only measurement after setup only.
"""
import http.client
import json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import re
import threading
from urllib.parse import urlsplit

SELLER_READS = (
    r"/vendor/sellers", r"/vendor/sellers/me", r"/vendor/members/me",
    r"/vendor/products", r"/vendor/products/prod_[a-zA-Z0-9_-]+",
    r"/vendor/inventory-items", r"/vendor/stock-locations", r"/vendor/orders",
    r"/vendor/product-categories", r"/vendor/product-attributes",
    r"/vendor/agestyles/(?:plan|discounts|stock-alert|sales-summary|analytics|store-info|store-closure|inventory-movements|notifications(?:/unread)?|notification-preferences|orders(?:/summary)?|store-home|store-sections|sales-mode|currency|cup-prices|colors|brands|reviews|restock-alerts)",
    r"/store/(?:regions|products|offers|customers/me)",
)
AUTH_POSTS = {
    "/negocio/auth/member/emailpass": (19183, "/negocio/auth/member/emailpass", "member-auth"),
    "/negocio/vendor/sellers/select": (19183, "/negocio/vendor/sellers/select", "select"),
    "/admin-app/auth/user/emailpass": (19188, "/admin-app/auth/user/emailpass", "admin-auth"),
    "/buyer/auth/customer/emailpass": (19081, "/auth/customer/emailpass", "buyer-auth"),
}
# Read-only public routes not exposed by the seller gateway.
BUYER_READS = {"/store/regions", "/store/agestyles/maintenance",
               "/store/agestyles/mobile-config", "/store/customers/me"}
ALLOWED_HEADERS = ("accept", "content-type", "authorization",
                   "x-publishable-api-key", "x-seller-id", "x-medusa-locale")
MAX_BODY = 65536
MAX_RESPONSE = 8 * 1024 * 1024

def route(method, target):
    if not target.startswith("/") or target.startswith("//"):
        return None
    url = urlsplit(target)
    if url.scheme or url.netloc or url.fragment or "%" in url.path or "\\" in url.path:
        return None
    path, query = url.path, ("?" + url.query) if url.query else ""
    if len(target) > 8192 or any(seg in (".", "..") for seg in path.split("/")):
        return None
    if method == "POST" and path in AUTH_POSTS and not query:
        return AUTH_POSTS[path]
    if method != "GET":
        return None
    if path.startswith("/negocio/"):
        relative = path[len("/negocio"):]
        if any(re.fullmatch(rule, relative) for rule in SELLER_READS):
            return 19183, path + query, "seller-read"
    if path.startswith("/buyer/") and path[len("/buyer"):] in BUYER_READS:
        return 19081, path[len("/buyer"):] + query, "buyer-read"
    return None

class Gate(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.0"
    lock = threading.Lock()
    counts = {}
    denied = 0
    def log_message(self, *args):
        pass
    @classmethod
    def record(cls, kind, code):
        with cls.lock:
            key = f"{kind}:{code}"
            cls.counts[key] = cls.counts.get(key, 0) + 1
    def reply(self, code, body):
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)
    def handle_request(self):
        if self.command == "GET" and self.path == "/health":
            return self.reply(200, b'{"synthetic":true}')
        if self.command == "GET" and self.path == "/__proof":
            with self.lock:
                data = {"counts": dict(type(self).counts), "denied": type(self).denied}
            return self.reply(200, json.dumps(data).encode())
        path = route(self.command, self.path)
        if not path:
            with self.lock:
                type(self).denied += 1
            return self.reply(405, b'{"message":"Read-only synthetic lab"}')
        port, upstream, kind = path
        size = self.headers.get("Content-Length", "0")
        if (not size.isdecimal() or int(size) > MAX_BODY or self.headers.get("Transfer-Encoding")
                or (self.command == "GET" and int(size) != 0)):
            self.record("invalid-body", 413)
            return self.reply(413, b'{}')
        conn = http.client.HTTPConnection("127.0.0.1", port, timeout=30)
        try:
            payload = self.rfile.read(int(size)) if int(size) else None
            headers = {name: self.headers[name] for name in ALLOWED_HEADERS if name in self.headers}
            conn.request(self.command, upstream, body=payload, headers=headers)
            result = conn.getresponse()
            data = result.read(MAX_RESPONSE + 1)
            if 300 <= result.status < 400 or len(data) > MAX_RESPONSE:
                self.record("upstream-rejected", 502)
                return self.reply(502, b'{}')
            self.record(kind, result.status)
            self.reply(result.status, data)
        except (OSError, http.client.HTTPException):
            self.record("upstream-error", 502)
            if not self.wfile.closed:
                try:
                    self.reply(502, b'{}')
                except OSError:
                    pass
        finally:
            conn.close()
    do_GET = do_POST = do_PUT = do_PATCH = do_DELETE = do_HEAD = do_OPTIONS = handle_request

if __name__ == "__main__":
    ThreadingHTTPServer(("127.0.0.1", 19184), Gate).serve_forever()
