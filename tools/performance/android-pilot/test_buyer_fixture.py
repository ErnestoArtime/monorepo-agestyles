import unittest
import json
import threading
import urllib.error
import urllib.request

# Test the fixture's pure rows and image generator without opening a socket.
class TestPilotFixture(unittest.TestCase):
    def test_cards_and_images(self):
        import buyer_fixture as f
        self.assertEqual(len(f.PRODUCTS), 48)
        self.assertEqual(len(set(p["id"] for p in f.PRODUCTS)), 48)
        self.assertEqual(f.PRODUCTS[0]["title"], "Meridian")
        self.assertEqual(len(f.IMAGES), 12)
        self.assertEqual(f.png(0), f.IMAGES[0])
        self.assertNotEqual(f.png(0), f.png(1))
        self.assertTrue(all(p["thumbnail"].startswith("http://127.0.0.1:19081/") for p in f.PRODUCTS))
        self.assertTrue(f.IMAGES[0].startswith(b"\x89PNG"))

    def test_loopback_pages_media_and_denied_write(self):
        import buyer_fixture as f
        server = f.HTTPServer(("127.0.0.1", 0), f.Pilot)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        base = f"http://127.0.0.1:{server.server_address[1]}"
        def get(path):
            with urllib.request.urlopen(base + path, timeout=3) as response:
                return json.load(response)
        try:
            prefix = "/store/agestyles/catalog?region_id=reg_qa_cu&sort=featured&limit=24&offset="
            first, second = get(prefix + "0"), get(prefix + "24")
            self.assertEqual(first["count"], 48)
            self.assertEqual(len(first["products"]), 24)
            self.assertEqual(len(second["products"]), 24)
            self.assertFalse({x["id"] for x in first["products"]} & {x["id"] for x in second["products"]})
            with urllib.request.urlopen(base + "/ag330-media/0.png", timeout=3) as response:
                self.assertEqual(response.headers["Content-Type"], "image/png")
                self.assertEqual(response.read(), f.IMAGES[0])
            self.assertEqual(get("/__ag330")["media"]["requests"], 1)
            with self.assertRaises(urllib.error.HTTPError) as caught:
                urllib.request.urlopen(urllib.request.Request(base + "/vendor/products", data=b"{}", method="POST"), timeout=3)
            self.assertEqual(caught.exception.code, 405)
        finally:
            server.shutdown()
            server.server_close()

if __name__ == "__main__":
    unittest.main()
