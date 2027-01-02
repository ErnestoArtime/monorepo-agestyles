"""AG330 deterministic buyer-only fixture. No upstream API or provider calls."""
from http.server import HTTPServer
from pathlib import Path
import re
import struct
import sys
from urllib.parse import parse_qs, urlsplit
import zlib

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "qa" / "ag116"))
from checkout_readonly import ReadOnlyCheckout  # noqa: E402
from fixture import PRODUCT, DATA, calls  # noqa: E402

HOST = "127.0.0.1"
PORT = 19081
SIZE = 400

def png(index):
    # Gradients and repeating texture; deterministic and non-photographic.
    rows = [b"\x00" + bytes(
        component for x in range(SIZE)
        for component in ((x + index * 31) % 256, (y * 2 + index * 11) % 256, ((x ^ y) + index) % 256)
    ) for y in range(SIZE)]
    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", SIZE, SIZE, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(b"".join(rows), 6)) + chunk(b"IEND", b"")

def url(index):
    return f"http://{HOST}:{PORT}/ag330-media/{index}.png"

# 48 cards, two identifiable pages. Existing AG116 cart remains 3+1 items.
PRODUCTS = [
    {**PRODUCT,
     "id": PRODUCT["id"] if i == 0 else f"prod_ag330_{i:03d}",
     "title": PRODUCT["title"] if i == 0 else f"Producto QA {i:03d}",
     "handle": PRODUCT["handle"] if i == 0 else f"producto-qa-{i:03d}",
     "thumbnail": url(i % 12), "images": [url(i % 12), url((i + 1) % 12)],
     "available_variant_labels": ["M", "L"], "sizes": ["M", "L"], "colors": ["Azul"],
     "price": 49 if i == 0 else 10 + i}
    for i in range(48)
]
IMAGES = {i: png(i) for i in range(12)}
MEDIA = {"requests": 0, "bytes": 0}
DATA["/store/agestyles/exchange-rate"] = {"exchange_rate": None}
DATA["/__ag330"] = {"catalog": calls, "media": MEDIA, "fixture_products": len(PRODUCTS)}

class Pilot(ReadOnlyCheckout):
    def do_GET(self):
        target = urlsplit(self.path)
        path = target.path.rstrip("/")
        match = re.fullmatch(r"/ag330-media/([0-9]+)\.png", path)
        if match and int(match.group(1)) in IMAGES:
            image = IMAGES[int(match.group(1))]
            MEDIA["requests"] += 1
            MEDIA["bytes"] += len(image)
            self.send_response(200)
            self.send_header("Content-Type", "image/png")
            self.send_header("Content-Length", str(len(image)))
            self.end_headers()
            self.wfile.write(image)
            return
        if path == "/store/agestyles/catalog":
            try:
                q = parse_qs(target.query, max_num_fields=20)
                if not set(q) <= {"region_id", "sort", "offset", "limit", "q", "literal"}:
                    return self.reply(400, {"message": "Fixture filter not implemented"})
                limit, offset = int(q.get("limit", ["24"])[0]), int(q.get("offset", ["0"])[0])
                if not 1 <= limit <= 48 or not 0 <= offset <= 48:
                    return self.reply(400, {"message": "Invalid fixture page"})
                term = q.get("q", [""])[0].casefold()
                items = [p for p in PRODUCTS if term in p["title"].casefold()]
                if q.get("sort", ["featured"])[0] != "featured":
                    return self.reply(400, {"message": "Fixture sort not implemented"})
            except (ValueError, IndexError):
                return self.reply(400, {"message": "Invalid fixture request"})
            calls["catalog"] += 1
            return self.reply(200, {
                "products": items[offset:offset+limit], "count": len(items), "limit": limit,
                "offset": offset, "facets": {"categories": [], "sizes": ["M", "L"], "brands": [],
                "colors": ["Azul"], "max_price": max((p["price"] for p in items), default=0)}
            })
        return super().do_GET()

if __name__ == "__main__":
    HTTPServer((HOST, PORT), Pilot).serve_forever()
