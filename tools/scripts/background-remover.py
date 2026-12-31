"""Loopback HTTP listener. One short-lived inference process per valid photo."""

import io
import os
import subprocess
import sys
from http.server import BaseHTTPRequestHandler, HTTPServer

from PIL import Image

MAX_BYTES = 8 * 1024 * 1024
MAX_EDGE = 2048


def infer():
    image = Image.open(io.BytesIO(sys.stdin.buffer.read(MAX_BYTES)))
    image.thumbnail((MAX_EDGE, MAX_EDGE))
    # Keep native libraries and ONNX allocations out of the resident listener.
    from rembg import new_session, remove

    session = new_session(os.environ.get("MODEL", "isnet-general-use"))
    # This lossless PNG only crosses loopback. Avoid expensive compression before storage.
    remove(image, session=session).save(sys.stdout.buffer, "PNG", compress_level=1)


class Handler(BaseHTTPRequestHandler):
    def log_message(self, format, *args):  # keep logs short: no request lines with paths
        pass

    def do_GET(self):
        self.send_response(200 if self.path == "/health" else 404)
        self.end_headers()

    def do_POST(self):
        try:
            length = int(self.headers.get("content-length") or 0)
        except ValueError:
            length = 0
        if self.path != "/remove" or length <= 0 or length > MAX_BYTES:
            self.send_response(400)
            self.end_headers()
            return
        try:
            payload = self.rfile.read(length)
            if len(payload) != length:
                raise ValueError("incomplete body")
            body = subprocess.run(
                [sys.executable, __file__, "--infer"],
                input=payload, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                timeout=105, check=True,
            ).stdout
            if not body.startswith(b"\x89PNG\r\n\x1a\n"):
                raise ValueError("invalid output")
        except Exception as error:  # invalid image or model failure
            print(f"remove failed: {type(error).__name__}", flush=True)
            self.send_response(422)
            self.end_headers()
            return
        self.send_response(200)
        self.send_header("content-type", "image/png")
        self.send_header("content-length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


if __name__ == "__main__":
    if sys.argv[1:] == ["--infer"]:
        infer()
    else:
        HTTPServer(("127.0.0.1", int(os.environ.get("PORT", "19089"))), Handler).serve_forever()
