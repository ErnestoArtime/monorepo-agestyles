"""Run inside the remover container. Uses only synthetic input and the loopback API."""

import io
import time
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import urlopen

from PIL import Image, ImageDraw

base = "http://127.0.0.1:19089"
with urlopen(base + "/health", timeout=5) as response:
    assert response.status == 200
try:
    urlopen(base + "/remove", data=b"invalid", timeout=10)
except HTTPError as error:
    assert error.code == 422
else:
    raise AssertionError("Invalid input accepted")

image = Image.new("RGB", (192, 192), "white")
ImageDraw.Draw(image).ellipse((35, 35, 155, 155), fill="red")
buffer = io.BytesIO()
image.save(buffer, "PNG")
start = time.monotonic()
with urlopen(base + "/remove", data=buffer.getvalue(), timeout=115) as response:
    result = Image.open(io.BytesIO(response.read()))
    assert result.format == "PNG" and result.size == image.size
    assert result.getchannel("A").getextrema()[0] < result.getchannel("A").getextrema()[1]
assert not Path("/proc/1/task/1/children").read_text().strip()
print(f"PNG RGBA, {time.monotonic() - start:.1f} s, worker released")
